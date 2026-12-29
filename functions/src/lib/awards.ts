import type { ActivityState, EvalActivityRow, ResultStatus } from "./evaluation";
import { fail } from "./errors";
import { num, obj, oneOf, str } from "./validate";
import { round2 } from "./time";

/**
 * คะแนนห้องเรียนและการคัดเลือกผู้มีผลงานดีเด่นด้านกิจกรรมของแต่ละภาคเรียน (คำนวณล้วน ไม่อ่านฐานข้อมูล)
 *
 * คะแนนเต็ม 100 ทุกประเภท = Σ (ร้อยละของแต่ละข้อ × น้ำหนัก) · ข้อที่ยังไม่มีข้อมูลไม่นำมาคิด แล้วเฉลี่ยน้ำหนักที่เหลือให้เต็ม 100
 * ลาที่อนุมัติไม่นับเป็นกิจกรรมที่ต้องเข้า · กิจกรรมซ่อมไม่นับซ้ำ (ใช้ผลของวันจัดจริง)
 * ระบบ "เสนอชื่อ" ตามโควตาเท่านั้น ผู้อนุมัติรางวัลคือฝ่ายกิจการนักเรียน
 */
export const AWARD_KINDS = ["room", "student", "advisor", "organizer"] as const;
export type AwardKind = (typeof AWARD_KINDS)[number];
export type AwardScope = "class" | "grade" | "school";

export interface AwardRules {
  /** จัดกิจกรรม (ที่ต้องเข้าร่วม) อย่างน้อยเท่านี้จึงจัดอันดับ */
  minActivities: number;
  /** ห้องเข้าร่วมตั้งแต่ร้อยละเท่านี้ ถือว่ากิจกรรมนั้นเข้าร่วมดี (ใช้คิดความสม่ำเสมอ) */
  steadyPercent: number;
  /** คะแนนต่ำกว่านี้ระบบไม่เสนอชื่อ */
  minScore: number;
  weights: Record<AwardKind, Record<string, number>>;
  quota: Record<AwardKind, { scope: AwardScope; count: number }>;
  titles: Record<AwardKind, string>;
}

/** ข้อที่ใช้คิดคะแนนของแต่ละประเภท (ลำดับ = ลำดับที่แสดง) */
export const METRICS: Record<AwardKind, readonly string[]> = {
  room: ["join", "steady", "full", "onTime"],
  student: ["join", "full", "onTime", "points"],
  advisor: ["room", "pass", "register"],
  organizer: ["join", "full", "load", "photo"],
};
const SCOPES: Record<AwardKind, readonly AwardScope[]> = { room: ["grade", "school"], student: ["class", "grade", "school"], advisor: ["grade", "school"], organizer: ["school"] };

export const DEFAULT_AWARD_RULES: AwardRules = {
  minActivities: 3,
  steadyPercent: 80,
  minScore: 80,
  weights: {
    room: { join: 40, steady: 30, full: 20, onTime: 10 },
    student: { join: 40, full: 25, onTime: 15, points: 20 },
    advisor: { room: 60, pass: 20, register: 20 },
    organizer: { join: 35, full: 25, load: 30, photo: 10 },
  },
  quota: { room: { scope: "grade", count: 1 }, student: { scope: "class", count: 1 }, advisor: { scope: "grade", count: 1 }, organizer: { scope: "school", count: 3 } },
  titles: { room: "ห้องเรียนดีเด่นด้านกิจกรรม", student: "นักเรียนดีเด่นด้านกิจกรรม", advisor: "ครูที่ปรึกษาดีเด่นด้านกิจกรรม", organizer: "ครูผู้จัดกิจกรรมดีเด่น" },
};

const KIND_LABEL: Record<AwardKind, string> = { room: "ห้องเรียน", student: "นักเรียน", advisor: "ครูที่ปรึกษา", organizer: "ครูผู้จัดกิจกรรม" };

export function validateAwardRules(v: unknown): AwardRules {
  const d = obj(v);
  const [weights, quota, titles] = [obj(d.weights), obj(d.quota), obj(d.titles)];
  const out = {
    minActivities: num(d.minActivities, "จำนวนกิจกรรมขั้นต่ำ", { min: 1, max: 50, int: true }),
    steadyPercent: num(d.steadyPercent, "เกณฑ์เข้าร่วมดีของห้อง (%)", { min: 1, max: 100 }),
    minScore: num(d.minScore, "คะแนนขั้นต่ำที่เสนอชื่อ", { min: 0, max: 100 }),
    weights: {},
    quota: {},
    titles: {},
  } as AwardRules;
  for (const k of AWARD_KINDS) {
    const label = KIND_LABEL[k];
    const w = obj(weights[k]);
    out.weights[k] = Object.fromEntries(METRICS[k].map((m) => [m, num(w[m], `น้ำหนักคะแนน${label}`, { min: 0, max: 100 })]));
    const sum = round2(Object.values(out.weights[k]).reduce((a, b) => a + b, 0));
    if (sum !== 100) fail("invalid-argument", `น้ำหนักคะแนน${label}ต้องรวมกันได้ 100 (ขณะนี้ ${sum})`);
    const q = obj(quota[k]);
    out.quota[k] = { scope: oneOf(q.scope, SCOPES[k], `ขอบเขตการคัดเลือก${label}`), count: num(q.count, `จำนวนรางวัล${label}`, { min: 1, max: 50, int: true }) };
    out.titles[k] = str(titles[k], `ชื่อรางวัล${label}`, { max: 120 });
  }
  return out;
}

/** ค่าที่บันทึกไว้ (ช่องที่ยังไม่เคยตั้งใช้ค่าเริ่มต้น) */
export function awardRulesOf(saved: Partial<AwardRules> | undefined): AwardRules {
  const out = structuredClone(DEFAULT_AWARD_RULES);
  if (!saved) return out;
  for (const k of ["minActivities", "steadyPercent", "minScore"] as const) out[k] = saved[k] ?? out[k];
  for (const k of AWARD_KINDS) {
    out.weights[k] = { ...out.weights[k], ...saved.weights?.[k] };
    out.quota[k] = { ...out.quota[k], ...saved.quota?.[k] };
    out.titles[k] = saved.titles?.[k] ?? out.titles[k];
  }
  return out;
}

// ---------------- ข้อมูลนำเข้า ----------------

export interface ResultInput {
  studentId: string;
  studentName: string;
  classId: string;
  gradeLevel: number;
  number: number;
  status: ResultStatus;
  points: number;
  activities: EvalActivityRow[];
}
export interface ActivityInput {
  id: string;
  targets: string[];
  isRemedial: boolean;
  closed: boolean;
  owners: string[];
  photos: number;
  /** ยอดรวมทั้งกิจกรรม: ต้องเข้า / มา / ได้ชั่วโมงครบ */
  totals: { e: number; a: number; c: number };
}
export interface TeacherInput {
  id: string;
  name: string;
  position: string;
  department: string;
  homeroomClasses: string[];
}
/** การลงทะเบียนใบหน้าของห้อง */
export interface RegisterInput {
  students: number;
  approved: number;
  /** ไม่ยินยอม/ถอนความยินยอม ใช้บัตร QR ตามสิทธิ์ ไม่นับเป็นผู้ที่ต้องลงทะเบียน */
  declined: number;
}

// ---------------- ผลลัพธ์ ----------------

/** few = กิจกรรมยังไม่ถึงขั้นต่ำ · fraud = มีทุจริต · hours = ไม่ผ่าน/เสี่ยงไม่ผ่านเกณฑ์ชั่วโมง · low = คะแนนต่ำกว่าที่กำหนด */
export type OutReason = "few" | "fraud" | "hours" | "low";
interface Ranked {
  id: string;
  name: string;
  score: number;
  /** ร้อยละของแต่ละข้อ (null = ยังไม่มีข้อมูล) */
  parts: Record<string, number | null>;
  /** อันดับทั้งโรงเรียน ในระดับชั้น และในห้อง (null = ยังไม่จัดอันดับ) */
  rank: number | null;
  gradeRank: number | null;
  classRank?: number | null;
  out: OutReason | null;
  /** ระบบเสนอชื่อตามโควตา (คะแนนเท่ากันเสนอพร้อมกัน) */
  proposed: boolean;
  grade: number;
}
export interface RoomRow extends Ranked {
  students: number;
  /** จำนวนกิจกรรมที่ทั้งห้องต้องเข้าร่วม และจำนวนที่เข้าร่วมดี */
  acts: number;
  goodActs: number;
  expected: number;
  came: number;
}
export interface StudentRow extends Ranked {
  classId: string;
  number: number;
  acts: number;
  came: number;
  done: number;
  onTime: number;
  points: number;
}
export interface AdvisorRow extends Ranked {
  rooms: string[];
}
export interface OrganizerRow extends Ranked {
  department: string;
  acts: number;
  expected: number;
  came: number;
}
export interface AwardScores {
  room: RoomRow[];
  student: StudentRow[];
  advisor: AdvisorRow[];
  organizer: OrganizerRow[];
}

const pct = (n: number, d: number): number | null => (d > 0 ? round2((n / d) * 100) : null);

/** คะแนนรวม 0–100 · ข้อที่ยังไม่มีข้อมูลไม่นำมาคิด */
export function weighted(parts: Record<string, number | null>, weights: Record<string, number>): number {
  let total = 0;
  let used = 0;
  for (const [k, w] of Object.entries(weights)) {
    const p = parts[k];
    if (p === null || p === undefined) continue;
    total += p * w;
    used += w;
  }
  return used > 0 ? round2(total / used) : 0;
}

/** เรียงคะแนนมากไปน้อย คะแนนเท่ากันได้อันดับเดียวกัน (1, 1, 3) */
function rankBy<T extends { score: number }>(list: T[], put: (row: T, rank: number) => void): void {
  const sorted = [...list].sort((a, b) => b.score - a.score);
  sorted.forEach((row, i) => {
    let first = i;
    while (first > 0 && sorted[first - 1].score === row.score) first--;
    put(row, first + 1);
  });
}
function groupsOf<T>(list: T[], key: (x: T) => string): T[][] {
  const m = new Map<string, T[]>();
  for (const x of list) (m.get(key(x)) ?? m.set(key(x), []).get(key(x))!).push(x);
  return [...m.values()];
}

/** จัดอันดับและเสนอชื่อตามโควตา */
function finish<T extends Ranked & { classId?: string }>(kind: AwardKind, rows: T[], rules: AwardRules): T[] {
  const ready = rows.filter((r) => r.out !== "few");
  rankBy(ready, (r, n) => (r.rank = n));
  for (const g of groupsOf(ready, (r) => String(r.grade))) rankBy(g, (r, n) => (r.gradeRank = n));
  if (kind === "student") for (const g of groupsOf(ready, (r) => r.classId ?? "")) rankBy(g, (r, n) => (r.classRank = n));
  for (const r of ready) if (!r.out && r.score < rules.minScore) r.out = "low";
  const { scope, count } = rules.quota[kind];
  const key = (r: T) => (scope === "class" ? r.classId ?? "" : scope === "grade" ? String(r.grade) : "");
  for (const g of groupsOf(ready.filter((r) => !r.out), key)) rankBy(g, (r, n) => (r.proposed = n <= count));
  return rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.score - a.score);
}

const CAME: ActivityState[] = ["attended", "partial", "no_checkout"];
/** ผลของวันจัดกิจกรรมจริง (ก่อนนำการซ่อมมาคิด) */
const stateOnDay = (r: EvalActivityRow) => r.was ?? r.state;

export function computeAwardScores(input: {
  results: ResultInput[];
  activities: ActivityInput[];
  teachers: TeacherInput[];
  register: Record<string, RegisterInput>;
  rules: AwardRules;
}): AwardScores {
  const { rules } = input;
  const acts = new Map(input.activities.map((a) => [a.id, a]));
  // ผลที่คำนวณก่อนเวอร์ชัน 1.13.0 ไม่มีข้อมูลตรงเวลา ให้ข้ามข้อนี้ทั้งภาคเรียนจนกว่าจะคำนวณใหม่
  const knowsOnTime = input.results.some((s) => s.activities.some((a) => a.onTime !== undefined));

  const maxPoints = new Map<number, number>();
  for (const s of input.results) maxPoints.set(s.gradeLevel, Math.max(maxPoints.get(s.gradeLevel) ?? 0, s.points));

  interface RoomSum { grade: number; students: number; passed: number; judged: number; e: number; a: number; c: number; o: number; act: Map<string, { e: number; a: number }> }
  const rooms = new Map<string, RoomSum>();
  const student: StudentRow[] = [];

  for (const s of input.results) {
    const room = rooms.get(s.classId) ?? { grade: s.gradeLevel, students: 0, passed: 0, judged: 0, e: 0, a: 0, c: 0, o: 0, act: new Map() };
    rooms.set(s.classId, room);
    room.students++;
    if (s.status !== "in_progress") room.judged++;
    if (s.status === "pass" || s.status === "pass_remedial") room.passed++;

    let [e, a, c, o] = [0, 0, 0, 0];
    let fraud = false;
    for (const x of s.activities) {
      const st = stateOnDay(x);
      if (st === "fraud") fraud = true;
      if (x.remedial || st === "upcoming" || st === "leave") continue;
      const came = CAME.includes(st);
      e++;
      if (came) a++;
      if (st === "attended") c++;
      if (came && x.onTime) o++;
      // ความสม่ำเสมอของห้อง: เฉพาะกิจกรรมที่ทั้งห้องต้องเข้าร่วม (ไม่รวมที่เลือกนักเรียนเป็นรายคน)
      if (acts.get(x.id)?.targets.includes(s.classId)) {
        const cell = room.act.get(x.id) ?? { e: 0, a: 0 };
        room.act.set(x.id, { e: cell.e + 1, a: cell.a + (came ? 1 : 0) });
      }
    }
    room.e += e;
    room.a += a;
    room.c += c;
    room.o += o;
    const best = maxPoints.get(s.gradeLevel) ?? 0;
    const parts = { join: pct(a, e), full: pct(c, e), onTime: knowsOnTime ? pct(o, e) : null, points: best > 0 ? pct(Math.max(0, s.points), best) : null };
    student.push({
      id: s.studentId,
      name: s.studentName,
      classId: s.classId,
      grade: s.gradeLevel,
      number: s.number,
      acts: e,
      came: a,
      done: c,
      onTime: o,
      points: s.points,
      parts,
      score: weighted(parts, rules.weights.student),
      rank: null,
      gradeRank: null,
      classRank: null,
      out: e < rules.minActivities ? "few" : fraud ? "fraud" : s.status === "fail" || s.status === "at_risk" ? "hours" : null,
      proposed: false,
    });
  }

  const room = [...rooms].map(([id, r]): RoomRow => {
    const cells = [...r.act.values()];
    const goodActs = cells.filter((x) => (x.a / x.e) * 100 + 1e-9 >= rules.steadyPercent).length;
    const parts = { join: pct(r.a, r.e), steady: pct(goodActs, cells.length), full: pct(r.c, r.e), onTime: knowsOnTime ? pct(r.o, r.e) : null };
    return {
      id,
      name: id,
      grade: r.grade,
      students: r.students,
      acts: cells.length,
      goodActs,
      expected: r.e,
      came: r.a,
      parts,
      score: weighted(parts, rules.weights.room),
      rank: null,
      gradeRank: null,
      out: cells.length < rules.minActivities ? "few" : null,
      proposed: false,
    };
  });
  const roomRow = new Map(room.map((r) => [r.id, r]));

  const mean = (list: (number | null)[]) => {
    const known = list.filter((x): x is number => x !== null);
    return known.length ? round2(known.reduce((x, y) => x + y, 0) / known.length) : null;
  };
  const advisor = input.teachers.flatMap((t): AdvisorRow[] => {
    const mine = t.homeroomClasses.filter((c) => roomRow.has(c));
    if (!mine.length) return [];
    const parts = {
      room: mean(mine.map((c) => roomRow.get(c)!.score)),
      pass: mean(mine.map((c) => pct(rooms.get(c)!.passed, rooms.get(c)!.judged))),
      register: mean(mine.map((c) => (input.register[c] ? pct(Math.min(input.register[c].approved, input.register[c].students), input.register[c].students - input.register[c].declined) : null))),
    };
    return [
      {
        id: t.id,
        name: t.name,
        rooms: mine,
        grade: roomRow.get(mine[0])!.grade,
        parts,
        score: weighted(parts, rules.weights.advisor),
        rank: null,
        gradeRank: null,
        out: mine.every((c) => roomRow.get(c)!.out === "few") ? "few" : null,
        proposed: false,
      },
    ];
  });

  // ผู้จัดกิจกรรม: เฉพาะกิจกรรมที่ปิดแล้ว · กิจกรรมซ่อมนับเป็นภาระงาน แต่ไม่นำอัตราเข้าร่วมมาคิด (คนที่ต้องมามีไม่กี่คน)
  const closed = input.activities.filter((a) => a.closed);
  const ownedBy = (id: string) => closed.filter((a) => a.owners.includes(id));
  const most = Math.max(0, ...input.teachers.map((t) => ownedBy(t.id).length));
  const organizer = input.teachers.flatMap((t): OrganizerRow[] => {
    const mine = ownedBy(t.id);
    if (!mine.length) return [];
    const sum = mine.filter((a) => !a.isRemedial).reduce((s, a) => ({ e: s.e + a.totals.e, a: s.a + a.totals.a, c: s.c + a.totals.c }), { e: 0, a: 0, c: 0 });
    const parts = { join: pct(Math.min(sum.a, sum.e), sum.e), full: pct(Math.min(sum.c, sum.e), sum.e), load: pct(mine.length, most), photo: pct(mine.filter((a) => a.photos > 0).length, mine.length) };
    return [
      {
        id: t.id,
        name: t.name,
        department: t.department,
        grade: 0,
        acts: mine.length,
        expected: sum.e,
        came: sum.a,
        parts,
        score: weighted(parts, rules.weights.organizer),
        rank: null,
        gradeRank: null,
        out: null,
        proposed: false,
      },
    ];
  });

  return { room: finish("room", room, rules), student: finish("student", student, rules), advisor: finish("advisor", advisor, rules), organizer: finish("organizer", organizer, rules) };
}
