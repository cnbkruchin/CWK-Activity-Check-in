import { db, FieldValue } from "./firebase";
import type { ActivityDoc } from "./activity";
import type { SemesterDoc } from "./results";
import { classLabel } from "./validate";
import { dateKey, dayRange, round2, weekKey } from "./time";
import { rebuildAwardScores } from "./awardScores";
import { moduleOn } from "./modules";

export interface ClassCell {
  /** จำนวนที่คาดว่าจะเข้าร่วม */
  e: number;
  /** เข้าร่วม (เช็กอิน) */
  a: number;
  /** ตรงเวลา */
  o: number;
  /** ได้ชั่วโมง (เข้าร่วมครบ) */
  c: number;
}

/** จำนวนนักเรียนต่อห้อง (สถานะใช้งาน) · year = ปีการศึกษาที่ผ่านไปแล้ว ใช้จำนวนที่บันทึกไว้เมื่อขึ้นปีใหม่ */
export async function classCounts(year: number | null = null): Promise<Record<string, { count: number; grade: number }>> {
  if (year !== null) return ((await db.doc(`schoolYears/${year}`).get()).get("classes") as Record<string, { count: number; grade: number }> | undefined) ?? {};
  const snap = await db.collection("classes").get();
  const out: Record<string, { count: number; grade: number }> = {};
  snap.forEach((d) => {
    out[d.id] = { count: (d.get("studentCount") as number) ?? 0, grade: (d.get("gradeLevel") as number) ?? 0 };
  });
  return out;
}

/** สรุปการเข้าร่วมรายห้องของกิจกรรม 1 กิจกรรม */
export async function activityPerClass(
  id: string,
  a: Pick<ActivityDoc, "targets" | "targetStudents">,
  counts: Record<string, { count: number }>,
): Promise<Record<string, ClassCell>> {
  const per: Record<string, ClassCell> = {};
  for (const c of a.targets ?? []) per[c] = { e: counts[c]?.count ?? 0, a: 0, o: 0, c: 0 };
  const att = await db.collection(`activities/${id}/attendance`).get();
  att.forEach((d) => {
    const cid = d.get("classId") as string;
    const cell = (per[cid] ??= { e: 0, a: 0, o: 0, c: 0 });
    if (!(a.targets ?? []).includes(cid)) cell.e += 1;
    if (d.get("checkInAt")) cell.a += 1;
    if (d.get("onTime") === true && d.get("checkInAt")) cell.o += 1;
    if (((d.get("hoursEarned") as number) ?? 0) > 0) cell.c += 1;
  });
  return per;
}

/**
 * สร้างสรุปภาคเรียน summaries/sem_{semesterId} ให้ Dashboard อ่าน (ไม่ต้องอ่านการเช็กอินทีละแถว) พร้อมคะแนนห้องและผู้มีผลงานดีเด่น
 */
export async function rebuildSemesterSummary(semesterId: string): Promise<void> {
  const semSnap = await db.doc(`semesters/${semesterId}`).get();
  if (!semSnap.exists) return;
  const sem = semSnap.data() as SemesterDoc;
  const counts = await classCounts(sem.frozen ? sem.year : null);
  const now = Date.now();

  const results = await db.collection("results").where("semesterId", "==", semesterId).get();
  const totals: Record<string, number> = { students: 0, pass: 0, pass_remedial: 0, at_risk: 0, fail: 0, in_progress: 0 };
  const byGrade: Record<string, Record<string, number>> = {};
  const byClass: Record<string, Record<string, number | string>> = {};
  let pointsTotal = 0;
  results.forEach((d) => {
    const st = d.get("status") as string;
    const g = String(d.get("gradeLevel"));
    const c = d.get("classId") as string;
    totals.students++;
    totals[st] = (totals[st] ?? 0) + 1;
    const gr = (byGrade[g] ??= { students: 0, pass: 0, pass_remedial: 0, at_risk: 0, fail: 0, in_progress: 0 });
    gr.students++;
    gr[st] = (gr[st] ?? 0) + 1;
    const cl = (byClass[c] ??= { label: classLabel(c), grade: Number(g), students: 0, pass: 0, pass_remedial: 0, at_risk: 0, fail: 0, in_progress: 0, expected: 0, attended: 0, onTime: 0, points: 0 });
    (cl.students as number)++;
    cl[st] = ((cl[st] as number) ?? 0) + 1;
    const pts = (d.get("points") as number) ?? 0;
    cl.points = (cl.points as number) + pts;
    pointsTotal += pts;
  });

  const acts = await db.collection("activities").where("semesterId", "==", semesterId).get();
  const activities: Record<string, unknown>[] = [];
  const held: Parameters<typeof rebuildAwardScores>[3] = [];
  let expected = 0;
  let attended = 0;
  let onTime = 0;
  for (const doc of acts.docs) {
    const a = doc.data() as ActivityDoc;
    if (a.status !== "published" && a.status !== "closed") continue;
    // นับเฉพาะกิจกรรมที่ปิดแล้วหรือจบเวลาแล้ว (กิจกรรมที่กำลังดำเนินอยู่ทำให้อัตราเข้าร่วมของภาคเรียนลดลงชั่วคราว)
    if (a.status !== "closed" && a.end.toMillis() > now) continue;
    const per =
      a.status === "closed" && a.actual?.perClass
        ? (a.actual.perClass as Record<string, ClassCell>)
        : await activityPerClass(doc.id, a, counts);
    let e = 0, at = 0, o = 0, c = 0;
    for (const [cid, cell] of Object.entries(per)) {
      e += cell.e; at += cell.a; o += cell.o; c += cell.c;
      const cl = (byClass[cid] ??= { label: classLabel(cid), grade: Number(cid.slice(1, 2)), students: 0, pass: 0, pass_remedial: 0, at_risk: 0, fail: 0, in_progress: 0, expected: 0, attended: 0, onTime: 0, points: 0 });
      cl.expected = (cl.expected as number) + cell.e;
      cl.attended = (cl.attended as number) + cell.a;
      cl.onTime = (cl.onTime as number) + cell.o;
    }
    expected += e; attended += at; onTime += o;
    held.push({ doc, totals: { e, a: at, c } });
    activities.push({
      id: doc.id,
      name: a.name,
      type: a.type,
      date: dateKey(a.start.toMillis()),
      week: weekKey(a.start.toMillis()),
      start: a.start.toMillis(),
      hours: a.hours,
      isRemedial: !!a.isRemedial,
      countsHours: a.countsHours !== false,
      status: a.status,
      totals: { e, a: at, o, c },
      perClass: per,
    });
  }
  activities.sort((x, y) => (x.start as number) - (y.start as number));
  for (const cl of Object.values(byClass)) {
    cl.rate = (cl.expected as number) > 0 ? round2(((cl.attended as number) / (cl.expected as number)) * 100) : 0;
  }

  await db.doc(`summaries/sem_${semesterId}`).set({
    semesterId,
    label: semSnap.get("label") ?? semesterId,
    finalized: semSnap.get("status") === "closed",
    totals,
    byGrade,
    byClass,
    activities,
    participationRate: expected > 0 ? round2((attended / expected) * 100) : 0,
    onTimeRate: attended > 0 ? round2((onTime / attended) * 100) : 0,
    pointsTotal,
    updatedAt: FieldValue.serverTimestamp(),
  });
  // คะแนนการประกวดของปีที่ผ่านไปแล้วคงตามวันปิดภาค (ห้องที่ปรึกษาและสถานะนักเรียนเปลี่ยนไปหมดแล้ว)
  if (!sem.frozen && (await moduleOn("contest"))) await rebuildAwardScores(semesterId, sem, results, held);
}

/** สรุปกิจกรรมประจำวัน summaries/day_{YYYY-MM-DD} */
export async function rebuildDaySummary(key: string = dateKey(Date.now())): Promise<Record<string, unknown>> {
  const { start, end } = dayRange(key);
  const counts = await classCounts();
  const snap = await db
    .collection("activities")
    .where("start", ">=", new Date(start))
    .where("start", "<", new Date(end))
    .get();
  const list: Record<string, unknown>[] = [];
  let e = 0, at = 0, o = 0, c = 0;
  for (const d of snap.docs) {
    const a = d.data() as ActivityDoc;
    if (a.status !== "published" && a.status !== "closed") continue;
    const per = await activityPerClass(d.id, a, counts);
    const t = Object.values(per).reduce((acc, x) => ({ e: acc.e + x.e, a: acc.a + x.a, o: acc.o + x.o, c: acc.c + x.c }), { e: 0, a: 0, o: 0, c: 0 });
    e += t.e; at += t.a; o += t.o; c += t.c;
    list.push({
      id: d.id,
      name: a.name,
      type: a.type,
      start: a.start.toMillis(),
      end: a.end.toMillis(),
      location: a.location?.name ?? "",
      ownerName: a.ownerName,
      status: a.status,
      totals: t,
      perClass: per,
    });
  }
  list.sort((x, y) => (x.start as number) - (y.start as number));
  const doc = {
    date: key,
    activities: list,
    totals: { e, a: at, o, c },
    participationRate: e > 0 ? round2((at / e) * 100) : 0,
    onTimeRate: at > 0 ? round2((o / at) * 100) : 0,
    updatedAt: FieldValue.serverTimestamp(),
  };
  await db.doc(`summaries/day_${key}`).set(doc, { merge: true });
  return doc;
}
