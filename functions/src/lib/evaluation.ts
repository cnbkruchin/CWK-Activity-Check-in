import { fmtNum, round2 } from "./time";

export type ResultStatus = "pass" | "pass_remedial" | "at_risk" | "fail" | "in_progress";

export const STATUS_LABEL: Record<ResultStatus, string> = {
  pass: "ผ่าน",
  pass_remedial: "ผ่าน (ซ่อม)",
  at_risk: "เสี่ยง",
  fail: "ไม่ผ่าน",
  in_progress: "ยังไม่มีผล",
};

/** ระหว่างภาคเป็นผลถึงตอนนี้ ยังเปลี่ยนได้จนกว่าจะประมวลผลปลายภาค */
export function statusLabel(r: Pick<EvalResult, "rule" | "status">, finalized: boolean): string {
  if (r.rule !== "share") return STATUS_LABEL[r.status];
  if (finalized) return r.status === "in_progress" ? "รอพิจารณา" : STATUS_LABEL[r.status];
  return r.status === "pass" || r.status === "pass_remedial" ? `${STATUS_LABEL[r.status]} ถึงตอนนี้` : STATUS_LABEL[r.status];
}

export type ActivityState =
  | "attended"
  | "remedied"
  | "partial"
  | "no_checkout"
  | "absent"
  | "leave"
  | "fraud"
  | "upcoming";

export const ACTIVITY_STATE_LABEL: Record<ActivityState, string> = {
  attended: "ผ่าน",
  remedied: "ผ่าน (ซ่อม)",
  partial: "อยู่ไม่ครบตามเกณฑ์",
  no_checkout: "ไม่เช็กเอาต์",
  absent: "ขาด",
  leave: "ลา (อนุมัติ)",
  fraud: "ทุจริต",
  upcoming: "ยังไม่ถึงกำหนด",
};

export interface EvalActivity {
  id: string;
  name: string;
  /** เวลาเริ่ม (ms) เก็บไว้ในผล เพราะครูที่ปรึกษาไม่เห็นกิจกรรมที่เลือกนักเรียนเป็นรายคน */
  start?: number;
  hours: number;
  isRemedial: boolean;
  /** ใช้คิดชั่วโมงสาธารณประโยชน์ (ไม่ระบุ = ใช้) */
  counts?: boolean;
  /** กิจกรรมซ่อมนี้ซ่อมให้กิจกรรมใด (ไม่ระบุ = ชั่วโมงซ่อมทั่วไป) */
  remedialFor?: string | null;
  /** กิจกรรมสิ้นสุดแล้ว (ปิดแล้ว หรือพ้นเวลาปิดเช็กเอาต์) */
  ended: boolean;
}

export interface EvalAttendance {
  checkInAt?: number | null;
  checkOutAt?: number | null;
  hoursEarned?: number;
  presencePercent?: number | null;
  /** เช็กอินตรงเวลาและเช็กเอาต์ในช่วงเวลา หรืออยู่ครบ 100% */
  full?: boolean;
  onTime?: boolean;
  /** ประเมินกิจกรรมแล้ว */
  rated?: boolean;
  flags?: string[];
}

export interface EvalInput {
  requiredHours: number;
  passPercent: number;
  riskMarginHours: number;
  activities: EvalActivity[];
  attendance: Record<string, EvalAttendance | undefined>;
  approvedLeaves: Set<string>;
  /** ปิดภาคเรียนแล้ว (ประมวลผลปลายภาค) */
  finalized: boolean;
}

export interface EvalReason {
  code: "F1" | "F2" | "F3" | "F4";
  text: string;
  activities: string[];
}

export interface EvalActivityRow {
  id: string;
  name: string;
  start?: number;
  hours: number;
  earned: number;
  state: ActivityState;
  remedial: boolean;
  counts?: boolean;
  remedialFor?: string;
  /** สถานะเดิมก่อนผ่านกิจกรรมซ่อม (state = remedied) */
  was?: ActivityState;
  presence?: number | null;
  full?: boolean;
  /** เช็กอินตรงเวลา (มีเฉพาะผู้ที่เช็กอิน) ใช้คิดคะแนนห้องและผู้มีผลงานดีเด่น */
  onTime?: boolean;
  /** เวลาเช็กเอาต์ (ms) และประเมินกิจกรรมแล้วหรือยัง (มีเฉพาะผู้ที่เช็กเอาต์) */
  outAt?: number;
  rated?: boolean;
}

/** ข้อมูลที่ใช้คิดคะแนนการร่วมประเมินกิจกรรม */
export const reviewOf = (att: EvalAttendance | undefined): Pick<EvalActivityRow, "outAt" | "rated"> => (att?.checkInAt && att.checkOutAt ? { outAt: att.checkOutAt, rated: att.rated === true } : {});

/** sum = รวมชั่วโมงเทียบกับชั่วโมงของชั้นโดยตรง (ภาคเรียนที่ปิดก่อนเวอร์ชัน 1.10.0) · share = คิดตามสัดส่วน */
export type HoursRule = "sum" | "share";

export interface EvalResult {
  rule: HoursRule;
  status: ResultStatus;
  /** ชั่วโมงของชั้นที่ตั้งไว้ในภาคเรียน */
  requiredHours: number;
  /** ชั่วโมงสาธารณประโยชน์ที่ได้รับ */
  awardedHours: number;
  leaveHours: number;
  baseHours: number;
  thresholdHours: number;
  earnedHours: number;
  remedialHours: number;
  remainingHours: number;
  percent: number;
  shortHours: number;
  reasons: EvalReason[];
  activities: EvalActivityRow[];
}

/**
 * ประเมินผลผ่าน/ไม่ผ่านของนักเรียน 1 คนแบบรวมชั่วโมง (ภาคเรียนที่ปิดก่อนเวอร์ชัน 1.10.0 เท่านั้น ภาคเรียนใหม่ใช้ evaluateShare)
 *
 * - ฐาน = ชั่วโมงที่กำหนด − ชั่วโมงกิจกรรมที่ลา (อนุมัติแล้ว)
 * - ผ่านเมื่อชั่วโมงที่ได้ ≥ ฐาน × passPercent / 100
 * - ผ่าน (ซ่อม) เมื่อผ่านได้เพราะชั่วโมงจากกิจกรรมซ่อม
 * - ระหว่างภาค: ถ้า ชั่วโมงที่ได้ + ชั่วโมงกิจกรรมที่เหลือ ≥ เกณฑ์ = อยู่ระหว่างสะสม,
 *   ต่ำกว่าเกณฑ์ไม่เกิน riskMarginHours = เสี่ยง, มากกว่านั้น = ไม่ผ่าน
 * - ทุจริต (ครูยืนยันแล้ว) = ไม่ผ่าน (F3)
 */
export function evaluateStudent(input: EvalInput): EvalResult {
  let leaveHours = 0;
  let earned = 0;
  let remedialEarned = 0;
  let remaining = 0;
  const rows: EvalActivityRow[] = [];
  const missed: string[] = [];
  const partial: string[] = [];
  const noCheckout: { name: string; hours: number }[] = [];
  const fraud: string[] = [];

  for (const act of input.activities) {
    const att = input.attendance[act.id];
    const flags = att?.flags ?? [];
    const got = round2(Math.max(0, att?.hoursEarned ?? 0));
    let state: ActivityState;

    if (input.approvedLeaves.has(act.id)) {
      state = "leave";
      if (!act.isRemedial) leaveHours += act.hours;
    } else if (flags.includes("fraud_confirmed")) {
      state = "fraud";
      fraud.push(act.name);
    } else if (got > 0) {
      state = "attended";
      earned += got;
      if (act.isRemedial) remedialEarned += got;
    } else if (!act.ended) {
      state = "upcoming";
      remaining += act.hours;
    } else if (att?.checkInAt && !att?.checkOutAt) {
      state = "no_checkout";
      noCheckout.push({ name: act.name, hours: act.hours });
    } else if (att?.checkInAt && att?.checkOutAt) {
      state = "partial";
      if (!act.isRemedial) partial.push(act.name);
    } else {
      state = "absent";
      if (!act.isRemedial) missed.push(act.name);
    }
    rows.push({
      id: act.id,
      name: act.name,
      ...(act.start ? { start: act.start } : {}),
      hours: act.hours,
      earned: state === "attended" ? got : 0,
      state,
      remedial: act.isRemedial,
      ...(att?.checkInAt ? { onTime: att.onTime === true } : {}),
      ...reviewOf(att),
    });
  }

  earned = round2(earned);
  remedialEarned = round2(remedialEarned);
  leaveHours = round2(leaveHours);
  remaining = input.finalized ? 0 : round2(remaining);
  const baseHours = round2(Math.max(0, input.requiredHours - leaveHours));
  const thresholdHours = round2((baseHours * input.passPercent) / 100);
  const percent = baseHours > 0 ? Math.round((earned / baseHours) * 100) : 100;
  const shortHours = round2(Math.max(0, thresholdHours - earned));
  const meets = earned + 1e-9 >= thresholdHours;

  let status: ResultStatus;
  if (fraud.length > 0) {
    status = "fail";
  } else if (meets) {
    status = round2(earned - remedialEarned) + 1e-9 >= thresholdHours ? "pass" : "pass_remedial";
  } else if (input.finalized) {
    status = "fail";
  } else {
    const projected = round2(earned + remaining);
    if (projected + 1e-9 >= thresholdHours) status = "in_progress";
    else if (thresholdHours - projected <= input.riskMarginHours + 1e-9) status = "at_risk";
    else status = "fail";
  }

  const reasons: EvalReason[] = [];
  if (status === "fail" || status === "at_risk") {
    if (!meets) {
      const absentList = [
        ...missed,
        ...partial.map((n) => `${n} (อยู่ไม่ครบตามเกณฑ์)`),
      ];
      let text = `ได้ ${fmtNum(earned)}/${fmtNum(baseHours)} ชม. (${percent}%) ขาด ${fmtNum(shortHours)} ชม.`;
      if (absentList.length > 0) text += ` กิจกรรมที่ขาด: ${absentList.join(", ")}`;
      reasons.push({ code: "F1", text, activities: [...missed, ...partial] });
    }
    if (noCheckout.length > 0) {
      reasons.push({
        code: "F2",
        text:
          "ไม่เช็กเอาต์: " +
          noCheckout.map((x) => `${x.name} (ไม่นับ ${fmtNum(x.hours)} ชม.)`).join(", "),
        activities: noCheckout.map((x) => x.name),
      });
    }
    if (fraud.length > 0) {
      reasons.push({
        code: "F3",
        text: `ทุจริต (ครูยืนยันแล้ว): ${fraud.join(", ")}`,
        activities: fraud,
      });
    }
  }

  return {
    rule: "sum",
    status,
    requiredHours: input.requiredHours,
    awardedHours: earned,
    leaveHours,
    baseHours,
    thresholdHours,
    earnedHours: earned,
    remedialHours: remedialEarned,
    remainingHours: remaining,
    percent,
    shortHours,
    reasons,
    activities: rows,
  };
}

/** คะแนนจากการเข้าร่วม 1 ครั้ง (เช็กอิน + เช็กเอาต์ครบ) พร้อมโบนัส */
export function attendancePoints(opts: {
  basePoints: number;
  onTime: boolean;
  previousStreak: number;
  onTimeBonus: { enabled: boolean; points: number };
  streakBonus: { enabled: boolean; streak: number; points: number };
}): { entries: { source: "attendance" | "ontime_bonus" | "streak_bonus"; points: number; reason: string }[]; newStreak: number } {
  const entries: { source: "attendance" | "ontime_bonus" | "streak_bonus"; points: number; reason: string }[] = [];
  if (opts.basePoints > 0) {
    entries.push({ source: "attendance", points: opts.basePoints, reason: "เข้าร่วมกิจกรรมครบ (เช็กอิน + เช็กเอาต์)" });
  }
  const newStreak = opts.onTime ? opts.previousStreak + 1 : 0;
  if (opts.onTime && opts.onTimeBonus.enabled && opts.onTimeBonus.points > 0) {
    entries.push({ source: "ontime_bonus", points: opts.onTimeBonus.points, reason: "โบนัสตรงเวลา" });
  }
  if (
    opts.onTime &&
    opts.streakBonus.enabled &&
    opts.streakBonus.streak > 0 &&
    opts.streakBonus.points > 0 &&
    newStreak % opts.streakBonus.streak === 0
  ) {
    entries.push({
      source: "streak_bonus",
      points: opts.streakBonus.points,
      reason: `โบนัสตรงเวลาต่อเนื่อง ${opts.streakBonus.streak} ครั้ง`,
    });
  }
  return { entries, newStreak };
}

/** จำนวนครั้งที่ตรงเวลาต่อเนื่อง นับใหม่จากประวัติการเช็กเอาต์ที่เหลืออยู่ (ใช้หลังลบผลการเช็กอิน) */
export function onTimeStreakOf(records: { outAt: number; onTime: boolean; fraud: boolean }[]): number {
  let n = 0;
  for (const r of [...records].sort((x, y) => y.outAt - x.outAt)) {
    if (!r.onTime || r.fraud) break;
    n++;
  }
  return n;
}
