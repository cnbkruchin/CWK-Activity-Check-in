import type { DocumentReference, DocumentSnapshot, WriteBatch } from "firebase-admin/firestore";
import { db, FieldValue } from "./firebase";
import type { ActivityDoc } from "./activity";
import type { AttendanceDoc } from "./attendance";
import type { AppSettings } from "./settings";
import { hoursAfterEdit, pointsAfterEdit } from "./activityEdit";
import { finalizeActivity } from "./finalize";
import { recomputeResults } from "./results";
import { rebuildDaySummary, rebuildSemesterSummary } from "./summaries";
import { dateKey } from "./time";

type Edited = Pick<ActivityDoc, "name" | "semesterId" | "hours" | "points">;

/** เขียนหลายรายการเป็นชุด ชุดละไม่เกิน 400 */
export function writer() {
  let batch = db.batch();
  let n = 0;
  return {
    async add(fn: (b: WriteBatch) => void) {
      fn(batch);
      if (++n % 400 === 0) {
        await batch.commit();
        batch = db.batch();
      }
    },
    done: () => batch.commit(),
  };
}

const ledgerSnaps = async (activityId: string) => (await db.collection("pointsLedger").where("activityId", "==", activityId).get()).docs;

/**
 * แก้กิจกรรมที่มีคนเข้าร่วมไปแล้ว: ปรับชั่วโมง คะแนน ชื่อ และภาคเรียนในรายการเดิมให้ตรงกับข้อมูลใหม่
 * เรียกก่อนบันทึกตัวกิจกรรม ถ้าหยุดกลางทาง กดบันทึกซ้ำจะทำต่อเฉพาะรายการที่เหลือ
 * คะแนนที่ส่งออกไประบบพฤติกรรมแล้วไม่ถูกแก้ แต่เพิ่มรายการส่วนต่างให้ส่งออกรอบถัดไป
 */
export async function syncActivityRecords(
  id: string,
  prev: Edited,
  next: Edited,
  settings: AppSettings,
  actor: string,
): Promise<{ hours: number; points: number }> {
  const out = { hours: 0, points: 0 };
  const prevPoints = prev.points ?? settings.points.perActivity;
  const nextPoints = next.points ?? settings.points.perActivity;
  const moved = prev.semesterId !== next.semesterId;
  const renamed = prev.name !== next.name;
  if (!moved && !renamed && prev.hours === next.hours && prevPoints === nextPoints) return out;

  const w = writer();
  const ledger = await ledgerSnaps(id);
  const byStudent = new Map<string, DocumentSnapshot[]>();
  for (const l of ledger) {
    if (moved || renamed) await w.add((b) => b.update(l.ref, { activityName: next.name, semesterId: next.semesterId }));
    if (l.get("revoked") === true || !["attendance", "correction"].includes(l.get("source") as string)) continue;
    const sid = l.get("studentId") as string;
    byStudent.set(sid, [...(byStudent.get(sid) ?? []), l]);
  }

  const att = await db.collection(`activities/${id}/attendance`).get();
  for (const d of att.docs) {
    const v = d.data() as AttendanceDoc;
    const rec = { checkedOut: !!v.checkInAt && !!v.checkOutAt, hoursEarned: v.hoursEarned ?? 0, flags: v.flags ?? [] };
    const patch: Record<string, unknown> = {};
    if (moved) patch.semesterId = next.semesterId;
    const hours = hoursAfterEdit(rec, prev.hours, next.hours);
    if (hours !== null) {
      patch.hoursEarned = hours;
      out.hours++;
    }
    const rows = byStudent.get(d.id) ?? [];
    const delta = pointsAfterEdit(rec, rows.reduce((s, l) => s + ((l.get("points") as number) ?? 0), 0), prevPoints, nextPoints);
    if (delta !== 0) {
      patch.pointsEarned = (v.pointsEarned ?? 0) + delta;
      out.points++;
      const open = rows.find((l) => !l.get("exportedBatchId"));
      if (open) {
        const points = ((open.get("points") as number) ?? 0) + delta;
        await w.add((b) => (points === 0 ? b.delete(open.ref) : b.update(open.ref, { points })));
      } else {
        // ยังไม่มีรายการ (คะแนนเดิมเป็น 0) หรือส่งออกไปแล้ว → เพิ่มรายการใหม่เฉพาะส่วนต่าง
        const first = rows.length === 0;
        const ref: DocumentReference = first ? db.doc(`pointsLedger/${id}_${d.id}_attendance`) : db.collection("pointsLedger").doc();
        await w.add((b) =>
          b.set(ref, {
            studentId: d.id,
            classId: v.classId,
            semesterId: next.semesterId,
            activityId: id,
            activityName: next.name,
            points: delta,
            source: first ? "attendance" : "correction",
            reason: `แก้คะแนนกิจกรรมจาก ${prevPoints} เป็น ${nextPoints}`,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: actor,
            exportedBatchId: null,
          }),
        );
      }
    }
    if (Object.keys(patch).length) await w.add((b) => b.update(d.ref, { ...patch, updatedAt: FieldValue.serverTimestamp() }));
  }

  if (moved || renamed) {
    for (const col of ["leaves", "appeals"]) {
      const snap = await db.collection(col).where("activityId", "==", id).get();
      for (const d of snap.docs) await w.add((b) => b.update(d.ref, { activityName: next.name, semesterId: next.semesterId }));
    }
  }
  await w.done();
  return out;
}

/** เปิดกิจกรรมอีกครั้ง: เอาธง "ไม่เช็กเอาต์" ที่ติดตอนปิดออก (ปิดรอบใหม่จะติดให้คนที่ยังไม่เช็กเอาต์อีกครั้ง) */
export async function clearNoCheckout(id: string): Promise<void> {
  const snap = await db.collection(`activities/${id}/attendance`).where("flags", "array-contains", "no_checkout").get();
  const w = writer();
  for (const d of snap.docs) await w.add((b) => b.update(d.ref, { flags: FieldValue.arrayRemove("no_checkout"), updatedAt: FieldValue.serverTimestamp() }));
  await w.done();
}

/** คำนวณผลใหม่หลังแก้หรือเปิดกิจกรรมที่ปิดแล้ว รวมคนที่ไม่อยู่ในกลุ่มเป้าหมายแล้ว ภาคเรียนเดิม และสรุปรายวัน */
export async function refreshAfterEdit(id: string, prev: ActivityDoc): Promise<void> {
  const a = (await db.doc(`activities/${id}`).get()).data() as ActivityDoc;
  if (a.status === "closed") {
    await finalizeActivity(id, "refresh");
  } else {
    await recomputeResults(a.semesterId, { classIds: a.targets, studentIds: a.targetStudents });
    await rebuildSemesterSummary(a.semesterId);
  }
  const moved = prev.semesterId !== a.semesterId;
  const classIds = (prev.targets ?? []).filter((c) => moved || !a.targets.includes(c));
  const studentIds = (prev.targetStudents ?? []).filter((s) => moved || !a.targetStudents.includes(s));
  if (classIds.length || studentIds.length) {
    await recomputeResults(prev.semesterId, { classIds, studentIds });
    await rebuildSemesterSummary(prev.semesterId);
  }
  for (const key of new Set([prev, a].map((x) => dateKey(x.start.toMillis())))) await rebuildDaySummary(key);
}
