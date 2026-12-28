import { describe, expect, it } from "vitest";
import { statusLabel, type EvalActivity, type EvalAttendance, type EvalInput } from "../../src/lib/evaluation";
import { outcomeOf, planAnnouncements } from "../../src/lib/outcomes";
import { hoursRuleOf } from "../../src/lib/results";
import { evaluateShare } from "../../src/lib/shareHours";

const act = (id: string, hours: number, more: Partial<EvalActivity> = {}): EvalActivity => ({ id, name: `กิจกรรม ${id}`, hours, ended: true, isRemedial: false, counts: true, ...more });
const came = (hoursEarned: number, presencePercent = 100): EvalAttendance => ({ checkInAt: 1, checkOutAt: 2, hoursEarned, presencePercent, full: presencePercent >= 100 });
const run = (activities: EvalActivity[], attendance: EvalInput["attendance"], more: Partial<EvalInput> = {}) =>
  evaluateShare({ requiredHours: 3, passPercent: 80, riskMarginHours: 1, approvedLeaves: new Set(), finalized: true, activities, attendance, ...more });

// ตัวอย่างที่ตกลงกับโรงเรียน: คุณธรรม 3 ชม. · พัฒนา 6 ชม. (อยู่ 83%) · ยาเสพติด 1 ชม. (อยู่ 50%) · กีฬาสี 2 ชม. ไม่ใช้คิด
const EXAMPLE = [act("moral", 3), act("develop", 6), act("drug", 1), act("sport", 2, { counts: false })];
const EXAMPLE_ATT = { moral: came(3), develop: came(6, 83), drug: came(0, 50), sport: came(2) };

describe("ชั่วโมงสาธารณประโยชน์แบบสัดส่วน", () => {
  it("ผ่าน 9 จาก 10 ชั่วโมงอบรม = 90% → ชั้นที่ตั้ง 3 ชม. ได้ 2.7 · ตั้ง 4 ชม. ได้ 3.6", () => {
    const r = run(EXAMPLE, EXAMPLE_ATT);
    expect(r).toMatchObject({ rule: "share", status: "pass", earnedHours: 9, baseHours: 10, percent: 90, awardedHours: 2.7, requiredHours: 3, reasons: [] });
    expect(run(EXAMPLE, EXAMPLE_ATT, { requiredHours: 4 }).awardedHours).toBe(3.6);
    expect(r.activities.map((x) => [x.id, x.state, x.earned, x.counts])).toEqual([
      ["moral", "attended", 3, true],
      ["develop", "attended", 6, true],
      ["drug", "partial", 0, true],
      ["sport", "attended", 2, false],
    ]);
  });

  it("จัดกิจกรรมมาก เข้าแค่ 3 จาก 12 ชม. ไม่ผ่าน · จัดน้อยแค่ 2 ชม. เข้าครบได้เต็ม", () => {
    const many = Array.from({ length: 12 }, (_, i) => act(`a${i}`, 1));
    const r = run(many, { a0: came(1), a1: came(1), a2: came(1) });
    expect(r).toMatchObject({ status: "fail", percent: 25, awardedHours: 0.75, shortHours: 6.6 });
    expect(run([act("x", 2)], { x: came(2) })).toMatchObject({ status: "pass", awardedHours: 3, percent: 100 });
  });

  it("ต่ำกว่าเกณฑ์: เหตุผลบอกชั่วโมงที่ต้องซ่อม และกิจกรรมที่ไม่ผ่าน", () => {
    const r = run([act("a", 3), act("b", 1), act("c", 1)], { a: came(3), b: came(0, 50), c: { checkInAt: 1, checkOutAt: null, hoursEarned: 0, flags: ["no_checkout"] } });
    expect(r.status).toBe("fail");
    expect(r.reasons).toEqual([
      { code: "F1", text: "ผ่านอบรม 3/5 ชม. (60%) ไม่ถึงเกณฑ์ 80% ต้องซ่อมอีก 1 ชม. กิจกรรมที่ไม่ผ่าน: กิจกรรม b (อยู่ร่วม 50%)", activities: ["กิจกรรม b"] },
      { code: "F2", text: "ไม่เช็กเอาต์: กิจกรรม c (ไม่นับ 1 ชม.)", activities: ["กิจกรรม c"] },
    ]);
  });

  it("79.6% แสดง 79% และไม่ผ่าน · 80% พอดีผ่าน", () => {
    const near = run([act("a", 7.96), act("b", 2.04)], { a: came(7.96) });
    expect([near.percent, near.status]).toEqual([79, "fail"]);
    expect(run([act("a", 2.4), act("b", 0.6)], { a: came(2.4) })).toMatchObject({ percent: 80, status: "pass", awardedHours: 2.4 });
  });

  it("ลาที่อนุมัติไม่นำมาคิด · ลาไว้แต่มาจริงนับตามที่เข้าร่วม", () => {
    const list = [act("a", 8), act("b", 2), act("c", 2)];
    const leave = { approvedLeaves: new Set(["c"]) };
    expect(run(list, { a: came(8) }, leave)).toMatchObject({ status: "pass", baseHours: 10, leaveHours: 2, percent: 80 });
    expect(run(list, { a: came(8), c: came(2) }, leave)).toMatchObject({ baseHours: 12, earnedHours: 10, leaveHours: 0 });
  });

  it("ซ่อมให้กิจกรรมเดิม: ผ่านแล้วกิจกรรมเดิมได้ชั่วโมงเต็ม · ซ่อมไม่ผ่านไม่เพิ่ม", () => {
    const list = [...EXAMPLE.slice(0, 2), act("drug", 4), act("fix", 1, { isRemedial: true, remedialFor: "drug" })];
    const before = run(list, { moral: came(3), develop: came(6) });
    expect(before).toMatchObject({ status: "fail", percent: 69 });
    const after = run(list, { moral: came(3), develop: came(6), fix: came(1) });
    expect(after).toMatchObject({ status: "pass_remedial", baseHours: 13, earnedHours: 13, awardedHours: 3, remedialHours: 4 });
    expect(after.activities.find((x) => x.id === "drug")).toMatchObject({ state: "remedied", earned: 4 });
    expect(run(list, { moral: came(3), develop: came(6), fix: came(0, 40) })).toMatchObject({ status: "fail", percent: 69 });
    // ผ่านกิจกรรมเดิมอยู่แล้ว มาซ่อมอีกไม่ได้ชั่วโมงเพิ่ม
    expect(run(list, { moral: came(3), drug: came(4), fix: came(1) })).toMatchObject({ earnedHours: 7, remedialHours: 0 });
  });

  it("กิจกรรมซ่อมทั่วไป: เพิ่มชั่วโมงที่ผ่าน ไม่เพิ่มชั่วโมงที่ต้องเข้า และไม่เกินเต็ม", () => {
    const list = [act("a", 9), act("b", 3), act("r", 1, { isRemedial: true })];
    expect(run(list, { a: came(9) })).toMatchObject({ status: "fail", percent: 75, shortHours: 0.6 });
    expect(run(list, { a: came(9), r: came(1) })).toMatchObject({ status: "pass_remedial", baseHours: 12, earnedHours: 10, awardedHours: 2.5 });
    expect(run(list, { a: came(9), b: came(3), r: came(1) })).toMatchObject({ status: "pass", earnedHours: 12, awardedHours: 3 });
  });

  it("ระหว่างภาค: ถึงเกณฑ์ = ผ่านถึงตอนนี้ ต่ำกว่า = เสี่ยง ยังไม่ตัดสินไม่ผ่าน กิจกรรมที่ยังไม่ถึงไม่นำมาคิด", () => {
    const list = [act("a", 1), act("b", 1), act("next", 5, { ended: false })];
    const now = { finalized: false };
    const ok = run(list, { a: came(1), b: came(1) }, now);
    expect(ok).toMatchObject({ status: "pass", baseHours: 2, remainingHours: 5 });
    const low = run(list, {}, now);
    expect(low).toMatchObject({ status: "at_risk", percent: 0 });
    expect([statusLabel(ok, false), statusLabel(ok, true), statusLabel(low, false)]).toEqual(["ผ่าน ถึงตอนนี้", "ผ่าน", "เสี่ยง"]);
  });

  it("ไม่มีกิจกรรมให้คิดหรือลาทั้งหมด: ไม่ให้ผ่านอัตโนมัติ · เข้ากิจกรรมซ่อมแทนเทียบกับชั่วโมงของชั้น", () => {
    const none = run([act("a", 3)], {}, { approvedLeaves: new Set(["a"]) });
    expect(none).toMatchObject({ status: "in_progress", awardedHours: 0, percent: 0 });
    expect(none.reasons[0].code).toBe("F4");
    expect(statusLabel(none, true)).toBe("รอพิจารณา");
    expect(run([], {}, { finalized: false })).toMatchObject({ status: "in_progress", reasons: [] });
    const instead = run([act("a", 3), act("r", 3, { isRemedial: true })], { r: came(3) }, { approvedLeaves: new Set(["a"]) });
    expect(instead).toMatchObject({ status: "pass_remedial", awardedHours: 3 });
  });

  it("ทุจริตที่ครูยืนยัน = ไม่ผ่านทันที · ในกิจกรรมที่ไม่ใช้คิดไม่กระทบชั่วโมง", () => {
    const cheat = { checkInAt: 1, checkOutAt: 2, hoursEarned: 0, flags: ["fraud_confirmed"] };
    const r = run([act("a", 9), act("b", 1)], { a: came(9), b: cheat }, { finalized: false });
    expect([r.status, r.reasons.map((x) => x.code)]).toEqual(["fail", ["F3"]]);
    expect(run([act("a", 9), act("b", 1, { counts: false })], { a: came(9), b: cheat }).status).toBe("pass");
  });

  it("ภาคเรียนที่ปิดไปแล้วใช้สูตรเดิม ภาคเรียนปัจจุบันและใหม่ใช้สูตรสัดส่วน", () => {
    expect([hoursRuleOf({ status: "closed" }), hoursRuleOf({ status: "active" }), hoursRuleOf({ status: "closed", hoursRule: "share" }), hoursRuleOf({ status: "active", hoursRule: "sum" })]).toEqual(["sum", "share", "share", "sum"]);
  });
});

describe("แจ้งผลรายคนเมื่อปิดกิจกรรม", () => {
  const rows = (activities: EvalActivity[], att: EvalInput["attendance"], more: Partial<EvalInput> = {}) => new Map(run(activities, att, more).activities.map((x) => [x.id, x]));
  const say = (r: ReturnType<typeof rows>, id: string, original?: string) => outcomeOf(r.get(id)!, original ? r.get(original) : undefined, 80)?.body ?? null;

  it("บอกว่าผ่านหรือไม่ ครบหรือไม่ และต้องซ่อมหรือไม่", () => {
    const r = rows([...EXAMPLE, act("gone", 1), act("out", 1), act("sick", 1), act("fun", 1, { counts: false })], { ...EXAMPLE_ATT, out: { checkInAt: 1, checkOutAt: null } }, { approvedLeaves: new Set(["sick"]) });
    expect(say(r, "moral")).toBe("ผ่าน เข้าร่วมครบ ได้ 3 ชม.");
    expect(say(r, "develop")).toBe("ผ่าน แต่เข้าร่วมไม่ครบ (อยู่ร่วม 83%) ได้ 6 ชม.");
    expect(say(r, "drug")).toBe("ไม่ผ่าน อยู่ร่วม 50% (เกณฑ์ 80%) ต้องซ่อมกิจกรรมนี้");
    expect(say(r, "gone")).toBe("ไม่ผ่าน เพราะขาดกิจกรรม ต้องซ่อมกิจกรรมนี้");
    expect(say(r, "out")).toBe("ไม่ผ่าน เพราะไม่ได้เช็กเอาต์ ต้องซ่อมกิจกรรมนี้ · ถ้าอยู่จนจบ ให้ยื่นคำร้อง");
    expect(say(r, "sick")).toBe("ลา (อนุมัติแล้ว) ไม่ต้องซ่อม");
    expect(say(r, "sport")).toBe("ผ่าน เข้าร่วมครบ");
    expect(say(r, "fun")).toBe("ไม่ผ่าน เพราะขาดกิจกรรม กิจกรรมนี้ไม่ใช้คิดชั่วโมงสาธารณประโยชน์ ไม่ต้องซ่อม");
  });

  it("มาตรงเวลาและเช็กเอาต์ตามเวลา ถือว่าครบ แม้เข้าหลังเวลาเริ่มไม่กี่นาที", () => {
    const r = rows([act("a", 1)], { a: { ...came(1, 92), full: true } });
    expect(say(r, "a")).toBe("ผ่าน เข้าร่วมครบ ได้ 1 ชม.");
  });

  it("กิจกรรมซ่อม: แจ้งเฉพาะคนที่ต้องซ่อม", () => {
    const list = [act("a", 2), act("fix", 1, { isRemedial: true, remedialFor: "a" })];
    expect(say(rows(list, { fix: came(1) }), "fix", "a")).toBe("ผ่านกิจกรรมซ่อม “กิจกรรม a” แล้ว นับ 2 ชม.");
    expect(say(rows(list, {}), "fix", "a")).toBe("ไม่ได้มากิจกรรมซ่อม “กิจกรรม a” ยังต้องซ่อม");
    expect(say(rows(list, { a: came(2) }), "fix", "a")).toBeNull();
    expect(say(rows(list, { a: came(2), fix: came(1) }), "fix", "a")).toBeNull();
    expect(say(rows([act("r", 1, { isRemedial: true })], {}), "r")).toBeNull();
  });

  it("ปิดครั้งแรกแจ้งทุกคน ปิดซ้ำหรือแก้ไขแจ้งเฉพาะคนที่ผลเปลี่ยน ล้างผลไม่แจ้ง", () => {
    const now = new Map([["1", { kind: "full", body: "ผ่าน" }], ["2", { kind: "absent", body: "ขาด" }], ["3", { kind: "full", body: "ผ่าน" }]]);
    const plan = (prev: Record<string, string> | null, mode: "close" | "refresh" | "cleared", reopened = false) => {
      const p = planAnnouncements(now, prev, mode, reopened);
      return [Object.fromEntries(p.send), p.store];
    };
    const all = { 1: "full", 2: "absent", 3: "full" };
    expect(plan(null, "close")).toEqual([{ ผ่าน: ["1", "3"], ขาด: ["2"] }, all]);
    expect(plan({ 1: "full", 2: "absent", 3: "absent" }, "close", true)).toEqual([{ ผ่าน: ["3"] }, all]);
    // กิจกรรมเก่าที่ไม่เคยแจ้ง: เปิดมาแก้แล้วปิด จดไว้แต่ไม่แจ้งย้อนหลัง · แก้โดยไม่เปิดไม่ทำอะไร
    expect(plan(null, "close", true)).toEqual([{}, all]);
    expect(plan(null, "refresh")).toEqual([{}, null]);
    expect(plan({ 1: "absent" }, "refresh")).toEqual([{ ผ่าน: ["1"] }, { 1: "full" }]);
    // ล้างผลแล้วจัดใหม่: ปิดรอบใหม่แจ้งทุกคน
    expect(plan(all, "cleared")).toEqual([{}, {}]);
    expect(plan({}, "close", true)[0]).toEqual({ ผ่าน: ["1", "3"], ขาด: ["2"] });
  });
});
