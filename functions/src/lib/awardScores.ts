import type { QueryDocumentSnapshot, QuerySnapshot } from "firebase-admin/firestore";
import { db, FieldValue } from "./firebase";
import type { ActivityDoc } from "./activity";
import type { StudentDoc, TeacherDoc } from "./ctx";
import { awardRulesOf, computeAwardScores, type ActivityInput, type AwardKind, type AwardRules, type RegisterInput, type ResultInput } from "./awards";
import { classLabel } from "./validate";

export const GRADES = [1, 2, 3, 4, 5, 6] as const;

export async function loadAwardRules(): Promise<AwardRules> {
  return awardRulesOf((await db.doc("settings/awards").get()).data() as Partial<AwardRules> | undefined);
}

/** เอกสารที่เก็บคะแนนของแต่ละประเภท (นักเรียนแยกตามระดับชั้น เพื่อไม่ให้เอกสารใหญ่เกิน) */
export const scoreDocId = (semesterId: string, kind: AwardKind, grade?: number) => `${semesterId}_${kind === "room" ? "rooms" : kind === "student" ? `m${grade}` : "teachers"}`;

/** นักเรียนที่ยังใช้งานอยู่ และจำนวนผู้ที่อนุมัติใบหน้าแล้ว/ไม่ยินยอม แยกตามห้อง */
async function currentStudents(): Promise<{ ids: Set<string>; register: Record<string, RegisterInput> }> {
  const snap = await db.collection("students").where("status", "==", "active").select("classId", "faceStatus", "consent.declined", "consent.withdrawnAt", "consent.version").get();
  const ids = new Set<string>();
  const register: Record<string, RegisterInput> = {};
  snap.forEach((d) => {
    const s = d.data() as Pick<StudentDoc, "classId" | "faceStatus" | "consent">;
    ids.add(d.id);
    const r = (register[s.classId] ??= { students: 0, approved: 0, declined: 0 });
    r.students++;
    if (s.faceStatus === "approved") r.approved++;
    else if ((s.faceStatus ?? "none") === "none" && (s.consent?.declined || (s.consent?.withdrawnAt && s.consent.version))) r.declined++;
  });
  return { ids, register };
}

/**
 * คำนวณคะแนนห้อง นักเรียน และครูของภาคเรียน แล้วบันทึกที่ awardScores/{semesterId}_…
 * เรียกพร้อมการสรุปภาคเรียน (ปิดกิจกรรม ทุกคืน และเมื่อกดคำนวณใหม่) จึงใช้ข้อมูลชุดเดียวกับแดชบอร์ด
 */
export async function rebuildAwardScores(
  semesterId: string,
  finalized: boolean,
  results: QuerySnapshot,
  held: { doc: QueryDocumentSnapshot; totals: { e: number; a: number; c: number } }[],
): Promise<void> {
  const [rules, teacherSnap, students] = await Promise.all([loadAwardRules(), db.collection("teachers").where("active", "==", true).get(), currentStudents()]);
  const activities = held.map(({ doc, totals }): ActivityInput => {
    const a = doc.data() as ActivityDoc;
    return { id: doc.id, targets: a.targets ?? [], isRemedial: !!a.isRemedial, closed: a.status === "closed", owners: [...new Set([a.owner, ...(a.owners ?? [])])].filter(Boolean), photos: a.photos?.length ?? 0, totals };
  });
  const teachers = teacherSnap.docs.map((d) => {
    const t = d.data() as TeacherDoc;
    return { id: d.id, name: t.name, position: t.position ?? "", department: t.department ?? "", homeroomClasses: t.homeroomClasses ?? [] };
  });
  // ระหว่างภาค: ไม่นำผลของนักเรียนที่ย้ายออกมาจัดอันดับ · ปิดภาคแล้วใช้รายชื่อ ณ วันปิด (รวมคนที่จบการศึกษาไปแล้ว)
  const rows = results.docs.filter((d) => finalized || students.ids.has(d.get("studentId") as string));
  const scores = computeAwardScores({ results: rows.map((d) => ({ activities: [], points: 0, ...d.data() }) as unknown as ResultInput), activities, teachers, register: students.register, rules });

  const base = { semesterId, finalized, rules, activities: activities.filter((a) => !a.isRemedial).length, updatedAt: FieldValue.serverTimestamp() };
  const batch = db.batch();
  batch.set(db.doc(`awardScores/${scoreDocId(semesterId, "room")}`), { ...base, rows: scores.room.map((r) => ({ ...r, name: classLabel(r.id) })) });
  batch.set(db.doc(`awardScores/${scoreDocId(semesterId, "advisor")}`), { ...base, advisor: scores.advisor, organizer: scores.organizer });
  for (const g of GRADES) batch.set(db.doc(`awardScores/${scoreDocId(semesterId, "student", g)}`), { ...base, grade: g, rows: scores.student.filter((r) => r.grade === g) });
  await batch.commit();
}
