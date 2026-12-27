// อ่านวันเกิดจากไฟล์นำเข้า (Excel/CSV) ให้เป็น YYYY-MM-DD (ค.ศ.)
// ต้องสอดคล้องกับ functions/src/lib/birthdate.ts (เซิร์ฟเวอร์ตรวจซ้ำ และใช้ตอนนักเรียนเข้าสู่ระบบ)
import { arabicDigits } from "./classes.js";

const MONTHS = {
  มค: 1, มกราคม: 1, กพ: 2, กุมภาพันธ์: 2, มีค: 3, มีนาคม: 3, เมย: 4, เมษายน: 4,
  พค: 5, พฤษภาคม: 5, มิย: 6, มิถุนายน: 6, กค: 7, กรกฎาคม: 7, สค: 8, สิงหาคม: 8,
  กย: 9, กันยายน: 9, ตค: 10, ตุลาคม: 10, พย: 11, พฤศจิกายน: 11, ธค: 12, ธันวาคม: 12,
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const monthOf = (t) => MONTHS[String(t).toLowerCase().replace(/[.\s]/g, "")] ?? 0;

const pad = (n) => String(n).padStart(2, "0");

/** ปี 4 หลัก (พ.ศ. ถ้าเกิน 2400) หรือ 2 หลัก (40–99 = พ.ศ. 25xx, 00–39 = ค.ศ. 20xx) → ค.ศ. */
function fullYear(raw) {
  const y = Number(raw);
  if (raw.length === 2) return y >= 40 ? 2500 + y - 543 : 2000 + y;
  return y > 2400 ? y - 543 : y;
}

function build(y, m, d) {
  if (y > 2400) y -= 543;
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (dt.getTime() > Date.now() + 86_400_000) return null; // วันเกิดในอนาคต
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** เลขวันที่ของ Excel (นับจาก 1899-12-30) รวมปีที่เป็น พ.ศ. (เครื่องที่ไม่ได้ตั้งปฏิทินไทยเก็บเป็นปี 25xx) */
function fromSerial(n) {
  if (!(n > 20000 && n < 260000)) return null;
  const d = new Date(Math.round((n - 25569) * 86_400_000));
  return build(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

const NUMERIC = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/;

function clean(v) {
  return arabicDigits(v)
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}| ?(?:น\.|am|pm))?$/i, "") // ตัดเวลาท้ายวันที่
    .trim();
}

/**
 * แปลงวันเกิดหนึ่งค่าเป็น YYYY-MM-DD (ค.ศ.) หรือ null
 * order: "dmy" (วัน/เดือน/ปี แบบไทย ค่าเริ่มต้น) หรือ "mdy" (เดือน/วัน/ปี แบบสหรัฐฯ ใช้เมื่อทั้งคอลัมน์เป็นแบบนั้น)
 */
export function parseBirthDate(value, order = "dmy") {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return build(value.getFullYear(), value.getMonth() + 1, value.getDate());
  if (typeof value === "number") return Number.isFinite(value) ? fromSerial(value) : null;
  if (typeof value !== "string") return null;
  const s = clean(value);
  if (!s) return null;
  if (/^\d{5,6}(?:\.\d+)?$/.test(s)) return fromSerial(Number(s));
  let m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (m) return build(fullYear(m[1]), +m[2], +m[3]);
  m = s.match(NUMERIC);
  if (m) return order === "mdy" ? build(fullYear(m[3]), +m[1], +m[2]) : build(fullYear(m[3]), +m[2], +m[1]);
  // 15 มี.ค. 2556 · 15-Mar-13 · 15 มีนาคม 56 · 15มี.ค.2556
  m = s.match(/^(\d{1,2})[\s/.-]*([^\d\s/-][^\d]*?)[\s/.-]*(\d{4}|\d{2})$/);
  if (m && monthOf(m[2])) return build(fullYear(m[3]), monthOf(m[2]), +m[1]);
  // March 15, 2013
  m = s.match(/^([a-z]+)\.? (\d{1,2}),? (\d{4})$/i);
  if (m && monthOf(m[1])) return build(fullYear(m[3]), monthOf(m[1]), +m[2]);
  return null;
}

/**
 * ดูทั้งคอลัมน์ว่าเป็น วัน/เดือน/ปี หรือ เดือน/วัน/ปี
 * เป็น "mdy" เฉพาะเมื่อมีค่าที่ตัวที่สองเกิน 12 (เช่น 3/15/2013) และไม่มีค่าใดที่ตัวแรกเกิน 12
 */
export function detectDateOrder(values) {
  let dmy = 0;
  let mdy = 0;
  for (const v of values) {
    if (typeof v !== "string") continue;
    const m = clean(v).match(NUMERIC);
    if (!m) continue;
    if (+m[1] > 12 && +m[2] <= 12) dmy++;
    else if (+m[2] > 12 && +m[1] <= 12) mdy++;
  }
  return mdy > 0 && dmy === 0 ? "mdy" : "dmy";
}

/** YYYY-MM-DD → วว/ดด/ปปปป (พ.ศ.) สำหรับแสดงผล */
export function thaiDate(iso) {
  const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${Number(m[1]) + 543}` : "";
}

/** ไฟล์ CSV เป็นข้อความ: UTF-8 (มี/ไม่มี BOM) หรือ Windows-874 (CSV ภาษาไทยที่บันทึกจาก Excel) */
export function decodeCsv(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-874").decode(b);
  }
}
