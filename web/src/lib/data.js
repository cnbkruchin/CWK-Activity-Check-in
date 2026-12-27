import { collection, doc, documentId, getDoc, getDocs, orderBy, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { classSort } from "./labels";
import { dateKey } from "./time";

/** กิจกรรมที่ครูคนนี้รับผิดชอบ (คนแรก = ข้อมูลเดิม + ผู้รับผิดชอบร่วม) ใหม่สุดก่อน */
export async function activitiesOwnedBy(tid) {
  const col = collection(db, "activities");
  const snaps = await Promise.all([query(col, where("owner", "==", tid), orderBy("start", "desc")), query(col, where("owners", "array-contains", tid), orderBy("start", "desc"))].map((q) => getDocs(q).catch(() => null)));
  const byId = new Map();
  for (const snap of snaps) snap?.docs.forEach((d) => byId.set(d.id, { id: d.id, ...d.data() }));
  return [...byId.values()].sort((x, y) => (y.start?.toMillis?.() ?? 0) - (x.start?.toMillis?.() ?? 0));
}

/** ห้องเรียนทั้งหมด เรียง ม.1/1 → ม.6/x */
export async function loadClasses() {
  const snap = await getDocs(collection(db, "classes"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => classSort(a.id, b.id));
}

export async function loadTeachers() {
  const snap = await getDocs(collection(db, "teachers"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name), "th"));
}

/** นักเรียน (สถานะใช้งาน) ของหลายห้อง */
export async function studentsOfClasses(classIds, { includeInactive = false } = {}) {
  const out = [];
  for (let i = 0; i < classIds.length; i += 30) {
    const snap = await getDocs(query(collection(db, "students"), where("classId", "in", classIds.slice(i, i + 30))));
    snap.forEach((d) => {
      const s = { id: d.id, ...d.data() };
      if (includeInactive || s.status === "active") out.push(s);
    });
  }
  return out.sort((a, b) => classSort(a.classId, b.classId) || a.number - b.number);
}

export async function studentsByIds(ids) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
  const snaps = await Promise.all(chunks.map((c) => getDocs(query(collection(db, "students"), where(documentId(), "in", c)))));
  return snaps.flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })));
}

/** รายชื่อกลุ่มเป้าหมายของกิจกรรม */
export async function targetStudents(activity) {
  const list = await studentsOfClasses(activity.targets ?? []);
  const extra = (activity.targetStudents ?? []).filter((id) => !list.some((s) => s.studentId === id));
  if (extra.length) list.push(...(await studentsByIds(extra)).filter((s) => s.status === "active"));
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
