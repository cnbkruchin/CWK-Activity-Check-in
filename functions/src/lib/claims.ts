import { auth, db, FieldValue } from "./firebase";
import type { StudentDoc, TeacherDoc } from "./ctx";

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
}

export function studentUid(studentId: string): string {
  return `stu_${studentId}`;
}

/** ผู้สำเร็จการศึกษาได้บทบาท alumni แทน student จึงอ่านได้เฉพาะผลของตน และเช็กอินหรือยื่นคำร้องไม่ได้ */
export function studentClaims(studentId: string, s: Pick<StudentDoc, "classId" | "gradeLevel" | "status">) {
  const alumni = s.status === "graduated";
  return { roles: [alumni ? "alumni" : "student"], sid: studentId, classId: alumni ? "" : s.classId, grade: s.gradeLevel };
}

export function teacherClaims(teacherId: string, t: Pick<TeacherDoc, "roles" | "homeroomClasses">) {
  return {
    roles: t.roles,
    tid: teacherId,
    hc: t.homeroomClasses ?? [],
    admin: t.roles.includes("admin"),
  };
}

/** สร้าง/อัปเดตผู้ใช้ Auth ของนักเรียน (uid คงที่ stu_<รหัส>) แล้วออก custom token */
export async function issueStudentToken(studentId: string, s: StudentDoc): Promise<string> {
  const uid = studentUid(studentId);
  const claims = studentClaims(studentId, s);
  try {
    const u = await auth.getUser(uid);
    if (!same(u.customClaims, claims)) await auth.setCustomUserClaims(uid, claims);
    if (u.disabled) await auth.updateUser(uid, { disabled: false });
  } catch (e) {
    if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
    await auth.createUser({ uid, displayName: s.fullName });
    await auth.setCustomUserClaims(uid, claims);
  }
  if (s.uid !== uid) await db.doc(`students/${studentId}`).update({ uid });
  // ไม่ใส่ claims ใน custom token: claims ที่ฝังใน token จะติดไปกับเซสชันและทับค่าที่ตั้งภายหลัง
  // (นักเรียนที่ถูกย้ายห้องจะได้ห้องเดิมตลอดจนออกจากระบบ) · token แรกได้ claims จากบัญชีที่ตั้งไว้ด้านบนอยู่แล้ว
  return auth.createCustomToken(uid);
}

/** อัปเดต claims ของนักเรียนเมื่อย้ายห้อง (ถ้ามีบัญชีแล้ว) */
export async function syncStudentClaims(studentId: string, s: StudentDoc): Promise<void> {
  const uid = studentUid(studentId);
  try {
    const u = await auth.getUser(uid);
    const claims = studentClaims(studentId, s);
    if (!same(u.customClaims, claims)) await auth.setCustomUserClaims(uid, claims);
  } catch (e) {
    if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
  }
}

/** ตั้ง claims ให้ทุกบัญชี Auth ของครู */
export async function syncTeacherClaims(teacherId: string, t: TeacherDoc, extraUid?: string): Promise<void> {
  const uids = new Set(t.authUids ?? []);
  if (extraUid) uids.add(extraUid);
  const claims = t.active ? teacherClaims(teacherId, t) : {};
  for (const uid of uids) {
    try {
      const u = await auth.getUser(uid);
      if (!same(u.customClaims, claims)) await auth.setCustomUserClaims(uid, claims);
    } catch (e) {
      if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
    }
  }
  if (extraUid && !(t.authUids ?? []).includes(extraUid)) {
    await db.doc(`teachers/${teacherId}`).update({ authUids: FieldValue.arrayUnion(extraUid) });
  }
}
