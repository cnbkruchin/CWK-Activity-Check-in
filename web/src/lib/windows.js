import { toMs } from "./time";

const MIN = 60_000;
export const DEFAULT_WINDOWS = { openBeforeMin: 30, onTimeMin: 10, lateUntilMin: 30, checkoutBeforeEndMin: 15, checkoutAfterEndMin: 30 };

/** ช่วงเวลาเช็กอิน/เช็กเอาต์ของกิจกรรม (เหมือนฝั่งเซิร์ฟเวอร์) */
export function windowTimes(activity, defaults = DEFAULT_WINDOWS) {
  const w = { ...DEFAULT_WINDOWS, ...defaults, ...(activity.windows ?? {}) };
  const start = toMs(activity.start);
  const end = toMs(activity.end);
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

export function checkInState(now, t) {
  if (now < t.checkInOpen) return "not_open";
  if (now <= t.onTimeUntil) return "on_time";
  if (now <= t.checkInClose) return "late";
  return "closed";
}

export function checkOutState(now, t) {
  if (now < t.checkOutOpen) return "not_open";
  if (now <= t.checkOutClose) return "open";
  return "closed";
}
