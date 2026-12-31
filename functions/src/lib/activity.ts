import type { Timestamp } from "firebase-admin/firestore";
import { db } from "./firebase";
import { fail } from "./errors";
import type { Ctx, StudentDoc, Teacher } from "./ctx";
import { requireTeacher } from "./ctx";
import { ahead } from "./pool";
import { computeWindowTimes, type WindowTimes } from "./windows";
import type { AppSettings, WindowSettings } from "./settings";
import type { KioskPlan } from "./kiosk";
import type { TargetSpec } from "./targetSpec";

export type CheckMode = "A" | "B" | "C" | "D";
export type ActivityStatus = "draft" | "published" | "closed" | "cancelled";

export interface ActivityDoc {
  name: string;
  type: string;
  description: string;
  semesterId: string;
  start: Timestamp;
  end: Timestamp;
  location: { lat: number; lng: number; name: string };
  radiusM: number;
  modes: CheckMode[];
  hours: number;
  points: number | null;
  targets: string[];
  targetGrades: number[];
  targetStudents: string[];
  targetCount: number;
  /** ครูผู้รับผิดชอบคนแรก (คงไว้เพื่อความเข้ากันได้) */
  owner: string;
  ownerName: string;
  /** ครูผู้รับผิดชอบทั้งหมด (หลายคนได้) */
  owners?: string[];
  ownerNames?: string[];
  /** กลุ่มเป้าหมายที่ผู้สร้างเลือก (ก่อนแตกเป็น targets/targetStudents) */
  targetSpec?: TargetSpec;
  targetLabel?: string;
  targetGroupNames?: Record<string, string>;
  status: ActivityStatus;
  windows: WindowSettings;
  windowStart: Timestamp;
  windowEnd: Timestamp;
  kioskShare: number | null;
  noPhones: boolean;
  kioskMethod: "face" | "qr";
  kioskSpare: number | null;
  kioskCountAuto: number;
  kioskCountOverride: number | null;
  assignedKiosks: string[];
  kioskPlan?: KioskPlan | null;
  isRemedial: boolean;
  /** ใช้คิดชั่วโมงสาธารณประโยชน์ปลายภาค (กิจกรรมเดิมที่ไม่มีค่านี้ = ใช้) */
  countsHours?: boolean;
  /** กิจกรรมซ่อมนี้ซ่อมให้กิจกรรมใด */
  remedialFor?: string | null;
  photos: string[];
  /** ส่งรายงานผลการจัดกิจกรรมครั้งแรกเมื่อใด (เนื้อหาอยู่ที่ activityReports/{id}) */
  reportedAt?: Timestamp | null;
  actual?: Record<string, unknown> | null;
  /** เปิดอีกครั้งหลังเลยเวลาแล้ว: เปิดไว้ให้ครูบันทึกแทนถึงเวลานี้ แล้วปิดอัตโนมัติ */
  reopenUntil?: Timestamp | null;
  reopenedAt?: unknown;
  /** ล้างผลการเช็กอินทั้งกิจกรรมครั้งล่าสุด (รายการค้างใน iPad ที่บันทึกก่อนเวลานี้จะไม่ถูกนำเข้า) */
  attendanceClearedAt?: Timestamp | null;
  /** เปิดระบบให้จากคำขอจัดกิจกรรมของครู */
  requestId?: string;
}

export async function loadActivity(id: string): Promise<ActivityDoc> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) fail("invalid-argument", "รหัสกิจกรรมไม่ถูกต้อง");
  const snap = await db.doc(`activities/${id}`).get();
  if (!snap.exists) fail("not-found", "ไม่พบกิจกรรมนี้");
  return snap.data() as ActivityDoc;
}

export function timesOf(a: Pick<ActivityDoc, "start" | "end" | "windows">, settings: AppSettings): WindowTimes {
  return computeWindowTimes(a.start.toMillis(), a.end.toMillis(), { ...settings.windows, ...a.windows });
}

export function isTargeted(a: Pick<ActivityDoc, "targets" | "targetStudents">, studentId: string, s: Pick<StudentDoc, "classId">): boolean {
  return (a.targets ?? []).includes(s.classId) || (a.targetStudents ?? []).includes(studentId);
}

export function isActivityOwner(a: Pick<ActivityDoc, "owner" | "owners">, teacherId: string): boolean {
  return a.owner === teacherId || (a.owners ?? []).includes(teacherId);
}

/** ครูที่จัดการกิจกรรมได้: ครูผู้รับผิดชอบ หรือ ฝ่ายกิจการฯ / ผู้ดูแลระบบ */
function assertManager(t: Teacher, a: ActivityDoc): Teacher {
  if (t.roles.includes("affairs") || t.roles.includes("admin")) return t;
  if (isActivityOwner(a, t.id)) return t;
  fail("permission-denied", "เฉพาะครูผู้รับผิดชอบกิจกรรมหรือฝ่ายกิจการนักเรียนเท่านั้น");
}

/** อ่านกิจกรรมพร้อมกับตรวจสิทธิ์ครูที่จัดการกิจกรรมได้ */
export async function loadManaged(ctx: Ctx, id: string): Promise<{ a: ActivityDoc; t: Teacher }> {
  const teacher = ahead(requireTeacher(ctx));
  const a = await loadActivity(id);
  return { a, t: assertManager(await teacher, a) };
}

export function activityEnded(a: Pick<ActivityDoc, "status" | "start" | "end" | "windows">, settings: AppSettings, now: number): boolean {
  if (a.status === "closed") return true;
  return now > timesOf(a, settings).checkOutClose;
}
