import { fmtNum, round2 } from "./time";
import { reviewOf, type ActivityState, type EvalActivityRow, type EvalInput, type EvalReason, type EvalResult, type ResultStatus } from "./evaluation";

/**
 * ชั่วโมงสาธารณประโยชน์แบบสัดส่วน (ใช้ตั้งแต่เวอร์ชัน 1.10.0)
 *
 *   ชั่วโมงที่ได้รับ = ชั่วโมงของชั้น × ชั่วโมงอบรมที่ผ่าน ÷ ชั่วโมงอบรมทั้งหมดที่ใช้คิด
 *
 * จำนวนกิจกรรมไม่ต้องรู้ล่วงหน้า ปลายภาคมีเท่าไรก็นำมาคิดเท่านั้น
 * - นับเฉพาะกิจกรรมที่ตั้งว่า "ใช้คิดชั่วโมงสาธารณประโยชน์" และจบแล้ว · ลาที่อนุมัติไม่นำมาคิด
 * - กิจกรรมซ่อมที่ระบุกิจกรรมเดิม: ผ่านแล้วกิจกรรมเดิมได้ชั่วโมงเต็ม
 * - กิจกรรมซ่อมทั่วไป: เพิ่มชั่วโมงที่ผ่าน แต่ไม่เพิ่มชั่วโมงที่ต้องเข้า (ไม่เกินเต็ม)
 * - ระหว่างภาคเป็น "ผลถึงตอนนี้": ถึงเกณฑ์ = ผ่าน, ต่ำกว่า = เสี่ยง · ตัดสินไม่ผ่านเมื่อประมวลผลปลายภาค ยกเว้นทุจริต
 * - ไม่มีกิจกรรมให้คิด: ไม่ให้ผ่านอัตโนมัติ (ปลายภาค = รอพิจารณา)
 */
export function evaluateShare(input: EvalInput): EvalResult {
  const rows = input.activities.map((a) => rowOf(a, input));
  applyLinkedRemedials(rows);

  const counted = rows.filter((r) => r.counts);
  const regular = counted.filter((r) => !r.remedial);
  const sum = (list: EvalActivityRow[], f: (r: EvalActivityRow) => number) => round2(list.reduce((s, r) => s + f(r), 0));
  const inState = (...states: ActivityState[]) => regular.filter((r) => states.includes(r.state));

  const leaveHours = sum(inState("leave"), (r) => r.hours);
  const remaining = input.finalized ? 0 : sum(inState("upcoming"), (r) => r.hours);
  const own = sum(inState("attended"), (r) => r.earned);
  const linked = sum(inState("remedied"), (r) => r.earned);
  const general = sum(counted.filter((r) => r.remedial && !r.remedialFor && r.state === "attended"), (r) => r.earned);

  let baseHours = sum(regular.filter((r) => r.state !== "leave" && r.state !== "upcoming"), (r) => r.hours);
  // ลาทุกกิจกรรม (หรือไม่มีกิจกรรมให้คิด) แล้วเข้ากิจกรรมซ่อมแทน: เทียบกับชั่วโมงของชั้น
  if (baseHours === 0 && general > 0) baseHours = input.requiredHours;
  const earned = round2(Math.min(baseHours, own + linked + general));
  const share = baseHours > 0 ? earned / baseHours : 0;
  const thresholdHours = round2((baseHours * input.passPercent) / 100);
  const reaches = (h: number) => baseHours > 0 && h + 1e-9 >= (baseHours * input.passPercent) / 100;
  const shortHours = reaches(earned) ? 0 : round2(Math.max(0, thresholdHours - earned));
  // ปัดลง เพื่อไม่ให้ 79.6% แสดงเป็น 80% แล้วไม่ผ่าน
  const percent = Math.floor(share * 100 + 1e-9);
  const fraud = counted.filter((r) => r.state === "fraud");

  let status: ResultStatus;
  if (fraud.length > 0) status = "fail";
  else if (baseHours === 0) status = "in_progress";
  else if (reaches(earned)) status = reaches(own) ? "pass" : "pass_remedial";
  else status = input.finalized ? "fail" : "at_risk";

  const reasons: EvalReason[] = [];
  if (status === "fail" || status === "at_risk") {
    if (baseHours > 0 && !reaches(earned)) {
      const failed = inState("absent", "partial");
      let text = `ผ่านอบรม ${fmtNum(earned)}/${fmtNum(baseHours)} ชม. (${percent}%) ไม่ถึงเกณฑ์ ${fmtNum(input.passPercent)}% ต้องซ่อมอีก ${fmtNum(shortHours)} ชม.`;
      if (failed.length > 0) text += ` กิจกรรมที่ไม่ผ่าน: ${failed.map((r) => (r.state === "partial" ? `${r.name} (${partialText(r)})` : r.name)).join(", ")}`;
      reasons.push({ code: "F1", text, activities: failed.map((r) => r.name) });
    }
    const noCheckout = inState("no_checkout");
    if (noCheckout.length > 0) {
      reasons.push({ code: "F2", text: `ไม่เช็กเอาต์: ${noCheckout.map((r) => `${r.name} (ไม่นับ ${fmtNum(r.hours)} ชม.)`).join(", ")}`, activities: noCheckout.map((r) => r.name) });
    }
    if (fraud.length > 0) {
      reasons.push({ code: "F3", text: `ทุจริต (ครูยืนยันแล้ว): ${fraud.map((r) => r.name).join(", ")}`, activities: fraud.map((r) => r.name) });
    }
  } else if (status === "in_progress" && input.finalized) {
    reasons.push({ code: "F4", text: "ไม่มีกิจกรรมที่ใช้คิดชั่วโมง (ลาทั้งหมดหรือไม่ได้อยู่ในกลุ่มเป้าหมาย) ให้ฝ่ายกิจการนักเรียนพิจารณา", activities: [] });
  }

  return {
    rule: "share",
    status,
    requiredHours: input.requiredHours,
    awardedHours: round2(input.requiredHours * share),
    leaveHours,
    baseHours,
    thresholdHours,
    earnedHours: earned,
    remedialHours: round2(linked + general),
    remainingHours: remaining,
    percent,
    shortHours,
    reasons,
    activities: rows,
  };
}

const partialText = (r: EvalActivityRow) => (r.presence == null ? "อยู่ไม่ครบตามเกณฑ์" : `อยู่ร่วม ${fmtNum(r.presence)}%`);

function rowOf(act: EvalInput["activities"][number], input: EvalInput): EvalActivityRow {
  const att = input.attendance[act.id];
  const got = round2(Math.max(0, att?.hoursEarned ?? 0));
  const inOut = !!att?.checkInAt && !!att?.checkOutAt;
  let state: ActivityState;
  if ((att?.flags ?? []).includes("fraud_confirmed")) state = "fraud";
  else if (got > 0) state = "attended"; // ลาไว้แต่มาเข้าร่วมจริง นับตามที่เข้าร่วม
  else if (input.approvedLeaves.has(act.id)) state = "leave";
  else if (inOut) state = "partial";
  else if (!act.ended) state = "upcoming";
  else state = att?.checkInAt ? "no_checkout" : "absent";
  return {
    id: act.id,
    name: act.name,
    ...(act.start ? { start: act.start } : {}),
    hours: act.hours,
    earned: state === "attended" ? Math.min(got, act.hours) : 0,
    state,
    remedial: act.isRemedial,
    counts: act.counts !== false,
    ...(act.remedialFor ? { remedialFor: act.remedialFor } : {}),
    ...(att?.checkInAt ? { onTime: att.onTime === true } : {}),
    ...(inOut ? { presence: att?.presencePercent ?? null, full: att?.full !== false, ...reviewOf(att) } : {}),
  };
}

/** ผ่านกิจกรรมซ่อมแล้ว กิจกรรมเดิมที่ขาด อยู่ไม่ครบ ไม่เช็กเอาต์ หรือลา ถือว่าผ่าน (ซ่อม) และได้ชั่วโมงเต็ม */
function applyLinkedRemedials(rows: EvalActivityRow[]): void {
  for (const r of rows) {
    if (!r.remedial || !r.remedialFor || r.state !== "attended") continue;
    const o = rows.find((x) => x.id === r.remedialFor && !x.remedial);
    if (!o || !["absent", "partial", "no_checkout", "leave"].includes(o.state)) continue;
    o.was = o.state;
    o.state = "remedied";
    o.earned = o.hours;
  }
}
