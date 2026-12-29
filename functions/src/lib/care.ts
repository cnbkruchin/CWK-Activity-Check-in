import { dateKey } from "./time";
import type { CareInput } from "./awards";

/** ครูที่ปรึกษาควรพิจารณาคำขอของนักเรียนภายในกี่วันทำการ (ใช้คิดคะแนน "ดูแลนักเรียน") */
export const CARE_DAYS = 3;

/** คำขอ 1 รายการที่ครูที่ปรึกษาต้องพิจารณา: ใบลา การลงทะเบียนใบหน้า หรือการย้ายเครื่อง */
export interface CareRequest {
  classId: string;
  at: number;
  doneAt: number | null;
  doneBy: string | null;
}

/** จำนวนวันทำการ (จันทร์–ศุกร์) หลังวันที่ส่งคำขอ จนถึงวันที่พิจารณา */
export function workdays(from: number, to: number): number {
  let n = 0;
  const last = Date.parse(`${dateKey(to)}T00:00:00Z`);
  for (let d = Date.parse(`${dateKey(from)}T00:00:00Z`) + 86_400_000; d <= last; d += 86_400_000) {
    const dow = new Date(d).getUTCDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  return n;
}

/**
 * ทันเวลา = ครูที่ปรึกษาของห้องพิจารณาภายในเวลา · ล่าช้า = เกินเวลา ไม่ว่าใครพิจารณา หรือยังค้างอยู่
 * ฝ่ายกิจการฯ พิจารณาให้ทันเวลา และคำขอที่ยังไม่ครบกำหนด ไม่นับทั้งสองทาง
 */
export function careOf(requests: CareRequest[], advisorsOf: Map<string, Set<string>>, now: number): Record<string, CareInput> {
  const out: Record<string, CareInput> = {};
  for (const r of requests) {
    const late = workdays(r.at, r.doneAt ?? now) > CARE_DAYS;
    const byAdvisor = r.doneAt !== null && !!r.doneBy && !!advisorsOf.get(r.classId)?.has(r.doneBy);
    if (!late && !byAdvisor) continue;
    const c = (out[r.classId] ??= { good: 0, late: 0 });
    if (late) c.late++;
    else c.good++;
  }
  return out;
}
