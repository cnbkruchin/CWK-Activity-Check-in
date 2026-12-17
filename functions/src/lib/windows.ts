import type { WindowSettings } from "./settings";

const MIN = 60_000;

export interface WindowTimes {
  start: number;
  end: number;
  checkInOpen: number;
  onTimeUntil: number;
  checkInClose: number;
  checkOutOpen: number;
  checkOutClose: number;
}

/** คำนวณเวลาเปิด/ปิดเช็กอิน-เช็กเอาต์ จากเวลาเริ่ม-จบ และการตั้งค่าช่วงเวลา */
export function computeWindowTimes(
  start: number,
  end: number,
  w: WindowSettings,
): WindowTimes {
  return {
    start,
    end,
    checkInOpen: start - w.openBeforeMin * MIN,
    onTimeUntil: start + w.onTimeMin * MIN,
    checkInClose: start + (w.lateUntilMin + (w.extendInMin ?? 0)) * MIN,
    checkOutOpen: end - w.checkoutBeforeEndMin * MIN,
    checkOutClose: end + (w.checkoutAfterEndMin + (w.extendOutMin ?? 0)) * MIN,
  };
}

export type CheckInState = "not_open" | "on_time" | "late" | "closed";
export type CheckOutState = "not_open" | "open" | "closed";

export function classifyCheckIn(now: number, t: WindowTimes): CheckInState {
  if (now < t.checkInOpen) return "not_open";
  if (now <= t.onTimeUntil) return "on_time";
  if (now <= t.checkInClose) return "late";
  return "closed";
}

export function classifyCheckOut(now: number, t: WindowTimes): CheckOutState {
  if (now < t.checkOutOpen) return "not_open";
  if (now <= t.checkOutClose) return "open";
  return "closed";
}

/** ความยาวช่วงเช็กอิน และช่วงเช็กเอาต์ (นาที) ใช้คำนวณจำนวน iPad */
export function windowMinutes(t: WindowTimes): { checkIn: number; checkOut: number } {
  return {
    checkIn: Math.max(0, (t.checkInClose - t.checkInOpen) / MIN),
    checkOut: Math.max(0, (t.checkOutClose - t.checkOutOpen) / MIN),
  };
}

/**
 * ร้อยละเวลาที่อยู่ร่วมกิจกรรม เทียบกับเวลาที่กำหนด (start–end)
 * - เช็กอินก่อนเวลาเริ่มนับจากเวลาเริ่ม
 * - ถ้า countCheckoutWindowAsEnd = true การเช็กเอาต์ในช่วงเวลาเช็กเอาต์ถือว่าอยู่จนจบกิจกรรม
 */
export function presencePercent(
  checkIn: number,
  checkOut: number,
  t: WindowTimes,
  countCheckoutWindowAsEnd: boolean,
): number {
  const duration = t.end - t.start;
  if (duration <= 0) return 100;
  const effIn = Math.max(checkIn, t.start);
  const effOut =
    countCheckoutWindowAsEnd && checkOut >= t.checkOutOpen
      ? t.end
      : Math.min(checkOut, t.end);
  const pct = (Math.max(0, effOut - effIn) / duration) * 100;
  return Math.min(100, Math.round(pct * 10) / 10);
}

const fmtHm = (ms: number) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ms));

/** ข้อความภาษาไทยอธิบายว่ายังไม่ถึง/เลยเวลาเช็กอิน-เช็กเอาต์ */
export function windowMessage(kind: "in" | "out", now: number, t: WindowTimes): string {
  if (kind === "in") {
    if (now < t.checkInOpen) return `ยังไม่ถึงเวลาเช็กอิน (เปิด ${fmtHm(t.checkInOpen)} น.)`;
    return `ปิดเช็กอินแล้วเมื่อ ${fmtHm(t.checkInClose)} น.`;
  }
  if (now < t.checkOutOpen) return `ยังไม่ถึงเวลาเช็กเอาต์ (เปิด ${fmtHm(t.checkOutOpen)} น.)`;
  return `ปิดเช็กเอาต์แล้วเมื่อ ${fmtHm(t.checkOutClose)} น.`;
}
