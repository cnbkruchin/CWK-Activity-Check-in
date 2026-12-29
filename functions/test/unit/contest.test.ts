import { describe, expect, it } from "vitest";
// @ts-expect-error ไฟล์ JavaScript ของหน้าเว็บ
import { phaseOf, roomBoard } from "../../../web/src/lib/contest.js";
// @ts-expect-error ไฟล์ JavaScript ของหน้าเว็บ
import * as webMerits from "../../../web/src/lib/merits.js";
import { computeAwardScores, DEFAULT_AWARD_RULES, type ActivityInput, type ResultInput } from "../../src/lib/awards";
import { careOf, workdays } from "../../src/lib/care";
import { newCode, readCode } from "../../src/lib/certRegister";
import type { ActivityState } from "../../src/lib/evaluation";
import { liveCells, type LiveAttendance } from "../../src/lib/liveCells";
import * as merits from "../../src/lib/merits";

const CLASSES = ["m1-1", "m1-2", "m1-3"];
const SIZE = 10;
const students = CLASSES.flatMap((classId) => Array.from({ length: SIZE }, (_, i) => ({ id: `${classId}/${i}`, classId })));
/** สุ่มแบบกำหนดเมล็ด ให้ผลซ้ำได้ */
const random = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
type Cast = Map<string, { state: ActivityState; onTime: boolean }>;
function cast(seed: number): Cast {
  const r = random(seed);
  const states: ActivityState[] = ["attended", "attended", "attended", "attended", "partial", "no_checkout", "absent", "leave", "fraud"];
  return new Map(students.map((s) => [s.id, { state: states[Math.floor(r() * states.length)], onTime: r() > 0.3 }]));
}
const act = (id: string): ActivityInput => ({ id, targets: CLASSES, isRemedial: false, closed: true, owners: [], photos: 0, totals: { e: 0, a: 0, c: 0 } });
const scored = (list: { id: string; cast: Cast }[]) => {
  const results = students.map((s, i): ResultInput => ({
    studentId: s.id, studentName: s.id, classId: s.classId, gradeLevel: 1, number: i, status: "pass", points: 0,
    activities: list.map((a) => {
      const { state, onTime } = a.cast.get(s.id)!;
      return { id: a.id, name: a.id, hours: 1, earned: 0, state, remedial: false, ...(["absent", "leave"].includes(state) ? {} : { onTime }) };
    }),
  }));
  const rows = computeAwardScores({ results, activities: list.map((a) => act(a.id)), teachers: [], register: {}, rules: DEFAULT_AWARD_RULES }).room;
  return { rules: DEFAULT_AWARD_RULES, counted: list.map((a) => a.id), rows: rows.map((r) => ({ ...r, name: r.id, prevRank: null })) };
};
const attendanceOf = (c: Cast): LiveAttendance[] =>
  students.flatMap((s) => {
    const { state, onTime } = c.get(s.id)!;
    if (state === "absent" || state === "leave") return [];
    return [{ studentId: s.id, classId: s.classId, checkedIn: true, onTime, hoursEarned: state === "attended" ? 1 : 0, flags: state === "fraud" ? ["fraud_confirmed"] : [] }];
  });
const cellsOf = (c: Cast) => {
  const leaves = new Map(CLASSES.map((k) => [k, new Set(students.filter((s) => s.classId === k && c.get(s.id)!.state === "leave").map((s) => s.id))]));
  return liveCells({ targets: CLASSES, picked: new Map(), counts: Object.fromEntries(CLASSES.map((k) => [k, SIZE])), leaves, attendance: attendanceOf(c) });
};
const node = (per: unknown) => ({ name: "กิจกรรมสด", inUntil: 1000, outUntil: 2000, syncedAt: 1, per });

describe("กระดานคะแนนห้องแบบเรียลไทม์", () => {
  it("เมื่อกิจกรรมจบ คะแนนสดบนหน้าเว็บเท่ากับที่เซิร์ฟเวอร์สรุปหลังปิดกิจกรรมทุกห้อง", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const [a, b, c, now] = [seed, seed + 100, seed + 200, seed + 300].map(cast);
      const before = scored([{ id: "a", cast: a }, { id: "b", cast: b }, { id: "c", cast: c }]);
      const after = scored([{ id: "a", cast: a }, { id: "b", cast: b }, { id: "c", cast: c }, { id: "d", cast: now }]);
      const board = roomBoard(before, { d: node(cellsOf(now)) }, 3000);
      const pick = (rows: { id: string }[]) => Object.fromEntries((rows as Record<string, unknown>[]).map((r) => [r.id, [r.score, r.parts, r.acts, r.goodActs, r.gradeRank, r.rank]]));
      expect(pick(board.rows)).toEqual(pick(after.rows));
      // ปิดแล้วและอยู่ในคะแนนสรุป: ยอดสดที่ยังไม่ถูกลบไม่นับซ้ำ
      expect(pick(roomBoard(after, { d: node(cellsOf(now)) }, 3000).rows)).toEqual(pick(after.rows));
    }
  });

  const base = scored(["a", "b", "c"].map((id) => ({ id, cast: new Map(students.map((s) => [s.id, { state: "attended" as const, onTime: true }])) })));
  const cell = (o: object) => ({ e: 10, a: 0, o: 0, c: 0, w: true, ...o });

  it("ก่อนปิดเช็กอิน คนที่ยังไม่มาไม่ถูกหัก · ปิดเช็กอินแล้วจึงหักพร้อมกันทุกห้อง", () => {
    const live = { d: node({ "m1-1": cell({ a: 3, o: 3 }), "m1-2": cell({ a: 10, o: 10 }), "m1-3": cell({}) }) };
    const score = (now: number) => Object.fromEntries(roomBoard(base, live, now).rows.map((r: { id: string; score: number }) => [r.id, r.score]));
    expect(score(500)).toEqual({ "m1-1": 100, "m1-2": 100, "m1-3": 100 });
    const mid = score(1500);
    expect(mid["m1-2"]).toBe(100);
    expect(mid["m1-1"]).toBeLessThan(90);
    expect(mid["m1-3"]).toBeLessThan(mid["m1-1"]);
  });

  it("คนที่ยังอยู่ในกิจกรรมไม่ถูกหักข้ออยู่ครบ จนกว่าจะปิดเช็กเอาต์", () => {
    const live = { d: node({ "m1-1": cell({ a: 10, o: 10, c: 0 }) }) };
    const full = (now: number) => roomBoard(base, live, now).rows.find((r: { id: string }) => r.id === "m1-1").parts.full;
    expect([full(500), full(1500), full(2500)]).toEqual([100, 100, 75]);
    expect([500, 1500, 2500].map((t) => phaseOf(live.d, t))).toEqual(["in", "on", "end"]);
  });

  it("อันดับขึ้นลงเทียบกับก่อนกิจกรรม · ต้นภาคเรียนยังไม่มีคะแนนสรุปก็แสดงได้", () => {
    const rows = base.rows.map((r, i) => ({ ...r, score: 90 - i, gradeRank: i + 1, came: 30 - i * 2 }));
    const board = roomBoard({ ...base, rows }, { d: node({ "m1-1": cell({}), "m1-2": cell({ a: 10, o: 10, c: 10 }), "m1-3": cell({ a: 10, o: 10, c: 10 }) }) }, 3000);
    expect(board.rows.map((r: { id: string; move: number }) => [r.id, r.move])).toEqual([["m1-2", 1], ["m1-3", 1], ["m1-1", -2]]);
    const first = roomBoard(null, { d: node({ "m1-1": cell({ a: 5, o: 5 }), "m2-1": cell({ a: 9, o: 9 }) }) }, 1500);
    expect(first.rows.map((r: { name: string; early: boolean; gradeRank: number; rank: number | null }) => [r.name, r.early, r.gradeRank, r.rank])).toEqual([["ม.1/1", true, 1, null], ["ม.2/1", true, 1, null]]);
    expect(roomBoard(null, null, 0).rows).toEqual([]);
  });

  it("คะแนนจากระบบหลังบ้านรุ่นก่อน (ไม่มียอดรวม) แสดงตามเดิม ไม่บวกยอดสด", () => {
    const old = { ...base, counted: undefined, rows: base.rows.map(({ done: _d, onTime: _o, ...r }) => ({ ...r, score: 77 })) };
    expect(roomBoard(old, { d: node({ "m1-1": cell({}) }) }, 3000).rows[0].score).toBe(77);
  });
});

describe("ยอดสดของห้อง", () => {
  const row = (studentId: string, o: Partial<LiveAttendance> = {}): LiveAttendance => ({ studentId, classId: "m1-1", checkedIn: true, onTime: true, hoursEarned: 0, flags: [], ...o });
  it("ลาแล้วมาจริงจนได้ชั่วโมงนับว่ามา · ลาแล้วยังไม่จบไม่นับ · ทุจริตนับว่าไม่มา", () => {
    const cells = liveCells({ targets: ["m1-1"], picked: new Map(), counts: { "m1-1": 5 }, leaves: new Map([["m1-1", new Set(["1", "2", "3"])]]), attendance: [row("1", { hoursEarned: 1 }), row("2"), row("4", { flags: ["fraud_confirmed"] }), row("5", { onTime: false, hoursEarned: 1 })] });
    expect(cells).toEqual({ "m1-1": { e: 3, a: 2, o: 1, c: 2, w: true } }); // 5 คน หักผู้ลา 2 และ 3
  });
  it("เลือกนักเรียนเป็นรายคน: นับเฉพาะคนที่เลือก และไม่ใช้คิดความสม่ำเสมอของห้อง", () => {
    const cells = liveCells({ targets: [], picked: new Map([["m1-1", ["1", "2"]]]), counts: {}, leaves: new Map([["m1-1", new Set(["9"])]]), attendance: [row("1"), row("7"), row("8", { classId: "m9-9" })] });
    expect(cells).toEqual({ "m1-1": { e: 2, a: 1, o: 1, c: 0, w: false } });
  });
});

describe("การดูแลนักเรียนของครูที่ปรึกษา", () => {
  const at = (s: string) => Date.parse(`${s}+07:00`);
  it("นับวันทำการ ไม่รวมเสาร์อาทิตย์และวันที่ส่งคำขอ", () => {
    expect(workdays(at("2026-12-04T20:00"), at("2026-12-04T23:00"))).toBe(0);
    expect(workdays(at("2026-12-04T20:00"), at("2026-12-09T08:00"))).toBe(3); // ศุกร์ → พุธ
    expect(workdays(at("2026-12-04T20:00"), at("2026-12-10T08:00"))).toBe(4);
  });
  it("ครูที่ปรึกษาทันเวลาได้คะแนน · เกินเวลาเสียคะแนน · ฝ่ายกิจการฯ ช่วยทันเวลาหรือยังไม่ครบกำหนดไม่นับ", () => {
    const now = at("2026-12-11T12:00"); // ศุกร์
    const req = (from: string, to: string | null, by: string | null) => ({ classId: "m1-1", at: at(from), doneAt: to && at(to), doneBy: by }) as Parameters<typeof careOf>[0][number];
    const advisors = new Map([["m1-1", new Set(["t1", "t2"])]]);
    const list = [req("2026-12-01T08:00", "2026-12-02T08:00", "t1"), req("2026-12-01T08:00", "2026-12-02T08:00", "t2"), req("2026-12-01T08:00", "2026-12-02T08:00", "affairs"), req("2026-12-01T08:00", "2026-12-09T08:00", "t1"), req("2026-12-01T08:00", null, null), req("2026-12-10T08:00", null, null)];
    expect(careOf(list, advisors, now)).toEqual({ "m1-1": { good: 2, late: 2 } });
  });
});

describe("บันทึกความดีและรหัสตรวจสอบ", () => {
  it("หน้าเว็บใช้หัวข้อ คะแนน และจำนวนจำกัดเดียวกับเซิร์ฟเวอร์", () => {
    expect(webMerits.MERIT_TYPES).toEqual(merits.MERIT_TYPES);
    expect([webMerits.MERIT_POINTS, webMerits.RATE_DAYS]).toEqual([merits.MERIT_POINTS, merits.RATE_DAYS]);
    for (const n of [0, 5, 15, 16, 200]) expect(webMerits.meritLimit(n)).toBe(merits.meritLimit(n));
    expect([0, 15, 16, 200].map(merits.meritLimit)).toEqual([3, 3, 4, 40]);
  });
  it("รหัสสุ่มไม่ซ้ำ อ่านได้แม้พิมพ์ขีด ช่องว่าง ตัวเล็ก หรืออักษรที่สับสน", () => {
    const codes = new Set(Array.from({ length: 2000 }, newCode));
    expect(codes.size).toBe(2000);
    for (const c of codes) expect(readCode(c)).toBe(c);
    expect(readCode("abcd-0123 efgh")).toBe("ABCD0123EFGH");
    expect(readCode("OIL0-0000-0000")).toBe("011000000000");
    for (const bad of ["", null, "ABC", "ABCD0123EFGHJ", "ABCD0123EFG%", "../../x"]) expect(readCode(bad)).toBeNull();
  });
});
