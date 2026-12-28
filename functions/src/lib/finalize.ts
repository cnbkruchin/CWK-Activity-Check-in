import { logger } from "firebase-functions/v2";
import { db, FieldValue } from "./firebase";
import type { ActivityDoc } from "./activity";
import type { AttendanceDoc } from "./attendance";
import { recomputeResults } from "./results";
import { activityPerClass, classCounts, rebuildSemesterSummary } from "./summaries";
import { round2 } from "./time";

const EMA_ALPHA = 0.3;

/**
 * ปิดกิจกรรม:
 *  - ติดธง no_checkout ให้ผู้ที่เช็กอินแต่ไม่เช็กเอาต์ (ไม่นับชั่วโมง)
 *  - สรุปสถิติจริง (สัดส่วนผู้ใช้ iPad, ความเร็วต่อเครื่อง) เพื่อใช้ปรับสูตรครั้งถัดไป
 *  - ประมวลผลผ่าน/ไม่ผ่านของกลุ่มเป้าหมาย และอัปเดตสรุป Dashboard
 */
export async function finalizeActivity(id: string): Promise<void> {
  const ref = db.doc(`activities/${id}`);
  const a = (await ref.get()).data() as ActivityDoc;
  const att = await db.collection(`activities/${id}/attendance`).get();

  let batch = db.batch();
  let ops = 0;
  let checkedIn = 0, checkedOut = 0, completed = 0, onTime = 0, late = 0, kioskUsers = 0;
  const byKiosk = new Map<string, number[]>();
  for (const d of att.docs) {
    const v = d.data() as AttendanceDoc;
    if (!v.checkInAt) continue;
    checkedIn++;
    if (v.onTime) onTime++;
    else late++;
    if (v.mode === "D" || v.modeOut === "D") kioskUsers++;
    if (v.mode === "D" && v.kioskId) {
      const list = byKiosk.get(v.kioskId) ?? [];
      list.push(v.checkInAt.toMillis());
      byKiosk.set(v.kioskId, list);
    }
    if (v.checkOutAt) {
      checkedOut++;
      if ((v.hoursEarned ?? 0) > 0) completed++;
    } else if (!(v.flags ?? []).includes("no_checkout")) {
      batch.update(d.ref, { flags: FieldValue.arrayUnion("no_checkout"), hoursEarned: 0, updatedAt: FieldValue.serverTimestamp() });
      if (++ops % 400 === 0) {
        await batch.commit();
        batch = db.batch();
      }
    }
  }
  await batch.commit();

  // ความเร็วจริงต่อเครื่อง (คน/นาที) วัดจากช่วงที่มีคนใช้งานต่อเนื่อง
  const rates: Record<string, number> = {};
  const prevRates = (a.actual?.kioskRates ?? {}) as Record<string, number>;
  for (const [kioskId, times] of byKiosk) {
    if (times.length < 10) continue;
    times.sort((x, y) => x - y);
    const minutes = Math.max(1, (times[times.length - 1] - times[0]) / 60_000);
    const rate = round2(times.length / minutes);
    rates[kioskId] = rate;
    if (prevRates[kioskId] === rate) continue; // ปิดซ้ำ/แก้ย้อนหลัง ข้อมูลชุดเดิม ไม่นับความเร็วซ้ำ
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
  }

  const perClass = await activityPerClass(id, a, await classCounts());
  await ref.update({
    actual: {
      checkedIn,
      checkedOut,
      completed,
      onTime,
      late,
      kioskUsers,
      kioskSharePercent: checkedIn > 0 ? round2((kioskUsers / checkedIn) * 100) : null,
      kioskRates: rates,
      perClass,
    },
  });

  await recomputeResults(a.semesterId, { classIds: a.targets, studentIds: a.targetStudents });
  await rebuildSemesterSummary(a.semesterId);
}
