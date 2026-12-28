// ชั่วโมงสาธารณประโยชน์: ตัวเลขและข้อความที่ใช้ร่วมกันทุกหน้า (ฟังก์ชันล้วน ทดสอบได้ใน web/scripts)
import { STATUS_LABEL } from "./labels.js";
import { fmtNum } from "./time.js";

/** คิดตามสัดส่วนชั่วโมงอบรม · ผลของภาคเรียนที่ปิดก่อนเวอร์ชัน 1.10.0 ใช้สูตรเดิม (รวมชั่วโมงตรง ๆ) */
export const isShare = (r) => r?.rule === "share";

/** ชั่วโมงสาธารณประโยชน์ที่ได้รับ และที่กำหนด */
export const awardedHours = (r) => r?.awardedHours ?? r?.earnedHours ?? 0;
export const requiredHours = (r) => (isShare(r) ? r.requiredHours : (r?.baseHours ?? 0));
export const hoursText = (r) => (r ? `${fmtNum(awardedHours(r))}/${fmtNum(requiredHours(r))}` : "-");
/** ชั่วโมงอบรมที่ผ่าน/ที่ใช้คิด */
export const trainingText = (r) => (r ? `${fmtNum(r.earnedHours ?? 0)}/${fmtNum(r.baseHours ?? 0)}` : "-");

/** ป้ายสถานะ: ระหว่างภาคเซิร์ฟเวอร์เติม "ถึงตอนนี้" ให้ เพราะยังไม่ใช่ผลปลายภาค */
export const statusText = (r) => r?.statusLabel ?? STATUS_LABEL[r?.status] ?? "";
/** ชื่อสถานะของทั้งภาคเรียน: ปิดแล้วแต่ไม่มีกิจกรรมให้คิด = ฝ่ายกิจการนักเรียนพิจารณา */
export const statusLabelsOf = (semester) => (semester?.status === "closed" ? { ...STATUS_LABEL, in_progress: "รอพิจารณา" } : STATUS_LABEL);

/** ชั่วโมงอบรมที่ต้องซ่อมเพิ่มให้ถึงเกณฑ์ */
export const needHours = (r) => (r && ["at_risk", "fail"].includes(r.status) ? (r.shortHours ?? 0) : 0);

const presenceText = (x) => (x.presence == null ? "" : `อยู่ร่วม ${fmtNum(x.presence)}%`);

/** กิจกรรมที่นักเรียนคนนี้ยังไม่ผ่านและต้องซ่อม */
export const needsRepair = (x) => x.counts !== false && !x.remedial && ["absent", "partial", "no_checkout"].includes(x.state);

/** การเข้าร่วม 1 รายการ → สถานะ (ใช้เมื่อไม่มีผลประเมิน เช่น กิจกรรมของภาคเรียนก่อน) */
export function stateOfAttendance(att) {
  if (!att?.checkInAt) return "absent";
  if (!att.checkOutAt) return "no_checkout";
  return att.hoursEarned > 0 ? "attended" : "partial";
}

/** ผลของกิจกรรม 1 รายการตามที่แจ้งนักเรียน: { label, cls, note } · old = กิจกรรมของภาคเรียนก่อน ไม่ต้องบอกให้ซ่อม */
export function activityResult(x, { old = false } = {}) {
  const uncounted = x.counts === false ? "ไม่ใช้คิดชั่วโมง" : "";
  const redo = needsRepair(x) && !old ? "ต้องซ่อม" : uncounted;
  const make = (label, cls, ...notes) => ({ label, cls, note: notes.filter(Boolean).join(" · ") });
  switch (x.state) {
    case "attended":
      if (x.remedial) return make("ผ่าน (ซ่อม)", "ok");
      return x.full === false && x.presence != null && x.presence < 100 ? make("ผ่าน ไม่ครบ", "ok", presenceText(x), uncounted) : make("ผ่าน ครบ", "ok", uncounted);
    case "remedied":
      return make("ผ่าน (ซ่อม)", "ok", uncounted);
    case "partial":
      return make("ไม่ผ่าน", "bad", presenceText(x) || "อยู่ไม่ครบ", redo);
    case "no_checkout":
      return make("ไม่ผ่าน", "bad", "ไม่ได้เช็กเอาต์", redo);
    case "absent":
      return x.remedial ? make("ไม่ได้ซ่อม", "") : make("ไม่ผ่าน", "bad", "ขาด", redo);
    case "leave":
      return make("ลา", "info", "ไม่ต้องซ่อม");
    case "fraud":
      return make("ไม่ผ่าน", "bad", "ทุจริต (ครูยืนยันแล้ว)");
    default:
      return make("รอสรุปผล", "");
  }
}

/** รหัสนักเรียนที่ยังไม่ผ่านกิจกรรมนี้ (ใช้เลือกคนเข้ากิจกรรมซ่อม) */
export const studentsToRepair = (results, activityId) => results.filter((r) => r.activities?.some((x) => x.id === activityId && needsRepair(x))).map((r) => r.studentId);
