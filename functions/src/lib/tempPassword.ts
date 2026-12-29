import { randomInt } from "node:crypto";

// ตัดตัวที่อ่านสับสนเมื่อพิมพ์ลงกระดาษ (i l o และ 0 1) และแยกตัวอักษรกับตัวเลขคนละครึ่ง
const LETTERS = "abcdefghjkmnpqrstuvwxyz";
const DIGITS = "23456789";
const pick = (set: string, n: number) => Array.from({ length: n }, () => set[randomInt(set.length)]).join("");

/** รหัสผ่านชั่วคราวสำหรับพิมพ์ในใบแจ้ง เช่น kwmtr-48276 */
export function newTempPassword(): string {
  return `${pick(LETTERS, 5)}-${pick(DIGITS, 5)}`;
}

/** รหัสที่ไม่มีใครรู้ ใช้เปิดบัญชีให้ครูที่จะตั้งรหัสเองจากลิงก์ในอีเมล */
export function unknownPassword(): string {
  return pick(LETTERS + LETTERS.toUpperCase() + DIGITS, 40);
}
