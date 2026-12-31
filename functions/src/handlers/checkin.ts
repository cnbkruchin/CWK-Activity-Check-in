import { onCall, type CallableRequest } from "firebase-functions/v2/https";
import type { Timestamp } from "firebase-admin/firestore";
import { callOpts, QR_SECRET } from "../config";
import { db, FieldValue } from "../lib/firebase";
import { fail } from "../lib/errors";
import { usableModes } from "../lib/modules";
import { canManageClass, ctxOf, requireStudent, requireTeacher, type Ctx, type StudentDoc } from "../lib/ctx";
import { getSettings } from "../lib/settings";
import { ahead } from "../lib/pool";
import { isWarmUp, warmUp } from "../lib/warm";
import { bool, classLabel, num, obj, oneOf, RE, str } from "../lib/validate";
import { haversineM, isValidLatLng } from "../lib/geo";
import { bestDistance, isValidDescriptor } from "../lib/face";
import { QR_REASON_TH, signCardToken, verifyActivityToken, verifyCardToken } from "../lib/qr";
import { classifyCheckIn, classifyCheckOut, windowMessage } from "../lib/windows";
import { assertSession } from "../lib/sessions";
import { isTargeted, loadActivity, loadManaged, timesOf } from "../lib/activity";
import { logRejection, recordAttendance, revokeActivityPoints, type AttendanceDoc } from "../lib/attendance";
import { writeAudit } from "../lib/audit";
import { recomputeResults } from "../lib/results";
import { refreshBoard } from "../lib/roomLive";
import { rebuildStreaks } from "../lib/activityPurge";
import { refreshActual } from "../lib/finalize";

/** ข้อมูลประกอบการเช็กอิน: เวลาเซิร์ฟเวอร์ สถานะช่วงเวลา และสถานะของนักเรียน */
export const getCheckInContext = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = str(d.activityId, "รหัสกิจกรรม", { pattern: RE.docId });
  const [s, a, settings, att] = await Promise.all([requireStudent(ctx), loadActivity(id), getSettings(), db.doc(`activities/${id}/attendance/${ctx.sid}`).get()]);
  if (!isTargeted(a, s.id, s.data)) fail("permission-denied", "คุณไม่อยู่ในกลุ่มเป้าหมายของกิจกรรมนี้");
  const now = Date.now();
  const t = timesOf(a, settings);
  return {
    serverNow: now,
    times: t,
    inState: classifyCheckIn(now, t),
    outState: classifyCheckOut(now, t),
    checkedInAt: (att.get("checkInAt") as Timestamp | undefined)?.toMillis() ?? null,
    checkedOutAt: (att.get("checkOutAt") as Timestamp | undefined)?.toMillis() ?? null,
    faceStatus: s.data.faceStatus,
    radiusM: a.radiusM,
    maxAccuracyM: settings.gps.maxAccuracyM,
    location: a.location,
    modes: usableModes(a.modes, settings),
    status: a.status,
  };
});

async function selfCheck(req: CallableRequest, kind: "in" | "out") {
  if (isWarmUp(req)) return warmUp();
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const activityId = str(d.activityId, "รหัสกิจกรรม", { pattern: RE.docId });
  const mode = oneOf(d.mode, ["A", "B"] as const, "รูปแบบการเช็กอิน");
  const deviceId = str(d.deviceId, "รหัสเครื่อง", { pattern: RE.uuid });
  const session = ahead(assertSession(ctx.uid, d.sessionId, deviceId));
  try {
    return await verifyAndRecord(ctx, d, { kind, activityId, mode, deviceId, session });
  } finally {
    await session.then((x) => x.touched).catch(() => undefined);
  }
}

interface SelfCheckArgs {
  kind: "in" | "out";
  activityId: string;
  mode: "A" | "B";
  deviceId: string;
  session: Promise<unknown>;
}

async function verifyAndRecord(ctx: Ctx, d: Record<string, unknown>, { kind, activityId, mode, deviceId, session }: SelfCheckArgs) {
  // อ่านทุกอย่างที่ต้องใช้พร้อมกัน แล้วตรวจตามลำดับเดิม
  const activity = ahead(loadActivity(activityId));
  const faceProfile = ahead(db.doc(`faceProfiles/${ctx.sid}`).get());
  const device = ahead(db.doc(`deviceIndex/${deviceId}`).get());
  const appSettings = ahead(getSettings());

  const s = await requireStudent(ctx);
  await session;
  if (s.data.boundDeviceId !== deviceId) {
    fail("failed-precondition", "เครื่องนี้ไม่ใช่เครื่องที่ผูกกับบัญชีของคุณ กรุณาใช้เครื่องที่ลงทะเบียนไว้ หรือกด \"ขอย้ายเครื่อง\"");
  }

  const a = await activity;
  if (a.status !== "published") fail("failed-precondition", a.status === "closed" ? "กิจกรรมนี้ปิดแล้ว" : "กิจกรรมนี้ยังไม่เปิดให้เช็กอิน");
  if (!isTargeted(a, s.id, s.data)) fail("permission-denied", "คุณไม่อยู่ในกลุ่มเป้าหมายของกิจกรรมนี้");
  if (!a.modes.includes(mode)) {
    fail("failed-precondition", mode === "A" ? "กิจกรรมนี้ไม่ได้เปิดให้สแกน QR ด้วยมือถือ" : "กิจกรรมนี้ไม่ได้เปิดให้พิมพ์รหัสเช็กอิน");
  }
  const settings = await appSettings;
  if (!usableModes(a.modes, settings).includes(mode)) fail("failed-precondition", "โรงเรียนปิดการเช็กอินด้วยใบหน้าอยู่ กรุณาแสดงบัตร QR ให้ครูสแกน", { code: "use_card" });

  // 1) เวลา (ใช้เวลาเซิร์ฟเวอร์เสมอ)
  const now = Date.now();
  const times = timesOf(a, settings);
  if (kind === "in") {
    const st = classifyCheckIn(now, times);
    if (st === "not_open" || st === "closed") fail("failed-precondition", windowMessage("in", now, times));
  } else if (classifyCheckOut(now, times) !== "open") {
    fail("failed-precondition", windowMessage("out", now, times));
  }

  const reject = async (code: string, message: string, meta?: Record<string, unknown>): Promise<never> => {
    await logRejection(activityId, s.id, { kind, code, message, mode, meta });
    fail(code === "face_mismatch" ? "permission-denied" : "failed-precondition", message, { code });
  };

  // 2) QR หรือรหัส
  if (mode === "A") {
    const v = verifyActivityToken(QR_SECRET.value(), str(d.qrToken, "QR", { max: 300 }), now, settings.qr.rotationSec, settings.qr.graceSec);
    if (!v.ok) await reject(`qr_${v.reason}`, QR_REASON_TH[v.reason]);
    else if (v.activityId !== activityId) await reject("qr_other_activity", "QR นี้เป็นของกิจกรรมอื่น");
    else if (v.kind !== kind) await reject("qr_wrong_kind", kind === "in" ? "QR นี้สำหรับเช็กเอาต์ กรุณาสแกน QR เช็กอิน" : "QR นี้สำหรับเช็กอิน กรุณาสแกน QR เช็กเอาต์");
  } else {
    const typed = str(d.typedStudentId, "รหัสประจำตัว", { max: 15 });
    if (typed !== s.id) await reject("typed_mismatch", "รหัสประจำตัวไม่ตรงกับบัญชีที่เข้าสู่ระบบ");
  }

  // 3) GPS
  const lat = num(d.lat, "ละติจูด");
  const lng = num(d.lng, "ลองจิจูด");
  const accuracy = num(d.accuracy, "ความแม่นยำ GPS", { min: 0 });
  if (!isValidLatLng(lat, lng)) fail("invalid-argument", "พิกัด GPS ไม่ถูกต้อง");
  if (accuracy > settings.gps.maxAccuracyM) {
    await reject(
      "gps_accuracy",
      `สัญญาณ GPS คลาดเคลื่อน ±${Math.round(accuracy)} ม. เกินเกณฑ์ ${settings.gps.maxAccuracyM} ม. กรุณาเปิดตำแหน่งแบบแม่นยำสูงหรือออกไปที่โล่งแล้วลองใหม่`,
      { accuracy },
    );
  }
  const distance = haversineM({ lat, lng }, a.location);
  if (distance > a.radiusM) {
    await reject("out_of_radius", `อยู่ห่างจากจุดกิจกรรม ${Math.round(distance)} ม. (ต้องอยู่ในรัศมี ${a.radiusM} ม.)`, { distance: Math.round(distance) });
  }

  // 4) ใบหน้า + liveness
  const liveness = obj(d.liveness ?? {});
  if (!bool(liveness.passed)) await reject("liveness", "ตรวจสอบความมีชีวิตไม่ผ่าน กรุณาทำตามคำแนะนำบนจอ (กะพริบตา/หันหน้า)");
  const profile = await faceProfile;
  if (!profile.exists || profile.get("status") !== "approved") {
    fail(
      "failed-precondition",
      "ใบหน้าของคุณยังไม่ได้รับอนุมัติ กรุณาเช็กอินกับครูด้วยบัตร QR (รูปแบบ C) หรือที่ iPad ส่วนกลาง",
      { code: "face_not_approved" },
    );
  }
  if (!isValidDescriptor(d.descriptor)) fail("invalid-argument", "ข้อมูลใบหน้าไม่ถูกต้อง กรุณาสแกนใหม่");
  const enrolled = ((profile.get("descriptors") as { v: number[] }[]) ?? []).map((x) => x.v);
  const faceDist = bestDistance(d.descriptor as number[], enrolled);
  if (!(faceDist <= settings.face.threshold)) {
    await reject("face_mismatch", "ใบหน้าไม่ตรงกับข้อมูลที่ลงทะเบียนไว้", { faceDist: Math.round(faceDist * 1000) / 1000 });
  }

  // 5) ติดธงเครื่องที่ใช้กับหลายรหัส
  const flags: string[] = [];
  const idx = await device;
  if (((idx.get("studentIds") as string[]) ?? []).length > 1) flags.push("shared_device");

  // 6) บันทึกแบบ transaction กันซ้ำ
  return recordAttendance({
    activityId,
    activity: a,
    studentId: s.id,
    student: s.data,
    kind,
    mode,
    at: now,
    times,
    settings,
    recordedBy: "self",
    enforceWindow: true,
    distanceM: Math.round(distance * 10) / 10,
    accuracyM: Math.round(accuracy * 10) / 10,
    faceScore: Math.round(faceDist * 1000) / 1000,
    deviceId,
    flags,
  });
}

/** เช็กอินด้วยมือถือนักเรียน (รูปแบบ A: QR + ใบหน้า + GPS, รูปแบบ B: รหัส + ใบหน้า + GPS) */
export const checkIn = onCall(callOpts({ secrets: [QR_SECRET] }), (req) => selfCheck(req, "in"));

/** เช็กเอาต์ด้วยมือถือนักเรียน */
export const checkOut = onCall(callOpts({ secrets: [QR_SECRET] }), (req) => selfCheck(req, "out"));

/**
 * ครูบันทึกให้นักเรียน
 *  - รูปแบบ C: สแกน QR บนบัตรนักเรียนด้วยมือถือครู
 *  - เช็กอินแทน (M): เลือกนักเรียนเอง ต้องระบุเหตุผล และบันทึก Audit log
 */
export const teacherCheckIn = onCall(callOpts({ secrets: [QR_SECRET] }), async (req) => {
  if (isWarmUp(req)) return warmUp();
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const activityId = str(d.activityId, "รหัสกิจกรรม", { pattern: RE.docId });
  const kind = oneOf(d.kind, ["in", "out"] as const, "ประเภท");
  const appSettings = ahead(getSettings());
  // การสแกนบัตรอ่านรหัสนักเรียนได้ทันที จึงอ่านข้อมูลนักเรียนไปพร้อมกัน (ลายมือชื่อบนบัตรตรวจด้านล่าง)
  const claimed = typeof d.cardToken === "string" ? verifyCardToken(QR_SECRET.value(), d.cardToken.slice(0, 200)) : null;
  const early = claimed?.ok ? claimed.studentId : typeof d.studentId === "string" && RE.studentId.test(d.studentId) ? d.studentId : null;
  const student = early ? ahead(db.doc(`students/${early}`).get()) : null;
  const { a, t } = await loadManaged(ctx, activityId);
  if (a.status !== "published") fail("failed-precondition", "กิจกรรมนี้ไม่ได้เปิดอยู่");
  const settings = await appSettings;

  let studentId: string;
  let mode: "C" | "M";
  const reason = str(d.reason, "เหตุผล", { optional: true, max: 300 });
  if (d.cardToken) {
    const v = verifyCardToken(QR_SECRET.value(), str(d.cardToken, "QR บัตร", { max: 200 }));
    if (!v.ok) fail("invalid-argument", "QR บนบัตรไม่ถูกต้องหรือไม่ใช่บัตรของระบบ");
    studentId = v.studentId;
    mode = "C";
    if (!usableModes(a.modes, settings).includes("C")) fail("failed-precondition", "กิจกรรมนี้ไม่ได้เปิดใช้การสแกนบัตร (รูปแบบ C)");
  } else {
    studentId = str(d.studentId, "รหัสนักเรียน", { pattern: RE.studentId });
    mode = "M";
    if (reason.length < 3) fail("invalid-argument", "การเช็กอินแทนต้องระบุเหตุผล");
  }
  const sSnap = await (student && studentId === early ? student : db.doc(`students/${studentId}`).get());
  if (!sSnap.exists) fail("not-found", "ไม่พบนักเรียนรหัสนี้");
  const s = sSnap.data() as StudentDoc;
  if (s.status !== "active") fail("failed-precondition", "นักเรียนคนนี้ไม่อยู่ในสถานะใช้งาน");
  if (!isTargeted(a, studentId, s)) fail("failed-precondition", `${s.fullName} (${classLabel(s.classId)}) ไม่อยู่ในกลุ่มเป้าหมายของกิจกรรมนี้`);

  const now = Date.now();
  const times = timesOf(a, settings);
  // บันทึกแทนหลังกิจกรรมจบ (เช่น เปิดกิจกรรมที่ปิดแล้วอีกครั้ง): ใช้เวลาเริ่ม/จบของกิจกรรม ไม่ใช่เวลาที่กดบันทึก
  const backdated = mode === "M" && now > times.checkOutClose;
  const res = await recordAttendance({
    activityId,
    activity: a,
    studentId,
    student: s,
    kind,
    mode,
    at: backdated ? (kind === "in" ? times.start : times.end) : now,
    times,
    settings,
    recordedBy: t.id,
    enforceWindow: mode === "C",
    reason: reason || null,
    flags: mode === "M" ? ["manual", ...(backdated ? ["backdated"] : [])] : ["teacher_scan"],
  });
  if (mode === "M") {
    await writeAudit({
      actorUid: ctx.uid,
      actorName: t.data.name,
      action: kind === "in" ? "manual_check_in" : "manual_check_out",
      target: `activities/${activityId}/attendance/${studentId}`,
      reason,
    });
  }
  return {
    ...res,
    student: {
      studentId,
      name: s.fullName,
      classLabel: classLabel(s.classId),
      number: s.number,
      hasThumb: s.faceStatus === "approved" || s.faceStatus === "pending",
    },
  };
});

/** แก้ไขการเข้าร่วม (ต้องระบุเหตุผล → auditLogs) */
export const editAttendance = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const activityId = str(d.activityId, "รหัสกิจกรรม", { pattern: RE.docId });
  const studentId = str(d.studentId, "รหัสนักเรียน", { pattern: RE.studentId });
  const action = oneOf(d.action, ["clear_in", "clear_out", "mark_fraud", "unmark_fraud", "set_hours"] as const, "คำสั่ง");
  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  const { a, t } = await loadManaged(ctx, activityId);
  if (action === "set_hours" && !t.roles.includes("affairs") && !t.roles.includes("admin")) {
    fail("permission-denied", "การปรับชั่วโมงทำได้เฉพาะฝ่ายกิจการนักเรียน");
  }
  const ref = db.doc(`activities/${activityId}/attendance/${studentId}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "ไม่พบข้อมูลการเข้าร่วมของนักเรียนคนนี้");
  const before = snap.data() as AttendanceDoc;

  if (action === "clear_in") {
    await revokeActivityPoints(activityId, studentId, t.id, reason);
    await ref.delete();
  } else if (action === "clear_out") {
    await revokeActivityPoints(activityId, studentId, t.id, reason, { keepMerit: true });
    await ref.update({ checkOutAt: null, modeOut: null, hoursEarned: 0, pointsEarned: 0, presencePercent: null, updatedAt: FieldValue.serverTimestamp() });
  } else if (action === "mark_fraud") {
    await revokeActivityPoints(activityId, studentId, t.id, reason);
    await ref.update({ flags: FieldValue.arrayUnion("fraud_confirmed"), hoursEarned: 0, pointsEarned: 0, merit: null, fraudReason: reason, updatedAt: FieldValue.serverTimestamp() });
  } else if (action === "unmark_fraud") {
    await ref.update({ flags: FieldValue.arrayRemove("fraud_confirmed"), fraudReason: null, updatedAt: FieldValue.serverTimestamp() });
  } else {
    const hours = num(d.hours, "ชั่วโมง", { min: 0, max: 24 });
    await ref.update({ hoursEarned: hours, flags: FieldValue.arrayUnion("hours_adjusted"), updatedAt: FieldValue.serverTimestamp() });
  }
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: `attendance_${action}`,
    target: `activities/${activityId}/attendance/${studentId}`,
    reason,
    before: { checkInAt: before.checkInAt?.toMillis() ?? null, checkOutAt: before.checkOutAt?.toMillis() ?? null, hoursEarned: before.hoursEarned, flags: before.flags },
    after: action === "set_hours" ? { hoursEarned: d.hours } : { action },
  });
  if (action === "clear_in" || action === "clear_out") await rebuildStreaks([studentId]);
  if (a.status === "closed") await refreshActual(activityId, a);
  await recomputeResults(a.semesterId, { studentIds: [studentId] });
  if (a.status === "closed") await refreshBoard(activityId, a, [before.classId]);
  return { ok: true };
});

/** QR บนบัตรนักเรียน (ลงลายมือชื่อ) – นักเรียนดูของตนเอง ครูที่ปรึกษาพิมพ์ทั้งห้อง */
export const getStudentCards = onCall(callOpts({ secrets: [QR_SECRET] }), async (req) => {
  const ctx = ctxOf(req);
  const secret = QR_SECRET.value();
  if (ctx.sid) {
    const s = await requireStudent(ctx);
    return { cards: [{ studentId: s.id, name: s.data.fullName, classLabel: classLabel(s.data.classId), number: s.data.number, token: signCardToken(secret, s.id) }] };
  }
  const t = await requireTeacher(ctx, "homeroom", "affairs", "admin");
  const d = obj(req.data);
  const classId = str(d.classId, "ห้อง", { pattern: RE.classId });
  if (!canManageClass(t, classId)) fail("permission-denied", "คุณไม่ใช่ครูที่ปรึกษาของห้องนี้");
  const snap = await db.collection("students").where("classId", "==", classId).where("status", "==", "active").get();
  const cards = snap.docs
    .map((x) => x.data() as StudentDoc)
    .sort((x, y) => x.number - y.number)
    .map((s) => ({ studentId: s.studentId, name: s.fullName, classLabel: classLabel(s.classId), number: s.number, token: signCardToken(secret, s.studentId) }));
  return { cards };
});
