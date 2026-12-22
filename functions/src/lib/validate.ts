import { fail, MSG } from "./errors";

/** ตรวจข้อมูลนำเข้าของ Callable Functions ทุกฟิลด์ ข้อความผิดพลาดเป็นภาษาไทย */

export function obj(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail("invalid-argument", MSG.invalid);
  return v as Record<string, unknown>;
}

export function str(
  v: unknown,
  label: string,
  opts: { min?: number; max?: number; pattern?: RegExp; optional?: boolean } = {},
): string {
  if ((v === undefined || v === null || v === "") && opts.optional) return "";
  if (typeof v !== "string") fail("invalid-argument", `กรุณาระบุ${label}`);
  const s = v.trim();
  const min = opts.min ?? 1;
  const max = opts.max ?? 500;
  if (s.length < min) fail("invalid-argument", min > 1 ? `${label}ต้องยาวอย่างน้อย ${min} ตัวอักษร` : `กรุณาระบุ${label}`);
  if (s.length > max) fail("invalid-argument", `${label}ยาวเกิน ${max} ตัวอักษร`);
  if (opts.pattern && !opts.pattern.test(s)) fail("invalid-argument", `${label}ไม่ถูกต้อง`);
  return s;
}

export function num(
  v: unknown,
  label: string,
  opts: { min?: number; max?: number; int?: boolean; optional?: boolean } = {},
): number {
  if ((v === undefined || v === null || v === "") && opts.optional) return NaN;
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) fail("invalid-argument", `${label}ต้องเป็นตัวเลข`);
  if (opts.int && !Number.isInteger(n)) fail("invalid-argument", `${label}ต้องเป็นจำนวนเต็ม`);
  if (opts.min !== undefined && n < opts.min) fail("invalid-argument", `${label}ต้องไม่น้อยกว่า ${opts.min}`);
  if (opts.max !== undefined && n > opts.max) fail("invalid-argument", `${label}ต้องไม่เกิน ${opts.max}`);
  return n;
}

export function bool(v: unknown, def = false): boolean {
  if (v === undefined || v === null) return def;
  return v === true || v === "true";
}

export function oneOf<T extends string>(v: unknown, values: readonly T[], label: string): T {
  if (typeof v !== "string" || !values.includes(v as T)) fail("invalid-argument", `${label}ไม่ถูกต้อง`);
  return v as T;
}

export function strArr(
  v: unknown,
  label: string,
  opts: { max?: number; pattern?: RegExp; min?: number } = {},
): string[] {
  if (v === undefined || v === null) v = [];
  if (!Array.isArray(v)) fail("invalid-argument", `${label}ไม่ถูกต้อง`);
  if (v.length > (opts.max ?? 200)) fail("invalid-argument", `${label}มีจำนวนมากเกินไป`);
  if (v.length < (opts.min ?? 0)) fail("invalid-argument", `กรุณาเลือก${label}`);
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== "string" || (opts.pattern && !opts.pattern.test(x))) {
      fail("invalid-argument", `${label}ไม่ถูกต้อง`);
    }
    if (!out.includes(x)) out.push(x);
  }
  return out;
}

export const RE = {
  studentId: /^[0-9A-Za-z]{3,15}$/,
  docId: /^[A-Za-z0-9_-]{1,64}$/,
  classId: /^m[1-6]-\d{1,2}$/,
  uuid: /^[A-Za-z0-9-]{8,64}$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  pin: /^\d{4,8}$/,
};

export function classLabel(classId: string): string {
  const m = classId.match(/^m([1-6])-(\d{1,2})$/);
  return m ? `ม.${m[1]}/${m[2]}` : classId;
}

export function classIdOf(grade: number, room: number): string {
  return `m${grade}-${room}`;
}

/** เลขไทย ๐–๙ → 0–9 (ไฟล์ Excel ของโรงเรียนมักใช้เลขไทย เช่น ม.๑/๓) */
export function arabicDigits(v: unknown): string {
  return String(v ?? "").replace(/[\u0E50-\u0E59]/g, (c) => String(c.charCodeAt(0) - 0x0e50));
}
