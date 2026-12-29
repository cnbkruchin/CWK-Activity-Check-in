import { FieldPath, type Transaction } from "firebase-admin/firestore";
import { db, FieldValue, Timestamp } from "./firebase";
import { fail } from "./errors";
import { workdays } from "./care";
import { assignKiosks, availableKiosks, planContext } from "./kioskAssign";
import { computeWindowTimes } from "./windows";
import { classLabelOf, classSort, type TargetSpec } from "./targetSpec";
import type { AppSettings } from "./settings";
import type { Teacher, TeacherDoc } from "./ctx";

/** pending รอพิจารณา · returned ส่งกลับให้แก้ไข · approved เปิดระบบให้แล้ว · rejected ไม่อนุมัติ · withdrawn ครูถอนคำขอ */
export type RequestStatus = "pending" | "returned" | "approved" | "rejected" | "withdrawn";
export type RequestStep = "submit" | "edit" | "resubmit" | "return" | "reject" | "withdraw" | "approve" | "activity_deleted";
export const NEEDS = ["qr", "cards", "ipad"] as const;
export const MAX_CO_TEACHERS = 9;
export const MAX_FILES = 3;

export interface HistoryItem {
  at: Timestamp;
  by: string;
  byName: string;
  step: RequestStep;
  note: string;
}

export interface ActivityRequestDoc {
  teacherId: string;
  teacherName: string;
  department: string;
  position: string;
  coTeachers: string[];
  coTeacherNames: string[];
  name: string;
  objective: string;
  start: Timestamp;
  end: Timestamp;
  locationName: string;
  targetSpec: TargetSpec;
  targetLabel: string;
  targetGroupNames: Record<string, string>;
  targets: string[];
  targetStudents: string[];
  targetCount: number;
  needs: (typeof NEEDS)[number][];
  needsNote: string;
  files: { path: string; name: string }[];
  /** ส่งล่วงหน้ากี่วันทำการ และน้อยกว่าที่โรงเรียนกำหนดหรือไม่ */
  leadDays: number;
  late: boolean;
  /** เหตุผลเมื่อส่งช้ากว่ากำหนดหรือเวลาทับกับกิจกรรมอื่น */
  exceptionReason: string;
  semesterId: string;
  status: RequestStatus;
  /** เพิ่มขึ้นทุกครั้งที่คำขอเปลี่ยน ใช้กันการพิจารณาข้อมูลชุดเก่า */
  rev: number;
  activityId: string | null;
  director?: { by: string; byName: string; at: Timestamp } | null;
  history: HistoryItem[];
}

export interface Slot {
  place: string;
  classes: string[];
  students: string[];
}

const plain = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s.·,-]+/g, "");
export const samePlace = (a: string, b: string) => !!plain(a) && plain(a) === plain(b);

/** นักเรียนที่อยู่ในทั้งสองรายการ: ห้องที่ซ้ำกัน และรายบุคคลที่ซ้ำกัน (classOf = ห้องของนักเรียนรายบุคคล) */
export function sharedStudents(a: Slot, b: Slot, classOf: Map<string, string>): { classes: string[]; students: string[] } {
  const inB = new Set(b.classes);
  const aStudents = new Set(a.students);
  return {
    classes: a.classes.filter((c) => inB.has(c)).sort(classSort),
    students: [
      ...new Set([
        ...a.students.filter((s) => b.students.includes(s) || inB.has(classOf.get(s) ?? "")),
        ...b.students.filter((s) => aStudents.has(s) || a.classes.includes(classOf.get(s) ?? "")),
      ]),
    ],
  };
}

/** ส่งล่วงหน้ากี่วันทำการ (จันทร์–ศุกร์ ไม่นับวันที่ส่ง) · minDays = 0 คือไม่กำหนด */
export function leadOf(now: number, start: number, minDays: number): { leadDays: number; late: boolean } {
  const leadDays = start > now ? workdays(now, start) : 0;
  return { leadDays, late: leadDays < minDays };
}

export interface Clash {
  kind: "activity" | "request";
  id: string;
  name: string;
  start: number;
  end: number;
  status: string;
  /** ห้องและจำนวนนักเรียนรายบุคคลที่ถูกเรียกทั้งสองกิจกรรม */
  classes: string[];
  students: number;
  samePlace: boolean;
}

export interface Plan extends Slot {
  start: number;
  end: number;
}

/** กิจกรรม (รวมฉบับร่าง) และคำขอที่ยังไม่ได้ข้อสรุป ซึ่งเวลาทับกันและใช้นักเรียนหรือสถานที่เดียวกัน */
export async function findClashes(p: Plan, skip: { activityId?: string | null; requestId?: string | null } = {}): Promise<Clash[]> {
  const [acts, reqs] = await Promise.all([
    db.collection("activities").where("status", "in", ["published", "draft"]).where("windowStart", "<", Timestamp.fromMillis(p.end)).get(),
    db.collection("activityRequests").where("status", "in", ["pending", "returned"]).get(),
  ]);
  const found = [
    ...acts.docs.filter((d) => d.id !== skip.activityId).map((d) => ({ kind: "activity" as const, d, place: String(d.get("location.name") ?? "") })),
    ...reqs.docs.filter((d) => d.id !== skip.requestId).map((d) => ({ kind: "request" as const, d, place: String(d.get("locationName") ?? "") })),
  ]
    .map(({ kind, d, place }) => ({
      kind,
      id: d.id,
      name: d.get("name") as string,
      status: d.get("status") as string,
      start: (d.get("start") as Timestamp).toMillis(),
      end: (d.get("end") as Timestamp).toMillis(),
      place,
      classes: (d.get("targets") as string[] | undefined) ?? [],
      students: (d.get("targetStudents") as string[] | undefined) ?? [],
    }))
    .filter((x) => x.start < p.end && x.end > p.start);
  if (!found.length) return [];

  const classOf = await classesOf([...p.students, ...found.flatMap((x) => x.students)]);
  return found
    .map(({ place, classes, students, ...x }) => {
      const shared = sharedStudents(p, { place, classes, students }, classOf);
      return { ...x, classes: shared.classes, students: shared.students.length, samePlace: samePlace(p.place, place) };
    })
    .filter((x) => x.classes.length || x.students || x.samePlace)
    .sort((a, b) => a.start - b.start)
    .slice(0, 20);
}

async function classesOf(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 30) {
    const snap = await db.collection("students").where(FieldPath.documentId(), "in", unique.slice(i, i + 30)).select("classId").get();
    snap.forEach((d) => out.set(d.id, d.get("classId") as string));
  }
  return out;
}

/** ข้อความสรุปการชนกัน 1 รายการ เช่น “ตรวจสุขภาพ” (ม.1/1, ม.1/2) */
export function clashText(c: Clash): string {
  const who = [
    c.classes.length > 4 ? `${c.classes.length} ห้อง` : c.classes.map(classLabelOf).join(", "),
    c.students ? `นักเรียน ${c.students} คน` : "",
    c.samePlace ? "สถานที่เดียวกัน" : "",
  ].filter(Boolean);
  return `“${c.name}” (${who.join(" · ")})`;
}

/** iPad ที่ต้องใช้และเครื่องที่ว่างในช่วงเวลานั้น (สูตรเดียวกับตอนสร้างกิจกรรม) */
export async function kioskOutlook(p: Pick<Plan, "start" | "end">, targetCount: number, settings: AppSettings, activityId: string | null) {
  const ctx = await planContext(
    { start: Timestamp.fromMillis(p.start), end: Timestamp.fromMillis(p.end), windows: settings.windows, noPhones: false, kioskShare: null, kioskMethod: "face" },
    settings,
  );
  const t = computeWindowTimes(p.start, p.end, settings.windows);
  return db.runTransaction(async (tx) => {
    const available = await availableKiosks(tx, t.checkInOpen, Math.max(t.checkOutClose, t.checkInClose), activityId);
    const { plan } = assignKiosks({ ctx, targetCount, settings, method: "face", spare: null, override: null, enabled: true, available, current: [] });
    return { need: plan.total, free: available.length, shortage: plan.shortage };
  });
}

export const requestRef = (id: string) => db.doc(`activityRequests/${id}`);
export const stepOf = (t: Teacher, step: RequestStep, note = ""): HistoryItem => ({ at: Timestamp.now(), by: t.id, byName: t.data.name, step, note });

export const STATUS_TEXT: Record<RequestStatus, string> = {
  pending: "รอพิจารณา",
  returned: "ส่งกลับให้ครูแก้ไขแล้ว",
  approved: "เปิดระบบให้แล้ว",
  rejected: "ไม่อนุมัติแล้ว",
  withdrawn: "ครูถอนคำขอแล้ว",
};

/** คำขอที่ยังรอพิจารณา และยังเป็นข้อมูลชุดเดียวกับที่ผู้พิจารณาเปิดดู */
export function requirePending(r: ActivityRequestDoc | undefined, rev: number): ActivityRequestDoc {
  if (!r) fail("not-found", "ไม่พบคำขอนี้");
  if (r.status !== "pending") fail("failed-precondition", `คำขอนี้${STATUS_TEXT[r.status]} กรุณาโหลดหน้าใหม่`);
  if (r.rev !== rev) fail("aborted", "ครูแก้ไขคำขอนี้หลังจากที่คุณเปิดดู กรุณาโหลดหน้าใหม่แล้วตรวจอีกครั้ง");
  return r;
}

/** ครูในคำขอที่ยังไม่มีหน้าที่ครูผู้รับผิดชอบกิจกรรม: การเปิดระบบให้จะเพิ่มหน้าที่นี้ให้ */
export const canOwn = (t: Pick<TeacherDoc, "roles">) => t.roles.some((r) => ["activity_owner", "affairs", "admin"].includes(r));
export const peopleOf = (r: Pick<ActivityRequestDoc, "teacherId" | "coTeachers">) => [r.teacherId, ...(r.coTeachers ?? [])];

/** ปิดคำขอเป็น "เปิดระบบให้แล้ว" พร้อมผูกกับกิจกรรม (ใน transaction เดียวกับการสร้างกิจกรรม) */
export function approveInTx(tx: Transaction, id: string, r: ActivityRequestDoc, t: Teacher, activityId: string, semesterId: string): void {
  tx.update(requestRef(id), {
    status: "approved",
    activityId,
    semesterId,
    rev: r.rev + 1,
    director: { by: t.id, byName: t.data.name, at: Timestamp.now() },
    history: [...r.history, stepOf(t, "approve")],
    reviewedBy: t.id,
    reviewerName: t.data.name,
    reviewedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

/** กิจกรรมที่เปิดให้ถูกลบ: คำขอกลับมารอพิจารณา เพื่อเปิดระบบใหม่หรือไม่อนุมัติพร้อมเหตุผล */
export async function releaseRequests(activityId: string, t: Teacher, reason: string): Promise<{ id: string; data: ActivityRequestDoc }[]> {
  const snap = await db.collection("activityRequests").where("activityId", "==", activityId).get();
  const out = snap.docs.map((d) => ({ id: d.id, data: d.data() as ActivityRequestDoc })).filter((x) => x.data.status === "approved");
  for (const { id, data } of out) {
    await requestRef(id).update({
      status: "pending",
      activityId: null,
      director: null,
      rev: data.rev + 1,
      history: [...data.history, stepOf(t, "activity_deleted", reason)],
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  return out;
}
