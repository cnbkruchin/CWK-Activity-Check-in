import { reactive } from "vue";
import { collection, getCountFromServer, query, where } from "firebase/firestore";
import { db } from "../firebase";

/** จำนวนเอกสารตามเงื่อนไข (นับที่เซิร์ฟเวอร์ ไม่ดาวน์โหลดเอกสาร) · null = นับไม่สำเร็จ */
export async function countOf(name, ...conds) {
  try {
    return (await getCountFromServer(query(collection(db, name), ...conds))).data().count;
  } catch {
    return null;
  }
}

/** งานรอพิจารณาทั้งโรงเรียน (ตัวเลขบนเมนูและหน้าภาพรวมของผู้ดูแลระบบ) */
export const work = reactive({ appeals: null, leaves: null, at: 0 });
let running = null;

export function refreshWork({ maxAge = 60_000 } = {}) {
  if (running) return running;
  if (Date.now() - work.at < maxAge) return Promise.resolve();
  const pending = where("status", "==", "pending");
  running = Promise.all([countOf("appeals", pending), countOf("leaves", pending)])
    .then(([appeals, leaves]) => Object.assign(work, { appeals, leaves, at: Date.now() }))
    .finally(() => (running = null));
  return running;
}
