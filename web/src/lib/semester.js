import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { db } from "../firebase";

let cache = null;

/** ภาคเรียนที่ใช้งานอยู่ */
export async function activeSemester() {
  if (cache) return cache;
  const snap = await getDocs(query(collection(db, "semesters"), where("status", "==", "active"), orderBy("startDate", "desc"), limit(1)));
  cache = snap.empty ? null : { id: snap.docs[0].id, ...snap.docs[0].data() };
  return cache;
}

/** ภาคเรียนทั้งหมด (ใหม่สุดก่อน) */
export async function allSemesters() {
  const snap = await getDocs(collection(db, "semesters"));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
}

const byId = new Map();
/** ภาคเรียน 1 ภาค (อ่านครั้งเดียว) · อ่านไม่ได้ = null */
export function semesterById(id) {
  if (!byId.has(id)) byId.set(id, getDoc(doc(db, `semesters/${id}`)).then((s) => (s.exists() ? { id, ...s.data() } : null), () => (byId.delete(id), null)));
  return byId.get(id);
}

export function clearSemesterCache() {
  byId.clear();
  cache = null;
}
