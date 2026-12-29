import { describe, expect, it } from "vitest";
import type { ActivityState, EvalActivityRow } from "../../src/lib/evaluation";
// @ts-expect-error ไฟล์ JavaScript ของหน้าเว็บ
import * as web from "../../../web/src/lib/awards.js";
import { AWARD_KINDS, awardRulesOf, computeAwardScores, DEFAULT_AWARD_RULES, METRICS, validateAwardRules, weighted, type ActivityInput, type AwardRules, type ResultInput } from "../../src/lib/awards";

const row = (id: string, state: ActivityState, more: Partial<EvalActivityRow> = {}): EvalActivityRow => {
  const came = ["attended", "partial", "no_checkout"].includes(state);
  return { id, name: id, hours: 1, earned: state === "attended" ? 1 : 0, state, remedial: false, ...(came ? { onTime: true } : {}), ...more };
};
const stu = (studentId: string, classId: string, activities: EvalActivityRow[], more: Partial<ResultInput> = {}): ResultInput => ({
  studentId, studentName: `นักเรียน ${studentId}`, classId, gradeLevel: Number(classId[1]), number: 1, status: "pass", points: 10, activities, ...more,
});
const act = (id: string, targets = ["m1-1", "m1-2", "m2-1"], more: Partial<ActivityInput> = {}): ActivityInput => ({ id, targets, isRemedial: false, closed: true, owners: ["t1"], photos: 1, totals: { e: 10, a: 9, c: 8 }, ...more });
const rules = (more: Partial<AwardRules> = {}): AwardRules => ({ ...structuredClone(DEFAULT_AWARD_RULES), ...more });
const run = (results: ResultInput[], more: Partial<Parameters<typeof computeAwardScores>[0]> = {}) =>
  computeAwardScores({ results, activities: ["a", "b", "c"].map((x) => act(x)), teachers: [], register: {}, rules: rules(), ...more });
const all = (state: ActivityState, more: Partial<EvalActivityRow> = {}) => ["a", "b", "c"].map((x) => row(x, state, more));

describe("คะแนนห้องเรียน", () => {
  it("มาครบ ตรงเวลา อยู่ครบทุกกิจกรรม = 100 · ขาดบางครั้งลดตามสัดส่วนของแต่ละข้อ", () => {
    const r = run([stu("1", "m1-1", all("attended")), stu("2", "m1-1", all("attended")), stu("3", "m1-2", all("attended")), stu("4", "m1-2", [row("a", "absent"), row("b", "partial"), row("c", "attended", { onTime: false })])]);
    const [first, second] = r.room;
    expect(first).toMatchObject({ id: "m1-1", score: 100, rank: 1, gradeRank: 1, acts: 3, goodActs: 3, proposed: true });
    // 6 คน-ครั้ง: มา 5 อยู่ครบ 4 ตรงเวลา 4 · กิจกรรม a มา 50% จึงเข้าร่วมดี 2 ใน 3 กิจกรรม
    expect(second.parts).toEqual({ join: 83.33, steady: 66.67, full: 66.67, onTime: 66.67 });
    expect(second).toMatchObject({ score: 73.33, rank: 2, proposed: false, out: "low", goodActs: 2 });
  });

  it("ลาที่อนุมัติไม่ทำให้ห้องเสียคะแนน · กิจกรรมซ่อมไม่นับซ้ำ และไม่ลบล้างการขาดในวันจริง", () => {
    const r = run([
      stu("1", "m1-1", [row("a", "attended"), row("b", "attended"), row("c", "leave")]),
      stu("2", "m1-2", [...all("attended").slice(0, 2), row("c", "remedied", { was: "absent" }), row("fix", "attended", { remedial: true })]),
      stu("3", "m1-1", all("attended")),
    ]);
    expect(r.room.find((x) => x.id === "m1-1")).toMatchObject({ score: 100, expected: 5, came: 5 });
    expect(r.room.find((x) => x.id === "m1-2")).toMatchObject({ expected: 3, came: 2, goodActs: 2 });
  });

  it("กิจกรรมน้อยกว่าขั้นต่ำยังไม่จัดอันดับ · กิจกรรมที่เลือกนักเรียนเป็นรายคนไม่นับเป็นกิจกรรมของห้อง", () => {
    const r = run([stu("1", "m1-1", all("attended"))], { activities: [act("a"), act("b"), act("c", [])] });
    expect(r.room[0]).toMatchObject({ acts: 2, out: "few", rank: null, gradeRank: null, proposed: false });
    expect(run([stu("1", "m1-1", all("attended"))], { activities: [act("a"), act("b"), act("c", [])], rules: rules({ minActivities: 2 }) }).room[0]).toMatchObject({ rank: 1, out: null });
  });

  it("คะแนนเท่ากันได้อันดับเดียวกัน และเสนอชื่อพร้อมกัน · อันดับแยกตามระดับชั้น", () => {
    const r = run([stu("1", "m1-1", all("attended")), stu("2", "m1-2", all("attended")), stu("3", "m2-1", [...all("attended").slice(0, 2), row("c", "attended", { onTime: false })])]);
    expect(r.room.map((x) => [x.id, x.rank, x.gradeRank, x.proposed])).toEqual([["m1-1", 1, 1, true], ["m1-2", 1, 1, true], ["m2-1", 3, 1, true]]);
  });
});

describe("นักเรียนดีเด่นด้านกิจกรรม", () => {
  it("คะแนนเชิงบวกเทียบกับผู้ที่ได้สูงสุดในระดับชั้นเดียวกัน ช่วยแยกคนที่เข้าครบเหมือนกัน", () => {
    const r = run([stu("1", "m1-1", all("attended"), { points: 20 }), stu("2", "m1-1", all("attended"), { points: 10 }), stu("3", "m2-1", all("attended"), { points: 5 })]);
    expect(r.student.map((x) => [x.id, x.score, x.classRank, x.proposed])).toEqual([["1", 100, 1, true], ["3", 100, 1, true], ["2", 90, 2, false]]);
  });

  it("ทุจริต หรือยังไม่ผ่านเกณฑ์ชั่วโมง ระบบไม่เสนอ และเลื่อนคนถัดไปขึ้นมาแทน", () => {
    const r = run([
      stu("1", "m1-1", all("attended"), { status: "fail" }),
      stu("2", "m1-1", [...all("attended").slice(0, 2), row("c", "fraud")], { points: 0 }),
      stu("3", "m1-1", all("attended", { onTime: false }), { points: 9 }),
    ]);
    const by = Object.fromEntries(r.student.map((x) => [x.id, x]));
    expect(by["1"]).toMatchObject({ out: "hours", proposed: false, rank: 1 });
    expect(by["2"]).toMatchObject({ out: "fraud", proposed: false });
    expect(by["3"]).toMatchObject({ out: null, proposed: true, classRank: 2, score: 83 });
  });

  it("เลือกเป็นรายระดับชั้นได้ · คะแนนต่ำกว่าเกณฑ์ไม่เสนอ · เข้ากิจกรรมน้อยยังไม่จัดอันดับ", () => {
    const quota = { ...DEFAULT_AWARD_RULES.quota, student: { scope: "grade" as const, count: 2 } };
    const r = run(
      [
        stu("1", "m1-1", all("attended")),
        stu("2", "m1-2", all("attended"), { points: 9 }),
        stu("3", "m1-2", all("attended"), { points: 8 }),
        stu("4", "m2-1", [row("a", "attended"), row("b", "absent"), row("c", "absent")]),
        stu("5", "m2-1", [row("a", "attended")]),
      ],
      { rules: rules({ quota }) },
    );
    expect(Object.fromEntries(r.student.map((x) => [x.id, [x.proposed, x.out]]))).toEqual({ 1: [true, null], 2: [true, null], 3: [false, null], 4: [false, "low"], 5: [false, "few"] });
  });

  it("ผลที่คำนวณก่อนมีข้อมูลตรงเวลา: ข้ามข้อตรงเวลา ไม่ให้เป็นศูนย์", () => {
    const old = all("attended").map(({ onTime: _, ...x }) => x);
    const r = run([stu("1", "m1-1", old)]);
    expect(r.student[0]).toMatchObject({ score: 100, parts: { onTime: null } });
    expect(r.room[0]).toMatchObject({ score: 100, parts: { onTime: null } });
  });
});

describe("ครูดีเด่น", () => {
  const teacher = (id: string, homeroomClasses: string[] = []) => ({ id, name: `ครู ${id}`, position: "ครู", department: "", homeroomClasses });

  it("ครูที่ปรึกษา: คะแนนห้อง + นักเรียนผ่านเกณฑ์ + การลงทะเบียน (ผู้ไม่ยินยอมไม่นับ) · ที่ปรึกษาร่วมได้เท่ากัน", () => {
    const r = run([stu("1", "m1-1", all("attended")), stu("2", "m1-1", all("attended"), { status: "at_risk" }), stu("3", "m1-2", [row("a", "attended")])], {
      teachers: [teacher("t1", ["m1-1"]), teacher("t2", ["m1-1"]), teacher("t3", ["m1-2"]), teacher("t4")],
      register: { "m1-1": { students: 10, approved: 6, declined: 2 } },
    });
    expect(r.advisor.map((x) => x.id)).toEqual(["t1", "t2", "t3"]);
    expect(r.advisor[0]).toMatchObject({ parts: { room: 100, pass: 50, register: 75 }, score: 85, rank: 1, proposed: true, rooms: ["m1-1"], grade: 1 });
    expect(r.advisor[1]).toMatchObject({ rank: 1, proposed: true });
    expect(r.advisor[2]).toMatchObject({ out: "few", rank: null, parts: { register: null } });
  });

  it("ผู้จัดกิจกรรม: นับเฉพาะกิจกรรมที่ปิดแล้ว รวมผู้รับผิดชอบร่วม · กิจกรรมซ่อมนับเป็นภาระงานเท่านั้น", () => {
    const r = run([], {
      teachers: [teacher("t1"), teacher("t2"), teacher("t3")],
      activities: [act("a"), act("b", [], { owners: ["t1", "t2"], photos: 0 }), act("fix", [], { isRemedial: true, totals: { e: 100, a: 2, c: 2 } }), act("open", [], { owners: ["t3"], closed: false })],
    });
    expect(r.organizer.map((x) => [x.id, x.acts, x.parts])).toEqual([
      ["t1", 3, { join: 90, full: 80, load: 100, photo: 66.67 }],
      ["t2", 1, { join: 90, full: 80, load: 33.33, photo: 0 }],
    ]);
  });
});

describe("เกณฑ์รางวัล", () => {
  it("หน้าเว็บใช้ค่าเริ่มต้นและข้อที่คิดคะแนนชุดเดียวกับเซิร์ฟเวอร์", () => {
    expect(web.DEFAULT_RULES).toEqual(DEFAULT_AWARD_RULES);
    expect(web.KINDS).toEqual(AWARD_KINDS);
    for (const k of AWARD_KINDS) expect(Object.keys(web.METRICS[k])).toEqual(METRICS[k]);
  });
  it("ข้อที่ยังไม่มีข้อมูลไม่นำมาคิด", () => {
    expect(weighted({ a: 80, b: null }, { a: 60, b: 40 })).toBe(80);
    expect(weighted({ a: null }, { a: 100 })).toBe(0);
  });
  it("น้ำหนักต้องรวมกันได้ 100 และค่าต้องอยู่ในช่วง", () => {
    expect(validateAwardRules(rules())).toEqual(DEFAULT_AWARD_RULES);
    const bad = rules();
    bad.weights.room.join = 50;
    expect(() => validateAwardRules(bad)).toThrow(/ห้องเรียนต้องรวมกันได้ 100 \(ขณะนี้ 110\)/);
    expect(() => validateAwardRules(rules({ quota: { ...DEFAULT_AWARD_RULES.quota, organizer: { scope: "class", count: 1 } } }))).toThrow(/ขอบเขตการคัดเลือกครูผู้จัดกิจกรรม/);
    expect(() => validateAwardRules(rules({ minActivities: 0 }))).toThrow(/ไม่น้อยกว่า 1/);
    expect(() => validateAwardRules({ ...rules(), titles: { ...DEFAULT_AWARD_RULES.titles, room: " " } })).toThrow(/ชื่อรางวัลห้องเรียน/);
  });
  it("ค่าที่ยังไม่เคยตั้งใช้ค่าเริ่มต้น", () => {
    expect(awardRulesOf(undefined)).toEqual(DEFAULT_AWARD_RULES);
    expect(awardRulesOf({ minScore: 70, titles: { room: "ห้องสีขาว" } as never })).toMatchObject({ minScore: 70, minActivities: 3, titles: { room: "ห้องสีขาว", student: DEFAULT_AWARD_RULES.titles.student } });
  });
});
