import type { DocumentReference } from "firebase-admin/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions/v2";
import { REGION } from "../config";
import { auth, bucket, db, FieldValue, rtdb, Timestamp } from "../lib/firebase";
import { getSettings } from "../lib/settings";
import { isActiveSession, type SessionRec } from "../lib/sessions";
import { canAutoClose } from "../lib/activityEdit";
import { finalizeActivity } from "../lib/finalize";
import { activeSemesterId } from "../lib/results";
import { rebuildDaySummary, recomputeSemester } from "../lib/summaries";
import { moduleOn } from "../lib/modules";
import { pool } from "../lib/pool";
import { healLive } from "../lib/roomLive";
import { backfillRegister } from "../lib/certRegister";
import { isVerifyUid, VERIFY_DAYS } from "../lib/mailUser";
import { studentUid } from "../lib/claims";
import { clearOldSteps } from "../lib/yearPlan";
import { deleteFaceData } from "./face";

const TZ = "Asia/Bangkok";

/** ปิดกิจกรรมอัตโนมัติเมื่อพ้นเวลาปิดเช็กเอาต์ 30 นาที (กรณีครูลืมกดปิด) */
export const autoCloseActivities = onSchedule(
  { schedule: "every 30 minutes", timeZone: TZ, region: REGION, timeoutSeconds: 540, memory: "1GiB" },
  async () => {
    const cutoff = Timestamp.fromMillis(Date.now() - 30 * 60_000);
    const snap = await db.collection("activities").where("status", "==", "published").where("windowEnd", "<", cutoff).get();
    for (const d of snap.docs) {
      const until = (d.get("reopenUntil") as Timestamp | null | undefined)?.toMillis() ?? null;
      if (!canAutoClose((d.get("windowEnd") as Timestamp).toMillis(), until, Date.now())) continue;
      try {
        await d.ref.update({ status: "closed", closedAt: FieldValue.serverTimestamp(), closedBy: "system", reopenUntil: null });
        await finalizeActivity(d.id, "close");
        logger.info("ปิดกิจกรรมอัตโนมัติ", { id: d.id });
      } catch (e) {
        logger.error("ปิดกิจกรรมอัตโนมัติไม่สำเร็จ", { id: d.id, error: String(e) });
      }
    }
    if (await moduleOn("contest")) await healLive();
    await rebuildDaySummary();
  },
);

/** ประมวลผลผ่าน/ไม่ผ่านและสรุป Dashboard ทุกคืน */
export const nightlyProcessing = onSchedule(
  { schedule: "0 1 * * *", timeZone: TZ, region: REGION, timeoutSeconds: 540, memory: "1GiB" },
  async () => {
    const sem = await activeSemesterId();
    if (!sem) return;
    const r = await recomputeSemester(sem);
    await backfillRegister();
    logger.info("ประมวลผลประจำคืนเสร็จ", { semesterId: sem, ...r });
  },
);

/**
 * งานทำความสะอาดข้อมูลประจำวัน (PDPA และความปลอดภัย)
 * - session ที่ไม่ใช้งานเกินกำหนด (ค่าเริ่มต้น 7 วัน) หมดอายุ
 * - ลบข้อมูลใบหน้าของนักเรียนที่จบการศึกษา/ย้ายออก และเลขบัตร (แฮช) ของคนที่เข้าสู่ระบบไม่ได้อีกแล้ว
 * - ผู้สำเร็จการศึกษาที่ครบกำหนดเข้าดูผลย้อนหลัง ออกจากระบบทุกเครื่อง
 * - ลบบันทึกชั่วคราวที่หมดอายุ และบัญชี Google ชั่วคราวที่ไม่ได้ผูกกับใคร
 * หมายเหตุ: ระบบไม่เก็บภาพขณะเช็กอิน จึงไม่มีภาพที่ต้องลบหลัง 30 วัน
 */
export const dailyCleanup = onSchedule(
  { schedule: "30 2 * * *", timeZone: TZ, region: REGION, timeoutSeconds: 540, memory: "512MiB" },
  async () => {
    const settings = await getSettings();
    const now = Date.now();

    // 1) session หมดอายุ
    const presence = (await rtdb.ref("presence").get()).val() as Record<string, Record<string, SessionRec>> | null;
    const stale = Object.entries(presence ?? {}).flatMap(([uid, sessions]) =>
      Object.entries(sessions ?? {}).filter(([, s]) => !isActiveSession(s, now, settings.sessionTtlDays)).map(([sid]) => `presence/${uid}/${sid}`),
    );
    await pool(stale, 20, (path) => rtdb.ref(path).remove());
    const expired = stale.length;

    // 2) ข้อมูลใบหน้าของนักเรียนที่ไม่ใช้งานแล้ว
    let faces = 0;
    for (const status of ["graduated", "transferred"]) {
      const s = await db.collection("students").where("status", "==", status).where("faceStatus", "!=", "none").get();
      await pool(s.docs, 10, async (d) => {
        await deleteFaceData(d.id);
        await d.ref.update({ faceStatus: "none" });
      });
      faces += s.size;
    }

    const dropNationalId = async (ref: DocumentReference, patch: Record<string, unknown> = {}) => {
      await db.doc(`studentSecrets/${ref.id}`).set({ nationalIdHash: FieldValue.delete() }, { merge: true });
      await ref.update({ hasNationalId: false, ...patch });
    };
    const moved = await db.collection("students").where("status", "==", "transferred").where("hasNationalId", "==", true).get();
    await pool(moved.docs, 10, (d) => dropNationalId(d.ref));
    const done = await db.collection("students").where("accessUntil", "<", Timestamp.fromMillis(now)).get();
    await pool(done.docs, 10, async (d) => {
      await dropNationalId(d.ref, { accessUntil: null });
      await rtdb.ref(`presence/${studentUid(d.id)}`).remove();
      await auth.revokeRefreshTokens(studentUid(d.id)).catch(() => undefined);
    });
    const plans = await clearOldSteps(now);

    // 3) บันทึกชั่วคราว
    const old = Timestamp.fromMillis(now - 30 * 86_400_000);
    const purge = async (col: string, field: string, before: Timestamp) => {
      let removed = 0;
      for (let size = 450; size === 450 && removed < 9000; removed += size) {
        const snap = await db.collection(col).where(field, "<", before).limit(450).select().get();
        const b = db.batch();
        snap.forEach((d) => b.delete(d.ref));
        await b.commit();
        size = snap.size;
      }
      return removed;
    };
    const [kioskItems, pairings, attempts] = await Promise.all([
      purge("kioskItems", "at", old),
      purge("kioskPairings", "expiresAt", Timestamp.fromMillis(now)),
      purge("loginAttempts", "updatedAt", Timestamp.fromMillis(now - 86_400_000)),
    ]);

    // ไฟล์แนบที่อัปโหลดแล้วแต่ไม่ได้ส่งคำขอจัดกิจกรรม
    const [uploads] = await bucket().getFiles({ prefix: "requestUploads/" });
    const unsent = uploads.filter((f) => now - Date.parse(String(f.metadata.timeCreated)) > 86_400_000);
    await Promise.all(unsent.map((f) => f.delete({ ignoreNotFound: true })));

    // 4) บัญชี Google ชั่วคราวที่ไม่ได้ผูก (ไม่มี claims) อายุเกิน 1 วัน
    let tempUsers = 0;
    let pageToken: string | undefined;
    do {
      const page = await auth.listUsers(1000, pageToken);
      for (const u of page.users) {
        if (u.uid.startsWith("stu_") || u.uid.startsWith("kiosk_")) continue;
        if (u.customClaims && Object.keys(u.customClaims).length > 0) continue;
        // อีเมลที่รอยืนยัน ให้เวลาเจ้าของกดลิงก์นานกว่า
        if (now - Date.parse(u.metadata.creationTime) < (isVerifyUid(u.uid) ? VERIFY_DAYS : 1) * 86_400_000) continue;
        const idx = u.email ? await db.doc(`emailIndex/${u.email.toLowerCase()}`).get() : null;
        if (idx?.exists) continue;
        await auth.deleteUser(u.uid).catch(() => undefined);
        tempUsers++;
      }
      pageToken = page.pageToken;
    } while (pageToken);

    logger.info("ทำความสะอาดข้อมูลประจำวันเสร็จ", { expired, faces, accessEnded: done.size, plans, kioskItems, pairings, attempts, tempUsers, unsent: unsent.length });
  },
);
