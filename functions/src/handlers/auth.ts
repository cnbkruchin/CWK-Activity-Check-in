import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { BOOTSTRAP_ADMIN_EMAIL, callOpts } from "../config";
import { auth, db, FieldValue, Timestamp } from "../lib/firebase";
import { fail } from "../lib/errors";
import { canSignIn, ctxOf, requireStudent, signInError, type StudentDoc, type TeacherDoc } from "../lib/ctx";
import { normalizeBirthDate, verifyBirthDate, verifySecret } from "../lib/birthdate";
import { normalizeNationalId } from "../lib/nationalId";
import { issueStudentToken, studentUid, syncTeacherClaims, teacherClaims } from "../lib/claims";
import { arabicDigits, obj, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { thaiTime } from "../lib/time";
import { usesTempPassword } from "./passwords";
import { deleteUserIfAny, isVerifyUid } from "../lib/mailUser";
import { ahead } from "../lib/pool";
import { isWarmUp, warmUp } from "../lib/warm";
import { sameContent } from "../lib/same";

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;

async function assertNotLocked(key: string): Promise<boolean> {
  const snap = await db.doc(`loginAttempts/${key}`).get();
  const until = snap.get("lockedUntil") as Timestamp | undefined;
  if (until && until.toMillis() > Date.now()) {
    fail(
      "resource-exhausted",
      `ใส่ข้อมูลผิดเกิน ${MAX_FAILS} ครั้ง ระบบล็อกไว้ 15 นาที กรุณาลองใหม่หลังเวลา ${thaiTime(until.toMillis())}`,
      { lockedUntil: until.toMillis() },
    );
  }
  return snap.exists;
}

/** บันทึกการใส่ผิด คืนจำนวนครั้งที่เหลือ (0 = ถูกล็อกแล้ว) */
async function recordFailure(key: string): Promise<number> {
  const ref = db.doc(`loginAttempts/${key}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const fails = ((snap.get("fails") as number) ?? 0) + 1;
    if (fails >= MAX_FAILS) {
      tx.set(ref, { fails: 0, lockedUntil: Timestamp.fromMillis(Date.now() + LOCK_MS), updatedAt: FieldValue.serverTimestamp() });
      return 0;
    }
    tx.set(ref, { fails, lockedUntil: null, updatedAt: FieldValue.serverTimestamp() });
    return MAX_FAILS - fails;
  });
}

async function clearFailures(key: string): Promise<void> {
  await db.doc(`loginAttempts/${key}`).delete();
}

/** ข้อมูลยืนยันตัวตนนักเรียน: วันเกิด หรือ เลขบัตรประจำตัวประชาชน (อย่างใดอย่างหนึ่ง) */
interface StudentProof {
  birthDate?: unknown;
  nationalId?: unknown;
}

/**
 * ตรวจรหัสประจำตัว + วันเกิด หรือ รหัสประจำตัว + เลขบัตรประชาชน
 * นับครั้งผิดรวมกันทั้งสองวิธี (5 ครั้ง ล็อก 15 นาที) และไม่บอกว่าผิดที่รหัสหรือรหัสผ่าน
 */
async function verifyStudentCredentials(studentIdRaw: unknown, proof: StudentProof): Promise<{ id: string; data: StudentDoc }> {
  // รับเลขไทยจากแป้นพิมพ์ภาษาไทยบนมือถือ (๑๐๐๐๑ → 10001)
  const studentId = str(typeof studentIdRaw === "string" ? arabicDigits(studentIdRaw).trim() : studentIdRaw, "รหัสประจำตัวนักเรียน", { pattern: RE.studentId, max: 15 });
  const byNationalId = proof.nationalId !== undefined && proof.nationalId !== null && proof.nationalId !== "";
  if (!byNationalId && (proof.birthDate === undefined || proof.birthDate === null || proof.birthDate === "")) {
    fail("invalid-argument", "กรุณากรอกวันเกิด หรือเลขบัตรประจำตัวประชาชน");
  }
  if (byNationalId && typeof proof.nationalId !== "string") fail("invalid-argument", "เลขบัตรประจำตัวประชาชนไม่ถูกต้อง");
  if (byNationalId && String(proof.nationalId).length > 30) fail("invalid-argument", "เลขบัตรประจำตัวประชาชนไม่ถูกต้อง");
  const key = `sid_${studentId}`;
  const [failedBefore, stuSnap, secretSnap] = await Promise.all([
    assertNotLocked(key),
    db.doc(`students/${studentId}`).get(),
    db.doc(`studentSecrets/${studentId}`).get(),
  ]);
  let ok: boolean;
  if (byNationalId) {
    const nid = normalizeNationalId(proof.nationalId);
    const hash = secretSnap.get("nationalIdHash") as string | undefined;
    ok = !!nid && stuSnap.exists && !!hash && (await verifySecret(nid, hash));
  } else {
    const iso = normalizeBirthDate(proof.birthDate);
    const hash = secretSnap.get("birthDateHash") as string | undefined;
    ok = !!iso && stuSnap.exists && !!hash && (await verifyBirthDate(iso, hash));
  }
  if (!ok) {
    const left = await recordFailure(key);
    if (left === 0) {
      fail("resource-exhausted", `ใส่ข้อมูลผิดครบ ${MAX_FAILS} ครั้ง ระบบล็อกไว้ 15 นาที`);
    }
    fail(
      "permission-denied",
      byNationalId
        ? `รหัสประจำตัวหรือเลขบัตรประจำตัวประชาชนไม่ถูกต้อง (เหลืออีก ${left} ครั้ง) · หากยังไม่เคยแจ้งเลขบัตรกับโรงเรียน ให้ใช้วันเกิดแทน`
        : `รหัสประจำตัวหรือวันเกิดไม่ถูกต้อง (เหลืออีก ${left} ครั้ง)`,
    );
  }
  const data = stuSnap.data() as StudentDoc;
  if (!canSignIn(data)) fail("permission-denied", signInError(data));
  if (failedBefore) await clearFailures(key);
  return { id: studentId, data };
}

/** เข้าสู่ระบบนักเรียนด้วยรหัสประจำตัว + วันเกิด หรือ รหัสประจำตัว + เลขบัตรประชาชน → custom token */
export const studentLogin = onCall(callOpts(), async (req) => {
  if (isWarmUp(req)) return warmUp();
  const d = obj(req.data);
  const s = await verifyStudentCredentials(d.studentId, { birthDate: d.birthDate, nationalId: d.nationalId });
  const token = await issueStudentToken(s.id, s.data);
  return { token };
});

/**
 * นักเรียนที่กำลังใช้งานถูกย้ายห้อง เลื่อนชั้น หรือจบการศึกษา → ออก token ใหม่ตามข้อมูลล่าสุด
 * แอปเรียกเองเมื่อห้องใน token ไม่ตรงกับข้อมูลนักเรียน (รวมถึงเซสชันเก่าที่ฝังห้องเดิมไว้ใน token)
 */
export const renewStudentToken = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const s = await requireStudent(ctx, { alumni: true });
  if (ctx.uid !== studentUid(s.id)) fail("permission-denied", "บัญชีนี้ไม่ใช่บัญชีนักเรียน");
  return { token: await issueStudentToken(s.id, s.data) };
});

async function deleteTempUser(uid: string): Promise<void> {
  if (uid.startsWith("stu_") || uid.startsWith("kiosk_")) return;
  try {
    await auth.deleteUser(uid);
  } catch (e) {
    logger.warn("ลบบัญชีชั่วคราวไม่สำเร็จ", { uid, error: String(e) });
  }
}

/**
 * เรียกหลังเข้าสู่ระบบด้วย Google หรืออีเมล/รหัสผ่าน
 * - ครู: ตั้ง custom claims ตามบทบาท
 * - นักเรียน (อีเมลโรงเรียน/Gmail ที่ผูกแล้ว): ออก custom token ของบัญชีนักเรียน (uid เดียวกับทางรหัส+วันเกิด)
 * - Gmail ที่ยังไม่ผูก: ให้ยืนยันด้วยรหัส + วันเกิดเพื่อผูก
 */
export const resolveLogin = onCall(callOpts(), async (req) => {
  if (isWarmUp(req)) return warmUp();
  const ctx = ctxOf(req);
  if (ctx.sid) return { type: "student" };
  if (ctx.kioskId) return { type: "kiosk" };
  const email = ctx.email;
  if (!email) fail("failed-precondition", "บัญชีนี้ไม่มีอีเมล ไม่สามารถใช้งานระบบได้");
  const isGoogle = ctx.provider === "google.com";
  if (isGoogle && !ctx.emailVerified) fail("failed-precondition", "อีเมล Google นี้ยังไม่ได้รับการยืนยัน");

  const known = ctx.tid ? ahead(db.doc(`teachers/${ctx.tid}`).get()) : null;
  const idx = await db.doc(`emailIndex/${email}`).get();
  if (!idx.exists) {
    const bootstrap = BOOTSTRAP_ADMIN_EMAIL.value().trim().toLowerCase();
    if (bootstrap && bootstrap === email && ctx.emailVerified) {
      const any = await db.collection("teachers").limit(1).get();
      if (any.empty) {
        const ref = db.collection("teachers").doc();
        const t: TeacherDoc = {
          name: ctx.name ?? email,
          email,
          roles: ["admin", "affairs"],
          homeroomClasses: [],
          maxDevices: null,
          active: true,
          authUids: [ctx.uid],
        };
        await db.runTransaction(async (tx) => {
          tx.set(ref, { ...t, createdAt: FieldValue.serverTimestamp() });
          tx.set(db.doc(`emailIndex/${email}`), { type: "teacher", teacherId: ref.id });
        });
        await auth.setCustomUserClaims(ctx.uid, teacherClaims(ref.id, t));
        await writeAudit({ actorUid: ctx.uid, actorName: t.name, action: "bootstrap_admin", target: `teachers/${ref.id}` });
        return { type: "teacher", roles: t.roles, refresh: true };
      }
    }
    if (isGoogle) return { type: "unlinked", email };
    fail("not-found", "ไม่พบบัญชีนี้ในระบบ กรุณาติดต่อผู้ดูแลระบบ");
  }

  const type = idx.get("type") as string;
  if (type === "teacher") {
    const teacherId = idx.get("teacherId") as string;
    const tSnap = await (known && ctx.tid === teacherId ? known : db.doc(`teachers/${teacherId}`).get());
    if (!tSnap.exists) fail("not-found", "ไม่พบข้อมูลครู กรุณาติดต่อผู้ดูแลระบบ");
    const t = tSnap.data() as TeacherDoc;
    if (!t.active) fail("permission-denied", "บัญชีครูนี้ถูกปิดการใช้งาน");
    // ใครก็สมัครบัญชี Firebase ด้วยอีเมลของคนอื่นได้ จึงให้สิทธิ์ครูเฉพาะบัญชีที่ยืนยันอีเมลแล้ว หรือที่ผู้ดูแลระบบสร้างให้
    if (isVerifyUid(ctx.uid)) {
      await deleteUserIfAny(ctx.uid);
      fail("failed-precondition", "กรุณาเข้าสู่ระบบอีกครั้ง");
    }
    if (!ctx.emailVerified && !(t.authUids ?? []).includes(ctx.uid)) {
      fail("permission-denied", "บัญชีนี้ยังไม่ได้ยืนยันว่าเป็นเจ้าของอีเมล กรุณากด “ลืมรหัสผ่าน” แล้วตั้งรหัสผ่านจากลิงก์ในอีเมล");
    }
    await syncTeacherClaims(teacherId, t, ctx.uid);
    if (ctx.emailVerified && t.email === email && !(t.verifiedEmails ?? []).includes(email)) {
      await db.doc(`teachers/${teacherId}`).update({ verifiedEmails: [email], ...(t.emailPending?.address === email ? { emailPending: FieldValue.delete() } : {}) });
    }
    const newPassword = ctx.provider === "password" && (await usesTempPassword(teacherId, t, ctx.uid));
    // token ที่ใช้อยู่มีสิทธิ์ตรงกับข้อมูลครูแล้ว แอปไม่ต้องขอใหม่
    const want = teacherClaims(teacherId, t);
    const current = ctx.tid === want.tid && sameContent([ctx.roles, ctx.hc], [want.roles, want.hc]);
    return { type: "teacher", roles: t.roles, refresh: !current, newPassword };
  }
  if (type === "student") {
    if (!ctx.emailVerified) fail("failed-precondition", "อีเมลนี้ยังไม่ได้รับการยืนยัน");
    const studentId = idx.get("studentId") as string;
    const sSnap = await db.doc(`students/${studentId}`).get();
    if (!sSnap.exists) fail("not-found", "ไม่พบข้อมูลนักเรียน");
    const s = sSnap.data() as StudentDoc;
    if (!canSignIn(s)) fail("permission-denied", signInError(s));
    if (!(s.verifiedEmails ?? []).includes(email)) {
      await sSnap.ref.update({ verifiedEmails: FieldValue.arrayUnion(email), ...(s.emailPending?.address === email ? { emailPending: FieldValue.delete() } : {}) });
    }
    const token = await issueStudentToken(studentId, s);
    await deleteTempUser(ctx.uid);
    return { type: "student", token };
  }
  fail("not-found", "ไม่พบบัญชีนี้ในระบบ");
});

/** ผูก Gmail ส่วนตัว 1 บัญชีกับนักเรียน หลังยืนยันรหัสประจำตัว + วันเกิด (หรือเลขบัตรประชาชน) */
export const linkPersonalEmail = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  if (ctx.provider !== "google.com" || !ctx.email || !ctx.emailVerified) {
    fail("failed-precondition", "กรุณาเข้าสู่ระบบด้วยบัญชี Google ที่ต้องการผูกก่อน");
  }
  const email = ctx.email;
  const d = obj(req.data);
  const existing = await db.doc(`emailIndex/${email}`).get();
  if (existing.exists) fail("already-exists", "อีเมลนี้ผูกกับบัญชีอื่นในระบบแล้ว");
  const s = await verifyStudentCredentials(d.studentId, { birthDate: d.birthDate, nationalId: d.nationalId });
  if (s.data.schoolEmail && s.data.schoolEmail === email) fail("already-exists", "อีเมลนี้เป็นอีเมลโรงเรียนของนักเรียนอยู่แล้ว");
  const old = s.data.personalEmail;
  await db.runTransaction(async (tx) => {
    if (old && old !== s.data.schoolEmail) tx.delete(db.doc(`emailIndex/${old}`));
    tx.set(db.doc(`emailIndex/${email}`), { type: "student", studentId: s.id });
    tx.update(db.doc(`students/${s.id}`), { personalEmail: email, verifiedEmails: FieldValue.arrayUnion(email), emailPending: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
  });
  await writeAudit({
    actorUid: `stu_${s.id}`,
    actorName: s.data.fullName,
    action: "link_personal_email",
    target: `students/${s.id}`,
    before: { personalEmail: old ?? null },
    after: { personalEmail: email },
  });
  const token = await issueStudentToken(s.id, { ...s.data, personalEmail: email });
  await deleteTempUser(ctx.uid);
  return { token, message: `ผูก ${email} กับบัญชีนักเรียนเรียบร้อยแล้ว` };
});

/** นักเรียนลบอีเมลส่วนตัว (เข้าสู่ระบบด้วยอีเมลนั้นไม่ได้อีก) */
export const unlinkPersonalEmail = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  if (!ctx.sid) fail("permission-denied", "เฉพาะนักเรียนเท่านั้น");
  const ref = db.doc(`students/${ctx.sid}`);
  const snap = await ref.get();
  const email = snap.get("personalEmail") as string | undefined;
  if (!email) return { ok: true };
  await db.runTransaction(async (tx) => {
    if (email !== snap.get("schoolEmail")) tx.delete(db.doc(`emailIndex/${email}`));
    tx.update(ref, { personalEmail: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
  });
  return { ok: true, message: "ลบอีเมลส่วนตัวแล้ว" };
});
