import type { DocumentSnapshot, Timestamp } from "firebase-admin/firestore";
import { bucket, db } from "./firebase";
import type { ActivityDoc } from "./activity";
import { writer } from "./activityRecords";
import { revokeRow } from "./attendance";
import { onTimeStreakOf } from "./evaluation";
import { dateKey } from "./time";

const byActivity = (col: string, id: string) => db.collection(col).where("activityId", "==", id);
const countIn = async (id: string) => (await db.collection(`activities/${id}/attendance`).count().get()).data().count;

/** รายการคะแนนที่ยังมีผลอยู่ (ไม่นับที่หักคืนไปแล้ว) */
async function activeLedger(id: string): Promise<DocumentSnapshot[]> {
  return (await byActivity("pointsLedger", id).get()).docs.filter((l) => l.get("revoked") !== true && l.get("source") !== "reversal");
}

/** จำนวนข้อมูลที่ผูกอยู่กับกิจกรรม (แสดงให้ตรวจก่อนลบ และเก็บในประวัติการใช้งาน) */
export async function activityFootprint(id: string, a: ActivityDoc) {
  const [checkedIn, ledger, leaves, appeals] = await Promise.all([countIn(id), activeLedger(id), byActivity("leaves", id).count().get(), byActivity("appeals", id).count().get()]);
  const students = (rows: DocumentSnapshot[]) => new Set(rows.map((l) => l.get("studentId"))).size;
  return {
    checkedIn,
    /** นักเรียนที่มีคะแนนจากกิจกรรมนี้ และในนั้นส่งออกไประบบพฤติกรรมแล้วกี่คน */
    scored: students(ledger),
    exported: students(ledger.filter((l) => l.get("exportedBatchId"))),
    leaves: leaves.data().count,
    appeals: appeals.data().count,
    photos: (a.photos ?? []).length,
  };
}

/** กิจกรรมอื่นที่ชื่อและวันเดียวกัน (กรณีลงซ้ำ) ให้เทียบก่อนลบว่าลบถูกรายการ */
export async function findTwins(id: string, a: ActivityDoc) {
  const same = await db.collection("activities").where("semesterId", "==", a.semesterId).where("name", "==", a.name).get();
  const startOf = (d: DocumentSnapshot) => (d.get("start") as Timestamp).toMillis();
  const day = dateKey(a.start.toMillis());
  const twins = same.docs.filter((d) => d.id !== id && dateKey(startOf(d)) === day);
  return Promise.all(twins.map(async (d) => ({ start: startOf(d), status: d.get("status") as ActivityDoc["status"], checkedIn: await countIn(d.id) })));
}

/**
 * ลบผลการเช็กอินและความพยายามที่ถูกปฏิเสธทั้งกิจกรรม แล้วหักคะแนนคืน → รหัสนักเรียนที่ได้รับผลกระทบ
 * ลบการเข้าร่วมก่อนคะแนน: คนที่กำลังเช็กเอาต์พร้อมกันจะไม่เหลือคะแนนค้าง · ถ้าหยุดกลางทาง ทำซ้ำได้
 */
export async function removeAttendance(id: string, actor: string, reason: string): Promise<string[]> {
  const w = writer();
  const students = new Set<string>();
  for (const col of ["attendance", "rejections"]) {
    for (const d of (await db.collection(`activities/${id}/${col}`).select().get()).docs) {
      if (col === "attendance") students.add(d.id);
      await w.add((b) => b.delete(d.ref));
    }
  }
  await w.done();

  const points = writer();
  for (const l of await activeLedger(id)) {
    students.add(l.get("studentId") as string);
    await points.add((b) => revokeRow(b, l, actor, reason));
  }
  await points.done();
  return [...students];
}

/** นับจำนวนครั้งที่ตรงเวลาต่อเนื่องใหม่จากกิจกรรมที่เหลือ (ใช้คิดโบนัสต่อเนื่องครั้งถัดไป) เขียนเฉพาะคนที่ค่าเปลี่ยน */
export async function rebuildStreaks(studentIds: string[]): Promise<void> {
  const w = writer();
  for (let i = 0; i < studentIds.length; i += 100) {
    const ids = studentIds.slice(i, i + 100);
    const [students, history] = await Promise.all([
      db.getAll(...ids.map((sid) => db.doc(`students/${sid}`))),
      Promise.all(ids.map((sid) => db.collectionGroup("attendance").where("studentId", "==", sid).get())),
    ]);
    for (const [k, s] of students.entries()) {
      if (!s.exists) continue;
      const streak = onTimeStreakOf(
        history[k].docs
          .filter((d) => d.get("checkOutAt") && d.get("modeOut") !== "R") // คำร้องที่อนุมัติไม่นับเป็นการตรงเวลา
          .map((d) => ({ outAt: (d.get("checkOutAt") as Timestamp).toMillis(), onTime: d.get("onTime") === true, fraud: ((d.get("flags") as string[]) ?? []).includes("fraud_confirmed") })),
      );
      if (streak !== (s.get("onTimeStreak") ?? 0)) await w.add((b) => b.update(s.ref, { onTimeStreak: streak }));
    }
  }
  await w.done();
}

/** ลบใบลาและคำร้องของกิจกรรม พร้อมไฟล์แนบ */
export async function removeRequests(id: string): Promise<void> {
  const w = writer();
  for (const [col, field] of [["leaves", "attachmentPath"], ["appeals", "evidencePath"]]) {
    for (const d of (await byActivity(col, id).get()).docs) {
      const path = d.get(field) as string | null | undefined;
      // เฉพาะไฟล์ของนักเรียนเจ้าของรายการ
      if (path?.startsWith(`${col}/${d.get("studentId")}/`) && !path.includes("..")) await bucket().file(path).delete({ ignoreNotFound: true });
      await w.add((b) => b.delete(d.ref));
    }
  }
  await w.done();
}

/** ลบผลการประเมินจากนักเรียน และการเช็กอินของครูที่ปรึกษา (all = ลบรายงานผลการจัดกิจกรรมด้วย) */
export async function removeFollowUps(id: string, all: boolean): Promise<void> {
  const w = writer();
  for (const d of (await byActivity("activityRatings", id).select().get()).docs) await w.add((b) => b.delete(d.ref));
  for (const col of ["ratingSums", "advisorPresence", ...(all ? ["activityReports"] : [])]) await w.add((b) => b.delete(db.doc(`${col}/${id}`)));
  await w.done();
}

/** ลบรูปทั้งหมดของกิจกรรม */
export async function removePhotos(id: string): Promise<void> {
  try {
    await bucket().deleteFiles({ prefix: `activities/${id}/` });
  } catch (e) {
    if ((e as { code?: number }).code !== 404) throw e; // 404 = โครงการนี้ยังไม่ได้เปิดที่เก็บไฟล์
  }
}
