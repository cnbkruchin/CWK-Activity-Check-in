import type { DocumentReference, DocumentSnapshot } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { auth, db, FieldValue, messaging, rtdb, Timestamp } from "./firebase";
import { ALUMNI_DAYS, type StudentDoc, type TeacherDoc } from "./ctx";
import { studentUid, syncStudentClaims, syncTeacherClaims } from "./claims";
import { fail } from "./errors";
import { pool } from "./pool";
import { hoursRuleOf, type SemesterDoc } from "./results";
import { assignNumbers, defaultAdvisors, defaultMove, gradeOfClass, moveError, roomOfClass, yearKey, type Move, type Seat, type YearClass } from "./schoolYear";
import { getSettings } from "./settings";
import { MAX_HOMEROOM_CLASSES } from "./teacherImport";
import { classLabel } from "./validate";

/**
 * แผนขึ้นปีการศึกษาใหม่ yearPlans/{ปีที่กำลังจะจบ}
 * เก็บเฉพาะรายการที่ต่างจากค่าเริ่มต้น ไม่มีผลกับข้อมูลจริงจนกว่าจะกดเริ่มใช้
 * - entrants/{รหัส} นักเรียนที่ยังไม่มีในระบบหรือกลับเข้าเรียน (มีค่าแฮชวันเกิดและเลขบัตร จึงอ่านได้จากเซิร์ฟเวอร์เท่านั้น)
 * - steps/{ลำดับ} รายการแก้ไขพร้อมค่าเดิม ใช้ทำต่อเมื่อหยุดกลางทางและใช้ย้อนกลับ
 */
export interface PlanDoc {
  from: number;
  to: number;
  status: "draft" | "applying" | "applied" | "undoing";
  /** JSON ของ { รหัสนักเรียน: Move } และ { ห้องปีใหม่: [รหัสครู] } */
  moves?: string;
  advisors?: string;
  term?: Term;
  stepsReady?: boolean;
  lockUntil?: number;
  progress?: { done: number; total: number };
  counts?: Counts;
  appliedAt?: Timestamp;
  appliedByName?: string;
}
export interface Term {
  startDate: string;
  endDate: string;
}
export interface Counts {
  up: number;
  repeat: number;
  grad: number;
  grad3: number;
  out: number;
  entrants: number;
}
export interface Entrant {
  studentId: string;
  prefix: string;
  firstName: string;
  lastName: string;
  classId: string;
  number: number;
  schoolEmail: string | null;
  birthDateHash: string;
  nationalIdHash: string | null;
  /** เคยเรียนที่นี่แล้วจบหรือย้ายออกไป ใช้รหัสเดิม */
  back: boolean;
  /** อาจเป็นนักเรียนเดิมที่ใช้รหัสอื่น รอผู้ดูแลระบบยืนยัน */
  same: { id: string; name: string; classId: string; sure: boolean } | null;
}

/** จัดเข้าห้องตามไฟล์ (เลขที่ 0 = ให้ระบบจัดให้) */
export const seatOf = (e: { classId: string; number: number }): Move => ({ a: "go", c: e.classId, ...(e.number ? { n: e.number } : {}) });

export const planRef = (from: number): DocumentReference => db.doc(`yearPlans/${from}`);
export const movesOf = (p: PlanDoc | undefined): Record<string, Move> => (p?.moves ? (JSON.parse(p.moves) as Record<string, Move>) : {});
export const advisorsOf = (p: PlanDoc | undefined): Record<string, string[]> => (p?.advisors ? (JSON.parse(p.advisors) as Record<string, string[]>) : {});

/** ปีที่จะขึ้น: ปีล่าสุดที่จัดกิจกรรมไปแล้ว (ปีใหม่ที่สร้างภาคเรียนไว้ล่วงหน้าแต่ยังไม่มีกิจกรรมไม่นับ) */
export async function planYear(): Promise<{ from: number; semesters: Map<string, SemesterDoc> }> {
  const [snap, busy] = await Promise.all([db.collection("semesters").get(), db.collection("yearPlans").where("status", "in", ["applying", "undoing"]).limit(1).get()]);
  const semesters = new Map(snap.docs.map((d) => [d.id, d.data() as SemesterDoc]));
  if (!busy.empty) return { from: busy.docs[0].get("from") as number, semesters };
  const open = [...semesters].filter(([, s]) => !s.frozen);
  const years = [...new Set(open.map(([, s]) => s.year))].sort((a, b) => b - a);
  if (!years.length) fail("failed-precondition", "ยังไม่มีภาคเรียนในระบบ กรุณาสร้างภาคเรียนปัจจุบันก่อน");
  if (years.length > 1 && years[1] === years[0] - 1) {
    const ids = open.filter(([, s]) => s.year === years[0]).map(([id]) => id);
    const used = await db.collection("activities").where("semesterId", "in", ids).where("status", "in", ["published", "closed"]).limit(1).get();
    if (used.empty) return { from: years[1], semesters };
  }
  return { from: years[0], semesters };
}

type PlanStudent = Pick<StudentDoc, "studentId" | "prefix" | "firstName" | "lastName" | "fullName" | "classId" | "gradeLevel" | "room" | "number" | "status" | "uid">;
export interface PlanRow {
  s: PlanStudent;
  move: Move;
  /** ผู้ดูแลระบบแก้จากค่าเริ่มต้นแล้ว */
  set: boolean;
  /** เลขที่ในห้องใหม่ */
  n: number | null;
}
export interface PlanData {
  from: number;
  to: number;
  semesters: Map<string, SemesterDoc>;
  plan: PlanDoc | undefined;
  rows: PlanRow[];
  entrants: (Entrant & { n: number })[];
  teachers: Map<string, TeacherDoc>;
  /** ครูที่ปรึกษาของห้องปีใหม่ (รวมค่าเริ่มต้น) */
  advisors: Record<string, string[]>;
  /** ครูที่ปรึกษาของห้องปีปัจจุบัน */
  advisorsNow: Record<string, string[]>;
}

/** รวมข้อมูลจริงกับรายการที่แก้ไว้ เป็นแผนฉบับเต็ม */
export async function loadPlan(): Promise<PlanData> {
  const { from, semesters } = await planYear();
  const [planSnap, stuSnap, entSnap, teaSnap] = await Promise.all([
    planRef(from).get(),
    db.collection("students").where("status", "in", ["active", "suspended"]).select("studentId", "prefix", "firstName", "lastName", "fullName", "classId", "gradeLevel", "room", "number", "status", "uid").get(),
    planRef(from).collection("entrants").get(),
    db.collection("teachers").get(),
  ]);
  const plan = planSnap.data() as PlanDoc | undefined;
  const moves = movesOf(plan);
  const students = new Map(stuSnap.docs.map((d) => [d.id, d.data() as PlanStudent]));
  const entrants: Entrant[] = [];
  for (const d of entSnap.docs) {
    const e = d.data() as Entrant;
    const s = students.get(d.id);
    // ถูกนำเข้าเป็นนักเรียนไปแล้วระหว่างทำแผน ให้ใช้ห้องตามแผน
    if (s) moves[d.id] ??= seatOf(e);
    else entrants.push(e);
  }
  const rows = [...students.values()].map((s): PlanRow => {
    const m = moves[s.studentId];
    const ok = !!m && !moveError(s.classId, m);
    return { s, move: ok ? m : defaultMove(s.classId), set: ok, n: null };
  });
  const seats: Seat[] = [
    ...rows.filter((r) => r.move.a === "go").map((r) => ({ id: r.s.studentId, classId: r.move.c!, want: r.move.n, old: r.s.number, from: r.s.classId })),
    ...entrants.map((e) => ({ id: e.studentId, classId: e.classId, want: e.number || undefined })),
  ];
  const numbers = assignNumbers(seats);
  for (const r of rows) r.n = numbers.get(r.s.studentId) ?? null;

  const teachers = new Map(teaSnap.docs.map((d) => [d.id, d.data() as TeacherDoc]));
  const advisorsNow: Record<string, string[]> = {};
  for (const [id, t] of teachers) if (t.active && t.roles.includes("homeroom")) for (const c of t.homeroomClasses ?? []) (advisorsNow[c] ??= []).push(id);
  const chosen = advisorsOf(plan);
  const targets = [...new Set([...seats.map((s) => s.classId), ...Object.keys(chosen).filter((c) => chosen[c].length)])];
  const advisors = { ...defaultAdvisors(advisorsNow, targets), ...chosen };
  for (const c of Object.keys(advisors)) advisors[c] = advisors[c].filter((id) => teachers.get(id)?.active);
  return { from, to: from + 1, semesters, plan, rows, entrants: entrants.map((e) => ({ ...e, n: numbers.get(e.studentId)! })), teachers, advisors, advisorsNow };
}

export function countPlan(d: Pick<PlanData, "rows" | "entrants">): Counts {
  const c: Counts = { up: 0, repeat: 0, grad: 0, grad3: 0, out: 0, entrants: d.entrants.length };
  for (const { s, move } of d.rows) {
    if (move.a === "go") c[gradeOfClass(move.c!) > gradeOfClass(s.classId) ? "up" : "repeat"]++;
    else if (move.a === "out") c.out++;
    else c[gradeOfClass(s.classId) === 6 ? "grad" : "grad3"]++;
  }
  return c;
}

export interface Check {
  code: string;
  text: string;
}
/** สิ่งที่ต้องทำก่อนเริ่มใช้ (block) และสิ่งที่ควรตรวจ (warn) */
export async function checkPlan(d: PlanData): Promise<{ block: Check[]; warn: Check[] }> {
  const block: Check[] = [];
  const warn: Check[] = [];
  const old = [...d.semesters].filter(([, s]) => !s.frozen && s.year <= d.from);
  const ids = old.map(([id]) => id);
  const pending = (col: string) => db.collection(col).where("status", "==", "pending").count().get().then((r) => r.data().count);
  const [live, leaves, appeals] = await Promise.all([
    ids.length ? db.collection("activities").where("semesterId", "in", ids.slice(0, 30)).where("status", "==", "published").select("name").get() : null,
    pending("leaves"),
    pending("appeals"),
  ]);
  for (const [, s] of old) {
    if (s.status !== "closed") block.push({ code: "semester", text: `ยังไม่ได้ประมวลผลปลายภาค ${s.label}` });
    else if (!s.finalizedAt) warn.push({ code: "semester", text: `${s.label} ปิดแล้วแต่ยังไม่ได้กดประมวลผลปลายภาค ผลของนักเรียนอาจยังไม่ครบ` });
  }
  if (live?.size) block.push({ code: "activities", text: `ยังมีกิจกรรมที่ไม่ได้ปิด ${live.size} รายการ: ${live.docs.slice(0, 3).map((x) => x.get("name") as string).join(", ")}${live.size > 3 ? " …" : ""}` });
  const unsure = d.entrants.filter((e) => e.same).length;
  if (unsure) block.push({ code: "same", text: `รายชื่อใหม่ ${unsure} คนอาจเป็นนักเรียนเดิม กรุณายืนยันก่อน` });
  const load = new Map<string, number>();
  for (const list of Object.values(d.advisors)) for (const id of list) load.set(id, (load.get(id) ?? 0) + 1);
  for (const [id, n] of load) if (n > MAX_HOMEROOM_CLASSES) block.push({ code: "advisors", text: `${d.teachers.get(id)?.name} เป็นครูที่ปรึกษา ${n} ห้อง (ไม่เกิน ${MAX_HOMEROOM_CLASSES} ห้อง)` });

  const wait = d.rows.filter((r) => r.move.a === "wait").length;
  if (wait) warn.push({ code: "wait", text: `นักเรียน ม.3 อีก ${wait} คนยังไม่ได้ระบุว่าเรียนต่อ ถ้าเริ่มใช้ตอนนี้จะถือว่าจบ ม.3` });
  for (const g of [1, 4]) {
    const has = d.entrants.some((e) => gradeOfClass(e.classId) === g) || (g === 4 && d.rows.some((r) => r.move.a === "go" && gradeOfClass(r.move.c!) === 4 && gradeOfClass(r.s.classId) === 3));
    if (!has) warn.push({ code: `m${g}`, text: `ยังไม่มีรายชื่อ ม.${g} ของปีการศึกษา ${d.to} (นำเข้าทีหลังที่หน้านักเรียนได้)` });
  }
  const empty = Object.entries(d.advisors).filter(([, list]) => !list.length).map(([c]) => c).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (empty.length) warn.push({ code: "advisors", text: `ห้องที่ยังไม่มีครูที่ปรึกษา: ${empty.map(classLabel).join(", ")}` });
  if (leaves + appeals) warn.push({ code: "pending", text: `มีใบลาหรือคำร้องที่ยังไม่พิจารณา ${leaves + appeals} รายการ ควรพิจารณาให้เสร็จก่อน` });
  return { block, warn };
}

// ---------- รายการแก้ไขที่ย้อนกลับได้ ----------
type Rec = Record<string, unknown>;
/** b = ค่าเดิม a = ค่าใหม่ · null = ไม่มีเอกสาร · whole = เขียนทับทั้งเอกสาร */
interface Change {
  p: string;
  b: Rec | null;
  a: Rec | null;
  whole?: boolean;
}
const DEL = { $: "del" };
const NOW = { $: "now" };

function pack(v: unknown): unknown {
  if (v instanceof Timestamp) return { $: "ts", ms: v.toMillis() };
  if (Array.isArray(v)) return v.map(pack);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, pack(x)]));
  return v;
}
function unpack(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(unpack);
  if (!v || typeof v !== "object") return v;
  const o = v as Rec;
  if (o.$ === "ts") return Timestamp.fromMillis(o.ms as number);
  if (o.$ === "del") return FieldValue.delete();
  if (o.$ === "now") return FieldValue.serverTimestamp();
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, unpack(x)]));
}

/** ค่าเดิมของฟิลด์ที่จะแก้ */
const keep = (d: DocumentSnapshot, fields: string[]): Rec => Object.fromEntries(fields.map((f) => [f, d.get(f) === undefined ? DEL : d.get(f)]));
const update = (d: DocumentSnapshot, a: Rec): Change => ({ p: d.ref.path, b: keep(d, Object.keys(a).filter((k) => k !== "updatedAt")), a });
const create = (p: string, a: Rec): Change => ({ p, b: null, a, whole: true });

async function getAll(paths: string[]): Promise<DocumentSnapshot[]> {
  const out: DocumentSnapshot[] = [];
  for (let i = 0; i < paths.length; i += 300) out.push(...(await db.getAll(...paths.slice(i, i + 300).map((p) => db.doc(p)))));
  return out;
}

const STEP_SIZE = 200;
const chunk = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** แปลงแผนเป็นรายการแก้ไขทั้งหมด เรียงตามลำดับที่ต้องทำ */
async function changesOf(d: PlanData, term: Term): Promise<Change[][]> {
  const key = `classHistory.${yearKey(d.from)}`;
  const left = await db.collection("students").where("status", "in", ["graduated", "transferred"]).get();
  const access = Timestamp.fromMillis(Date.now() + ALUMNI_DAYS * 86_400_000);
  const was = (s: PlanStudent, out = false): YearClass => ({ classId: s.classId, gradeLevel: s.gradeLevel, room: s.room, number: s.number, ...(out ? { out: true } : {}) });

  const docs = new Map((await getAll(d.rows.map((r) => `students/${r.s.studentId}`))).map((x) => [x.id, x]));
  const newClass = new Map<string, string>();
  const students = d.rows.map(({ s, move, n }): Change => {
    const doc = docs.get(s.studentId)!;
    const base = { [key]: was(s), updatedAt: NOW };
    if (move.a === "go") {
      newClass.set(s.studentId, move.c!);
      return update(doc, { ...base, classId: move.c, gradeLevel: gradeOfClass(move.c!), room: roomOfClass(move.c!), number: n });
    }
    newClass.set(s.studentId, "");
    const out = move.a === "out";
    return update(doc, {
      ...base,
      classId: "",
      status: out ? "transferred" : "graduated",
      statusReason: out ? `ย้ายออกเมื่อจบปีการศึกษา ${d.from}` : `จบ ม.${gradeOfClass(s.classId)} ปีการศึกษา ${d.from}`,
      statusAt: NOW,
      leftYear: d.from,
      accessUntil: out ? null : access,
    });
  });
  // คนที่จบหรือย้ายออกระหว่างปี: เอาออกจากห้อง เพราะห้องนั้นจะเป็นของนักเรียนรุ่นใหม่
  for (const x of left.docs) {
    const s = x.data() as StudentDoc;
    if (!s.classId) continue;
    newClass.set(x.id, "");
    students.push(update(x, { [key]: was(s, s.status === "transferred"), classId: "", leftYear: s.leftYear ?? d.from, accessUntil: s.accessUntil ?? (s.status === "graduated" && !s.leftYear ? access : null), updatedAt: NOW }));
  }

  const backs = d.entrants.filter((e) => e.back);
  const before = new Map((await getAll(backs.flatMap((e) => [`students/${e.studentId}`, `studentSecrets/${e.studentId}`]))).map((x) => [x.ref.path, x]));
  const entrants = d.entrants.flatMap((e): Change[] => {
    const info = {
      studentId: e.studentId,
      prefix: e.prefix,
      firstName: e.firstName,
      lastName: e.lastName,
      fullName: `${e.prefix}${e.firstName} ${e.lastName}`.trim(),
      classId: e.classId,
      gradeLevel: gradeOfClass(e.classId),
      room: roomOfClass(e.classId),
      number: e.n,
      status: "active",
      consent: null,
      ...(e.nationalIdHash ? { hasNationalId: true } : {}),
    };
    const secrets = { birthDateHash: e.birthDateHash, ...(e.nationalIdHash ? { nationalIdHash: e.nationalIdHash } : {}), updatedAt: NOW };
    const mail = e.schoolEmail ? [create(`emailIndex/${e.schoolEmail}`, { type: "student", studentId: e.studentId })] : [];
    const doc = before.get(`students/${e.studentId}`);
    if (!doc?.exists) {
      return [create(`students/${e.studentId}`, { ...info, schoolEmail: e.schoolEmail, personalEmail: null, boundDeviceId: null, faceStatus: "none", onTimeStreak: 0, createdAt: NOW, updatedAt: NOW }), create(`studentSecrets/${e.studentId}`, secrets), ...mail];
    }
    const sameMail = doc.get("schoolEmail") === e.schoolEmail;
    const secretDoc = before.get(`studentSecrets/${e.studentId}`)!;
    return [
      update(doc, { ...info, ...(e.schoolEmail ? { schoolEmail: e.schoolEmail } : {}), boundDeviceId: null, statusReason: "กลับเข้าเรียน", leftYear: DEL, accessUntil: DEL, updatedAt: NOW }),
      secretDoc.exists ? update(secretDoc, secrets) : create(`studentSecrets/${e.studentId}`, secrets),
      ...(sameMail ? [] : mail),
    ];
  });

  const mine = new Map<string, string[]>();
  for (const [c, list] of Object.entries(d.advisors)) for (const id of list) mine.set(id, [...(mine.get(id) ?? []), c]);
  const byRoom = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
  const teachers = [...d.teachers].flatMap(([id, t]): Change[] => {
    const hc = (mine.get(id) ?? []).sort(byRoom);
    const roles = hc.length && !t.roles.includes("homeroom") ? ["homeroom", ...t.roles] : t.roles;
    if (roles === t.roles && JSON.stringify(hc) === JSON.stringify([...(t.homeroomClasses ?? [])].sort(byRoom))) return [];
    return [{ p: `teachers/${id}`, b: { roles: t.roles, homeroomClasses: t.homeroomClasses ?? [] }, a: { roles, homeroomClasses: hc, updatedAt: NOW } }];
  });

  const people = (ids: string[]) => ids.map((id) => ({ id, name: d.teachers.get(id)?.name ?? "" })).sort((a, b) => a.name.localeCompare(b.name, "th"));
  const counts: Record<string, number> = {};
  for (const { s, move } of d.rows) if (move.a === "go") counts[move.c!] = (counts[move.c!] ?? 0) + (s.status === "active" ? 1 : 0);
  for (const e of d.entrants) counts[e.classId] = (counts[e.classId] ?? 0) + 1;
  const oldClasses = new Map((await db.collection("classes").get()).docs.map((x) => [x.id, x]));
  const next = [...new Set([...Object.keys(counts), ...Object.keys(d.advisors).filter((c) => d.advisors[c].length)])];
  const classes = next.map((c): Change => {
    const adv = people(d.advisors[c] ?? []);
    return {
      p: `classes/${c}`,
      b: oldClasses.get(c)?.data() ?? null,
      a: { classId: c, gradeLevel: gradeOfClass(c), room: roomOfClass(c), label: classLabel(c), studentCount: counts[c] ?? 0, homeroomTeachers: adv.map((x) => x.id), advisors: adv, updatedAt: NOW },
      whole: true,
    };
  });
  for (const [c, x] of oldClasses) if (!next.includes(c)) classes.push({ p: `classes/${c}`, b: x.data(), a: null, whole: true });

  // หมายเหตุของครู คำขอย้ายเครื่อง และคำขอที่ยังไม่พิจารณา ตามนักเรียนไปห้องใหม่ ครูที่ปรึกษาคนปัจจุบันจึงเห็นต่อ
  const [notes, devices, leaves, appeals] = await Promise.all([
    db.collection("notes").select("studentId", "classId").get(),
    db.collection("deviceRequests").select("studentId", "classId").get(),
    ...["leaves", "appeals"].map((c) => db.collection(c).where("status", "==", "pending").select("studentId", "classId").get()),
  ]);
  const links = [...notes.docs, ...devices.docs, ...leaves.docs, ...appeals.docs].flatMap((x): Change[] => {
    const to = newClass.get(x.get("studentId") as string);
    return to === undefined || to === x.get("classId") ? [] : [{ p: x.ref.path, b: { classId: x.get("classId") }, a: { classId: to } }];
  });

  const nowCount: Record<string, number> = {};
  for (const { s } of d.rows) if (s.status === "active") nowCount[s.classId] = (nowCount[s.classId] ?? 0) + 1;
  const pastClasses = Object.fromEntries(
    [...new Set([...Object.keys(nowCount), ...Object.keys(d.advisorsNow)])].map((c) => [c, { count: nowCount[c] ?? 0, grade: gradeOfClass(c), advisors: people(d.advisorsNow[c] ?? []) }]),
  );
  const semesters: Change[] = [...d.semesters].filter(([, s]) => !s.frozen && s.year <= d.from).map(([id]) => ({ p: `semesters/${id}`, b: { frozen: DEL }, a: { frozen: true } }));
  const last = [...d.semesters.values()].filter((s) => s.year === d.from).sort((a, b) => b.term - a.term)[0];
  const settings = await getSettings();
  const newId = `${d.to}-1`;
  const planned = d.semesters.get(newId);
  const active = [...d.semesters.values()].some((s) => s.year === d.to && s.status === "active");
  const firstTerm: Change[] = planned
    ? active
      ? []
      : [{ p: `semesters/${newId}`, b: { status: planned.status, hoursRule: planned.hoursRule ?? DEL }, a: { status: "active", hoursRule: hoursRuleOf({ ...planned, status: "active" }) } }]
    : [
        create(`semesters/${newId}`, {
          year: d.to,
          term: 1,
          label: `ภาคเรียนที่ 1/${d.to}`,
          startDate: term.startDate,
          endDate: term.endDate,
          requiredHours: last?.requiredHours ?? settings.hoursByGrade,
          passPercent: last?.passPercent ?? settings.passPercent,
          riskMarginHours: last?.riskMarginHours ?? settings.riskMarginHours,
          status: "active",
          hoursRule: "share",
          updatedAt: NOW,
        }),
      ];

  return [
    // ปิดปีเดิมก่อนย้ายนักเรียน ถ้ามีการคำนวณผลแทรกเข้ามาระหว่างนี้ ผลของปีเดิมจะไม่เปลี่ยน
    [...semesters, create(`schoolYears/${d.from}`, { year: d.from, classes: pastClasses, closedAt: NOW })],
    ...chunk(students, STEP_SIZE),
    ...chunk(entrants, STEP_SIZE),
    ...chunk(teachers, STEP_SIZE),
    ...chunk(classes, STEP_SIZE),
    ...chunk(links, STEP_SIZE),
    firstTerm,
  ].filter((x) => x.length);
}

async function clearSub(ref: DocumentReference, name: string): Promise<void> {
  await db.recursiveDelete(ref.collection(name));
}

/** บันทึกรายการแก้ไขทั้งหมดก่อนเริ่มแก้ข้อมูลจริง */
export async function writeSteps(d: PlanData, term: Term): Promise<void> {
  const ref = planRef(d.from);
  await clearSub(ref, "steps");
  const steps = await changesOf(d, term);
  for (const [i, list] of steps.entries()) await ref.collection("steps").doc(String(i).padStart(4, "0")).set({ n: i, done: false, data: JSON.stringify(list.map(pack)) });
  await ref.update({ stepsReady: true, term, counts: countPlan(d), progress: { done: 0, total: steps.length } });
}

/** ทำรายการที่ยังค้าง ทีละชุด แต่ละชุดสำเร็จทั้งชุดหรือไม่ทำเลย จึงหยุดกลางทางแล้วทำต่อได้ */
export async function runSteps(from: number, dir: "apply" | "undo"): Promise<Change[]> {
  const ref = planRef(from);
  const forward = dir === "apply";
  const steps = (await ref.collection("steps").orderBy("n", forward ? "asc" : "desc").get()).docs;
  const all: Change[] = [];
  let done = 0;
  for (const s of steps) {
    const list = JSON.parse(s.get("data") as string) as Change[];
    all.push(...list);
    done++;
    if (s.get("done") === forward) continue;
    const batch = db.batch();
    for (const c of list) {
      const [prev, next] = forward ? [c.b, c.a] : [c.a, c.b];
      if (!next) batch.delete(db.doc(c.p));
      else if (!prev || c.whole) batch.set(db.doc(c.p), unpack(next) as Rec);
      else batch.update(db.doc(c.p), unpack(next) as Rec);
    }
    batch.update(s.ref, { done: forward });
    batch.update(ref, { progress: { done, total: steps.length } });
    await batch.commit();
  }
  return all;
}

/** หัวข้อการแจ้งเตือนของห้อง ตามห้องใหม่ (ไม่ให้ได้รับแจ้งเตือนของนักเรียนรุ่นถัดไป) */
async function moveTopics(classOf: Map<string, string>): Promise<void> {
  const tokens = await db.collection("fcmTokens").get();
  const join = new Map<string, string[]>();
  const leave = new Map<string, string[]>();
  const put = (m: Map<string, string[]>, topic: string, token: string) => m.set(topic, [...(m.get(topic) ?? []), token]);
  const batches: [DocumentReference, string[]][] = [];
  for (const t of tokens.docs) {
    const cls = classOf.get(t.get("uid") as string);
    if (cls === undefined) continue;
    const now = (t.get("topics") as string[] | undefined) ?? [];
    const next = [...now.filter((x) => !x.startsWith("class_") && (cls || x !== "role_student")), ...(cls ? [`class_${cls}`] : [])];
    for (const x of now) if (!next.includes(x)) put(leave, x, t.id);
    for (const x of next) if (!now.includes(x)) put(join, x, t.id);
    batches.push([t.ref, next]);
  }
  const warn = (e: unknown) => logger.warn("ปรับหัวข้อการแจ้งเตือนไม่สำเร็จ", String(e));
  for (const [topic, ids] of leave) for (const part of chunk(ids, 1000)) await messaging().unsubscribeFromTopic(part, topic).catch(warn);
  for (const [topic, ids] of join) for (const part of chunk(ids, 1000)) await messaging().subscribeToTopic(part, topic).catch(warn);
  for (const part of chunk(batches, 400)) {
    const b = db.batch();
    for (const [ref, topics] of part) b.update(ref, { topics });
    await b.commit();
  }
}

/** ปรับสิทธิ์ของบัญชีและหัวข้อแจ้งเตือนให้ตรงกับข้อมูลใหม่ (ทำซ้ำได้) */
export async function syncAccounts(changes: Change[]): Promise<void> {
  const ids = (col: string) => [...new Set(changes.map((c) => c.p.split("/")).filter(([c]) => c === col).map(([, id]) => id))];
  const students = (await getAll(ids("students").map((id) => `students/${id}`))).filter((s) => s.exists);
  await pool(students.filter((s) => s.get("uid")), 20, async (d) => {
    const s = d.data() as StudentDoc;
    await syncStudentClaims(d.id, s);
    if (s.status !== "transferred") return;
    await rtdb.ref(`presence/${studentUid(d.id)}`).remove();
    await auth.revokeRefreshTokens(studentUid(d.id)).catch(() => undefined);
  });
  await pool((await getAll(ids("teachers").map((id) => `teachers/${id}`))).filter((t) => t.exists), 10, (t) => syncTeacherClaims(t.id, t.data() as TeacherDoc));
  await moveTopics(new Map(students.map((s) => [studentUid(s.id), (s.get("classId") as string) ?? ""])));
}

/** รหัสนักเรียนที่แผนนี้สร้างขึ้นใหม่ */
export const createdBy = (changes: Change[]): string[] => changes.filter((c) => c.b === null && c.p.startsWith("students/")).map((c) => c.p.slice(9));

const UNDO_DAYS = 30;
/** ลบรายการสำหรับย้อนกลับ (มีค่าแฮชวันเกิดของนักเรียนใหม่) เมื่อพ้นกำหนดย้อนกลับ */
export async function clearOldSteps(now: number): Promise<number> {
  const old = (await db.collection("yearPlans").where("status", "==", "applied").where("stepsReady", "==", true).get()).docs.filter((d) => ((d.get("appliedAt") as Timestamp | undefined)?.toMillis() ?? now) < now - UNDO_DAYS * 86_400_000);
  for (const d of old) {
    await clearSub(d.ref, "steps");
    await clearSub(d.ref, "entrants");
    await d.ref.update({ stepsReady: false });
  }
  return old.length;
}
