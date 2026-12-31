import type { CallableRequest } from "firebase-functions/v2/https";
import { db } from "./firebase";
import { fail, MSG } from "./errors";
import type { Role } from "./settings";
import type { ClassHistory } from "./schoolYear";

export interface Ctx {
  uid: string;
  roles: Role[];
  sid?: string;
  classId?: string;
  tid?: string;
  hc: string[];
  kioskId?: string;
  /** รอบการจับคู่ของ iPad ที่ออก token นี้ (claim kg) */
  kioskGen?: number;
  email?: string;
  emailVerified: boolean;
  provider?: string;
  name?: string;
}

export function ctxOf(req: CallableRequest): Ctx {
  const a = req.auth;
  if (!a) fail("unauthenticated", MSG.unauthenticated);
  const t = a.token as Record<string, unknown>;
  const firebase = (t.firebase ?? {}) as { sign_in_provider?: string };
  return {
    uid: a.uid,
    roles: Array.isArray(t.roles) ? (t.roles as Role[]) : [],
    sid: typeof t.sid === "string" ? t.sid : undefined,
    classId: typeof t.classId === "string" ? t.classId : undefined,
    tid: typeof t.tid === "string" ? t.tid : undefined,
    hc: Array.isArray(t.hc) ? (t.hc as string[]) : [],
    kioskId: typeof t.kiosk === "string" ? t.kiosk : undefined,
    kioskGen: typeof t.kg === "number" ? t.kg : undefined,
    email: typeof t.email === "string" ? t.email.toLowerCase() : undefined,
    emailVerified: t.email_verified === true,
    provider: firebase.sign_in_provider,
    name: typeof t.name === "string" ? t.name : undefined,
  };
}

/** ข้อมูลการยืนยันอีเมล (ใช้เหมือนกันทั้งครูและนักเรียน) */
interface EmailState {
  /** อีเมลของบัญชีนี้ที่เจ้าของยืนยันแล้ว */
  verifiedEmails?: string[];
  /** อีเมลที่ส่งลิงก์ไปแล้ว รอเจ้าของกด (ยังไม่มีผล) */
  emailPending?: { address: string; sentAt: number } | null;
  /** จำนวนครั้งที่ส่งในรอบ 24 ชั่วโมง */
  emailSends?: { since: number; count: number };
}

export interface TeacherDoc extends EmailState {
  name: string;
  email: string;
  roles: Role[];
  homeroomClasses: string[];
  maxDevices?: number | null;
  active: boolean;
  authUids?: string[];
  phone?: string | null;
  department?: string | null;
  position?: string | null;
  /** อีเมลที่เคยใช้ (นำเข้าไฟล์ Excel เดิมแล้วยังจับคู่กับครูคนเดิมได้) */
  previousEmails?: string[];
  /** รีเซ็ตรหัสผ่านครั้งล่าสุด · temp = ยังใช้รหัสชั่วคราว · setAt = เวลาที่ตั้งรหัสชั่วคราว (ms) */
  passwordReset?: { at?: unknown; by?: string; temp?: boolean; setAt?: number };
}

export interface Teacher {
  id: string;
  data: TeacherDoc;
  roles: Role[];
}

/**
 * ตรวจสิทธิ์ครูจากเอกสาร teachers (แหล่งข้อมูลจริง) ไม่ใช่จาก claim อย่างเดียว
 * เพื่อให้การถอดบทบาทมีผลทันที
 */
export async function requireTeacher(ctx: Ctx, ...roles: Role[]): Promise<Teacher> {
  if (!ctx.tid) fail("permission-denied", MSG.forbidden);
  const snap = await db.doc(`teachers/${ctx.tid}`).get();
  if (!snap.exists) fail("permission-denied", MSG.forbidden);
  const data = snap.data() as TeacherDoc;
  if (!data.active) fail("permission-denied", "บัญชีครูนี้ถูกปิดการใช้งาน");
  if (roles.length > 0 && !roles.some((r) => data.roles.includes(r))) {
    fail("permission-denied", MSG.forbidden);
  }
  return { id: snap.id, data, roles: data.roles };
}

export function canManageClass(t: Teacher, classId: string): boolean {
  if (t.roles.includes("affairs") || t.roles.includes("admin")) return true;
  return t.roles.includes("homeroom") && (t.data.homeroomClasses ?? []).includes(classId);
}

export interface StudentDoc extends EmailState {
  studentId: string;
  prefix: string;
  firstName: string;
  lastName: string;
  fullName: string;
  gradeLevel: number;
  room: number;
  classId: string;
  number: number;
  schoolEmail?: string | null;
  /** มีเลขบัตรประชาชน (แฮช) สำหรับเข้าสู่ระบบแล้ว — ไม่เก็บเลขจริง */
  hasNationalId?: boolean;
  personalEmail?: string | null;
  boundDeviceId?: string | null;
  faceStatus: "none" | "pending" | "approved" | "rejected";
  consent?: {
    version: string;
    at: unknown;
    deviceId: string;
    guardianConfirmed: boolean;
    declined?: boolean;
    withdrawnAt?: unknown;
  } | null;
  status: "active" | "graduated" | "transferred" | "suspended";
  onTimeStreak?: number;
  uid?: string;
  /** ห้องของแต่ละปีการศึกษาที่ผ่านมา (คีย์ y2569) บันทึกเมื่อขึ้นปีการศึกษาใหม่ */
  classHistory?: ClassHistory;
  /** ปีการศึกษาที่จบหรือย้ายออก */
  leftYear?: number;
  /** ผู้สำเร็จการศึกษาเข้าดูผลและดาวน์โหลดเกียรติบัตรได้ถึงเวลานี้ */
  accessUntil?: { toMillis(): number } | null;
}

/** ผู้สำเร็จการศึกษาเข้าดูผลย้อนหลังได้อีกกี่วัน */
export const ALUMNI_DAYS = 365;
/** จบการศึกษาแล้วและยังอยู่ในช่วงที่เข้าดูผลย้อนหลังได้ */
export const isAlumni = (s: Pick<StudentDoc, "status" | "accessUntil">): boolean => s.status === "graduated" && (s.accessUntil?.toMillis() ?? 0) > Date.now();
/** เข้าสู่ระบบได้: นักเรียนปัจจุบัน หรือผู้สำเร็จการศึกษาที่ยังไม่ครบกำหนด */
export const canSignIn = (s: Pick<StudentDoc, "status" | "accessUntil">): boolean => s.status === "active" || isAlumni(s);
export const signInError = (s: Pick<StudentDoc, "status">): string => (s.status === "graduated" ? "ครบกำหนดเข้าดูผลย้อนหลังของผู้สำเร็จการศึกษาแล้ว หากต้องการเอกสาร กรุณาติดต่อฝ่ายกิจการนักเรียน" : MSG.studentInactive);

/** นักเรียนที่เข้าสู่ระบบ · alumni = ให้ผู้สำเร็จการศึกษาใช้ได้ด้วย (เฉพาะการดูผลของตนเอง) */
export async function requireStudent(ctx: Ctx, opts: { alumni?: boolean } = {}): Promise<{ id: string; data: StudentDoc }> {
  if (!ctx.sid || !(ctx.roles.includes("student") || (opts.alumni && ctx.roles.includes("alumni")))) fail("permission-denied", MSG.forbidden);
  const snap = await db.doc(`students/${ctx.sid}`).get();
  if (!snap.exists) fail("not-found", "ไม่พบข้อมูลนักเรียน");
  const data = snap.data() as StudentDoc;
  if (data.status !== "active" && !(opts.alumni && isAlumni(data))) fail("permission-denied", signInError(data));
  return { id: snap.id, data };
}

export async function requireKiosk(ctx: Ctx): Promise<{ id: string; data: Record<string, unknown> }> {
  if (!ctx.kioskId) fail("permission-denied", MSG.forbidden);
  const snap = await db.doc(`kiosks/${ctx.kioskId}`).get();
  if (!snap.exists || snap.get("status") !== "active") {
    fail("permission-denied", "เครื่อง iPad นี้ถูกยกเลิกแล้ว กรุณาติดต่อฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบ");
  }
  // token จากการจับคู่ครั้งก่อน (เครื่องเดิม/เครื่องอื่นที่จับคู่ใหม่ไปแล้ว) ใช้ไม่ได้
  if ((ctx.kioskGen ?? 0) !== ((snap.get("pairGen") as number | undefined) ?? 0)) {
    fail("permission-denied", "เครื่อง iPad นี้ถูกจับคู่ใหม่แล้ว กรุณาจับคู่ด้วยรหัสใหม่จากฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบ");
  }
  return { id: snap.id, data: snap.data() ?? {} };
}

export function actorName(ctx: Ctx, teacher?: Teacher): string {
  return teacher?.data.name ?? ctx.name ?? ctx.email ?? ctx.uid;
}
