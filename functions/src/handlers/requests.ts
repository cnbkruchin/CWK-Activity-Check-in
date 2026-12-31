import { onCall } from "firebase-functions/v2/https";
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { callOpts, REGION } from "../config";
import { db, FieldValue, Timestamp } from "../lib/firebase";
import { requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { canManageClass, ctxOf, requireTeacher, type StudentDoc } from "../lib/ctx";
import { bool, num, obj, oneOf, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { sendToHomeroom, sendToTopic, sendToUids } from "../lib/notify";
import { studentUid } from "../lib/claims";
import { loadActivity, timesOf, type ActivityDoc } from "../lib/activity";
import { getSettings } from "../lib/settings";
import { ledgerId } from "../lib/attendance";
import { recomputeResults } from "../lib/results";
import { refreshBoard } from "../lib/roomLive";

/** แจ้งครูที่ปรึกษาเมื่อมีใบลาใหม่ */
export const onLeaveCreated = onDocumentCreated({ document: "leaves/{id}", region: REGION }, async (ev) => {
  const v = ev.data?.data();
  if (!v || v.status !== "pending") return;
  await sendToHomeroom(v.classId as string, {
    title: "ใบลาใหม่",
    body: `${v.studentName ?? v.studentId} ขอลากิจกรรม ${v.activityName ?? ""}`,
    link: `/t/class/${v.classId}?tab=leaves`,
  });
});

/** แจ้งฝ่ายกิจการนักเรียนเมื่อมีคำร้องใหม่ */
export const onAppealCreated = onDocumentCreated({ document: "appeals/{id}", region: REGION }, async (ev) => {
  const v = ev.data?.data();
  if (!v || v.status !== "pending") return;
  await sendToTopic("role_affairs", {
    title: "คำร้องใหม่",
    body: `${v.studentName ?? v.studentId}: ${v.activityName ?? ""}`,
    link: "/t/approvals",
  });
});

/** ครูที่ปรึกษาอนุมัติ/ไม่อนุมัติใบลา */
export const reviewLeave = onCall(callOpts(), async (req) => {
  await requireModule("leaves");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "homeroom", "affairs", "admin");
  const d = obj(req.data);
  const leaveId = str(d.leaveId, "ใบลา", { pattern: RE.docId });
  const approve = bool(d.approve);
  const note = str(d.note, "หมายเหตุ", { optional: true, max: 300 });
  const ref = db.doc(`leaves/${leaveId}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "ไม่พบใบลา");
  const v = snap.data() as Record<string, unknown>;
  if (!canManageClass(t, v.classId as string)) fail("permission-denied", "นักเรียนคนนี้ไม่อยู่ในห้องที่คุณรับผิดชอบ");
  if (v.status !== "pending") fail("failed-precondition", "ใบลานี้พิจารณาไปแล้ว");
  if (!approve && !note) fail("invalid-argument", "กรุณาระบุเหตุผลที่ไม่อนุมัติ");
  await ref.update({ status: approve ? "approved" : "rejected", reviewedBy: t.id, reviewerName: t.data.name, reviewedAt: FieldValue.serverTimestamp(), reviewNote: note });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: approve ? "approve_leave" : "reject_leave", target: `leaves/${leaveId}`, reason: note });
  if (approve) {
    await recomputeResults(v.semesterId as string, { studentIds: [v.studentId as string] });
    const a = (await db.doc(`activities/${v.activityId}`).get()).data() as ActivityDoc | undefined;
    if (a) await refreshBoard(v.activityId as string, a, [v.classId as string]);
  }
  await sendToUids([studentUid(v.studentId as string)], {
    title: approve ? "อนุมัติใบลาแล้ว" : "ไม่อนุมัติใบลา",
    body: `${v.activityName ?? ""}${note ? ` – ${note}` : ""}`,
    link: "/s/requests",
  });
  return { ok: true };
});

/** ครูที่ปรึกษาบันทึกการลาแทนนักเรียน (อนุมัติทันที) */
export const recordLeave = onCall(callOpts(), async (req) => {
  await requireModule("leaves");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "homeroom", "affairs", "admin");
  const d = obj(req.data);
  const studentId = str(d.studentId, "รหัสนักเรียน", { pattern: RE.studentId });
  const activityId = str(d.activityId, "กิจกรรม", { pattern: RE.docId });
  const reason = str(d.reason, "เหตุผลการลา", { min: 3, max: 500 });
  const leaveType = oneOf(d.leaveType ?? "personal", ["sick", "personal", "official", "other"] as const, "ประเภทการลา");
  const sSnap = await db.doc(`students/${studentId}`).get();
  if (!sSnap.exists) fail("not-found", "ไม่พบนักเรียน");
  const s = sSnap.data() as StudentDoc;
  if (!canManageClass(t, s.classId)) fail("permission-denied", "นักเรียนคนนี้ไม่อยู่ในห้องที่คุณรับผิดชอบ");
  const a = await loadActivity(activityId);
  const dup = await db.collection("leaves").where("studentId", "==", studentId).where("activityId", "==", activityId).where("status", "in", ["pending", "approved"]).limit(1).get();
  if (!dup.empty) fail("already-exists", "มีใบลาของกิจกรรมนี้อยู่แล้ว");
  const ref = await db.collection("leaves").add({
    studentId,
    studentName: s.fullName,
    classId: s.classId,
    activityId,
    activityName: a.name,
    semesterId: a.semesterId,
    leaveType,
    reason,
    attachmentPath: null,
    status: "approved",
    recordedBy: t.id,
    reviewedBy: t.id,
    reviewerName: t.data.name,
    reviewedAt: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
  });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "record_leave", target: `leaves/${ref.id}`, reason });
  await recomputeResults(a.semesterId, { studentIds: [studentId] });
  await refreshBoard(activityId, a, [s.classId]);
  return { ok: true, id: ref.id };
});

/**
 * ฝ่ายกิจการนักเรียนพิจารณาคำร้อง
 * grant = true จะบันทึกการเข้าร่วมให้ (ชั่วโมงเต็มกิจกรรม + คะแนน) พร้อมเหตุผล
 */
export const reviewAppeal = onCall(callOpts(), async (req) => {
  await requireModule("leaves");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const appealId = str(d.appealId, "คำร้อง", { pattern: RE.docId });
  const approve = bool(d.approve);
  const grant = bool(d.grantAttendance);
  const note = str(d.note, "เหตุผล", { min: 3, max: 500 });
  const ref = db.doc(`appeals/${appealId}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "ไม่พบคำร้อง");
  const v = snap.data() as Record<string, unknown>;
  if (v.status !== "pending") fail("failed-precondition", "คำร้องนี้พิจารณาไปแล้ว");
  const studentId = v.studentId as string;
  const activityId = v.activityId as string;

  if (approve && grant) {
    const a = await loadActivity(activityId);
    const settings = await getSettings();
    const times = timesOf(a, settings);
    const sSnap = await db.doc(`students/${studentId}`).get();
    if (!sSnap.exists) fail("not-found", "ไม่พบนักเรียน");
    const s = sSnap.data() as StudentDoc;
    const hours = Number.isNaN(num(d.hours, "ชั่วโมง", { optional: true, min: 0, max: 24 }))
      ? a.hours
      : num(d.hours, "ชั่วโมง", { min: 0, max: 24 });
    const pts = a.points ?? settings.points.perActivity;
    const attRef = db.doc(`activities/${activityId}/attendance/${studentId}`);
    await db.runTransaction(async (tx) => {
      const att = await tx.get(attRef);
      const prev = att.exists ? att.data() ?? {} : {};
      tx.set(attRef, {
        studentId,
        studentName: s.fullName,
        classId: s.classId,
        number: s.number,
        semesterId: a.semesterId,
        checkInAt: prev.checkInAt ?? Timestamp.fromMillis(times.start),
        checkOutAt: prev.checkOutAt ?? Timestamp.fromMillis(times.end),
        mode: prev.mode ?? "R",
        modeOut: prev.modeOut ?? "R",
        onTime: prev.onTime ?? true,
        late: prev.late ?? false,
        distanceM: prev.distanceM ?? null,
        accuracyM: prev.accuracyM ?? null,
        kioskId: prev.kioskId ?? null,
        faceScore: prev.faceScore ?? null,
        presencePercent: 100,
        hoursEarned: hours,
        pointsEarned: pts,
        recordedBy: prev.recordedBy ?? t.id,
        recordedByOut: t.id,
        reason: note,
        flags: [...new Set([...((prev.flags as string[]) ?? []).filter((f) => f !== "no_checkout"), "appeal"])],
        updatedAt: FieldValue.serverTimestamp(),
      });
      if (pts > 0) {
        tx.set(db.doc(`pointsLedger/${ledgerId(activityId, studentId, "attendance")}`), {
          studentId,
          classId: s.classId,
          semesterId: a.semesterId,
          activityId,
          activityName: a.name,
          points: pts,
          source: "attendance",
          reason: `อนุมัติคำร้อง: ${note}`,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: t.id,
          exportedBatchId: null,
        }, { merge: true });
      }
    });
    await recomputeResults(a.semesterId, { studentIds: [studentId] });
    await refreshBoard(activityId, a, [s.classId]);
  }
  await ref.update({ status: approve ? "approved" : "rejected", decision: note, granted: approve && grant, reviewedBy: t.id, reviewerName: t.data.name, reviewedAt: FieldValue.serverTimestamp() });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: approve ? "approve_appeal" : "reject_appeal", target: `appeals/${appealId}`, reason: note, after: { granted: approve && grant } });
  await sendToUids([studentUid(studentId)], { title: approve ? "อนุมัติคำร้องแล้ว" : "ไม่อนุมัติคำร้อง", body: note, link: "/s/requests" });
  return { ok: true };
});
