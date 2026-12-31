// เตรียมสิ่งที่กำลังจะใช้ไว้ล่วงหน้า ผู้ใช้จึงไม่ต้องรอตอนกดจริง
import { call } from "./api";

const last = new Map();
const EVERY = 5 * 60_000;

/**
 * ปลุกฟังก์ชันบนเซิร์ฟเวอร์ที่กำลังจะเรียก (ฟังก์ชันที่ไม่มีคนใช้สักพักถูกพักไว้ ครั้งแรกต้องรอหลายวินาที)
 * ไม่รอผลและไม่แจ้งข้อผิดพลาด · ระบบหลังบ้านรุ่นเก่าตอบปฏิเสธ แต่ตื่นแล้วเหมือนกัน
 */
export function warm(...names) {
  if (!navigator.onLine) return;
  for (const name of names) {
    if (Date.now() - (last.get(name) ?? -EVERY) < EVERY) continue;
    last.set(name, Date.now());
    call(name, { warm: true }, { timeout: 30_000 }).catch(() => undefined);
  }
}

/** โหลดไฟล์ของหน้าที่กำลังจะเปิดไว้ก่อน */
export function preloadPage(router, path) {
  for (const r of router.resolve(path).matched) {
    const page = r.components?.default;
    if (typeof page === "function") page().catch(() => undefined);
  }
}

/** ทำเมื่อเครื่องว่าง (Safari ไม่มี requestIdleCallback) */
export const whenIdle = (fn) => (window.requestIdleCallback ? requestIdleCallback(() => fn(), { timeout: 3000 }) : setTimeout(fn, 400));
