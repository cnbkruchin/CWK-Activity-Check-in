import { collection, doc, getDoc, getDocs, getDocsFromCache, limit, orderBy, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { remember } from "./remember";

let cache = null;

const activeQuery = () => query(collection(db, "semesters"), where("status", "==", "active"), orderBy("startDate", "desc"), limit(1));
const firstOf = (snap) => (snap.empty ? null : { id: snap.docs[0].id, ...snap.docs[0].data() });

/** ภาคเรียนที่ใช้งานอยู่ */
export async function activeSemester() {
  cache ??= firstOf(await getDocs(activeQuery()));
  return cache;
}
/** ภาคเรียนที่ใช้งานอยู่ตามที่เครื่องนี้จำไว้ (แสดงไปก่อนระหว่างรอเซิร์ฟเวอร์) */
export const savedSemester = async () => cache ?? firstOf(await getDocsFromCache(activeQuery()));

/** ภาคเรียนทั้งหมด (ใหม่สุดก่อน) · เปลี่ยนไม่บ่อย จึงใช้ซ้ำได้ 1 นาที */
export const allSemesters = remember(async () => {
  const snap = await getDocs(collection(db, "semesters"));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
});

const byId = new Map();
/** ภาคเรียน 1 ภาค (อ่านครั้งเดียว) · อ่านไม่ได้ = null */
export function semesterById(id) {
  if (!byId.has(id)) byId.set(id, getDoc(doc(db, `semesters/${id}`)).then((s) => (s.exists() ? { id, ...s.data() } : null), () => (byId.delete(id), null)));
  return byId.get(id);
}

export function clearSemesterCache() {
  byId.clear();
  allSemesters.clear();
  cache = null;
}
