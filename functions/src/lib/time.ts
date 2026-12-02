export const TZ = "Asia/Bangkok";

const fmtDate = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
  timeZone: TZ,
  day: "numeric",
  month: "long",
  year: "numeric",
});
const fmtDateShort = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
  timeZone: TZ,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const fmtTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const fmtKey = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** วันที่ภาษาไทยแบบ พ.ศ. เช่น "2 ธันวาคม 2569" */
export function thaiDate(d: Date | number): string {
  return fmtDate.format(typeof d === "number" ? new Date(d) : d);
}

/** วันที่ภาษาไทยแบบย่อ เช่น "2 ธ.ค. 2569" */
export function thaiDateShort(d: Date | number): string {
  return fmtDateShort.format(typeof d === "number" ? new Date(d) : d);
}

/** เวลาแบบ 24 ชม. เช่น "08:12 น." */
export function thaiTime(d: Date | number): string {
  return `${fmtTime.format(typeof d === "number" ? new Date(d) : d)} น.`;
}

/** คีย์วันที่ YYYY-MM-DD ตามเวลาประเทศไทย */
export function dateKey(d: Date | number): string {
  return fmtKey.format(typeof d === "number" ? new Date(d) : d);
}

/** ช่วงเวลาเริ่ม-จบของวัน (ms) ตามเวลาประเทศไทย */
export function dayRange(key: string): { start: number; end: number } {
  const start = Date.parse(`${key}T00:00:00+07:00`);
  return { start, end: start + 86_400_000 };
}

/** สัปดาห์ (เริ่มวันจันทร์) ของวันที่ ในรูป YYYY-MM-DD ของวันจันทร์ */
export function weekKey(d: Date | number): string {
  const ms = typeof d === "number" ? d : d.getTime();
  const key = dateKey(ms);
  const local = new Date(`${key}T00:00:00Z`);
  const dow = (local.getUTCDay() + 6) % 7; // 0 = จันทร์
  local.setUTCDate(local.getUTCDate() - dow);
  return local.toISOString().slice(0, 10);
}

/** แปลงสตริง ISO หรือ ms เป็น ms; คืน NaN ถ้าไม่ถูกต้อง */
export function toMs(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") return Date.parse(v);
  if (v && typeof v === "object" && "toMillis" in v) {
    return (v as { toMillis: () => number }).toMillis();
  }
  return NaN;
}

/** ปัดทศนิยม 2 ตำแหน่ง */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** แสดงตัวเลขชั่วโมงแบบตัดศูนย์ท้าย เช่น 2 → "2", 2.40 → "2.4" */
export function fmtNum(n: number): string {
  return String(round2(n));
}
