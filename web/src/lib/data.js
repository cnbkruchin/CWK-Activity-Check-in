import { collection, doc, documentId, getDoc, getDocs, orderBy, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { classLabel, classSort } from "./labels";
import { semesterById } from "./semester";
import { remember } from "./remember";
import { dateKey } from "./time";

/** Firestore ค้นแบบ "in" ได้ครั้งละ 30 ค่า */
const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** กิจกรรมที่ครูคนนี้รับผิดชอบ (คนแรก = ข้อมูลเดิม + ผู้รับผิดชอบร่วม) ใหม่สุดก่อน */
export async function activitiesOwnedBy(tid) {
  const col = collection(db, "activities");
  const snaps = await Promise.all([query(col, where("owner", "==", tid), orderBy("start", "desc")), query(col, where("owners", "array-contains", tid), orderBy("start", "desc"))].map((q) => getDocs(q).catch(() => null)));
  const byId = new Map();
  for (const snap of snaps) snap?.docs.forEach((d) => byId.set(d.id, { id: d.id, ...d.data() }));
  return [...byId.values()].sort((x, y) => (y.start?.toMillis?.() ?? 0) - (x.start?.toMillis?.() ?? 0));
}

/** ห้องเรียนทั้งหมด เรียง ม.1/1 → ม.6/x (ใช้ซ้ำได้ 1 นาที · บันทึกข้อมูลแล้วอ่านใหม่ทันที) */
export const loadClasses = remember(async () => {
  const snap = await getDocs(collection(db, "classes"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => classSort(a.id, b.id));
});

/** ห้องเรียนในภาคเรียนนั้น · ขึ้นปีการศึกษาใหม่แล้วใช้ทะเบียนห้องของปีนั้น (ห้องชื่อเดียวกันเป็นของนักเรียนรุ่นใหม่) */
export async function classesOf(semester) {
  if (!semester?.frozen) return loadClasses();
  const snap = await getDoc(doc(db, `schoolYears/${semester.year}`));
  return Object.entries(snap.get("classes") ?? {})
    .map(([id, c]) => ({ id, label: classLabel(id), gradeLevel: c.grade, studentCount: c.count, advisors: c.advisors ?? [], homeroomTeachers: (c.advisors ?? []).map((a) => a.id) }))
    .sort((a, b) => classSort(a.id, b.id));
}

export const loadTeachers = remember(async () => {
  const snap = await getDocs(collection(db, "teachers"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name), "th"));
});

/** นักเรียน (สถานะใช้งาน) ของหลายห้อง */
export async function studentsOfClasses(classIds, { includeInactive = false } = {}) {
  const col = collection(db, "students");
  const only = includeInactive ? [] : [where("status", "==", "active")];
  const snaps = await Promise.all(chunk(classIds, 30).map((c) => getDocs(query(col, where("classId", "in", c), ...only))));
  return snaps.flatMap((s) => s.docs.map((d) => ({ id: d.id, ...d.data() }))).sort((a, b) => classSort(a.classId, b.classId) || a.number - b.number);
}

/** ผู้ที่จบหรือย้ายออกในปีการศึกษานั้น เรียงตามห้องสุดท้าย */
export async function studentsWhoLeft(year) {
  const snap = await getDocs(query(collection(db, "students"), where("leftYear", "==", year)));
  return snap.docs.map((d) => inYear({ id: d.id, ...d.data() }, year)).sort((a, b) => classSort(a.classId, b.classId) || a.number - b.number);
}

export async function studentsByIds(ids) {
  const snaps = await Promise.all(chunk(ids, 30).map((c) => getDocs(query(collection(db, "students"), where(documentId(), "in", c)))));
  return snaps.flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })));
}

/** นักเรียนของหลายห้องในปีการศึกษาที่ผ่านไปแล้ว (ห้องและเลขที่ของปีนั้น) */
async function studentsOfYear(classIds, year) {
  const field = `classHistory.y${year}`;
  const snaps = await Promise.all(chunk(classIds, 30).map((c) => getDocs(query(collection(db, "students"), where(`${field}.classId`, "in", c)))));
  return snaps.flatMap((s) => s.docs.map((d) => inYear({ id: d.id, ...d.data() }, year))).filter((s) => !s.outThen);
}
const inYear = (s, year) => {
  const h = s.classHistory?.[`y${year}`];
  return h ? { ...s, classId: h.classId, gradeLevel: h.gradeLevel, room: h.room, number: h.number, outThen: !!h.out } : s;
};

/** รายชื่อกลุ่มเป้าหมายของกิจกรรม */
export async function targetStudents(activity) {
  const sem = await semesterById(activity.semesterId);
  const past = sem?.frozen ? sem.year : null;
  const list = past ? await studentsOfYear(activity.targets ?? [], past) : await studentsOfClasses(activity.targets ?? []);
  const extra = (activity.targetStudents ?? []).filter((id) => !list.some((s) => s.studentId === id));
  if (extra.length) list.push(...(await studentsByIds(extra)).filter((s) => past || s.status === "active").map((s) => (past ? inYear(s, past) : s)));
  return list.sort((a, b) => classSort(a.classId, b.classId) || a.number - b.number);
}

export function groupBy(list, key) {
  const m = {};
  for (const x of list) (m[x[key]] ??= []).push(x);
  return m;
}

/** สรุปภาคเรียนที่ระบบเตรียมไว้ (ปรับทุกคืน และเมื่อปิดกิจกรรม) อ่านเอกสารเดียวแทนการอ่านผลรายคน */
export async function semesterSummary(semesterId) {
  const snap = await getDoc(doc(db, `summaries/sem_${semesterId}`)).catch(() => null);
  return snap?.exists() ? snap.data() : null;
}

/** กิจกรรมที่เผยแพร่ของวันนี้ เรียงตามเวลา */
export async function activitiesToday() {
  const start = new Date(`${dateKey()}T00:00:00+07:00`);
  const end = new Date(start.getTime() + 86_400_000);
  const snap = await getDocs(query(collection(db, "activities"), where("status", "==", "published"), where("start", ">=", start), where("start", "<", end)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.start.toMillis() - b.start.toMillis());
}
