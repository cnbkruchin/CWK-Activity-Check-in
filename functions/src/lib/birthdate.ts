import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { arabicDigits } from "./validate";

// ต้องสอดคล้องกับ web/src/lib/birthdate.js (หน้านำเข้าตรวจและแสดงผลก่อนส่ง)
const MONTHS: Record<string, number> = {
  มค: 1, มกราคม: 1, กพ: 2, กุมภาพันธ์: 2, มีค: 3, มีนาคม: 3, เมย: 4, เมษายน: 4,
  พค: 5, พฤษภาคม: 5, มิย: 6, มิถุนายน: 6, กค: 7, กรกฎาคม: 7, สค: 8, สิงหาคม: 8,
  กย: 9, กันยายน: 9, ตค: 10, ตุลาคม: 10, พย: 11, พฤศจิกายน: 11, ธค: 12, ธันวาคม: 12,
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const monthOf = (t: string): number => MONTHS[t.toLowerCase().replace(/[.\s]/g, "")] ?? 0;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** ปี 4 หลัก (พ.ศ. ถ้าเกิน 2400) หรือ 2 หลัก (40–99 = พ.ศ. 25xx, 00–39 = ค.ศ. 20xx) → ค.ศ. */
function fullYear(raw: string): number {
  const y = Number(raw);
  if (raw.length === 2) return y >= 40 ? 2500 + y - 543 : 2000 + y;
  return y > 2400 ? y - 543 : y;
}

function build(y: number, m: number, d: number): string | null {
  if (y > 2400) y -= 543; // พ.ศ. → ค.ศ.
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (dt.getTime() > Date.now() + 86_400_000) return null; // วันเกิดในอนาคต
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** เลขวันที่ของ Excel (นับจาก 1899-12-30) รวมปีที่เป็น พ.ศ. (เครื่องที่ไม่ได้ตั้งปฏิทินไทยเก็บเป็นปี 25xx) */
function fromSerial(n: number): string | null {
  if (!(n > 20000 && n < 260000)) return null;
  const d = new Date(Math.round((n - 25569) * 86_400_000));
  return build(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * แปลงวันเกิดหลายรูปแบบให้เป็น YYYY-MM-DD (ค.ศ.) — วัน/เดือน/ปี แบบไทยเสมอ
 * รองรับ: 15/03/2553, 15/3/53, 15-03-2010, 2010-03-15, 2553-03-15, "15 มี.ค. 2553", "15-Mar-10",
 * "March 15, 2010", เลขวันที่ของ Excel, เลขไทย และวันที่ที่มีเวลาต่อท้าย (เช่น 15/03/2553 0:00)
 */
export function normalizeBirthDate(input: unknown): string | null {
  if (typeof input === "number") return Number.isFinite(input) ? fromSerial(input) : null;
  if (typeof input !== "string") return null;
  const s = arabicDigits(input)
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}| ?(?:น\.|am|pm))?$/i, "")
    .trim();
  if (/^\d{5,6}(?:\.\d+)?$/.test(s)) return fromSerial(Number(s));
  let m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (m) return build(fullYear(m[1]), +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/);
  if (m) return build(fullYear(m[3]), +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[\s/.-]*([^\d\s/-][^\d]*?)[\s/.-]*(\d{4}|\d{2})$/);
  if (m && monthOf(m[2])) return build(fullYear(m[3]), monthOf(m[2]), +m[1]);
  m = s.match(/^([a-z]+)\.? (\d{1,2}),? (\d{4})$/i);
  if (m && monthOf(m[1])) return build(fullYear(m[3]), monthOf(m[1]), +m[2]);
  return null;
}

const SCRYPT = { N: 16384, r: 8, p: 1 };
/** คำนวณนอกเส้นหลักของโปรแกรม ระหว่างนั้นเซิร์ฟเวอร์เดียวกันยังตอบคนอื่นได้ (ครั้งละหลายสิบมิลลิวินาที) */
const derive = (value: string, salt: Buffer, size: number) =>
  new Promise<Buffer>((resolve, reject) => scrypt(value, salt, size, SCRYPT, (e, key) => (e ? reject(e) : resolve(key))));

/** แฮชข้อมูลลับ (วันเกิด / เลขบัตรประชาชน) ด้วย scrypt + salt สุ่มรายคน */
export async function hashSecret(value: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(value, salt, 32);
  return ["s1", salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function verifySecret(value: string, stored: string): Promise<boolean> {
  const parts = String(stored ?? "").split("$");
  if (parts.length !== 3 || parts[0] !== "s1") return false;
  const salt = Buffer.from(parts[1], "base64");
  const expected = Buffer.from(parts[2], "base64");
  const actual = await derive(value, salt, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** แฮชวันเกิดด้วย scrypt + salt สุ่มรายคน */
export const hashBirthDate = (iso: string): Promise<string> => hashSecret(iso);
export const verifyBirthDate = (iso: string, stored: string): Promise<boolean> => verifySecret(iso, stored);
