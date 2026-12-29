import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { callOpts } from "../config";
import { auth, db, FieldValue, rtdb } from "../lib/firebase";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher, type TeacherDoc } from "../lib/ctx";
import { bool, obj, RE, strArr } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { syncTeacherClaims } from "../lib/claims";
import { appLink } from "../lib/notify";
import { mailErrorText, passwordUpdatedAt, sendPasswordResetMail } from "../lib/identity";
import { loginUserByEmail } from "../lib/mailUser";
import { newTempPassword, unknownPassword } from "../lib/tempPassword";

interface ResetRow {
  id: string;
  ok: boolean;
  name: string;
  email: string;
  homeroomClasses: string[];
  /** รหัสผ่านชั่วคราว ส่งกลับครั้งเดียว ไม่เก็บและไม่บันทึกที่ใด */
  password?: string;
  mail?: "sent" | "failed";
  error?: string;
}

async function resetOne(id: string, by: string, temp: boolean, email: boolean): Promise<ResetRow> {
  const ref = db.doc(`teachers/${id}`);
  const t = (await ref.get()).data() as TeacherDoc | undefined;
  const row: ResetRow = { id, ok: false, name: t?.name ?? id, email: t?.email ?? "", homeroomClasses: t?.homeroomClasses ?? [] };
  if (!t) return { ...row, error: "ไม่พบครูคนนี้" };
  if (!t.active) return { ...row, error: "บัญชีนี้ปิดการใช้งานอยู่" };

  const password = temp ? newTempPassword() : undefined;
  let user = await loginUserByEmail(t.email);
  // บัญชีที่มีคนสมัครไว้ด้วยอีเมลนี้โดยไม่ได้ยืนยัน: ยังไม่ให้สิทธิ์ครูจนกว่าจะตั้งรหัสใหม่จากอีเมล
  const trusted = !user || !!password || user.emailVerified || (t.authUids ?? []).includes(user.uid);
  if (!user) {
    // ยังไม่เคยเข้าระบบ จึงยังไม่มีบัญชีให้ตั้งรหัสผ่าน
    user = await auth.createUser({ email: t.email, password: password ?? unknownPassword(), displayName: t.name, emailVerified: false });
  } else if (password) {
    await auth.updateUser(user.uid, { password });
  }
  // รหัสเปลี่ยนแล้ว จากตรงนี้ต้องคืนรหัสให้ผู้ดูแลระบบเสมอ แม้ขั้นต่อไปจะไม่สำเร็จ
  if (password) row.password = password;
  if (trusted) await syncTeacherClaims(id, t, user.uid).catch((e) => logger.warn("ตั้งสิทธิ์บัญชีครูไม่สำเร็จ (จะตั้งให้ตอนเข้าสู่ระบบ)", { teacherId: id, error: String(e) }));
  if (password) {
    await Promise.all(
      [...new Set([...(t.authUids ?? []), user.uid])].map(async (uid) => {
        await auth.revokeRefreshTokens(uid).catch(() => undefined);
        await rtdb.ref(`presence/${uid}`).remove().catch(() => undefined);
      }),
    );
  }
  if (email) {
    try {
      await sendPasswordResetMail(t.email, appLink("/login"));
      row.mail = "sent";
    } catch (e) {
      logger.warn("ส่งอีเมลตั้งรหัสผ่านไม่สำเร็จ", { teacherId: id, error: String(e) });
      row.mail = "failed";
      row.error = mailErrorText(e);
    }
  }
  await ref
    .update({
      "passwordReset.at": FieldValue.serverTimestamp(),
      "passwordReset.by": by,
      ...(password ? { "passwordReset.temp": true, "passwordReset.setAt": Date.now() } : {}),
    })
    .catch((e) => logger.warn("บันทึกเวลารีเซ็ตรหัสผ่านไม่สำเร็จ", { teacherId: id, error: String(e) }));
  row.ok = !!password || row.mail === "sent";
  return row;
}

/**
 * ผู้ดูแลระบบรีเซ็ตรหัสผ่านของครูที่เลือก
 * - email: ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลที่ลงทะเบียน
 * - tempPassword: เปลี่ยนเป็นรหัสชั่วคราวทันที (รหัสเดิมใช้ไม่ได้ และออกจากระบบทุกเครื่อง) สำหรับพิมพ์ใบแจ้ง
 */
export const resetTeacherPasswords = onCall(callOpts({ timeoutSeconds: 180 }), async (req) => {
  const ctx = ctxOf(req);
  const admin = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  const ids = [...new Set(strArr(d.teacherIds, "ครูที่เลือก", { min: 1, max: 20, pattern: RE.docId }))];
  const email = bool(d.email, false);
  const temp = bool(d.tempPassword, false);
  if (!email && !temp) fail("invalid-argument", "เลือกอย่างน้อย 1 วิธี: ส่งอีเมล หรือออกรหัสผ่านชั่วคราว");
  if (ids.includes(admin.id)) fail("failed-precondition", "รีเซ็ตรหัสผ่านของตนเองที่นี่ไม่ได้ ให้กด “ลืมรหัสผ่าน” ในหน้าเข้าสู่ระบบ");

  const rows: ResetRow[] = [];
  for (let i = 0; i < ids.length; i += 5) {
    rows.push(
      ...(await Promise.all(
        ids.slice(i, i + 5).map((id) =>
          resetOne(id, admin.data.name, temp, email).catch((e): ResetRow => {
            logger.error("รีเซ็ตรหัสผ่านไม่สำเร็จ", { teacherId: id, error: String(e) });
            return { id, ok: false, name: id, email: "", homeroomClasses: [], error: "รีเซ็ตไม่สำเร็จ กรุณาลองใหม่" };
          }),
        ),
      )),
    );
  }
  await writeAudit({
    actorUid: ctx.uid,
    actorName: admin.data.name,
    action: "reset_teacher_passwords",
    target: ids.length === 1 ? `teachers/${ids[0]}` : "teachers",
    after: {
      teacherIds: rows.filter((r) => r.ok).map((r) => r.id),
      tempPassword: temp,
      emailed: rows.filter((r) => r.mail === "sent").length,
      failed: rows.filter((r) => !r.ok || r.mail === "failed").length,
    },
  });
  return { rows };
});

/** ครูที่เข้าด้วยรหัสผ่านยังใช้รหัสชั่วคราวอยู่หรือไม่ (ตั้งใหม่แล้วไม่ว่าจากในแอปหรือจากลิงก์ในอีเมล = ไม่) */
export async function usesTempPassword(teacherId: string, t: TeacherDoc, uid: string): Promise<boolean> {
  const r = t.passwordReset;
  if (!r?.temp) return false;
  try {
    const at = await passwordUpdatedAt(uid);
    if (at === null || at <= (r.setAt ?? 0)) return true;
    await db.doc(`teachers/${teacherId}`).update({ "passwordReset.temp": false });
  } catch (e) {
    // ตรวจไม่ได้ ไม่กันครูไว้หน้าประตู
    logger.warn("ตรวจรหัสผ่านชั่วคราวไม่สำเร็จ", { teacherId, error: String(e) });
  }
  return false;
}
