import { reactive } from "vue";
import { collection, getCountFromServer, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { moduleOn } from "./modules";
import { serverSince } from "./version";

/** จำนวนเอกสารตามเงื่อนไข (นับที่เซิร์ฟเวอร์ ไม่ดาวน์โหลดเอกสาร) · null = นับไม่สำเร็จ */
export async function countOf(name, ...conds) {
  try {
    return (await getCountFromServer(query(collection(db, name), ...conds))).data().count;
  } catch {
    return null;
  }
}

/** งานรอพิจารณาทั้งโรงเรียน (ตัวเลขบนเมนูและหน้าภาพรวมของผู้ดูแลระบบ) */
export const work = reactive({ requests: null, appeals: null, leaves: null, at: 0 });
const since116 = serverSince("1.16.0"); // ก่อนหน้านี้ยังไม่มีคำขอจัดกิจกรรม
let running = null;

export function refreshWork({ maxAge = 60_000 } = {}) {
  if (running) return running;
  if (Date.now() - work.at < maxAge) return Promise.resolve();
  const pending = where("status", "==", "pending");
  const leaves = moduleOn("leaves");
  running = Promise.all([since116.value && moduleOn("requests") ? countOf("activityRequests", pending) : null, leaves ? countOf("appeals", pending) : null, leaves ? countOf("leaves", pending) : null])
    .then(([requests, appeals, leaves]) => Object.assign(work, { requests, appeals, leaves, at: Date.now() }))
    .finally(() => (running = null));
  return running;
}
