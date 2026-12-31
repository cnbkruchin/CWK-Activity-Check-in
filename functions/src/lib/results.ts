import type { DocumentSnapshot, Timestamp } from "firebase-admin/firestore";
import { db, FieldValue } from "./firebase";
import { fail } from "./errors";
import { getSettings, type AppSettings } from "./settings";
import type { StudentDoc } from "./ctx";
import { activityEnded, isTargeted, timesOf, type ActivityDoc } from "./activity";
import { evaluateStudent, statusLabel, type EvalActivity, type EvalActivityRow, type EvalAttendance, type HoursRule } from "./evaluation";
import { evaluateShare } from "./shareHours";
import { ahead, chunks, pool } from "./pool";
import { readDocs, readIn } from "./read";
import { sameContent } from "./same";
import { classLabel } from "./validate";
import { classInYear, yearKey } from "./schoolYear";
import { round2 } from "./time";

export interface SemesterDoc {
  year: number;
  term: number;
  label: string;
  startDate: string;
  endDate: string;
  requiredHours: Record<string, number>;
  passPercent: number;
  riskMarginHours: number;
  status: "active" | "closed";
  /** วิธีคิดชั่วโมงสาธารณประโยชน์ บันทึกไว้เมื่อสร้างหรือปิดภาคเรียน */
  hoursRule?: HoursRule;
  finalizedAt?: unknown;
  /** ขึ้นปีการศึกษาใหม่ไปแล้ว: รายชื่อห้องของภาคเรียนนี้ใช้ตามปีนั้น (students.classHistory) ไม่ใช่ห้องปัจจุบัน */
  frozen?: boolean;
}

/** ภาคเรียนที่ปิดไปก่อนมีสูตรสัดส่วนคงผลเดิม ที่เหลือคิดตามสัดส่วน */
export const hoursRuleOf = (s: Partial<Pick<SemesterDoc, "status" | "hoursRule">>): HoursRule => s.hoursRule ?? (s.status === "closed" ? "sum" : "share");

/** ผลรายกิจกรรมของนักเรียนแต่ละคน (original = กิจกรรมเดิมที่กิจกรรมซ่อมนี้ซ่อมให้) */
export type ActivityRows = Map<string, { row: EvalActivityRow; original?: EvalActivityRow }>;

export async function loadSemester(id: string): Promise<SemesterDoc> {
  const snap = await db.doc(`semesters/${id}`).get();
  if (!snap.exists) fail("not-found", "ไม่พบภาคเรียน");
  return snap.data() as SemesterDoc;
}

/** นักเรียนที่จะคำนวณผล · year = ปีการศึกษาที่ผ่านไปแล้ว ใช้ห้องของปีนั้น และรวมคนที่จบหรือย้ายออกไปแล้ว */
async function loadStudents(opts: { classIds?: string[]; studentIds?: string[] }, year: number | null): Promise<Map<string, StudentDoc>> {
  const out = new Map<string, StudentDoc>();
  const add = (d: DocumentSnapshot) => {
    if (!d.exists) return;
    const s = d.data() as StudentDoc;
    const then = year === null ? null : classInYear(s, year);
    if (then) out.set(d.id, { ...s, ...then });
    else if (year === null && s.status === "active") out.set(d.id, s);
  };
  const classField = year === null ? "classId" : `classHistory.${yearKey(year)}.classId`;
  const fields = ["fullName", "classId", "gradeLevel", "number", "status", ...(year === null ? [] : ["classHistory"])];
  const all = db.collection("students").select(...fields);
  if (!opts.classIds && !opts.studentIds) {
    (await (year === null ? all.where("status", "==", "active") : all.where(classField, ">", "")).get()).forEach(add);
    return out;
  }
  (await readIn(all, classField, opts.classIds ?? [])).forEach(add);
  (await readDocs((opts.studentIds ?? []).filter((x) => !out.has(x)).map((x) => `students/${x}`), fields)).forEach(add);
  return out;
}

const msOf = (v: unknown): number | null => (v as Timestamp | null | undefined)?.toMillis() ?? null;
/** ช่องของการเข้าร่วมที่ใช้คิดผล (ไม่ดึงช่องอื่นมาด้วย ข้อมูลที่ส่งข้ามเครือข่ายจึงเล็กลง) */
const ATTENDANCE_FIELDS = ["checkInAt", "checkOutAt", "hoursEarned", "presencePercent", "onTime", "ratedAt", "flags"];
/** นักเรียนเกินจำนวนนี้ อ่านทั้งชุดข้อมูลเร็วกว่าอ่านรายคน */
const FEW = 60;

/** การเข้าร่วมของนักเรียนที่ต้องคิดผล อ่านทุกกิจกรรมพร้อมกัน และข้ามกิจกรรมที่ไม่มีใครในกลุ่มนี้ต้องเข้า */
async function loadAttendance(activities: (ActivityDoc & { id: string })[], students: Map<string, StudentDoc>, settings: AppSettings): Promise<Map<string, Record<string, EvalAttendance>>> {
  const out = new Map<string, Record<string, EvalAttendance>>();
  await pool(activities, 10, async (a) => {
    const who = [...students].filter(([sid, s]) => isTargeted(a, sid, s)).map(([sid]) => sid);
    if (!who.length) return;
    const { checkOutOpen } = timesOf(a, settings);
    const col = db.collection(`activities/${a.id}/attendance`);
    const docs = who.length > FEW ? (await col.select(...ATTENDANCE_FIELDS).get()).docs : await readDocs(who.map((x) => `${col.path}/${x}`), ATTENDANCE_FIELDS);
    for (const d of docs) {
      if (!d.exists) continue;
      const checkOutAt = msOf(d.get("checkOutAt"));
      const presence = (d.get("presencePercent") as number | null | undefined) ?? null;
      const onTime = d.get("onTime") === true;
      const rec = out.get(d.id) ?? {};
      rec[a.id] = {
        checkInAt: msOf(d.get("checkInAt")),
        checkOutAt,
        hoursEarned: (d.get("hoursEarned") as number | undefined) ?? 0,
        presencePercent: presence,
        // มาในช่วงตรงเวลาแล้วอยู่จนเช็กเอาต์ ถือว่าครบ แม้เข้าหลังเวลาเริ่มไม่กี่นาที
        full: presence === null || presence >= 100 || (onTime && checkOutAt !== null && checkOutAt >= checkOutOpen),
        onTime,
        rated: !!d.get("ratedAt"),
        flags: (d.get("flags") as string[] | undefined) ?? [],
      };
      out.set(d.id, rec);
    }
  });
  return out;
}

/** คะแนนรวมของนักเรียนแต่ละคนในภาคเรียน */
async function loadPoints(semesterId: string, ids: string[]): Promise<Map<string, number>> {
  const q = db.collection("pointsLedger").where("semesterId", "==", semesterId).select("studentId", "points");
  const docs = ids.length > FEW ? (await q.get()).docs : await readIn(q, "studentId", ids);
  const out = new Map<string, number>();
  for (const d of docs) {
    const sid = d.get("studentId") as string;
    out.set(sid, (out.get(sid) ?? 0) + ((d.get("points") as number | undefined) ?? 0));
  }
  return out;
}

export type ResultRow = Record<string, unknown>;
type RecomputeOpts = { classIds?: string[]; studentIds?: string[]; finalize?: boolean; activityId?: string };
interface Recomputed {
  count: number;
  byStatus: Record<string, number>;
  rows?: ActivityRows;
}

/**
 * คำนวณผลผ่าน/ไม่ผ่านของนักเรียนในภาคเรียน แล้วบันทึกที่ results/{semesterId}_{studentId}
 * ไม่ระบุ classIds/studentIds = ประมวลผลทั้งโรงเรียน
 * activityId = ขอผลรายคนของกิจกรรมนี้กลับไปด้วย (ใช้แจ้งนักเรียนเมื่อปิดกิจกรรม)
 */
export async function recomputeResults(semesterId: string, opts: RecomputeOpts = {}): Promise<Recomputed> {
  const { count, byStatus, rows } = await recompute(semesterId, opts, false);
  return { count, byStatus, ...(rows ? { rows } : {}) };
}

/**
 * คำนวณแบบเดียวกับ recomputeResults และคืนผลของทุกคนในภาคเรียน เพื่อสรุปต่อโดยไม่ต้องอ่านซ้ำ
 * ผลที่เหมือนเดิมทุกช่องไม่ถูกเขียนซ้ำ (การปิดกิจกรรมของบางห้องและรอบกลางคืนส่วนใหญ่ผลไม่เปลี่ยน)
 */
export async function recomputeWithAll(semesterId: string, opts: RecomputeOpts = {}): Promise<Recomputed & { all: ResultRow[] }> {
  const r = await recompute(semesterId, opts, true);
  return { ...r, all: r.all ?? [] };
}

async function recompute(semesterId: string, opts: RecomputeOpts, wantAll: boolean): Promise<Recomputed & { all?: ResultRow[] }> {
  const activityQuery = ahead(db.collection("activities").where("semesterId", "==", semesterId).get());
  const leaveQuery = ahead(db.collection("leaves").where("semesterId", "==", semesterId).where("status", "==", "approved").select("studentId", "activityId").get());
  const storedQuery = wantAll ? ahead(db.collection("results").where("semesterId", "==", semesterId).get()) : null;
  const [settings, sem] = await Promise.all([getSettings(), loadSemester(semesterId)]);
  const finalized = opts.finalize || sem.status === "closed"; // ประมวลผลซ้ำหลังปิดภาคเรียนแล้ว ยังเป็นผลปลายภาค
  const rule = hoursRuleOf(sem);
  const rows: ActivityRows | undefined = opts.activityId && rule === "share" ? new Map() : undefined;
  const now = Date.now();
  const students = await loadStudents(opts, sem.frozen ? sem.year : null);
  const stored = new Map((await storedQuery)?.docs.map((d) => [d.id, d.data() as ResultRow]));
  const allRows = () => [...stored].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, r]) => r); // ลำดับเดียวกับที่อ่านจากฐานข้อมูล
  const byStatus: Record<string, number> = {};
  if (students.size === 0) return { count: 0, byStatus, all: allRows() };

  const activities = (await activityQuery).docs
    .map((d) => ({ id: d.id, ...(d.data() as ActivityDoc) }))
    .filter((a) => a.status === "published" || a.status === "closed")
    .sort((x, y) => x.start.toMillis() - y.start.toMillis());
  const [attendance, points, leaveSnap] = await Promise.all([loadAttendance(activities, students, settings), loadPoints(semesterId, [...students.keys()]), leaveQuery]);
  const leaves = new Map<string, Set<string>>();
  leaveSnap.forEach((d) => {
    const sid = d.get("studentId") as string;
    if (students.has(sid)) leaves.set(sid, (leaves.get(sid) ?? new Set<string>()).add(d.get("activityId") as string));
  });

  const plan = activities.map((a) => ({
    a,
    row: {
      id: a.id,
      name: a.name,
      start: a.start.toMillis(),
      hours: a.hours,
      isRemedial: !!a.isRemedial,
      counts: a.countsHours !== false,
      remedialFor: a.remedialFor ?? null,
      ended: activityEnded(a, settings, now),
    } satisfies EvalActivity,
  }));
  const writes: [string, ResultRow][] = [];
  for (const [sid, s] of students) {
    const r = (rule === "share" ? evaluateShare : evaluateStudent)({
      requiredHours: sem.requiredHours[String(s.gradeLevel)] ?? settings.hoursByGrade[String(s.gradeLevel)] ?? 3,
      passPercent: sem.passPercent ?? settings.passPercent,
      riskMarginHours: sem.riskMarginHours ?? settings.riskMarginHours,
      activities: plan.filter((x) => isTargeted(x.a, sid, s)).map((x) => x.row),
      attendance: attendance.get(sid) ?? {},
      approvedLeaves: leaves.get(sid) ?? new Set(),
      finalized,
    });
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const row = rows && r.activities.find((x) => x.id === opts.activityId);
    if (row) rows.set(sid, { row, original: row.remedialFor ? r.activities.find((x) => x.id === row.remedialFor) : undefined });
    const id = `${semesterId}_${sid}`;
    const next: ResultRow = {
      ...r,
      statusLabel: statusLabel(r, finalized),
      semesterId,
      studentId: sid,
      studentName: s.fullName,
      classId: s.classId,
      classLabel: classLabel(s.classId),
      gradeLevel: s.gradeLevel,
      number: s.number,
      points: round2(points.get(sid) ?? 0),
      finalized,
    };
    const old = stored.get(id);
    if (!old || !sameContent({ ...old, computedAt: null }, { ...next, computedAt: null })) writes.push([id, next]);
    if (wantAll) stored.set(id, next);
  }
  await pool(chunks(writes, 400), 4, async (part) => {
    const batch = db.batch();
    for (const [id, next] of part) batch.set(db.doc(`results/${id}`), { ...next, computedAt: FieldValue.serverTimestamp() });
    await batch.commit();
  });
  return { count: students.size, byStatus, rows, all: allRows() };
}

/** ปีของภาคเรียนที่ขึ้นปีการศึกษาใหม่ไปแล้ว (null = ปีปัจจุบัน) */
export async function frozenYear(semesterId: string): Promise<number | null> {
  const s = (await db.doc(`semesters/${semesterId}`).get()).data() as SemesterDoc | undefined;
  return s?.frozen ? s.year : null;
}

/** ปีการศึกษาปัจจุบัน: ปีของภาคเรียนที่ใช้งานอยู่ ถ้าไม่มีใช้ภาคเรียนล่าสุด */
export async function currentYear(): Promise<number> {
  const id = (await activeSemesterId()) ?? (await db.collection("semesters").orderBy("startDate", "desc").limit(1).get()).docs[0]?.id;
  return id ? (await loadSemester(id)).year : new Date().getFullYear() + 543;
}

/** หาภาคเรียนที่ใช้งานอยู่ */
export async function activeSemesterId(): Promise<string | null> {
  const snap = await db.collection("semesters").where("status", "==", "active").orderBy("startDate", "desc").limit(1).get();
  return snap.empty ? null : snap.docs[0].id;
}
