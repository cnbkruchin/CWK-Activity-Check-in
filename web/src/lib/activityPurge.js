// ข้อความและช่องยืนยันก่อนลบกิจกรรม/ล้างผลการเช็กอิน (ฟังก์ชันล้วน ทดสอบได้ใน web/scripts)
import { ACTIVITY_STATUS_LABEL } from "./labels.js";
import { dateKey, hm, thaiWeekday } from "./time.js";

export const PURGE_REASONS = ["ลงกิจกรรมซ้ำ", "ทดสอบระบบ", "สร้างผิดพลาด", "อื่น ๆ"];

/** เลขไทย/เว้นวรรค → ตัวเลข (NaN เมื่อไม่ใช่จำนวนเต็ม) */
export const typedCount = (v) => {
  const s = String(v ?? "").trim().replace(/[๐-๙]/g, (c) => "๐๑๒๓๔๕๖๗๘๙".indexOf(c));
  return /^\d+$/.test(s) ? Number(s) : NaN;
};

/** มีข้อมูลให้ล้างหรือไม่ (คะแนนอาจค้างอยู่ถ้าครั้งก่อนลบไม่เสร็จ) */
export const hasRecords = (found) => found.checkedIn > 0 || found.scored > 0;

const heading = (a) => `${a.name}\n${thaiWeekday(a.start)} ${hm(a.start)}–${hm(a.end)} น. · ${ACTIVITY_STATUS_LABEL[a.status]}`;

/** สิ่งที่จะหายไปและสิ่งที่ยังอยู่ จากจำนวนจริงที่เซิร์ฟเวอร์นับให้ */
export function purgeMessage(what, a, found) {
  const all = what === "activity";
  const lost = [
    hasRecords(found) && `ผลการเช็กอิน ${found.checkedIn} คน พร้อมชั่วโมงและคะแนนที่ได้จากกิจกรรมนี้`,
    all && found.leaves > 0 && `ใบลา ${found.leaves} ใบ`,
    all && found.appeals > 0 && `คำร้อง ${found.appeals} เรื่อง`,
    all && found.photos > 0 && `รูปกิจกรรม ${found.photos} รูป`,
  ].filter(Boolean);
  const parts = [heading(a)];
  if (lost.length) parts.push(`ลบถาวร กู้คืนไม่ได้:\n${lost.map((x) => `• ${x}`).join("\n")}`);
  else parts.push("ยังไม่มีใครเช็กอิน ลบแล้วกู้คืนไม่ได้");
  if (found.exported > 0) parts.push(`คะแนนของ ${found.exported} คนส่งออกไประบบพฤติกรรมแล้ว ระบบจะหักคืนในการส่งออกครั้งถัดไป`);
  if (all && found.twins?.length) {
    parts.push(`กิจกรรมชื่อเดียวกันในวันเดียวกันที่จะยังอยู่:\n${found.twins.map((t) => `• ${hm(t.start)} น. · ${ACTIVITY_STATUS_LABEL[t.status]} · เช็กอิน ${t.checkedIn} คน`).join("\n")}`);
  }
  if (!all) parts.push(`กิจกรรม ใบลา คำร้อง และรูปยังอยู่${a.status === "closed" ? " · กิจกรรมยังปิดอยู่ ถ้าจะให้เช็กอินใหม่ ให้กดเปิดอีกครั้ง" : ""}`);
  if (all && a.status === "published") parts.push("ระบบไม่แจ้งนักเรียน ถ้าเป็นกิจกรรมจริงที่งดจัด ให้ใช้ “ยกเลิกกิจกรรม” แทน");
  if (found.checkedIn > 0) parts.push("ถ้าต้องการเก็บรายชื่อไว้ ให้ดาวน์โหลด Excel แยกห้องในหน้ากิจกรรมก่อน");
  return parts.join("\n\n");
}

/** ช่องในกล่องยืนยัน: เหตุผล และพิมพ์จำนวนคนที่เช็กอิน (เฉพาะเมื่อมีคนเช็กอินแล้ว) เพื่อกันลบผิดรายการ */
export function purgeFields(found) {
  return [
    { key: "why", label: "เหตุผล", value: PURGE_REASONS[0], options: PURGE_REASONS.map((x) => ({ value: x, label: x })) },
    { key: "note", label: "รายละเอียดเพิ่มเติม (ถ้ามี)" },
    ...(found.checkedIn > 0
      ? [{ key: "count", label: `พิมพ์จำนวนคนที่เช็กอิน (${found.checkedIn}) เพื่อยืนยัน`, inputmode: "numeric", validate: (v) => (typedCount(v) === found.checkedIn ? "" : `กรุณาพิมพ์ ${found.checkedIn}`) }]
      : []),
  ];
}

export const purgeReason = (v) => (v.note ? `${v.why}: ${v.note}` : v.why).slice(0, 300);

/** กิจกรรมที่อาจลงซ้ำ: ชื่อเดียวกันในวันเดียวกัน */
export function duplicateIds(list) {
  const groups = new Map();
  for (const a of list) {
    const key = `${a.name.trim()}|${dateKey(a.start)}`;
    groups.set(key, [...(groups.get(key) ?? []), a.id]);
  }
  return new Set([...groups.values()].filter((ids) => ids.length > 1).flat());
}
