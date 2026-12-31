// เลขบัตรประจำตัวประชาชน (ตรรกะเดียวกับ functions/src/lib/nationalId.ts — ใช้ตรวจก่อนส่ง/แสดงตัวอย่าง)
// ระบบไม่เก็บเลขจริง: ส่งให้ Cloud Function แฮชทันที
import { arabicDigits } from "./classes.js";

export function isValidThaiId(digits) {
  if (!/^\d{13}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(digits[12]);
}

/** คืนรูปแบบมาตรฐาน (13 หลัก หรือ G + 12 หลัก) หรือ null */
export function normalizeNationalId(input) {
  let s;
  if (typeof input === "number") {
    if (!Number.isInteger(input) || input < 0) return null;
    s = String(input);
    if (s.length === 12) s = `0${s}`;
  } else if (typeof input === "string") {
    s = arabicDigits(input.normalize("NFKC")).replace(/[\s\-._/]/g, "").toUpperCase();
  } else {
    return null;
  }
  if (/^G\d{12}$/.test(s)) return s;
  return isValidThaiId(s) ? s : null;
}

export const isBlankNationalId = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** ปิดบังเลข เหลือ 3 หลักท้าย เช่น x-xxxx-xxxxx-45-7 */
export function maskNationalId(id) {
  if (!id) return "";
  if (id.startsWith("G")) return `G•••••••••${id.slice(-3)}`;
  return `x-xxxx-xxxxx-${id.slice(10, 12)}-${id.slice(12)}`;
}
