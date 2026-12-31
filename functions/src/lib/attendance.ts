import type { DocumentSnapshot, Timestamp, WriteBatch } from "firebase-admin/firestore";
import { db, FieldValue, Timestamp as Ts } from "./firebase";
import { fail } from "./errors";
import type { ActivityDoc } from "./activity";
import type { StudentDoc } from "./ctx";
import type { AppSettings } from "./settings";
import { classifyCheckIn, classifyCheckOut, presencePercent, windowMessage, type WindowTimes } from "./windows";
import { attendancePoints } from "./evaluation";
import { fmtNum, thaiTime } from "./time";

export type AttendanceMode = "A" | "B" | "C" | "D" | "M" | "R";

export const MODE_LABEL: Record<AttendanceMode, string> = {
  A: "QR + ใบหน้า + GPS",
  B: "รหัส + ใบหน้า + GPS",
  C: "ครูสแกนบัตร",
  D: "iPad ส่วนกลาง",
  M: "ครูบันทึกแทน",
  R: "คำร้อง (อนุมัติ)",
};

export interface AttendanceDoc {
  studentId: string;
  studentName: string;
  classId: string;
  number: number;
  checkInAt: Timestamp | null;
  checkOutAt: Timestamp | null;
  distanceM: number | null;
  accuracyM: number | null;
  distanceOutM?: number | null;
  mode: AttendanceMode | null;
  modeOut?: AttendanceMode | null;
  kioskId: string | null;
  kioskIdOut?: string | null;
  faceScore: number | null;
  faceScoreOut?: number | null;
  onTime: boolean;
  late: boolean;
  presencePercent?: number | null;
  hoursEarned: number;
  pointsEarned: number;
  recordedBy: string;
  recordedByOut?: string | null;
  reason?: string | null;
  flags: string[];
  deviceId?: string | null;
}

export interface RecordInput {
  activityId: string;
  activity: ActivityDoc;
  studentId: string;
  student: StudentDoc;
  kind: "in" | "out";
  mode: AttendanceMode;
  at: number;
  times: WindowTimes;
  settings: AppSettings;
  recordedBy: string;
  enforceWindow: boolean;
  distanceM?: number | null;
  accuracyM?: number | null;
  faceScore?: number | null;
  kioskId?: string | null;
  deviceId?: string | null;
  reason?: string | null;
  flags?: string[];
}

export interface RecordResult {
  ok: true;
  kind: "in" | "out";
  at: number;
  message: string;
  onTime: boolean;
  late: boolean;
  hoursEarned: number;
  points: number;
  presencePercent: number | null;
}

export function ledgerId(activityId: string, studentId: string, source: string): string {
  return `${activityId}_${studentId}_${source}`;
}

/** บันทึกเช็กอิน/เช็กเอาต์แบบ transaction กันบันทึกซ้ำ และคำนวณชั่วโมง/คะแนนเมื่อเช็กเอาต์ */
export async function recordAttendance(r: RecordInput): Promise<RecordResult> {
  const attRef = db.doc(`activities/${r.activityId}/attendance/${r.studentId}`);
  const stuRef = db.doc(`students/${r.studentId}`);
  const basePoints = r.activity.points ?? r.settings.points.perActivity;

  return db.runTransaction(async (tx) => {
    // อ่านในคำสั่งเดียว (แยก 3 คำสั่งต้องรอเปิด transaction อีกหนึ่งรอบเดินทาง)
    const [attSnap, stuSnap, actSnap] = await tx.getAll(attRef, stuRef, db.doc(`activities/${r.activityId}`));
    // กิจกรรมอาจถูกยกเลิกหรือกำลังถูกลบหลังจากเริ่มคำสั่งนี้
    if (!actSnap.exists || actSnap.get("status") === "cancelled") fail("failed-precondition", "กิจกรรมนี้ถูกยกเลิกหรือลบไปแล้ว");
    const att = attSnap.exists ? (attSnap.data() as AttendanceDoc) : null;

    if (r.kind === "in") {
      if (att?.checkInAt) {
        fail("already-exists", `เช็กอินกิจกรรมนี้ไปแล้วเมื่อ ${thaiTime(att.checkInAt.toMillis())}`);
      }
      const state = classifyCheckIn(r.at, r.times);
      if (r.enforceWindow && (state === "not_open" || state === "closed")) {
        fail("failed-precondition", windowMessage("in", r.at, r.times));
      }
      const onTime = state === "on_time" || state === "not_open";
      const doc: AttendanceDoc = {
        studentId: r.studentId,
        studentName: r.student.fullName,
        classId: r.student.classId,
        number: r.student.number,
        checkInAt: Ts.fromMillis(r.at),
        checkOutAt: null,
        distanceM: r.distanceM ?? null,
        accuracyM: r.accuracyM ?? null,
        mode: r.mode,
        modeOut: null,
        kioskId: r.kioskId ?? null,
        faceScore: r.faceScore ?? null,
        onTime,
        late: !onTime,
        presencePercent: null,
        hoursEarned: 0,
        pointsEarned: 0,
        recordedBy: r.recordedBy,
        reason: r.reason ?? null,
        flags: [...new Set(r.flags ?? [])],
        deviceId: r.deviceId ?? null,
      };
      tx.set(attRef, { ...doc, semesterId: r.activity.semesterId, updatedAt: FieldValue.serverTimestamp() });
      const pointsText = basePoints > 0 ? ` · เช็กเอาต์ครบรับ +${basePoints} คะแนน` : "";
      return {
        ok: true,
        kind: "in",
        at: r.at,
        message: `เช็กอินสำเร็จ ${thaiTime(r.at)} ${onTime ? "ตรงเวลา" : "สาย"}${pointsText}`,
        onTime,
        late: !onTime,
        hoursEarned: 0,
        points: 0,
        presencePercent: null,
      };
    }

    // เช็กเอาต์
    if (!att?.checkInAt) fail("failed-precondition", "ยังไม่ได้เช็กอินกิจกรรมนี้ กรุณาเช็กอินก่อน");
    if (att.checkOutAt) fail("already-exists", `เช็กเอาต์กิจกรรมนี้ไปแล้วเมื่อ ${thaiTime(att.checkOutAt.toMillis())}`);
    const state = classifyCheckOut(r.at, r.times);
    if (r.enforceWindow && state !== "open") fail("failed-precondition", windowMessage("out", r.at, r.times));

    const pct = presencePercent(att.checkInAt.toMillis(), r.at, r.times, r.settings.presence.checkoutWindowCountsAsEnd);
    const fraud = (att.flags ?? []).includes("fraud_confirmed");
    const hours = !fraud && pct + 1e-9 >= r.settings.presence.minPercent ? r.activity.hours : 0;
    const prevStreak = (stuSnap.get("onTimeStreak") as number | undefined) ?? 0;
    const pts = fraud
      ? { entries: [], newStreak: 0 }
      : attendancePoints({
          basePoints,
          onTime: att.onTime,
          previousStreak: prevStreak,
          onTimeBonus: r.settings.points.onTimeBonus,
          streakBonus: r.settings.points.streakBonus,
        });
    const total = pts.entries.reduce((s, e) => s + e.points, 0);
    for (const e of pts.entries) {
      tx.set(db.doc(`pointsLedger/${ledgerId(r.activityId, r.studentId, e.source)}`), {
        studentId: r.studentId,
        classId: r.student.classId,
        semesterId: r.activity.semesterId,
        activityId: r.activityId,
        activityName: r.activity.name,
        points: e.points,
        source: e.source,
        reason: e.reason,
        createdAt: FieldValue.serverTimestamp(),
        createdBy: r.recordedBy,
        exportedBatchId: null,
      });
    }
    tx.update(stuRef, { onTimeStreak: pts.newStreak });
    tx.update(attRef, {
      checkOutAt: Ts.fromMillis(r.at),
      modeOut: r.mode,
      kioskIdOut: r.kioskId ?? null,
      faceScoreOut: r.faceScore ?? null,
      distanceOutM: r.distanceM ?? null,
      recordedByOut: r.recordedBy,
      presencePercent: pct,
      hoursEarned: hours,
      pointsEarned: total,
      flags: [...new Set([...(att.flags ?? []).filter((f) => f !== "no_checkout"), ...(r.flags ?? [])])],
      reason: r.reason ?? att.reason ?? null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    const msg =
      hours > 0
        ? `เช็กเอาต์สำเร็จ ${thaiTime(r.at)} ได้ ${fmtNum(hours)} ชม.${total > 0 ? ` +${total} คะแนน` : ""}`
        : `เช็กเอาต์สำเร็จ ${thaiTime(r.at)} แต่อยู่ร่วมกิจกรรม ${fmtNum(pct)}% ไม่ถึงเกณฑ์ ${r.settings.presence.minPercent}% จึงไม่นับชั่วโมง${total > 0 ? ` (+${total} คะแนน)` : ""}`;
    return {
      ok: true,
      kind: "out",
      at: r.at,
      message: msg,
      onTime: att.onTime,
      late: att.late,
      hoursEarned: hours,
      points: total,
      presencePercent: pct,
    };
  });
}

/** บันทึกความพยายามเช็กอินที่ถูกปฏิเสธ ให้ครูผู้รับผิดชอบเห็นในหน้าติดตามสด */
export async function logRejection(
  activityId: string,
  studentId: string,
  info: { kind: "in" | "out"; code: string; message: string; mode: string; meta?: Record<string, unknown> },
): Promise<void> {
  await db.collection(`activities/${activityId}/rejections`).add({
    studentId,
    ...info,
    at: FieldValue.serverTimestamp(),
  });
}

/**
 * ย้อนคะแนน 1 รายการ
 * ถ้าส่งออกไประบบพฤติกรรมแล้ว ให้เก็บรายการเดิมไว้ (revoked) และเพิ่มรายการหักคืนแทน
 * รายการเดิมย้ายไปรหัสใหม่ เพื่อให้เช็กเอาต์ใหม่ได้คะแนนครบ และหักคืนซ้ำไม่ได้
 */
export function revokeRow(batch: WriteBatch, snap: DocumentSnapshot, actor: string, reason: string): void {
  if (snap.get("exportedBatchId")) {
    const col = db.collection("pointsLedger");
    const kept = col.doc();
    batch.set(kept, { ...snap.data(), revoked: true });
    batch.set(col.doc(), {
      ...snap.data(),
      points: -((snap.get("points") as number) ?? 0),
      source: "reversal",
      reason: `หักคืน: ${reason}`,
      reversalOf: kept.id,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: actor,
      exportedBatchId: null,
    });
  }
  batch.delete(snap.ref);
}

/** ลบ/ย้อนคะแนนของนักเรียน 1 คนในกิจกรรม (keepMerit = คงคะแนนบันทึกความดีไว้ เมื่อลบเฉพาะการเช็กเอาต์) */
export async function revokeActivityPoints(
  activityId: string,
  studentId: string,
  actor: string,
  reason: string,
  { keepMerit = false } = {},
): Promise<number> {
  const col = db.collection("pointsLedger");
  const main = await db.getAll(...["attendance", "ontime_bonus", "streak_bonus", ...(keepMerit ? [] : ["merit"])].map((x) => col.doc(ledgerId(activityId, studentId, x))));
  const fixes = await col.where("activityId", "==", activityId).where("studentId", "==", studentId).where("source", "==", "correction").get();
  const batch = db.batch();
  let revoked = 0;
  for (const snap of [...main.filter((x) => x.exists), ...fixes.docs.filter((x) => x.get("revoked") !== true)]) {
    revoked += (snap.get("points") as number) ?? 0;
    revokeRow(batch, snap, actor, reason);
  }
  await batch.commit();
  return revoked;
}
