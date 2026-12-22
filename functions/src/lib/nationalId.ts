/**
 * เลขบัตรประจำตัวประชาชน 13 หลัก (ใช้เป็นรหัสผ่านทางเลือกของนักเรียน)
 * - ระบบไม่เก็บเลขจริง เก็บเฉพาะค่าแฮช scrypt ใน studentSecrets (เหมือนวันเกิด)
 * - รับรูปแบบ 1-2345-67890-12-1, มีเว้นวรรค, หรือเป็นตัวเลขจาก Excel (เลขนำหน้า 0 ที่หายไปจะเติมคืน)
 * - รองรับรหัส G (นักเรียนที่ไม่มีเลขประจำตัวประชาชน ตามที่ สพฐ. ออกให้) เช่น G123456789012
 */

import { arabicDigits } from "./validate";

/** ตรวจหลักตรวจสอบ (หลักที่ 13) ของเลขประจำตัวประชาชนไทย */
export function isValidThaiId(digits: string): boolean {
  if (!/^\d{13}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(digits[12]);
}

/** แปลงเป็นรูปแบบมาตรฐาน (ตัวเลข 13 หลัก หรือ G + 12 หลัก) คืน null ถ้าไม่ถูกต้อง */
export function normalizeNationalId(input: unknown): string | null {
  let s: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input) || !Number.isInteger(input) || input < 0) return null;
    s = String(input);
    if (s.length === 12) s = `0${s}`; // Excel ตัดเลข 0 นำหน้า
  } else if (typeof input === "string") {
    s = arabicDigits(input.normalize("NFKC")).replace(/[\s\-._/]/g, "").toUpperCase();
  } else {
    return null;
  }
  if (/^G\d{12}$/.test(s)) return s;
  return isValidThaiId(s) ? s : null;
}

/** ช่องว่าง/ไม่มีค่า = ไม่ได้กรอก (ต่างจากกรอกผิด) */
export function isBlankNationalId(input: unknown): boolean {
  return input === undefined || input === null || (typeof input === "string" && input.trim() === "");
}
