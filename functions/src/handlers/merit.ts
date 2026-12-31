import { onCall } from "firebase-functions/v2/https";
import type { Timestamp } from "firebase-admin/firestore";
import { callOpts } from "../config";
import { db, FieldValue } from "../lib/firebase";
import { requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { ctxOf, requireStudent, requireTeacher } from "../lib/ctx";
import { num, obj, oneOf, RE, str, strArr } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { isActivityOwner, loadActivity, requireActivityManager, type ActivityDoc } from "../lib/activity";
import { ledgerId, revokeRow, type AttendanceDoc } from "../lib/attendance";
import { MAX_STARS, MIN_RATERS } from "../lib/awards";
import { MERIT_POINTS, MERIT_TYPES, meritLimit, RATE_DAYS, type MeritType } from "../lib/merits";
import type { EvalActivityRow } from "../lib/evaluation";
import { loadSemester, recomputeResults } from "../lib/results";
import { sendToUids } from "../lib/notify";
import { studentUid } from "../lib/claims";

const activityArg = (d: Record<string, unknown>) => str(d.activityId, "กิจกรรม", { pattern: RE.docId });
async function requireOpenSemester(a: ActivityDoc): Promise<void> {
  if ((await loadSemester(a.semesterId)).status !== "active") fail("failed-precondition", "ปิดภาคเรียนนี้แล้ว แก้ไขบันทึกความดีไม่ได้");
}

/** บันทึกความดีให้นักเรียนที่มาร่วมกิจกรรม (ครูผู้รับผิดชอบกิจกรรม/ฝ่ายกิจการฯ) คนละ 1 ครั้งต่อกิจกรรม */
export const giveMerit = onCall(callOpts(), async (req) => {
  await requireModule("merit");
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = activityArg(d);
  const studentIds = strArr(d.studentIds, "นักเรียน", { min: 1, max: 100, pattern: RE.studentId });
  const type = oneOf(d.type, Object.keys(MERIT_TYPES) as MeritType[], "เรื่องที่ทำความดี");
  const note = str(d.note, "รายละเอียด", { optional: true, max: 200 });
  const a = await loadActivity(id);
  const t = await requireActivityManager(ctx, a);
  if (a.status !== "published" && a.status !== "closed") fail("failed-precondition", "บันทึกได้เฉพาะกิจกรรมที่จัดแล้วหรือกำลังจัด");
  await requireOpenSemester(a);

  const attendance = db.collection(`activities/${id}/attendance`);
  const came = (await attendance.count().get()).data().count;
  const limit = meritLimit(came);
  const given = await db.runTransaction(async (tx) => {
    const used = await tx.get(db.collection("pointsLedger").where("activityId", "==", id).where("source", "==", "merit"));
    const left = limit - used.docs.filter((x) => x.get("revoked") !== true).length;
    const snaps = await tx.getAll(...studentIds.map((x) => attendance.doc(x)));
    for (const s of snaps) {
      const v = s.data() as (AttendanceDoc & { merit?: unknown }) | undefined;
      const name = v?.studentName ?? s.id;
      if (!v?.checkInAt) fail("failed-precondition", `${name} ยังไม่ได้เช็กอินกิจกรรมนี้`);
      if ((v.flags ?? []).includes("fraud_confirmed")) fail("failed-precondition", `${name} มีบันทึกทุจริตในกิจกรรมนี้`);
      if (v.merit) fail("already-exists", `${name} ได้รับบันทึกความดีของกิจกรรมนี้แล้ว`);
    }
    if (snaps.length > left) fail("resource-exhausted", `กิจกรรมนี้บันทึกได้ไม่เกิน ${limit} คน (ร้อยละ 20 ของผู้มาร่วม) เหลืออีก ${Math.max(0, left)} คน`);
    for (const s of snaps) {
      const v = s.data() as AttendanceDoc;
      tx.set(db.doc(`pointsLedger/${ledgerId(id, s.id, "merit")}`), {
        studentId: s.id,
        classId: v.classId,
        semesterId: a.semesterId,
        activityId: id,
        activityName: a.name,
        points: MERIT_POINTS,
        source: "merit",
        reason: `${MERIT_TYPES[type]}${note ? `: ${note}` : ""}`,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: t.id,
        exportedBatchId: null,
      });
      tx.update(s.ref, { merit: { type, note, byName: t.data.name } });
    }
    return snaps.map((s) => s.id);
  });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "give_merit", target: `activities/${id}`, reason: note, after: { type, studentIds: given, points: MERIT_POINTS } });
  await recomputeResults(a.semesterId, { studentIds: given });
  await sendToUids(given.map(studentUid), { title: `บันทึกความดี +${MERIT_POINTS} คะแนน`, body: `${a.name}: ${MERIT_TYPES[type]}`, link: "/s/history" });
  return { ok: true, given: given.length };
});

/** ยกเลิกบันทึกความดีที่บันทึกผิด */
export const removeMerit = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = activityArg(d);
  const studentId = str(d.studentId, "รหัสนักเรียน", { pattern: RE.studentId });
  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  const a = await loadActivity(id);
  const t = await requireActivityManager(ctx, a);
  await requireOpenSemester(a);
  const att = db.doc(`activities/${id}/attendance/${studentId}`);
  const [entry, rec] = await db.getAll(db.doc(`pointsLedger/${ledgerId(id, studentId, "merit")}`), att);
  if (!entry.exists) fail("not-found", "ไม่พบบันทึกความดีนี้ อาจถูกยกเลิกไปแล้ว");
  const batch = db.batch();
  revokeRow(batch, entry, t.id, reason);
  if (rec.exists) batch.update(att, { merit: null });
  await batch.commit();
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "remove_merit", target: `activities/${id}`, reason, before: { studentId, reason: entry.get("reason"), points: entry.get("points") } });
  await recomputeResults(a.semesterId, { studentIds: [studentId] });
  return { ok: true };
});

/**
 * นักเรียนประเมินกิจกรรมที่ตนเข้าร่วม (1–5 ดาว และความเห็น) คนละ 1 ครั้ง
 * ไม่ระบุชื่อ: คำตอบไม่เก็บรหัสนักเรียนและเวลา รายการเช็กอินจดเพียงว่าประเมินแล้ว
 */
export const rateActivity = onCall(callOpts(), async (req) => {
  await requireModule("followUp");
  const s = await requireStudent(ctxOf(req));
  const d = obj(req.data);
  const id = activityArg(d);
  const stars = num(d.stars, "คะแนน", { min: 1, max: MAX_STARS, int: true });
  const comment = str(d.comment, "ความเห็น", { optional: true, max: 300 });
  const a = await loadActivity(id);
  const ref = db.doc(`activities/${id}/attendance/${s.id}`);
  await db.runTransaction(async (tx) => {
    const resultRef = db.doc(`results/${a.semesterId}_${s.id}`);
    const [att, result] = await tx.getAll(ref, resultRef);
    const v = att.data() as (AttendanceDoc & { ratedAt?: Timestamp }) | undefined;
    if (!v?.checkOutAt || (v.flags ?? []).includes("fraud_confirmed")) fail("failed-precondition", "ประเมินได้เฉพาะกิจกรรมที่เข้าร่วมและเช็กเอาต์แล้ว");
    if (v.ratedAt) fail("already-exists", "ประเมินกิจกรรมนี้ไปแล้ว");
    if (Date.now() > v.checkOutAt.toMillis() + RATE_DAYS * 86_400_000) fail("failed-precondition", `ประเมินได้ภายใน ${RATE_DAYS} วันหลังเช็กเอาต์`);
    tx.update(ref, { ratedAt: FieldValue.serverTimestamp() });
    // ผลของนักเรียนที่คำนวณไว้แล้ว: ปรับเฉพาะรายการนี้ ไม่ต้องคำนวณใหม่ทั้งภาคเรียนทุกครั้งที่มีคนประเมิน
    const rows = result.get("activities") as EvalActivityRow[] | undefined;
    if (rows?.some((r) => r.id === id)) tx.update(resultRef, { activities: rows.map((r) => (r.id === id ? { ...r, outAt: v.checkOutAt!.toMillis(), rated: true } : r)) });
    tx.create(db.collection("activityRatings").doc(), { activityId: id, semesterId: a.semesterId, stars, comment });
    tx.set(db.doc(`ratingSums/${id}`), { n: FieldValue.increment(1), sum: FieldValue.increment(stars), [`s${stars}`]: FieldValue.increment(1) }, { merge: true });
  });
  return { ok: true };
});

/** ผลประเมินของกิจกรรม (ครูผู้รับผิดชอบ ฝ่ายกิจการฯ ผู้บริหาร) · ผู้ประเมินน้อยเกินไปแสดงเฉพาะจำนวน */
export const getActivityRatings = onCall(callOpts(), async (req) => {
  const t = await requireTeacher(ctxOf(req));
  const id = activityArg(obj(req.data));
  const a = await loadActivity(id);
  if (!isActivityOwner(a, t.id) && !t.roles.some((r) => r === "affairs" || r === "executive" || r === "admin")) fail("permission-denied", "ดูได้เฉพาะครูผู้รับผิดชอบกิจกรรม");
  const sum = (await db.doc(`ratingSums/${id}`).get()).data() as Record<string, number> | undefined;
  const n = sum?.n ?? 0;
  if (n < MIN_RATERS) return { n, min: MIN_RATERS, average: null, stars: [], comments: [] };
  const list = await db.collection("activityRatings").where("activityId", "==", id).get();
  const comments = list.docs.map((x) => ({ stars: x.get("stars") as number, text: x.get("comment") as string })).filter((x) => x.text);
  return { n, min: MIN_RATERS, average: Math.round((sum!.sum / n) * 100) / 100, stars: [5, 4, 3, 2, 1].map((k) => ({ stars: k, count: sum![`s${k}`] ?? 0 })), comments };
});
