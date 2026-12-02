/**
 * สูตรคำนวณจำนวน iPad ต่อกิจกรรม
 *   N = ceil(U / (R × T × 0.8)) + spare
 *   U = กลุ่มเป้าหมาย × kioskShare
 *   R = ความเร็วต่อเครื่อง (คน/นาที)
 *   T = นาทีที่เปิดเช็กอิน (คำนวณทั้งช่วงเช็กอินและเช็กเอาต์ แล้วใช้ค่าที่ได้จำนวนเครื่องมากกว่า)
 */

const EPS = 1e-9;

export interface KioskCountInput {
  targetCount: number;
  sharePercent: number;
  ratePerMin: number;
  checkInMinutes: number;
  checkOutMinutes: number;
  spare: number;
  utilization?: number;
}

export interface KioskCountResult {
  users: number;
  rate: number;
  checkInMinutes: number;
  checkOutMinutes: number;
  nCheckIn: number;
  nCheckOut: number;
  base: number;
  spare: number;
  total: number;
  governing: "checkIn" | "checkOut";
}

function ceilSafe(x: number): number {
  return Math.ceil(x - EPS);
}

export function kioskUsers(targetCount: number, sharePercent: number): number {
  const share = Math.min(100, Math.max(0, sharePercent));
  return ceilSafe((targetCount * share) / 100);
}

export function kiosksForWindow(
  users: number,
  ratePerMin: number,
  minutes: number,
  utilization = 0.8,
): number {
  if (users <= 0) return 0;
  if (ratePerMin <= 0 || minutes <= 0 || utilization <= 0) return Infinity;
  return ceilSafe(users / (ratePerMin * minutes * utilization));
}

export function computeKioskCount(input: KioskCountInput): KioskCountResult {
  const util = input.utilization ?? 0.8;
  const users = kioskUsers(input.targetCount, input.sharePercent);
  const nCheckIn = kiosksForWindow(users, input.ratePerMin, input.checkInMinutes, util);
  const nCheckOut = kiosksForWindow(users, input.ratePerMin, input.checkOutMinutes, util);
  const base = Math.max(nCheckIn, nCheckOut);
  const spare = base > 0 ? Math.max(0, Math.floor(input.spare)) : 0;
  return {
    users,
    rate: input.ratePerMin,
    checkInMinutes: input.checkInMinutes,
    checkOutMinutes: input.checkOutMinutes,
    nCheckIn,
    nCheckOut,
    base,
    spare,
    total: base + spare,
    governing: nCheckOut > nCheckIn ? "checkOut" : "checkIn",
  };
}

/** เวลาที่ต้องใช้ (นาที) เมื่อมีเครื่อง P เครื่อง: T = U / (R × P × 0.8) */
export function requiredMinutes(
  users: number,
  ratePerMin: number,
  kiosks: number,
  utilization = 0.8,
): number {
  if (users <= 0) return 0;
  if (kiosks <= 0 || ratePerMin <= 0) return Infinity;
  return ceilSafe(users / (ratePerMin * kiosks * utilization));
}

/**
 * สัดส่วนผู้ใช้ iPad (%)
 * - กิจกรรมที่ห้ามนำมือถือ = 100%
 * - มีประวัติครบ historyMin กิจกรรม ใช้ค่าเฉลี่ยจริง (สูงสุด 10 กิจกรรมล่าสุด)
 * - ไม่เช่นนั้นใช้ค่าเริ่มต้น
 */
export function effectiveSharePercent(opts: {
  noPhones: boolean;
  override?: number | null;
  history: number[];
  defaultPercent: number;
  historyMin: number;
}): { percent: number; source: "no_phones" | "override" | "history" | "default" } {
  if (opts.noPhones) return { percent: 100, source: "no_phones" };
  if (typeof opts.override === "number" && opts.override > 0) {
    return { percent: Math.min(100, opts.override), source: "override" };
  }
  const h = opts.history.filter((x) => Number.isFinite(x)).slice(-10);
  if (h.length >= opts.historyMin && h.length > 0) {
    const avg = h.reduce((a, b) => a + b, 0) / h.length;
    return { percent: Math.round(avg * 10) / 10, source: "history" };
  }
  return { percent: opts.defaultPercent, source: "default" };
}

/** ความเร็วต่อเครื่อง: ค่าเฉลี่ยที่วัดได้จริงของเครื่อง ถ้าไม่มีใช้ค่าเริ่มต้น */
export function effectiveRate(measured: number[], fallback: number): number {
  const m = measured.filter((x) => Number.isFinite(x) && x > 0);
  if (m.length === 0) return fallback;
  return Math.round((m.reduce((a, b) => a + b, 0) / m.length) * 10) / 10;
}

export interface KioskPlan extends KioskCountResult {
  sharePercent: number;
  shareSource: string;
  method: "face" | "qr";
  desired: number;
  available: number;
  assignedCount: number;
  shortage: boolean;
  requiredMinutesWithAvailable: number | null;
  message: string;
}

export function planKiosks(opts: {
  count: KioskCountResult;
  sharePercent: number;
  shareSource: string;
  method: "face" | "qr";
  override?: number | null;
  available: number;
  utilization?: number;
}): KioskPlan {
  const desired =
    typeof opts.override === "number" && opts.override >= 0 ? Math.floor(opts.override) : opts.count.total;
  const assignedCount = Math.min(desired, opts.available);
  const shortage = desired > opts.available;
  // เครื่องที่ใช้งานจริงไม่นับเครื่องสำรอง
  const usable = Math.max(0, assignedCount - (shortage ? 0 : opts.count.spare));
  const req = shortage
    ? requiredMinutes(opts.count.users, opts.count.rate, Math.max(assignedCount, 0), opts.utilization ?? 0.8)
    : null;
  let message: string;
  if (desired === 0) {
    message = "ไม่ต้องใช้ iPad สำหรับกิจกรรมนี้";
  } else if (shortage) {
    const reqText = req === null || !Number.isFinite(req) ? "ไม่สามารถคำนวณได้เพราะไม่มีเครื่องว่าง" : `${req} นาที`;
    message =
      `iPad ไม่พอ: ต้องใช้ ${desired} เครื่อง แต่ว่าง ${opts.available} เครื่อง ` +
      `หากใช้เครื่องที่มีต้องเปิดช่วงเช็กอินอย่างน้อย ${reqText} ` +
      "แนะนำให้แยกรอบกิจกรรม หรือเปิดการเช็กอินด้วย QR บนมือถือ (รูปแบบ A) ร่วมด้วย";
  } else {
    message = `ใช้ iPad ${assignedCount} เครื่อง (ใช้งาน ${usable} + สำรอง ${assignedCount - usable})`;
  }
  return {
    ...opts.count,
    sharePercent: opts.sharePercent,
    shareSource: opts.shareSource,
    method: opts.method,
    desired,
    available: opts.available,
    assignedCount,
    shortage,
    requiredMinutesWithAvailable: req === null || !Number.isFinite(req) ? null : req,
    message,
  };
}
