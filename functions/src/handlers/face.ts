import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { callOpts } from "../config";
import { bucket, db, FieldValue } from "../lib/firebase";
import { requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { canManageClass, ctxOf, requireStudent, requireTeacher, type StudentDoc } from "../lib/ctx";
import { getSettings } from "../lib/settings";
import { consistentSet, isValidDescriptor } from "../lib/face";
import { bool, obj, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { sendToHomeroom, sendToUids } from "../lib/notify";
import { studentUid } from "../lib/claims";

const ANGLES = ["front", "left", "right"] as const;

export function thumbPath(studentId: string): string {
  return `faces/${studentId}/thumb.jpg`;
}

/** ลบข้อมูลใบหน้าทั้งหมดของนักเรียน (descriptor + ภาพย่อ) */
export async function deleteFaceData(studentId: string): Promise<void> {
  await db.doc(`faceProfiles/${studentId}`).delete();
  try {
    await bucket().file(thumbPath(studentId)).delete({ ignoreNotFound: true });
  } catch (e) {
    logger.warn("ลบภาพย่อใบหน้าไม่สำเร็จ", { studentId, error: String(e) });
  }
}

/** บันทึกความยินยอมเก็บข้อมูลใบหน้า (นักเรียน + ยืนยันผู้ปกครองลงนามแล้ว) */
export const submitConsent = onCall(callOpts(), async (req) => {
  await requireModule("face");
  const ctx = ctxOf(req);
  const s = await requireStudent(ctx);
  const d = obj(req.data);
  const settings = await getSettings();
  const version = str(d.version, "เวอร์ชันข้อความยินยอม", { max: 20 });
  const deviceId = str(d.deviceId, "รหัสเครื่อง", { pattern: RE.uuid });
  if (version !== settings.consent.version) {
    fail("failed-precondition", "ข้อความความยินยอมมีการปรับปรุง กรุณาอ่านฉบับล่าสุดอีกครั้ง", { version: settings.consent.version });
  }
  if (!bool(d.agree)) {
    // ไม่ยินยอม: บันทึกไว้เพื่อไม่ถามซ้ำจนกว่าข้อความจะเปลี่ยนเวอร์ชัน และใช้รูปแบบ C/D-QR ได้ตลอด
    await deleteFaceData(s.id);
    await db.doc(`students/${s.id}`).update({
      consent: { version, at: FieldValue.serverTimestamp(), deviceId, guardianConfirmed: false, declined: true, withdrawnAt: null },
      faceStatus: "none",
      updatedAt: FieldValue.serverTimestamp(),
    });
    await writeAudit({ actorUid: ctx.uid, actorName: s.data.fullName, action: "consent_declined", target: `students/${s.id}` });
    return { ok: true, declined: true, message: "บันทึกว่าไม่ยินยอมแล้ว คุณเช็กอินด้วยบัตร QR (รูปแบบ C/D) ได้ตลอดโดยไม่เสียสิทธิ์" };
  }
  if (!bool(d.guardianConfirmed)) fail("invalid-argument", "กรุณาติ๊กยืนยันว่าผู้ปกครองลงนามแบบยินยอมแล้ว");
  const consent = { version, at: FieldValue.serverTimestamp(), deviceId, guardianConfirmed: true, declined: false, withdrawnAt: null };
  await db.doc(`students/${s.id}`).update({ consent, updatedAt: FieldValue.serverTimestamp() });
  await writeAudit({ actorUid: ctx.uid, actorName: s.data.fullName, action: "consent_given", target: `students/${s.id}`, after: { version, deviceId } });
  return { ok: true, message: "บันทึกความยินยอมแล้ว ขั้นต่อไปคือถ่ายใบหน้า 3 มุม" };
});

/** ลงทะเบียนใบหน้า 3 มุม (ตรง ซ้าย ขวา) + ภาพย่อ 1 ภาพ รอครูที่ปรึกษาอนุมัติ */
export const enrollFace = onCall(callOpts({ memory: "512MiB" }), async (req) => {
  await requireModule("face");
  const ctx = ctxOf(req);
  const s = await requireStudent(ctx);
  const settings = await getSettings();
  const c = s.data.consent;
  if (!c || c.withdrawnAt || c.declined || c.version !== settings.consent.version) {
    fail("failed-precondition", "ต้องให้ความยินยอมฉบับล่าสุดก่อนลงทะเบียนใบหน้า", { needConsent: true });
  }
  const d = obj(req.data);
  if (!Array.isArray(d.descriptors) || d.descriptors.length !== ANGLES.length) {
    fail("invalid-argument", "ต้องถ่ายใบหน้าให้ครบ 3 มุม (ตรง ซ้าย ขวา)");
  }
  const list: { angle: string; v: number[] }[] = [];
  for (const angle of ANGLES) {
    const item = (d.descriptors as Record<string, unknown>[]).find((x) => x && x.angle === angle);
    if (!item || !isValidDescriptor(item.v)) fail("invalid-argument", `ข้อมูลใบหน้ามุม${angle === "front" ? "ตรง" : angle === "left" ? "ซ้าย" : "ขวา"}ไม่ถูกต้อง กรุณาถ่ายใหม่`);
    list.push({ angle, v: (item.v as number[]).map((x) => Math.round(x * 1e6) / 1e6) });
  }
  if (!consistentSet(list.map((x) => x.v))) {
    fail("invalid-argument", "ใบหน้าทั้ง 3 มุมไม่ตรงกัน กรุณาถ่ายใหม่โดยให้มีเพียงใบหน้าเดียวในกล้อง");
  }
  if (!bool((d.liveness as Record<string, unknown> | undefined)?.passed)) {
    fail("failed-precondition", "ตรวจสอบความมีชีวิต (liveness) ไม่ผ่าน กรุณาทำตามคำแนะนำบนจออีกครั้ง");
  }
  const thumb = str(d.thumbnail, "ภาพย่อใบหน้า", { max: 200_000 });
  const m = thumb.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) fail("invalid-argument", "ภาพย่อใบหน้าต้องเป็นไฟล์ JPEG");
  const buf = Buffer.from(m[1], "base64");
  if (buf.length > 120_000 || buf[0] !== 0xff || buf[1] !== 0xd8) fail("invalid-argument", "ภาพย่อใบหน้าไม่ถูกต้อง");

  await bucket().file(thumbPath(s.id)).save(buf, {
    contentType: "image/jpeg",
    metadata: { cacheControl: "private, max-age=300", metadata: { studentId: s.id } },
    resumable: false,
  });
  await db.doc(`faceProfiles/${s.id}`).set({
    studentId: s.id,
    classId: s.data.classId,
    descriptors: list,
    consent: { version: c.version, deviceId: c.deviceId, guardianConfirmed: c.guardianConfirmed },
    status: "pending",
    thumbPath: thumbPath(s.id),
    enrolledAt: FieldValue.serverTimestamp(),
    approvedBy: null,
    approvedAt: null,
  });
  await db.doc(`students/${s.id}`).update({ faceStatus: "pending", faceNote: null, faceSentAt: FieldValue.serverTimestamp(), faceReviewedAt: null, faceReviewedBy: null, updatedAt: FieldValue.serverTimestamp() });
  await sendToHomeroom(s.data.classId, {
    title: "ใบหน้ารออนุมัติ",
    body: `${s.data.fullName} ลงทะเบียนใบหน้าแล้ว กรุณาตรวจสอบ`,
    link: `/t/class/${s.data.classId}?tab=faces`,
  });
  return { ok: true, message: "ส่งข้อมูลใบหน้าแล้ว รอครูที่ปรึกษาอนุมัติ (ระหว่างนี้เช็กอินด้วยบัตร QR ได้)" };
});

/** ครูที่ปรึกษาอนุมัติ/ไม่อนุมัติใบหน้า */
export const reviewFace = onCall(callOpts(), async (req) => {
  await requireModule("face");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "homeroom", "affairs", "admin");
  const d = obj(req.data);
  const studentId = str(d.studentId, "รหัสนักเรียน", { pattern: RE.studentId });
  const approve = bool(d.approve);
  const note = str(d.note, "หมายเหตุ", { optional: true, max: 300 });
  const sSnap = await db.doc(`students/${studentId}`).get();
  if (!sSnap.exists) fail("not-found", "ไม่พบข้อมูลนักเรียน");
  const s = sSnap.data() as StudentDoc;
  if (!canManageClass(t, s.classId)) fail("permission-denied", "นักเรียนคนนี้ไม่อยู่ในห้องที่คุณรับผิดชอบ");
  const pRef = db.doc(`faceProfiles/${studentId}`);
  const p = await pRef.get();
  if (!p.exists) fail("failed-precondition", "นักเรียนยังไม่ได้ลงทะเบียนใบหน้า");
  const reviewed = { faceReviewedAt: FieldValue.serverTimestamp(), faceReviewedBy: t.id };
  if (approve) {
    await pRef.update({ status: "approved", approvedBy: t.id, approverName: t.data.name, approvedAt: FieldValue.serverTimestamp() });
    await db.doc(`students/${studentId}`).update({ faceStatus: "approved", faceNote: null, ...reviewed });
  } else {
    if (!note) fail("invalid-argument", "กรุณาระบุเหตุผลที่ไม่อนุมัติ เพื่อให้นักเรียนแก้ไข");
    await deleteFaceData(studentId);
    await db.doc(`students/${studentId}`).update({ faceStatus: "rejected", faceNote: note, ...reviewed });
  }
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: approve ? "approve_face" : "reject_face",
    target: `students/${studentId}`,
    reason: note,
  });
  await sendToUids([studentUid(studentId)], {
    title: approve ? "อนุมัติใบหน้าแล้ว" : "ใบหน้าไม่ผ่านการอนุมัติ",
    body: approve ? "เช็กอินด้วย QR + ใบหน้าได้แล้ว" : `เหตุผล: ${note} กรุณาลงทะเบียนใหม่`,
    link: "/s",
  });
  return { ok: true };
});

/** ถอนความยินยอม → ลบข้อมูลใบหน้าทันที (ยังเช็กอินรูปแบบ C/D-QR ได้โดยไม่เสียสิทธิ์) */
export const withdrawConsent = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const s = await requireStudent(ctx);
  await deleteFaceData(s.id);
  await db.doc(`students/${s.id}`).update({
    faceStatus: "none",
    "consent.withdrawnAt": FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  await writeAudit({ actorUid: ctx.uid, actorName: s.data.fullName, action: "consent_withdrawn", target: `students/${s.id}` });
  return { ok: true, message: "ถอนความยินยอมและลบข้อมูลใบหน้าเรียบร้อยแล้ว คุณยังเช็กอินด้วยบัตร QR ได้ตามปกติ" };
});
