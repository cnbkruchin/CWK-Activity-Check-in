import type { DocumentSnapshot } from "firebase-admin/firestore";
import { db, FieldValue } from "./firebase";
import { fail } from "./errors";
import { getSettings } from "./settings";
import type { StudentDoc } from "./ctx";
import { activityEnded, type ActivityDoc } from "./activity";
import { evaluateStudent, STATUS_LABEL, type EvalActivity, type EvalAttendance } from "./evaluation";
import { classLabel } from "./validate";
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
  finalizedAt?: unknown;
}

export async function loadSemester(id: string): Promise<SemesterDoc> {
  const snap = await db.doc(`semesters/${id}`).get();
  if (!snap.exists) fail("not-found", "ไม่พบภาคเรียน");
  return snap.data() as SemesterDoc;
}

async function loadStudents(opts: { classIds?: string[]; studentIds?: string[] }): Promise<Map<string, StudentDoc>> {
  const out = new Map<string, StudentDoc>();
  const add = (d: DocumentSnapshot) => {
    if (d.exists && d.get("status") === "active") out.set(d.id, d.data() as StudentDoc);
  };
  if (!opts.classIds && !opts.studentIds) {
    (await db.collection("students").where("status", "==", "active").get()).forEach(add);
    return out;
  }
  const classIds = opts.classIds ?? [];
  for (let i = 0; i < classIds.length; i += 30) {
    (await db.collection("students").where("classId", "in", classIds.slice(i, i + 30)).get()).forEach(add);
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
 */
export async function recomputeResults(
  semesterId: string,
  opts: { classIds?: string[]; studentIds?: string[]; finalize?: boolean } = {},
): Promise<{ count: number; byStatus: Record<string, number> }> {
  const settings = await getSettings();
  const sem = await loadSemester(semesterId);
  const finalized = opts.finalize ?? sem.status === "closed";
  const now = Date.now();
  const students = await loadStudents(opts);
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
    const put = (d: DocumentSnapshot) => {
      if (!d.exists) return;
      const v = d.data() as Record<string, unknown>;
      const rec = attendance.get(d.id) ?? {};
      rec[a.id] = {
        checkInAt: (v.checkInAt as { toMillis(): number } | null)?.toMillis() ?? null,
        checkOutAt: (v.checkOutAt as { toMillis(): number } | null)?.toMillis() ?? null,
        hoursEarned: (v.hoursEarned as number) ?? 0,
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
      .map((a) => ({ id: a.id, name: a.name, hours: a.hours, isRemedial: !!a.isRemedial, ended: activityEnded(a, settings, now) }));
    const r = evaluateStudent({
      requiredHours: sem.requiredHours[String(s.gradeLevel)] ?? settings.hoursByGrade[String(s.gradeLevel)] ?? 3,
      passPercent: sem.passPercent ?? settings.passPercent,
      riskMarginHours: sem.riskMarginHours ?? settings.riskMarginHours,
      activities: mine,
      attendance: attendance.get(sid) ?? {},
      approvedLeaves: leaves.get(sid) ?? new Set(),
      finalized,
    });
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    batch.set(db.doc(`results/${semesterId}_${sid}`), {
      ...r,
      statusLabel: STATUS_LABEL[r.status],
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
  return { count: n, byStatus };
}

/** หาภาคเรียนที่ใช้งานอยู่ */
export async function activeSemesterId(): Promise<string | null> {
  const snap = await db.collection("semesters").where("status", "==", "active").orderBy("startDate", "desc").limit(1).get();
  return snap.empty ? null : snap.docs[0].id;
}
