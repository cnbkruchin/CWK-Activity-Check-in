import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { callOpts } from "../config";
import { auth, db, FieldValue } from "../lib/firebase";
import { fail } from "../lib/errors";
import { ctxOf, requireStudent, requireTeacher, type Ctx, type StudentDoc, type TeacherDoc } from "../lib/ctx";
import { obj, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { syncTeacherClaims } from "../lib/claims";
import { deleteUserIfAny, isVerifyUid, userByEmail, verifyUid } from "../lib/mailUser";
import { unknownPassword } from "../lib/tempPassword";

const RESEND_MS = 30_000;
const MAX_PER_DAY = 10;
const DAY_MS = 86_400_000;

type Owner =
  | { kind: "student"; id: string; name: string; data: StudentDoc; ref: FirebaseFirestore.DocumentReference }
  | { kind: "teacher"; id: string; name: string; data: TeacherDoc; ref: FirebaseFirestore.DocumentReference };

async function ownerOf(ctx: Ctx): Promise<Owner> {
  if (ctx.sid) {
    const s = await requireStudent(ctx);
    return { kind: "student", id: s.id, name: s.data.fullName, data: s.data, ref: db.doc(`students/${s.id}`) };
  }
  const t = await requireTeacher(ctx);
  return { kind: "teacher", id: t.id, name: t.data.name, data: t.data, ref: db.doc(`teachers/${t.id}`) };
}

/** อีเมลที่ใช้อยู่: ครู = อีเมลเข้าสู่ระบบ · นักเรียน = อีเมลส่วนตัว ถ้าไม่มีใช้อีเมลโรงเรียน */
const currentEmail = (o: Owner) => (o.kind === "teacher" ? o.data.email : o.data.personalEmail || o.data.schoolEmail || "");
/** อีเมลที่บัญชีนี้ใช้อยู่และยืนยันแล้ว (อีเมลส่วนตัวของนักเรียนผูกได้หลังยืนยันเท่านั้น) */
function verifiedNow(o: Owner): string[] {
  const seen = o.data.verifiedEmails ?? [];
  if (o.kind === "teacher") return seen.includes(o.data.email) ? [o.data.email] : [];
  const { personalEmail, schoolEmail } = o.data;
  return [...(personalEmail ? [personalEmail] : []), ...(schoolEmail && seen.includes(schoolEmail) ? [schoolEmail] : [])];
}
const isMine = (o: Owner, idx: FirebaseFirestore.DocumentSnapshot) => idx.get("type") === o.kind && idx.get(o.kind === "teacher" ? "teacherId" : "studentId") === o.id;
const indexOf = (o: Owner) => (o.kind === "teacher" ? { type: "teacher", teacherId: o.id } : { type: "student", studentId: o.id });
const ownUid = (o: Owner, uid: string) => o.kind === "teacher" && (o.data.authUids ?? []).includes(uid);
const TAKEN = "อีเมลนี้ถูกใช้กับบัญชีอื่นในระบบแล้ว";

/** ย้ายบัญชีเข้าสู่ระบบของครูไปใช้อีเมลใหม่ คืน uid ของบัญชีที่ใช้ต่อ */
async function moveTeacherLogin(o: Owner & { kind: "teacher" }, email: string, ctx: Ctx): Promise<{ uid: string; undo?: () => Promise<unknown> } | null> {
  const holder = await userByEmail(email);
  if (holder && ownUid(o, holder.uid)) return email === o.data.email ? null : { uid: holder.uid };
  const old = await userByEmail(o.data.email);
  const main = old && ownUid(o, old.uid) ? old : await auth.getUser(ctx.uid);
  if (holder) await deleteUserIfAny(holder.uid);
  await auth.updateUser(main.uid, {
    email,
    emailVerified: true,
    // บัญชีที่เข้าด้วย Google อย่างเดียวยังไม่มีรหัสผ่าน ตั้งค่าที่ไม่มีใครรู้ไว้ก่อน ครูใช้ “ลืมรหัสผ่าน” ตั้งเองได้
    ...(main.providerData.some((p) => p.providerId === "password") ? {} : { password: unknownPassword() }),
    ...(main.providerData.some((p) => p.providerId === "google.com" && p.email?.toLowerCase() !== email) ? { providersToUnlink: ["google.com"] } : {}),
  });
  return { uid: main.uid, undo: () => auth.updateUser(main.uid, { email: main.email, emailVerified: main.emailVerified }) };
}

/** บันทึกอีเมลที่ยืนยันแล้ว · ครูที่เปลี่ยนอีเมลจะได้ token ใหม่ เพราะ Firebase ให้ทุกเครื่องเข้าสู่ระบบใหม่ */
async function applyVerified(o: Owner, email: string, ctx: Ctx): Promise<{ status: "verified"; email: string; token?: string }> {
  const before = currentEmail(o);
  const move = o.kind === "teacher" ? await moveTeacherLogin(o, email, ctx) : null;
  try {
    await db.runTransaction(async (tx) => {
      const idxRef = db.doc(`emailIndex/${email}`);
      const idx = await tx.get(idxRef);
      if (idx.exists && !isMine(o, idx)) fail("already-exists", TAKEN);
      const done = { emailPending: FieldValue.delete(), emailSends: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() };
      if (o.kind === "teacher") {
        if (email !== o.data.email) tx.delete(db.doc(`emailIndex/${o.data.email}`));
        tx.update(o.ref, {
          ...done,
          email,
          verifiedEmails: [email],
          ...(email !== o.data.email ? { previousEmails: [...new Set([...(o.data.previousEmails ?? []), o.data.email])].filter((x) => x !== email) } : {}),
        });
      } else {
        const { personalEmail: old, schoolEmail: school } = o.data;
        const personal = email === school ? old : email;
        if (old && old !== personal && old !== school) tx.delete(db.doc(`emailIndex/${old}`));
        const verified = verifiedNow(o).filter((x) => x === school);
        tx.update(o.ref, { ...done, personalEmail: personal ?? null, verifiedEmails: [...new Set([...verified, email])] });
      }
      tx.set(idxRef, indexOf(o));
    });
  } catch (e) {
    await move?.undo?.().catch((x) => logger.error("คืนอีเมลเข้าสู่ระบบของครูไม่สำเร็จ", { teacherId: o.id, error: String(x) }));
    throw e;
  }
  await deleteUserIfAny(verifyUid(o.kind, o.id));
  await writeAudit({
    actorUid: ctx.uid,
    actorName: o.name,
    action: "verify_email",
    target: `${o.kind}s/${o.id}`,
    before: { email: before || null },
    after: { email },
  });
  if (!move) return { status: "verified", email };
  await syncTeacherClaims(o.id, { ...(o.data as TeacherDoc), email }, move.uid);
  return { status: "verified", email, token: await auth.createCustomToken(move.uid) };
}

/**
 * นักเรียน/ครูขอยืนยันอีเมลปัจจุบัน หรือเพิ่ม/เปลี่ยนเป็นอีเมลใหม่
 * คืน token ของบัญชีที่ถืออีเมลนั้น ให้แอปสั่ง Firebase ส่งอีเมลยืนยัน (token นี้ไม่มีสิทธิ์อื่น)
 */
export const startEmailVerification = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const o = await ownerOf(ctx);
  const d = obj(req.data);
  const email = (str(d.email, "อีเมล", { optional: true, pattern: RE.email, max: 200 }) || currentEmail(o)).trim().toLowerCase();
  if (!email) fail("invalid-argument", "กรุณากรอกอีเมล");
  if (verifiedNow(o).includes(email)) return { status: "verified", email };

  const now = Date.now();
  const p = o.data.emailPending;
  const wait = p?.address === email ? Math.ceil((p.sentAt + RESEND_MS - now) / 1000) : 0;
  if (wait > 0) fail("resource-exhausted", `เพิ่งส่งอีเมลไปเมื่อครู่ กรุณารออีก ${wait} วินาที`);
  const sends = o.data.emailSends;
  const today = sends && now - sends.since < DAY_MS ? sends : { since: now, count: 0 };
  if (today.count >= MAX_PER_DAY) fail("resource-exhausted", `ส่งอีเมลยืนยันได้ไม่เกิน ${MAX_PER_DAY} ครั้งต่อวัน กรุณาลองใหม่พรุ่งนี้`);

  const idx = await db.doc(`emailIndex/${email}`).get();
  if (idx.exists && !isMine(o, idx)) fail("already-exists", TAKEN);

  let uid = verifyUid(o.kind, o.id);
  const holder = await userByEmail(email);
  if (holder && ownUid(o, holder.uid)) {
    if (holder.emailVerified) return applyVerified(o, email, ctx);
    uid = holder.uid;
  } else {
    // บัญชีอื่นที่มีสิทธิ์ในระบบถืออีเมลนี้อยู่ · ถ้าเป็นบัญชีชั่วคราว/บัญชี Google ที่ยังไม่ผูก ใช้อีเมลนี้ต่อได้
    if (holder && !isVerifyUid(holder.uid) && Object.keys(holder.customClaims ?? {}).length > 0) fail("already-exists", TAKEN);
    if (holder) await deleteUserIfAny(holder.uid);
    await deleteUserIfAny(uid);
    await auth.createUser({ uid, email, emailVerified: false, displayName: o.name });
  }
  await o.ref.update({ emailPending: { address: email, sentAt: now }, emailSends: { since: today.since, count: today.count + 1 } });
  return { status: "pending", email, token: await auth.createCustomToken(uid) };
});

/** ตรวจว่ากดลิงก์ยืนยันแล้วหรือยัง ถ้าแล้วให้อีเมลนั้นมีผล · cancel = เลิกรอ */
export const confirmEmail = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const o = await ownerOf(ctx);
  const p = o.data.emailPending;
  if (!p) return { status: "none" };
  const stop = async (status: "none" | "expired") => {
    await deleteUserIfAny(verifyUid(o.kind, o.id));
    await o.ref.update({ emailPending: FieldValue.delete() });
    return { status, email: p.address };
  };
  if ((req.data as { cancel?: unknown } | null)?.cancel === true) return stop("none");
  const u = await userByEmail(p.address);
  const own = !!u && ownUid(o, u.uid);
  if (!u || (!own && u.uid !== verifyUid(o.kind, o.id))) return stop("expired");
  // เจ้าของอีเมลตัวจริงเข้าสู่ระบบด้วย Google บนอีเมลนี้ ไม่ใช่การกดลิงก์ของคำขอนี้
  if (!own && u.providerData.some((x) => x.providerId === "google.com")) return stop("expired");
  if (!u.emailVerified) return { status: "pending", email: p.address };
  return applyVerified(o, p.address, ctx);
});
