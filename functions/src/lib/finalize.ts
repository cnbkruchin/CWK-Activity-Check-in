import type { DocumentReference, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { db, FieldValue } from "./firebase";
import type { ActivityDoc } from "./activity";
import type { AttendanceDoc } from "./attendance";
import { announceOutcomes, type AnnounceMode } from "./outcomes";
import { chunks, pool } from "./pool";
import { frozenYear } from "./results";
import { removeLive } from "./roomLive";
import { getSettings } from "./settings";
import { activityPerClass, classCounts, recomputeSemester } from "./summaries";
import { round2 } from "./time";

const EMA_ALPHA = 0.3;

/** สถิติจริงของกิจกรรมจากผลการเช็กอินที่มีอยู่ */
async function attendanceStats(id: string, a: ActivityDoc, att: QueryDocumentSnapshot[]) {
  const came = att.map((d) => d.data() as AttendanceDoc).filter((v) => v.checkInAt);
  const count = (f: (v: AttendanceDoc) => boolean) => came.filter(f).length;
  const kioskUsers = count((v) => v.mode === "D" || v.modeOut === "D");
  return {
    checkedIn: came.length,
    checkedOut: count((v) => !!v.checkOutAt),
    completed: count((v) => !!v.checkOutAt && (v.hoursEarned ?? 0) > 0),
    onTime: count((v) => v.onTime),
    late: count((v) => !v.onTime),
    kioskUsers,
    kioskSharePercent: came.length > 0 ? round2((kioskUsers / came.length) * 100) : null,
    perClass: await activityPerClass(id, a, await classCounts(await frozenYear(a.semesterId)), att),
  };
}

/** แก้การเข้าร่วมรายคนหลังปิดกิจกรรม: ปรับสถิติที่เก็บไว้ให้ตรง (สรุปทั้งภาคเรียนปรับในรอบกลางคืน) */
export async function refreshActual(id: string, a: ActivityDoc): Promise<void> {
  const att = await db.collection(`activities/${id}/attendance`).get();
  const stats = await attendanceStats(id, a, att.docs);
  await db.doc(`activities/${id}`).update({ actual: { ...a.actual, ...stats } });
}

/**
 * ปิดกิจกรรม:
 *  - ติดธง no_checkout ให้ผู้ที่เช็กอินแต่ไม่เช็กเอาต์ (ไม่นับชั่วโมง)
 *  - สรุปสถิติจริง (สัดส่วนผู้ใช้ iPad, ความเร็วต่อเครื่อง) เพื่อใช้ปรับสูตรครั้งถัดไป
 *  - ประมวลผลผ่าน/ไม่ผ่านของกลุ่มเป้าหมาย และอัปเดตสรุป Dashboard
 *  - แจ้งนักเรียนรายคนว่าผ่านกิจกรรมนี้หรือไม่ และต้องซ่อมหรือไม่ (ตาม mode)
 */
export async function finalizeActivity(id: string, mode: AnnounceMode): Promise<void> {
  const ref = db.doc(`activities/${id}`);
  const [snap, att] = await Promise.all([ref.get(), db.collection(`activities/${id}/attendance`).get()]);
  const a = snap.data() as ActivityDoc;

  const left: DocumentReference[] = [];
  const byKiosk = new Map<string, number[]>();
  for (const d of att.docs) {
    const v = d.data() as AttendanceDoc;
    if (!v.checkInAt) continue;
    if (v.mode === "D" && v.kioskId) {
      const list = byKiosk.get(v.kioskId) ?? [];
      list.push(v.checkInAt.toMillis());
      byKiosk.set(v.kioskId, list);
    }
    if (!v.checkOutAt && !(v.flags ?? []).includes("no_checkout")) left.push(d.ref);
  }
  await pool(chunks(left, 400), 4, async (part) => {
    const batch = db.batch();
    for (const r of part) batch.update(r, { flags: FieldValue.arrayUnion("no_checkout"), hoursEarned: 0, updatedAt: FieldValue.serverTimestamp() });
    await batch.commit();
  });

  // ความเร็วจริงต่อเครื่อง (คน/นาที) วัดจากช่วงที่มีคนใช้งานต่อเนื่อง
  const rates: Record<string, number> = {};
  const prevRates = (a.actual?.kioskRates ?? {}) as Record<string, number>;
  await pool([...byKiosk], 10, async ([kioskId, times]) => {
    if (times.length < 10) return;
    times.sort((x, y) => x - y);
    const minutes = Math.max(1, (times[times.length - 1] - times[0]) / 60_000);
    const rate = round2(times.length / minutes);
    rates[kioskId] = rate;
    if (prevRates[kioskId] === rate) return; // ปิดซ้ำ/แก้ย้อนหลัง ข้อมูลชุดเดิม ไม่นับความเร็วซ้ำ
    const kRef = db.doc(`kiosks/${kioskId}`);
    try {
      await db.runTransaction(async (tx) => {
        const k = await tx.get(kRef);
        if (!k.exists) return;
        const prev = k.get(`measuredRate.${a.kioskMethod}`) as number | undefined;
        const next = prev ? round2(prev * (1 - EMA_ALPHA) + rate * EMA_ALPHA) : rate;
        tx.update(kRef, { [`measuredRate.${a.kioskMethod}`]: next, [`measuredSamples.${a.kioskMethod}`]: FieldValue.increment(1) });
      });
    } catch (e) {
      logger.warn("อัปเดตความเร็ว iPad ไม่สำเร็จ", { kioskId, error: String(e) });
    }
  });

  const stats = await attendanceStats(id, a, att.docs);
  await ref.update({ actual: { ...stats, kioskRates: rates } });

  const { rows } = await recomputeSemester(a.semesterId, { classIds: a.targets, studentIds: a.targetStudents, activityId: id });
  await removeLive(a.semesterId, id); // คะแนนของกิจกรรมนี้อยู่ในคะแนนห้องแล้ว
  if (rows) await announceOutcomes(id, a, rows, mode, (await getSettings()).presence.minPercent);
}
