/**
 * กติกาการแก้ไขและเปิดกิจกรรมที่ปิดไปแล้ว (ฟังก์ชันล้วน ไม่แตะฐานข้อมูล)
 */
import { dateKey, dayRange } from "./time";

const DAY = 86_400_000;
export const MAX_KEEP_OPEN_DAYS = 14;

export interface ReopenPlan {
  /** ยังไม่เลยเวลา นักเรียนเช็กอิน/เช็กเอาต์เองได้ตามเวลาของกิจกรรม */
  live: boolean;
  /** เลยเวลาแล้ว: เปิดค้างไว้ให้ครูบันทึกแทนถึงเวลานี้ แล้วระบบปิดให้เอง */
  until: number | null;
}

/**
 * เปิดกิจกรรมที่ปิดแล้วอีกครั้ง
 * null = เลยเวลาแล้วและไม่ได้บอกว่าจะเปิดไว้กี่วัน (ถ้าเปิดไปเฉย ๆ ระบบจะปิดซ้ำทันที)
 */
export function planReopen(windowEnd: number, now: number, keepOpenDays: number | null): ReopenPlan | null {
  if (windowEnd > now) return { live: true, until: null };
  if (keepOpenDays === null) return null;
  return { live: false, until: dayRange(dateKey(now)).end - 1 + keepOpenDays * DAY };
}

/** ปิดอัตโนมัติได้หรือยัง: กิจกรรมที่เปิดค้างไว้ให้ครูแก้รายชื่อ รอถึงเวลาที่กำหนดก่อน */
export function canAutoClose(windowEnd: number, reopenUntil: number | null, now: number): boolean {
  return windowEnd < now - 30 * 60_000 && (reopenUntil === null || reopenUntil < now);
}

export interface EditedRecord {
  checkedOut: boolean;
  hoursEarned: number;
  flags: string[];
}

const settled = (r: EditedRecord) => r.checkedOut && !r.flags.includes("fraud_confirmed");

/**
 * ชั่วโมงใหม่ของคนที่เช็กเอาต์แล้ว เมื่อแก้ชั่วโมงของกิจกรรม (null = คงเดิม)
 * ได้เต็มตามชั่วโมงเดิม → ได้เต็มตามชั่วโมงใหม่ · อยู่ไม่ครบเกณฑ์ (0) หรือฝ่ายกิจการฯ กำหนดเอง → คงเดิม
 */
export function hoursAfterEdit(r: EditedRecord, prevHours: number, nextHours: number): number | null {
  if (prevHours === nextHours || !settled(r) || r.flags.includes("hours_adjusted")) return null;
  return r.hoursEarned === prevHours ? nextHours : null;
}

/**
 * คะแนนที่ต้องเพิ่ม/ลดของคนที่เช็กเอาต์แล้ว เมื่อแก้คะแนนของกิจกรรม (0 = คงเดิม)
 * current = คะแนนเข้าร่วมที่บันทึกอยู่ (ไม่รวมโบนัส)
 */
export function pointsAfterEdit(r: EditedRecord, current: number, prevPoints: number, nextPoints: number): number {
  if (prevPoints === nextPoints || !settled(r) || current !== prevPoints) return 0;
  return nextPoints - prevPoints;
}
