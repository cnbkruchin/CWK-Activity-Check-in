import type { DocumentSnapshot } from "firebase-admin/firestore";
import { db, FieldValue } from "./firebase";
import { fail } from "./errors";
import { getSettings } from "./settings";
import type { StudentDoc } from "./ctx";
import { activityEnded, timesOf, type ActivityDoc } from "./activity";
import { evaluateStudent, statusLabel, type EvalActivity, type EvalActivityRow, type EvalAttendance, type HoursRule } from "./evaluation";
import { evaluateShare } from "./shareHours";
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

/** นักเรียนที่จะคำนวณผล · year = ปีการศึกษาที่ผ่านไปแล้ว ใช้ห้องของปีนั้น และรวมคนที่จบไปแล้ว */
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
  if (!opts.classIds && !opts.studentIds) {
    const all = db.collection("students");
    (await (year === null ? all.where("status", "==", "active") : all.where(classField, ">", "")).get()).forEach(add);
    return out;
  }
  const classIds = opts.classIds ?? [];
  for (let i = 0; i < classIds.length; i += 30) {
    (await db.collection("students").where(classField, "in", classIds.slice(i, i + 30)).get()).forEach(add);
  }
  const ids = (opts.studentIds ?? []).filter((x) => !out.has(x));
  for (let i = 0; i < ids.length; i += 100) {
    (await db.getAll(...ids.slice(i, i + 100).map((x) => db.doc(`students/${x}`)))).forEach(add);
  }
  return out;
}

/**
 * คำนวณผลผ่าน/ไม่ผ่านของนักเรียนในภาคเรียน แล้วบันทึกที่ results/{semesterId}_{studentId}
 * ไม่ระบุ classIds/studentIds = ประมวลผลทั้งโรงเรียน
 * activityId = ขอผลรายคนของกิจกรรมนี้กลับไปด้วย (ใช้แจ้งนักเรียนเมื่อปิดกิจกรรม)
 */
export async function recomputeResults(
  semesterId: string,
  opts: { classIds?: string[]; studentIds?: string[]; finalize?: boolean; activityId?: string } = {},
): Promise<{ count: number; byStatus: Record<string, number>; rows?: ActivityRows }> {
  const settings = await getSettings();
  const sem = await loadSemester(semesterId);
  const finalized = opts.finalize || sem.status === "closed"; // ประมวลผลซ้ำหลังปิดภาคเรียนแล้ว ยังเป็นผลปลายภาค
  const rule = hoursRuleOf(sem);
  const rows: ActivityRows | undefined = opts.activityId && rule === "share" ? new Map() : undefined;
  const now = Date.now();
  const students = await loadStudents(opts, sem.frozen ? sem.year : null);
  const byStatus: Record<string, number> = {};
  if (students.size === 0) return { count: 0, byStatus };

  const actSnap = await db.collection("activities").where("semesterId", "==", semesterId).get();
  const activities = actSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as ActivityDoc) }))
    .filter((a) => a.status === "published" || a.status === "closed")
    .sort((x, y) => x.start.toMillis() - y.start.toMillis());

  // การเข้าร่วม: อ่านทั้ง subcollection ถ้านักเรียนจำนวนมาก, รายคนถ้าน้อย
  const attendance = new Map<string, Record<string, EvalAttendance>>();
  const ids = [...students.keys()];
  for (const a of activities) {
    const times = timesOf(a, settings);
    const put = (d: DocumentSnapshot) => {
      if (!d.exists) return;
      const v = d.data() as Record<string, unknown>;
      const rec = attendance.get(d.id) ?? {};
      const checkOutAt = (v.checkOutAt as { toMillis(): number } | null)?.toMillis() ?? null;
      const presence = (v.presencePercent as number | null | undefined) ?? null;
      rec[a.id] = {
        checkInAt: (v.checkInAt as { toMillis(): number } | null)?.toMillis() ?? null,
        checkOutAt,
        hoursEarned: (v.hoursEarned as number) ?? 0,
        presencePercent: presence,
        // มาในช่วงตรงเวลาแล้วอยู่จนเช็กเอาต์ ถือว่าครบ แม้เข้าหลังเวลาเริ่มไม่กี่นาที
        full: presence === null || presence >= 100 || (v.onTime === true && checkOutAt !== null && checkOutAt >= times.checkOutOpen),
        onTime: v.onTime === true,
        rated: !!v.ratedAt,
        flags: (v.flags as string[]) ?? [],
      };
      attendance.set(d.id, rec);
    };
    if (ids.length > 60) {
      (await db.collection(`activities/${a.id}/attendance`).get()).forEach(put);
    } else {
      (await db.getAll(...ids.map((x) => db.doc(`activities/${a.id}/attendance/${x}`)))).forEach(put);
    }
  }

  const leaves = new Map<string, Set<string>>();
  const leaveSnap = await db.collection("leaves").where("semesterId", "==", semesterId).where("status", "==", "approved").get();
  leaveSnap.forEach((d) => {
    const sid = d.get("studentId") as string;
    if (!students.has(sid)) return;
    const set = leaves.get(sid) ?? new Set<string>();
    set.add(d.get("activityId") as string);
    leaves.set(sid, set);
  });

  const points = new Map<string, number>();
  if (ids.length > 60) {
    (await db.collection("pointsLedger").where("semesterId", "==", semesterId).get()).forEach((d) => {
      const sid = d.get("studentId") as string;
      points.set(sid, (points.get(sid) ?? 0) + ((d.get("points") as number) ?? 0));
    });
  } else {
    for (const sid of ids) {
      const s = await db.collection("pointsLedger").where("semesterId", "==", semesterId).where("studentId", "==", sid).get();
      points.set(sid, s.docs.reduce((acc, d) => acc + ((d.get("points") as number) ?? 0), 0));
    }
  }

  let batch = db.batch();
  let n = 0;
  for (const [sid, s] of students) {
    const mine: EvalActivity[] = activities
      .filter((a) => (a.targets ?? []).includes(s.classId) || (a.targetStudents ?? []).includes(sid))
      .map((a) => ({
        id: a.id,
        name: a.name,
        start: a.start.toMillis(),
        hours: a.hours,
        isRemedial: !!a.isRemedial,
        counts: a.countsHours !== false,
        remedialFor: a.remedialFor ?? null,
        ended: activityEnded(a, settings, now),
      }));
    const r = (rule === "share" ? evaluateShare : evaluateStudent)({
      requiredHours: sem.requiredHours[String(s.gradeLevel)] ?? settings.hoursByGrade[String(s.gradeLevel)] ?? 3,
      passPercent: sem.passPercent ?? settings.passPercent,
      riskMarginHours: sem.riskMarginHours ?? settings.riskMarginHours,
      activities: mine,
      attendance: attendance.get(sid) ?? {},
      approvedLeaves: leaves.get(sid) ?? new Set(),
      finalized,
    });
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const row = rows && r.activities.find((x) => x.id === opts.activityId);
    if (row) rows.set(sid, { row, original: row.remedialFor ? r.activities.find((x) => x.id === row.remedialFor) : undefined });
    batch.set(db.doc(`results/${semesterId}_${sid}`), {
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
      computedAt: FieldValue.serverTimestamp(),
    });
    if (++n % 400 === 0) {
      await batch.commit();
      batch = db.batch();
    }
  }
  await batch.commit();
  return { count: n, byStatus, ...(rows ? { rows } : {}) };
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
