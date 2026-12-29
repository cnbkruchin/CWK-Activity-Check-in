import { describe, expect, it } from "vitest";
import type { ActivityState, EvalActivityRow } from "../../src/lib/evaluation";
// @ts-expect-error ไฟล์ JavaScript ของหน้าเว็บ
import * as web from "../../../web/src/lib/awards.js";
import { AWARD_KINDS, awardRulesOf, computeAwardScores, DEFAULT_AWARD_RULES, METRICS, rankRooms, validateAwardRules, weighted, type ActivityInput, type AwardRules, type ResultInput } from "../../src/lib/awards";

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
/** น้ำหนักที่โรงเรียนตั้งเอง ใช้ครบทั้ง 4 ข้อของวันกิจกรรม */
const own = { ...DEFAULT_AWARD_RULES.weights, student: { full: 25, review: 0, join: 40, onTime: 15, points: 20 } };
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

  it("นับเฉพาะกิจกรรมที่ปิดแล้ว (ที่กำลังจัดหน้าเว็บบวกจากยอดสด) แต่ทุจริตที่ยืนยันแล้วมีผลทันที", () => {
    const activities = [act("a"), act("b"), act("c"), act("now", undefined, { closed: false })];
    const r = run([stu("1", "m1-1", [...all("attended"), row("now", "absent")]), stu("2", "m1-2", [...all("attended"), row("now", "fraud")])], { activities });
    expect(r.room.map((x) => [x.id, x.score, x.acts, x.expected, x.done, x.onTime])).toEqual([["m1-1", 100, 3, 3, 3, 3], ["m1-2", 100, 3, 3, 3, 3]]);
    expect(r.student.find((x) => x.id === "2")).toMatchObject({ acts: 3, out: "fraud" });
  });

  it("คะแนนเท่ากัน ตัดสินด้วยการมาร่วม แล้วตรงเวลา ห้องเล็กไม่เสียเปรียบห้องใหญ่", () => {
    const w = { ...DEFAULT_AWARD_RULES.weights, room: { join: 0, steady: 100, full: 0, onTime: 0 } };
    const late = [...all("attended").slice(0, 2), row("c", "attended", { onTime: false })];
    const r = run([stu("1", "m1-1", late), stu("2", "m1-2", all("attended")), stu("3", "m1-2", all("attended")), stu("4", "m1-3", all("attended"))], {
      activities: ["a", "b", "c"].map((x) => act(x, ["m1-1", "m1-2", "m1-3"])),
      rules: rules({ weights: w }),
    });
    expect(r.room.map((x) => [x.id, x.score, x.gradeRank, x.proposed])).toEqual([["m1-2", 100, 1, true], ["m1-3", 100, 1, true], ["m1-1", 100, 3, false]]);
  });

  it("จัดอันดับใหม่เมื่อคะแนนของบางห้องเปลี่ยน: ผลเดิมไม่ค้าง", () => {
    const r = run([stu("1", "m1-1", all("attended")), stu("2", "m1-2", all("absent"))]).room;
    const next = rankRooms(r.map((x) => (x.id === "m1-2" ? { ...x, score: 100, parts: { ...x.parts, join: 100, onTime: 100 } } : { ...x, score: 60 })), rules());
    expect(next.map((x) => [x.id, x.gradeRank, x.proposed, x.out])).toEqual([["m1-2", 1, true, null], ["m1-1", 2, false, "low"]]);
  });

  it("คะแนนเท่ากันได้อันดับเดียวกัน และเสนอชื่อพร้อมกัน · อันดับแยกตามระดับชั้น", () => {
    const r = run([stu("1", "m1-1", all("attended")), stu("2", "m1-2", all("attended")), stu("3", "m2-1", [...all("attended").slice(0, 2), row("c", "attended", { onTime: false })])]);
    expect(r.room.map((x) => [x.id, x.rank, x.gradeRank, x.proposed])).toEqual([["m1-1", 1, 1, true], ["m1-2", 1, 1, true], ["m2-1", 3, 1, true]]);
  });
});

describe("นักเรียนดีเด่นด้านกิจกรรม", () => {
  it("ค่าเริ่มต้น: อยู่ร่วมกิจกรรม 70 + ร่วมประเมิน 30 ตลอดภาคเรียน", () => {
    const DAY = 86_400_000;
    const now = 100 * DAY;
    const activities = [act("a", undefined, { tracked: true }), act("b", undefined, { tracked: true }), act("c", undefined, { tracked: true }), act("old")];
    const out = (id: string, rated: boolean, days = 10) => row(id, "attended", { outAt: now - days * DAY, rated });
    const r = run(
      [
        stu("1", "m1-1", [out("a", true), out("b", true), out("c", true), out("old", false)]), // กิจกรรมก่อนมีระบบประเมินไม่นำมาหัก
        stu("2", "m1-1", [out("a", true), out("b", false), out("c", false, 3), out("old", false)]), // c ยังประเมินได้อีก 4 วัน
        stu("3", "m1-1", [out("a", false), out("b", false), row("c", "absent"), out("old", false)]),
        stu("4", "m1-1", [...["a", "b", "c", "old"].map((x) => row(x, "absent"))]),
      ],
      { activities, now },
    );
    expect(r.student.map((x) => [x.id, x.parts.full, x.parts.review, x.rated, x.toRate, x.score])).toEqual([
      ["1", 100, 100, 3, 3, 100],
      ["2", 100, 50, 1, 2, 85],
      ["3", 75, 0, 0, 2, 52.5],
      ["4", 0, null, 0, 0, 0],
    ]);
  });

  it("คะแนนเชิงบวกเทียบกับผู้ที่ได้สูงสุดในระดับชั้นเดียวกัน ช่วยแยกคนที่เข้าครบเหมือนกัน", () => {
    const r = run([stu("1", "m1-1", all("attended"), { points: 20 }), stu("2", "m1-1", all("attended"), { points: 10 }), stu("3", "m2-1", all("attended"), { points: 5 })], { rules: rules({ weights: own }) });
    expect(r.student.map((x) => [x.id, x.score, x.classRank, x.proposed])).toEqual([["1", 100, 1, true], ["3", 100, 1, true], ["2", 90, 2, false]]);
  });

  it("ทุจริต หรือยังไม่ผ่านเกณฑ์ชั่วโมง ระบบไม่เสนอ และเลื่อนคนถัดไปขึ้นมาแทน", () => {
    const r = run([
      stu("1", "m1-1", all("attended"), { status: "fail" }),
      stu("2", "m1-1", [...all("attended").slice(0, 2), row("c", "fraud")], { points: 0 }),
      stu("3", "m1-1", all("attended", { onTime: false }), { points: 9 }),
    ], { rules: rules({ weights: own }) });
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
    // ยังไม่มีกิจกรรมที่ครูต้องเช็กอินและคำขอให้พิจารณา ไม่นำ 2 ข้อนั้นมาคิด: (100×20 + 75×10) / 30
    expect(r.advisor[0]).toMatchObject({ parts: { present: null, care: null, room: 100, register: 75, pass: 50 }, score: 91.67, rank: 1, proposed: true, rooms: ["m1-1"], grade: 1 });
    expect(r.advisor[1]).toMatchObject({ rank: 1, proposed: true });
    expect(r.advisor[2]).toMatchObject({ out: "few", rank: null, parts: { register: null } });
  });

  it("ครูที่ปรึกษาร่วมของห้องเดียวกันนับเป็น 1 รางวัล ไม่ทำให้ห้องถัดไปเสียสิทธิ์ · การดูแลนักเรียนใช้ตัดสิน", () => {
    const quota = { ...DEFAULT_AWARD_RULES.quota, advisor: { scope: "grade" as const, count: 2 } };
    const care = { "m1-1": { good: 3, late: 0 }, "m1-2": { good: 1, late: 1 }, "m1-3": { good: 0, late: 2 } };
    const r = run(["m1-1", "m1-2", "m1-3"].map((c, i) => stu(String(i), c, all("attended"))), {
      activities: ["a", "b", "c"].map((x) => act(x, ["m1-1", "m1-2", "m1-3"])),
      teachers: [teacher("t1", ["m1-1"]), teacher("t2", ["m1-1"]), teacher("t3", ["m1-2"]), teacher("t4", ["m1-3"])],
      care,
      rules: rules({ quota, minScore: 0 }),
    });
    expect(r.advisor.map((x) => [x.id, x.rank, x.parts.care, x.proposed])).toEqual([["t1", 1, 100, true], ["t2", 1, 100, true], ["t3", 2, 50, true], ["t4", 3, 0, false]]);
  });

  it("ครูที่ปรึกษา: การอยู่ร่วมกิจกรรมคิดรายคน เฉพาะกิจกรรมของห้องตนที่จัดหลังมีระบบเช็กอินครู", () => {
    const activities = [act("a", ["m1-1"], { tracked: true, present: ["t1", "t2"] }), act("b", ["m1-1", "m1-2"], { tracked: true, present: ["t1"] }), act("c", ["m1-1"]), act("d", ["m1-2"], { tracked: true, present: ["t3"] }), act("fix", ["m1-1"], { tracked: true, isRemedial: true })];
    const r = run([stu("1", "m1-1", all("attended")), stu("2", "m1-2", [row("b", "attended"), row("d", "attended")])], {
      activities,
      teachers: [teacher("t1", ["m1-1"]), teacher("t2", ["m1-1"]), teacher("t3", ["m1-2"])],
      rules: rules({ minActivities: 1 }),
    });
    // ที่ปรึกษาร่วมห้องเดียวกันแต่มาไม่เท่ากัน: ได้คะแนนและอันดับต่างกัน
    expect(r.advisor.map((x) => [x.id, x.present, x.duty, x.score, x.gradeRank, x.proposed])).toEqual([["t1", 2, 2, 100, 1, true], ["t2", 1, 2, 64.29, 2, false], ["t3", 1, 2, 64.29, 2, false]]);
  });

  it("ผู้จัดกิจกรรม: จัดกิจกรรม รายงาน ส่งภาพ และผลประเมิน ข้อละ 25", () => {
    const activities = [act("a", [], { tracked: true, reported: true, rating: { n: 5, sum: 20 } }), act("b", [], { tracked: true, photos: 0 }), act("old", []), act("c", [], { owners: ["t2"], tracked: true, reported: true })];
    const r = run([], { teachers: [teacher("t1"), teacher("t2")], activities });
    expect(r.organizer.map((x) => [x.id, x.score, x.parts.load, x.parts.report, x.parts.photo, x.parts.rating, x.reports, x.toReport, x.photos])).toEqual([
      ["t2", 77.78, 33.33, 100, 100, null, 1, 1, 1],
      ["t1", 74.17, 100, 50, 66.67, 80, 1, 2, 2],
    ]);
  });

  it("ผู้จัดกิจกรรม: นับเฉพาะกิจกรรมที่ปิดแล้ว รวมผู้รับผิดชอบร่วม · กิจกรรมซ่อมนับเป็นภาระงานเท่านั้น", () => {
    const r = run([], {
      teachers: [teacher("t1"), teacher("t2"), teacher("t3")],
      activities: [act("a"), act("b", [], { owners: ["t1", "t2"], photos: 0 }), act("fix", [], { isRemedial: true, totals: { e: 100, a: 2, c: 2 } }), act("open", [], { owners: ["t3"], closed: false })],
    });
    expect(r.organizer.map((x) => [x.id, x.acts, x.parts])).toEqual([
      ["t1", 3, { join: 90, full: 80, load: 100, report: null, photo: 66.67, rating: null }],
      ["t2", 1, { join: 90, full: 80, load: 33.33, report: null, photo: 0, rating: null }],
    ]);
  });

  it("ผลประเมินจากนักเรียน: นับเฉพาะกิจกรรมที่มีผู้ประเมินตั้งแต่ 5 คน และใช้ตัดสินเมื่อคะแนนเท่ากัน", () => {
    const zero = { ...DEFAULT_AWARD_RULES.weights, organizer: { join: 40, full: 30, load: 20, photo: 10, rating: 0, report: 0 } };
    const activities = [act("a", [], { rating: { n: 10, sum: 45 } }), act("b", [], { owners: ["t2"], rating: { n: 4, sum: 20 } }), act("c", [], { owners: ["t3"], rating: { n: 5, sum: 25 } })];
    const r = run([], { teachers: [teacher("t1"), teacher("t2"), teacher("t3")], activities, rules: rules({ weights: zero }) });
    expect(r.organizer.map((x) => [x.id, x.parts.rating, x.raters, x.rank])).toEqual([["t3", 100, 5, 1], ["t1", 90, 10, 2], ["t2", null, 0, 3]]);
    expect(new Set(r.organizer.map((x) => x.score)).size).toBe(1);
  });
});

describe("เกณฑ์รางวัล", () => {
  it("หน้าเว็บใช้ค่าเริ่มต้นและข้อที่คิดคะแนนชุดเดียวกับเซิร์ฟเวอร์", () => {
    expect(web.DEFAULT_RULES).toEqual(DEFAULT_AWARD_RULES);
    expect(web.KINDS).toEqual(AWARD_KINDS);
    for (const k of AWARD_KINDS) {
      expect(Object.keys(web.METRICS[k])).toEqual(METRICS[k]);
      expect(web.TIEBREAKS[k].length).toBe(3);
    }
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
  it("เกณฑ์ที่โรงเรียนตั้งเองไว้ก่อนมีข้อใหม่: ข้อใหม่น้ำหนัก 0 ผลรวมยังเป็น 100 ตรงกันทั้งสองฝั่ง", () => {
    const old = { weights: { advisor: { room: 60, pass: 20, register: 20 }, organizer: { join: 35, full: 25, load: 30, photo: 10 } } as never };
    expect(awardRulesOf(old).weights.advisor).toEqual({ present: 0, care: 0, room: 60, register: 20, pass: 20 });
    expect(() => validateAwardRules(awardRulesOf(old))).not.toThrow();
    expect(web.rulesOf(old)).toEqual(awardRulesOf(old));
    expect(web.oldRuleKinds(old)).toEqual(["advisor", "organizer"]);
    expect(web.oldRuleKinds(DEFAULT_AWARD_RULES)).toEqual([]);
    expect(web.usedMetrics(web.rulesOf(null), "student")).toEqual([["full", "อยู่ร่วมกิจกรรม", 70], ["review", "ร่วมประเมิน", 30]]);
  });
  it("ค่าที่ยังไม่เคยตั้งใช้ค่าเริ่มต้น", () => {
    expect(awardRulesOf(undefined)).toEqual(DEFAULT_AWARD_RULES);
    expect(awardRulesOf({ minScore: 70, titles: { room: "ห้องสีขาว" } as never })).toMatchObject({ minScore: 70, minActivities: 3, titles: { room: "ห้องสีขาว", student: DEFAULT_AWARD_RULES.titles.student } });
  });
});
