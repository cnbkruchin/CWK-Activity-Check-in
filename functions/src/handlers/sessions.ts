import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { db, FieldValue, rtdb } from "../lib/firebase";
import { fail } from "../lib/errors";
import { actorName, canManageClass, ctxOf, isAlumni, requireStudent, requireTeacher, type StudentDoc, type Teacher } from "../lib/ctx";
import { getSettings, maxDevicesFor } from "../lib/settings";
import { isActiveSession, type SessionRec } from "../lib/sessions";
import { bool, obj, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { sendToHomeroom, sendToUids } from "../lib/notify";
import { studentUid } from "../lib/claims";
import { isWarmUp, warmUp } from "../lib/warm";

/** ผูกเครื่องกับนักเรียน และบันทึกดัชนีเครื่อง → นักเรียน เพื่อติดธงเมื่อใช้เครื่องเดียวกับหลายรหัส */
async function bindDevice(studentId: string, deviceId: string): Promise<{ shared: boolean }> {
  const stuRef = db.doc(`students/${studentId}`);
  const idxRef = db.doc(`deviceIndex/${deviceId}`);
  return db.runTransaction(async (tx) => {
    const [stu, idx] = await Promise.all([tx.get(stuRef), tx.get(idxRef)]);
    const bound = stu.get("boundDeviceId") as string | null | undefined;
    if (bound && bound !== deviceId) {
      fail("failed-precondition", "บัญชีนี้ผูกกับเครื่องอื่นไว้แล้ว กรุณากด \"ขอย้ายเครื่อง\" เพื่อให้ครูที่ปรึกษาอนุมัติ", {
        reason: "device_bound",
        canRequestTransfer: true,
      });
    }
    const ids = new Set<string>((idx.get("studentIds") as string[]) ?? []);
    ids.add(studentId);
    tx.update(stuRef, { boundDeviceId: deviceId, boundAt: FieldValue.serverTimestamp() });
    tx.set(idxRef, { studentIds: [...ids], updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { shared: ids.size > 1 };
  });
}

/** ผู้สำเร็จการศึกษาไม่ผูกเครื่อง (ไม่มีครูที่ปรึกษาอนุมัติย้ายเครื่อง) ใช้พร้อมกันได้ไม่เกินจำนวนนี้ */
const ALUMNI_DEVICES = 3;

/**
 * ลงทะเบียน session ของเครื่องนี้ ตรวจจำนวนเครื่องที่ใช้งานพร้อมกันตามบทบาท
 * ถ้าครบแล้วปฏิเสธเครื่องใหม่ พร้อมบอกว่าเข้าระบบอยู่ที่เครื่องใด
 * (iPad ส่วนกลางไม่นับรวม)
 */
export const registerSession = onCall(callOpts(), async (req) => {
  if (isWarmUp(req)) return warmUp();
  const ctx = ctxOf(req);
  if (ctx.kioskId) return { ok: true, kiosk: true };
  const d = obj(req.data);
  const deviceId = str(d.deviceId, "รหัสเครื่อง", { pattern: RE.uuid });
  const sessionId = str(d.sessionId, "รหัสเซสชัน", { pattern: RE.uuid });
  const label = str(d.label, "ชื่อเครื่อง", { max: 80, optional: true }) || "อุปกรณ์ไม่ทราบชื่อ";
  const platform = str(d.platform, "แพลตฟอร์ม", { max: 40, optional: true });
  let max: number;
  let isStudent = false;

  const [settings, s, t] = await Promise.all([getSettings(), ctx.sid ? requireStudent(ctx, { alumni: true }) : null, ctx.sid ? null : requireTeacher(ctx)]);
  if (s && isAlumni(s.data)) {
    max = ALUMNI_DEVICES;
  } else if (s) {
    isStudent = true;
    if (s.data.boundDeviceId && s.data.boundDeviceId !== deviceId) {
      fail("failed-precondition", "บัญชีนี้ผูกกับเครื่องอื่นไว้แล้ว กรุณากด \"ขอย้ายเครื่อง\" เพื่อให้ครูที่ปรึกษาอนุมัติ", {
        reason: "device_bound",
        canRequestTransfer: true,
      });
    }
    if (!s.data.boundDeviceId) {
      const { shared } = await bindDevice(s.id, deviceId);
      if (shared) {
        await writeAudit({
          actorUid: ctx.uid,
          actorName: s.data.fullName,
          action: "flag_shared_device",
          target: `deviceIndex/${deviceId}`,
          reason: "เครื่องเดียวกันถูกใช้กับนักเรียนหลายรหัส",
        });
        await sendToHomeroom(s.data.classId, {
          title: "พบการใช้เครื่องร่วมกัน",
          body: `${s.data.fullName} ผูกบัญชีกับเครื่องที่เคยใช้กับนักเรียนคนอื่น`,
          link: `/t/class/${s.data.classId}`,
        });
      }
    }
    max = maxDevicesFor(["student"], settings);
  } else {
    max = maxDevicesFor(t!.roles, settings, t!.data.maxDevices);
  }

  const now = Date.now();
  const ttl = settings.sessionTtlDays;
  let others: [string, SessionRec][] = [];
  const ref = rtdb.ref(`presence/${ctx.uid}`);
  const tx = await ref.transaction((cur: Record<string, SessionRec> | null) => {
    const all = cur ?? {};
    const next: Record<string, SessionRec> = {};
    for (const [id, s] of Object.entries(all)) {
      if (id === sessionId) continue;
      // session ที่หมดอายุ หรือเป็นเครื่องเดียวกันที่เข้าใหม่ จะถูกแทนที่
      if (!isActiveSession(s, now, ttl) || s.deviceId === deviceId) continue;
      next[id] = s;
    }
    others = Object.entries(next);
    if (others.length >= max) return undefined;
    next[sessionId] = {
      deviceId,
      label,
      platform,
      createdAt: all[sessionId]?.createdAt ?? now,
      lastActive: now,
      online: true,
    };
    return next;
  });

  if (!tx.committed) {
    const list = others.map(([id, s]) => ({
      sessionId: id,
      label: s.label,
      platform: s.platform,
      lastActive: s.lastActive,
      online: !!s.online,
    }));
    const where = list.map((s) => `${s.label}${s.online ? " (ออนไลน์อยู่)" : ""}`).join(", ");
    fail("resource-exhausted", `บัญชีนี้เข้าสู่ระบบครบ ${max} เครื่องแล้ว กำลังใช้งานอยู่ที่: ${where}`, {
      reason: "limit",
      max,
      sessions: list,
      canRequestTransfer: isStudent,
      canSignOutOthers: !isStudent,
    });
  }
  return { ok: true, max };
});

/** ออกจากระบบ session ของตนเอง หรือผู้ดูแลระบบบังคับออกได้ทุก session */
export const endSession = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const targetUid = str(d.uid, "ผู้ใช้", { optional: true, max: 128 }) || ctx.uid;
  const sessionId = str(d.sessionId, "รหัสเซสชัน", { optional: true, pattern: RE.uuid });
  const all = bool(d.all);
  let t: Teacher | undefined;
  if (targetUid !== ctx.uid) {
    t = await requireTeacher(ctx, "admin");
  }
  if (all) {
    await rtdb.ref(`presence/${targetUid}`).remove();
  } else {
    if (!sessionId) fail("invalid-argument", "กรุณาระบุเซสชันที่ต้องการออกจากระบบ");
    await rtdb.ref(`presence/${targetUid}/${sessionId}`).remove();
  }
  if (t) {
    await writeAudit({
      actorUid: ctx.uid,
      actorName: actorName(ctx, t),
      action: "force_sign_out",
      target: `presence/${targetUid}${all ? "" : `/${sessionId}`}`,
      reason: str(d.reason, "เหตุผล", { optional: true, max: 300 }),
    });
  }
  return { ok: true };
});

/** นักเรียนขอย้ายเครื่อง → ส่งถึงครูที่ปรึกษาให้อนุมัติ */
export const requestDeviceTransfer = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const s = await requireStudent(ctx);
  const d = obj(req.data);
  const deviceId = str(d.deviceId, "รหัสเครื่อง", { pattern: RE.uuid });
  const label = str(d.label, "ชื่อเครื่อง", { max: 80, optional: true }) || "อุปกรณ์ไม่ทราบชื่อ";
  const reason = str(d.reason, "เหตุผล", { max: 300, optional: true }) || "เปลี่ยนเครื่องใหม่";
  if (s.data.boundDeviceId === deviceId) return { ok: true, message: "เครื่องนี้ผูกกับบัญชีอยู่แล้ว" };
  const ref = db.doc(`deviceRequests/${s.id}`);
  const existing = await ref.get();
  if (existing.exists && existing.get("status") === "pending" && existing.get("toDeviceId") === deviceId) {
    return { ok: true, message: "ส่งคำขอไปแล้ว กรุณารอครูที่ปรึกษาอนุมัติ" };
  }
  await ref.set({
    studentId: s.id,
    studentName: s.data.fullName,
    classId: s.data.classId,
    fromDeviceId: s.data.boundDeviceId ?? null,
    toDeviceId: deviceId,
    toLabel: label,
    reason,
    status: "pending",
    createdAt: FieldValue.serverTimestamp(),
  });
  await sendToHomeroom(s.data.classId, {
    title: "คำขอย้ายเครื่อง",
    body: `${s.data.fullName} ขอย้ายไปใช้เครื่อง ${label}`,
    link: `/t/class/${s.data.classId}?tab=devices`,
  });
  return { ok: true, message: "ส่งคำขอย้ายเครื่องถึงครูที่ปรึกษาแล้ว กรุณารอการอนุมัติ" };
});

async function loadStudentForTeacher(t: Teacher, studentId: string): Promise<StudentDoc> {
  const snap = await db.doc(`students/${studentId}`).get();
  if (!snap.exists) fail("not-found", "ไม่พบข้อมูลนักเรียน");
  const s = snap.data() as StudentDoc;
  if (!canManageClass(t, s.classId)) fail("permission-denied", "นักเรียนคนนี้ไม่อยู่ในห้องที่คุณรับผิดชอบ");
  return s;
}

/** ครูที่ปรึกษาอนุมัติ/ปฏิเสธการย้ายเครื่อง */
export const reviewDeviceTransfer = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "homeroom", "affairs", "admin");
  const d = obj(req.data);
  const studentId = str(d.studentId, "รหัสนักเรียน", { pattern: RE.studentId });
  const approve = bool(d.approve);
  const note = str(d.note, "หมายเหตุ", { optional: true, max: 300 });
  const s = await loadStudentForTeacher(t, studentId);
  const ref = db.doc(`deviceRequests/${studentId}`);
  const r = await ref.get();
  if (!r.exists || r.get("status") !== "pending") fail("failed-precondition", "ไม่พบคำขอที่รออนุมัติ");
  const toDeviceId = r.get("toDeviceId") as string;
  if (approve) {
    await db.runTransaction(async (tx) => {
      tx.update(db.doc(`students/${studentId}`), { boundDeviceId: toDeviceId, boundAt: FieldValue.serverTimestamp() });
      tx.set(db.doc(`deviceIndex/${toDeviceId}`), { studentIds: FieldValue.arrayUnion(studentId), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.update(ref, { status: "approved", reviewedBy: t.id, reviewerName: t.data.name, reviewedAt: FieldValue.serverTimestamp(), note });
    });
    await rtdb.ref(`presence/${studentUid(studentId)}`).remove();
  } else {
    await ref.update({ status: "rejected", reviewedBy: t.id, reviewerName: t.data.name, reviewedAt: FieldValue.serverTimestamp(), note });
  }
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: approve ? "approve_device_transfer" : "reject_device_transfer",
    target: `students/${studentId}`,
    reason: note,
    before: { boundDeviceId: s.boundDeviceId ?? null },
    after: approve ? { boundDeviceId: toDeviceId } : undefined,
  });
  await sendToUids([studentUid(studentId)], {
    title: approve ? "อนุมัติย้ายเครื่องแล้ว" : "ไม่อนุมัติการย้ายเครื่อง",
    body: approve ? "เข้าสู่ระบบบนเครื่องใหม่ได้ทันที" : note || "กรุณาติดต่อครูที่ปรึกษา",
    link: "/login",
  });
  return { ok: true };
});

/** ครูที่ปรึกษา/ผู้ดูแลระบบ ล้างการผูกเครื่องของนักเรียน (ใช้กรณีเครื่องหาย/เสีย) */
export const resetStudentDevice = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "homeroom", "admin");
  const d = obj(req.data);
  const studentId = str(d.studentId, "รหัสนักเรียน", { pattern: RE.studentId });
  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  const s = await loadStudentForTeacher(t, studentId);
  await db.doc(`students/${studentId}`).update({ boundDeviceId: null });
  await rtdb.ref(`presence/${studentUid(studentId)}`).remove();
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: "reset_student_device",
    target: `students/${studentId}`,
    reason,
    before: { boundDeviceId: s.boundDeviceId ?? null },
    after: { boundDeviceId: null },
  });
  return { ok: true, message: "ล้างการผูกเครื่องแล้ว นักเรียนเข้าสู่ระบบบนเครื่องใหม่ได้" };
});

