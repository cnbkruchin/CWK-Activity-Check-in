// วันที่/เวลาแบบไทย (พ.ศ.) และนาฬิกาที่ปรับตามเวลาเซิร์ฟเวอร์
const TZ = "Asia/Bangkok";

const fmt = (opts) => new Intl.DateTimeFormat("th-TH-u-ca-buddhist", { timeZone: TZ, ...opts });
const fDate = fmt({ day: "numeric", month: "long", year: "numeric" });
const fDateShort = fmt({ day: "numeric", month: "short", year: "2-digit" });
const fDateMid = fmt({ day: "numeric", month: "short", year: "numeric" });
const fWeekday = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fTime = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const fKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export const toMs = (v) => {
  if (v == null) return null;
  if (typeof v === "number") return v;
  if (v instanceof Date) return v.getTime();
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v === "string") return Date.parse(v);
  return null;
};

export const thaiDate = (v) => (toMs(v) == null ? "-" : fDate.format(new Date(toMs(v))));
export const thaiDateShort = (v) => (toMs(v) == null ? "-" : fDateShort.format(new Date(toMs(v))));
export const thaiDateMid = (v) => (toMs(v) == null ? "-" : fDateMid.format(new Date(toMs(v))));
export const thaiWeekday = (v) => (toMs(v) == null ? "-" : fWeekday.format(new Date(toMs(v))));
export const thaiTime = (v) => (toMs(v) == null ? "-" : `${fTime.format(new Date(toMs(v)))} น.`);
export const hm = (v) => (toMs(v) == null ? "-" : fTime.format(new Date(toMs(v))));
export const dateKey = (v = Date.now()) => fKey.format(new Date(toMs(v)));
export const thaiDateTime = (v) => (toMs(v) == null ? "-" : `${thaiDateMid(v)} ${thaiTime(v)}`);

/** แปลงวันที่ + เวลา (ในประเทศไทย) เป็น ISO สตริง */
export const bangkokIso = (date, time) => new Date(`${date}T${time}:00+07:00`).toISOString();

/** ส่วนวันที่และเวลาตามเวลาประเทศไทย สำหรับเติมฟอร์ม */
export function splitBangkok(v) {
  const ms = toMs(v);
  if (ms == null) return { date: "", time: "" };
  return { date: fKey.format(new Date(ms)), time: fTime.format(new Date(ms)) };
}

let offset = 0;
export function setServerOffset(serverNow, sentAt = Date.now()) {
  offset = serverNow - sentAt;
}
/** เวลาปัจจุบันที่ปรับตามเวลาเซิร์ฟเวอร์แล้ว */
export const serverNow = () => Date.now() + offset;

export const fmtNum = (n) => String(Math.round((Number(n) + Number.EPSILON) * 100) / 100);

/** 27 ธันวาคม 2569 (withEra: 27 ธันวาคม พ.ศ. 2569) ใช้ในเอกสารทางการ */
export function thaiDateFormal(v, { withEra = false } = {}) {
  const [y, m, d] = dateKey(v).split("-").map(Number);
  return `${d} ${BE_MONTHS[m - 1]} ${withEra ? "พ.ศ. " : ""}${y + 543}`;
}

export const BE_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];
