import type { ActivityState, EvalActivityRow, ResultStatus } from "./evaluation";
import { fail } from "./errors";
import { num, obj, oneOf, str } from "./validate";
import { RATE_DAYS } from "./merits";
import { round2 } from "./time";

/**
 * คะแนนห้องเรียนและการคัดเลือกผู้มีผลงานดีเด่นด้านกิจกรรมของแต่ละภาคเรียน (คำนวณล้วน ไม่อ่านฐานข้อมูล)
 *
 * คะแนนเต็ม 100 ทุกประเภท = Σ (ร้อยละของแต่ละข้อ × น้ำหนัก) · ข้อที่ยังไม่มีข้อมูลไม่นำมาคิด แล้วเฉลี่ยน้ำหนักที่เหลือให้เต็ม 100
 * ลาที่อนุมัติไม่นับเป็นกิจกรรมที่ต้องเข้า · กิจกรรมซ่อมไม่นับซ้ำ (ใช้ผลของวันจัดจริง)
 * นับเฉพาะกิจกรรมที่ปิดแล้ว ส่วนกิจกรรมที่กำลังจัดหน้าเว็บบวกเพิ่มจากยอดสดของแต่ละห้อง (ดู lib/roomLive.ts)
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
  student: ["full", "review", "join", "onTime", "points"],
  advisor: ["present", "care", "room", "register", "pass"],
  organizer: ["load", "report", "photo", "rating", "join", "full"],
};
/** ความเห็นนักเรียนน้อยกว่านี้ไม่นำมาคิดคะแนน และไม่แสดงข้อความ (กันเดาได้ว่าใครเป็นผู้ให้) */
export const MIN_RATERS = 5;
/** คะแนนเต็มของการประเมินกิจกรรม (ดาว) */
export const MAX_STARS = 5;
const SCOPES: Record<AwardKind, readonly AwardScope[]> = { room: ["grade", "school"], student: ["class", "grade", "school"], advisor: ["grade", "school"], organizer: ["school"] };

export const DEFAULT_AWARD_RULES: AwardRules = {
  minActivities: 3,
  steadyPercent: 80,
  minScore: 80,
  weights: {
    room: { join: 40, steady: 30, full: 20, onTime: 10 },
    student: { full: 70, review: 30, join: 0, onTime: 0, points: 0 },
    advisor: { present: 50, care: 20, room: 20, register: 10, pass: 0 },
    organizer: { load: 25, report: 25, photo: 25, rating: 25, join: 0, full: 0 },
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

/**
 * ค่าที่บันทึกไว้ (ช่องที่ยังไม่เคยตั้งใช้ค่าเริ่มต้น)
 * เกณฑ์ที่โรงเรียนตั้งเองไว้ก่อนมีข้อใหม่: ข้อใหม่มีน้ำหนัก 0 ผลรวมจึงยังเป็น 100 ตามที่ตั้งไว้
 */
export function awardRulesOf(saved: Partial<AwardRules> | undefined): AwardRules {
  const out = structuredClone(DEFAULT_AWARD_RULES);
  if (!saved) return out;
  for (const k of ["minActivities", "steadyPercent", "minScore"] as const) out[k] = saved[k] ?? out[k];
  for (const k of AWARD_KINDS) {
    const mine = saved.weights?.[k];
    if (mine) out.weights[k] = Object.fromEntries(METRICS[k].map((m) => [m, mine[m] ?? 0]));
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
  /** ผลการประเมินจากนักเรียน: จำนวนผู้ประเมิน และผลรวมดาว */
  rating?: { n: number; sum: number };
  /** จัดหลังเริ่มมีการประเมิน การเช็กอินของครูที่ปรึกษา และรายงานในระบบ (กิจกรรมก่อนหน้านั้นไม่นำ 3 ข้อนี้มาคิด) */
  tracked?: boolean;
  /** ครูที่ปรึกษาที่มาอยู่ร่วมกิจกรรม */
  present?: string[];
  /** ส่งรายงานผลการจัดกิจกรรมแล้ว */
  reported?: boolean;
}
/** ช่วงที่มีการประเมิน การเช็กอินของครูที่ปรึกษา และรายงาน: เริ่มเมื่อ since เว้นช่วงที่ปิดโมดูลนี้ (gaps) */
export interface Tracking {
  since: number;
  gaps: { from: number; to: number }[];
}
/** กิจกรรมที่จบก่อนเริ่มใช้ หรือช่วงประเมินทับกับช่วงที่ปิดโมดูล ไม่มีใครทำได้ครบ จึงไม่นำมาหักคะแนน */
export const isTracked = (end: number, t: Tracking): boolean => end > t.since && !t.gaps.some((g) => end < g.to && end + RATE_DAYS * 86_400_000 > g.from);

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

/** คำขอของนักเรียนในห้อง (ใบลา ใบหน้า ย้ายเครื่อง) ที่ครูที่ปรึกษาดูแลทันเวลา / ล่าช้า */
export interface CareInput {
  good: number;
  late: number;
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
  /** ผลรวมคน-ครั้ง: ต้องเข้า / มา / อยู่ครบ / ตรงเวลา (null = ผลรุ่นเก่าที่ยังไม่มีข้อมูล) */
  expected: number;
  came: number;
  done: number;
  onTime: number | null;
}
export interface StudentRow extends Ranked {
  classId: string;
  number: number;
  acts: number;
  came: number;
  done: number;
  onTime: number;
  points: number;
  /** กิจกรรมที่ประเมินแล้ว / ที่ต้องประเมิน (ไม่รวมที่ยังอยู่ในเวลาประเมิน) */
  rated: number;
  toRate: number;
}
export interface AdvisorRow extends Ranked {
  rooms: string[];
  /** กิจกรรมของห้องที่ครูมาอยู่ร่วม / ทั้งหมด */
  present: number;
  duty: number;
}
export interface OrganizerRow extends Ranked {
  department: string;
  acts: number;
  expected: number;
  came: number;
  /** จำนวนผู้ประเมินในกิจกรรมที่นำมาคิด */
  raters: number;
  /** กิจกรรมที่ส่งรายงานแล้ว / ที่ต้องส่ง และกิจกรรมที่แนบภาพ */
  reports: number;
  toReport: number;
  photos: number;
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

/** เกณฑ์ตัดสินเมื่อคะแนนเท่ากัน ไล่ทีละข้อ (ต้องตรงกับ TIEBREAKS ใน web/src/lib/awards.js ที่ประกาศให้นักเรียนและครูเห็น) */
const TIEBREAK: { [K in AwardKind]: (r: never) => (number | null)[] } = {
  room: (r: RoomRow) => [r.parts.join, r.parts.onTime, r.acts],
  student: (r: StudentRow) => [r.parts.onTime, r.done, r.points],
  advisor: (r: AdvisorRow) => [r.parts.present, r.parts.care, r.parts.room],
  organizer: (r: OrganizerRow) => [r.parts.rating, r.acts, r.came],
};
/** ครูที่ปรึกษาร่วมของห้องเดียวกันที่คะแนนเท่ากันทุกข้อรับรางวัลร่วมกัน จึงนับเป็น 1 รางวัล */
const unitOf = (r: Ranked & { rooms?: string[] }, keys: number[]) => (r.rooms ? `${r.rooms.join("+")}#${keys.join()}` : r.id);

/** เรียงคะแนนมากไปน้อย คะแนนเท่ากันดูเกณฑ์ตัดสิน เท่ากันทุกข้อจึงได้อันดับเดียวกัน (1, 1, 3) */
function rankBy<T extends Ranked>(list: T[], keys: (row: T) => number[], put: (row: T, rank: number) => void): void {
  const sorted = list.map((row) => ({ row, k: keys(row) })).sort((a, b) => compareKeys(a.k, b.k));
  const seen = new Set<string>();
  let rank = 0;
  sorted.forEach(({ row, k }, i) => {
    if (i === 0 || compareKeys(sorted[i - 1].k, k) !== 0) rank = seen.size + 1;
    seen.add(unitOf(row, k));
    put(row, rank);
  });
}
function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i];
  return 0;
}
function groupsOf<T>(list: T[], key: (x: T) => string): T[][] {
  const m = new Map<string, T[]>();
  for (const x of list) (m.get(key(x)) ?? m.set(key(x), []).get(key(x))!).push(x);
  return [...m.values()];
}

/** จัดอันดับและเสนอชื่อตามโควตา */
function finish<T extends Ranked & { classId?: string }>(kind: AwardKind, rows: T[], rules: AwardRules): T[] {
  const tiebreak = TIEBREAK[kind] as (r: T) => (number | null)[];
  const keys = (r: T) => [r.score, ...tiebreak(r).map((x) => x ?? -1)];
  const ready = rows.filter((r) => r.out !== "few");
  rankBy(ready, keys, (r, n) => (r.rank = n));
  for (const g of groupsOf(ready, (r) => String(r.grade))) rankBy(g, keys, (r, n) => (r.gradeRank = n));
  if (kind === "student") for (const g of groupsOf(ready, (r) => r.classId ?? "")) rankBy(g, keys, (r, n) => (r.classRank = n));
  for (const r of ready) if (!r.out && r.score < rules.minScore) r.out = "low";
  const { scope, count } = rules.quota[kind];
  const key = (r: T) => (scope === "class" ? r.classId ?? "" : scope === "grade" ? String(r.grade) : "");
  for (const g of groupsOf(ready.filter((r) => !r.out), key)) rankBy(g, keys, (r, n) => (r.proposed = n <= count));
  return rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || compareKeys(keys(a), keys(b)));
}

/** จัดอันดับห้องใหม่ทั้งหมด (ใช้เมื่อคะแนนของบางห้องเปลี่ยน) */
export function rankRooms(rows: RoomRow[], rules: AwardRules): RoomRow[] {
  return finish("room", rows.map((r) => ({ ...r, rank: null, gradeRank: null, proposed: false, out: r.acts < rules.minActivities ? "few" : null })), rules);
}

const CAME: ActivityState[] = ["attended", "partial", "no_checkout"];
/** ผลของวันจัดกิจกรรมจริง (ก่อนนำการซ่อมมาคิด) */
const stateOnDay = (r: EvalActivityRow) => r.was ?? r.state;

export function computeAwardScores(input: {
  results: ResultInput[];
  activities: ActivityInput[];
  teachers: TeacherInput[];
  register: Record<string, RegisterInput>;
  care?: Record<string, CareInput>;
  rules: AwardRules;
  now?: number;
}): AwardScores {
  const { rules, now = Date.now() } = input;
  const closed = input.activities.filter((a) => a.closed);
  const acts = new Map(closed.map((a) => [a.id, a]));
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

    let [e, a, c, o, rated, toRate] = [0, 0, 0, 0, 0, 0];
    let fraud = false;
    for (const x of s.activities) {
      const st = stateOnDay(x);
      if (st === "fraud") fraud = true;
      const act = acts.get(x.id);
      if (!act || x.remedial || st === "upcoming" || st === "leave") continue;
      const came = CAME.includes(st);
      e++;
      if (came) a++;
      if (st === "attended") c++;
      if (came && x.onTime) o++;
      // ยังไม่ประเมินแต่ยังอยู่ในเวลา: ยังไม่นับเป็นการขาดประเมิน
      if (act.tracked && came && x.outAt && (x.rated || now > x.outAt + RATE_DAYS * 86_400_000)) {
        toRate++;
        if (x.rated) rated++;
      }
      // ความสม่ำเสมอของห้อง: เฉพาะกิจกรรมที่ทั้งห้องต้องเข้าร่วม (ไม่รวมที่เลือกนักเรียนเป็นรายคน)
      if (act.targets.includes(s.classId)) {
        const cell = room.act.get(x.id) ?? { e: 0, a: 0 };
        room.act.set(x.id, { e: cell.e + 1, a: cell.a + (came ? 1 : 0) });
      }
    }
    room.e += e;
    room.a += a;
    room.c += c;
    room.o += o;
    const best = maxPoints.get(s.gradeLevel) ?? 0;
    const parts = { full: pct(c, e), review: pct(rated, toRate), join: pct(a, e), onTime: knowsOnTime ? pct(o, e) : null, points: best > 0 ? pct(Math.max(0, s.points), best) : null };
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
      rated,
      toRate,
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
      done: r.c,
      onTime: knowsOnTime ? r.o : null,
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
    // กิจกรรมที่ห้องของครูต้องเข้าร่วม (ห้องใดห้องหนึ่ง) ครูอยู่ร่วมด้วยหรือไม่
    const duty = closed.filter((a) => a.tracked && !a.isRemedial && a.targets.some((c) => mine.includes(c)));
    const present = duty.filter((a) => a.present?.includes(t.id)).length;
    const parts = {
      present: pct(present, duty.length),
      room: mean(mine.map((c) => roomRow.get(c)!.score)),
      pass: mean(mine.map((c) => pct(rooms.get(c)!.passed, rooms.get(c)!.judged))),
      register: mean(mine.map((c) => (input.register[c] ? pct(Math.min(input.register[c].approved, input.register[c].students), input.register[c].students - input.register[c].declined) : null))),
      care: mean(mine.map((c) => (input.care?.[c] ? pct(input.care[c].good, input.care[c].good + input.care[c].late) : null))),
    };
    return [
      {
        id: t.id,
        name: t.name,
        rooms: mine,
        present,
        duty: duty.length,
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
  const ownedBy = (id: string) => closed.filter((a) => a.owners.includes(id));
  const most = Math.max(0, ...input.teachers.map((t) => ownedBy(t.id).length));
  const organizer = input.teachers.flatMap((t): OrganizerRow[] => {
    const mine = ownedBy(t.id);
    if (!mine.length) return [];
    const sum = mine.filter((a) => !a.isRemedial).reduce((s, a) => ({ e: s.e + a.totals.e, a: s.a + a.totals.a, c: s.c + a.totals.c }), { e: 0, a: 0, c: 0 });
    const rated = mine.reduce((s, a) => ((a.rating?.n ?? 0) >= MIN_RATERS ? { n: s.n + a.rating!.n, sum: s.sum + a.rating!.sum } : s), { n: 0, sum: 0 });
    const toReport = mine.filter((a) => a.tracked);
    const reports = toReport.filter((a) => a.reported).length;
    const photos = mine.filter((a) => a.photos > 0).length;
    const parts = {
      load: pct(mine.length, most),
      report: pct(reports, toReport.length),
      photo: pct(photos, mine.length),
      rating: pct(rated.sum, rated.n * MAX_STARS),
      join: pct(Math.min(sum.a, sum.e), sum.e),
      full: pct(Math.min(sum.c, sum.e), sum.e),
    };
    return [
      {
        id: t.id,
        name: t.name,
        department: t.department,
        grade: 0,
        acts: mine.length,
        expected: sum.e,
        came: sum.a,
        raters: rated.n,
        reports,
        toReport: toReport.length,
        photos,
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
