import type { Timestamp } from "firebase-admin/firestore";
import { db } from "./firebase";
import { fail } from "./errors";
import type { Ctx, StudentDoc, Teacher } from "./ctx";
import { requireTeacher } from "./ctx";
import { computeWindowTimes, type WindowTimes } from "./windows";
import type { AppSettings, WindowSettings } from "./settings";
import type { KioskPlan } from "./kiosk";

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
  owner: string;
  ownerName: string;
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
  photos: string[];
  actual?: Record<string, unknown> | null;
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

/** ครูที่จัดการกิจกรรมได้: ครูผู้รับผิดชอบ หรือ ฝ่ายกิจการฯ / ผู้ดูแลระบบ */
export async function requireActivityManager(ctx: Ctx, a: ActivityDoc): Promise<Teacher> {
  const t = await requireTeacher(ctx);
  if (t.roles.includes("affairs") || t.roles.includes("admin")) return t;
  if (a.owner === t.id) return t;
  fail("permission-denied", "เฉพาะครูผู้รับผิดชอบกิจกรรมหรือฝ่ายกิจการนักเรียนเท่านั้น");
}

export function activityEnded(a: Pick<ActivityDoc, "status" | "start" | "end" | "windows">, settings: AppSettings, now: number): boolean {
  if (a.status === "closed") return true;
  return now > timesOf(a, settings).checkOutClose;
}
