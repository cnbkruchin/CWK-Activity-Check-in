import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { arabicDigits } from "./validate";

const THAI_MONTHS: Record<string, number> = {
  "ม.ค.": 1, "มกราคม": 1, "ก.พ.": 2, "กุมภาพันธ์": 2, "มี.ค.": 3, "มีนาคม": 3,
  "เม.ย.": 4, "เมษายน": 4, "พ.ค.": 5, "พฤษภาคม": 5, "มิ.ย.": 6, "มิถุนายน": 6,
  "ก.ค.": 7, "กรกฎาคม": 7, "ส.ค.": 8, "สิงหาคม": 8, "ก.ย.": 9, "กันยายน": 9,
  "ต.ค.": 10, "ตุลาคม": 10, "พ.ย.": 11, "พฤศจิกายน": 11, "ธ.ค.": 12, "ธันวาคม": 12,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function build(y: number, m: number, d: number): string | null {
  if (y > 2400) y -= 543; // พ.ศ. → ค.ศ.
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * แปลงวันเกิดหลายรูปแบบให้เป็น YYYY-MM-DD (ค.ศ.)
 * รองรับ: 2010-03-15, 2553-03-15, 15/03/2553, 15-03-2010, "15 มี.ค. 2553", เลขวันที่ของ Excel
 */
export function normalizeBirthDate(input: unknown): string | null {
  if (typeof input === "number" && Number.isFinite(input)) {
    if (input > 20000 && input < 80000) {
      // Excel serial date (นับจาก 1899-12-30)
      const d = new Date(Math.round((input - 25569) * 86_400_000));
      return build(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    return null;
  }
  if (typeof input !== "string") return null;
  const s = arabicDigits(input).trim().replace(/\s+/g, " ");
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return build(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return build(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2}) (\S+) (\d{4})$/);
  if (m && THAI_MONTHS[m[2]]) return build(+m[3], THAI_MONTHS[m[2]], +m[1]);
  return null;
}

const SCRYPT = { N: 16384, r: 8, p: 1 };

/** แฮชข้อมูลลับ (วันเกิด / เลขบัตรประชาชน) ด้วย scrypt + salt สุ่มรายคน */
export function hashSecret(value: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(value, salt, 32, SCRYPT);
  return ["s1", salt.toString("base64"), hash.toString("base64")].join("$");
}

export function verifySecret(value: string, stored: string): boolean {
  const parts = String(stored ?? "").split("$");
  if (parts.length !== 3 || parts[0] !== "s1") return false;
  const salt = Buffer.from(parts[1], "base64");
  const expected = Buffer.from(parts[2], "base64");
  const actual = scryptSync(value, salt, expected.length, SCRYPT);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** แฮชวันเกิดด้วย scrypt + salt สุ่มรายคน */
export const hashBirthDate = (iso: string): string => hashSecret(iso);
export const verifyBirthDate = (iso: string, stored: string): boolean => verifySecret(iso, stored);
