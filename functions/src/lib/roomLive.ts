import type { DocumentSnapshot, Query } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { db, rtdb } from "./firebase";
import { timesOf, type ActivityDoc } from "./activity";
import { moduleOn } from "./modules";
import { getSettings } from "./settings";
import { refreshRooms } from "./awardScores";
import { liveCells, type LiveAttendance, type LiveCell } from "./liveCells";

/**
 * คะแนนห้องแบบเรียลไทม์: ยอดรายห้องของกิจกรรมที่กำลังจัด เก็บใน Realtime Database ที่ roomLive/{ภาคเรียน}/{กิจกรรม}
 * นักเรียนและครูทุกคนอ่านได้ จึงเก็บเฉพาะจำนวนของห้อง ไม่มีชื่อหรือรหัสนักเรียน
 * นับใหม่จากรายการเช็กอินจริงของห้องทุกครั้ง (ไม่ใช่บวกทีละ 1) ยอดจึงไม่คลาดเคลื่อนแม้เหตุการณ์มาซ้ำหรือสลับลำดับ
 */
interface LiveNode {
  name: string;
  /** ปิดเช็กอิน / ปิดเช็กเอาต์ (ms) */
  inUntil: number;
  outUntil: number;
  /** นับใหม่ทั้งกิจกรรมครั้งล่าสุด */
  syncedAt: number;
  per: Record<string, LiveCell & { r: number }>;
}

const nodeRef = (semesterId: string, activityId: string) => rtdb.ref(`roomLive/${semesterId}/${activityId}`);
export const isLive = (a: Pick<ActivityDoc, "status" | "isRemedial"> | undefined): boolean => a?.status === "published" && !a.isRemedial;

const attendanceOf = (d: DocumentSnapshot): LiveAttendance => ({
  studentId: d.id,
  classId: d.get("classId") as string,
  checkedIn: !!d.get("checkInAt"),
  onTime: d.get("onTime") === true,
  hoursEarned: (d.get("hoursEarned") as number | undefined) ?? 0,
  flags: (d.get("flags") as string[] | undefined) ?? [],
});

/** นับยอดของห้องที่ระบุ (ไม่ระบุ = ทุกห้องในกลุ่มเป้าหมาย) → ยอดและเวลาที่อ่านข้อมูล */
async function count(id: string, a: ActivityDoc, only?: string[]): Promise<{ cells: Record<string, LiveCell>; at: number }> {
  const narrow = (q: Query): Query => (only ? q.where("classId", "in", only) : q);
  const inScope = (c: string) => !only || only.includes(c);
  const targets = (a.targets ?? []).filter(inScope);
  const [att, leaveSnap, classes, picked] = await Promise.all([
    narrow(db.collection(`activities/${id}/attendance`)).select("classId", "checkInAt", "onTime", "hoursEarned", "flags").get(),
    narrow(db.collection("leaves").where("activityId", "==", id).where("status", "==", "approved")).select("classId", "studentId").get(),
    targets.length ? db.getAll(...targets.map((c) => db.doc(`classes/${c}`))) : [],
    pickedByClass(a, only),
  ]);
  const leaves = new Map<string, Set<string>>();
  leaveSnap.forEach((d) => {
    const c = d.get("classId") as string;
    leaves.set(c, (leaves.get(c) ?? new Set()).add(d.get("studentId") as string));
  });
  const counts = Object.fromEntries(classes.map((c) => [c.id, (c.get("studentCount") as number | undefined) ?? 0]));
  return { cells: liveCells({ targets, picked, counts, leaves, attendance: att.docs.map(attendanceOf) }), at: att.readTime.toMillis() };
}

/** นักเรียนที่เลือกเป็นรายคน (ไม่รวมคนที่อยู่ในห้องซึ่งต้องเข้าทั้งห้องอยู่แล้ว) */
async function pickedByClass(a: ActivityDoc, only?: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const ids = a.targetStudents ?? [];
  const whole = a.targets ?? [];
  if (!ids.length || only?.every((c) => whole.includes(c))) return out;
  const docs = only
    ? (await db.collection("students").where("classId", "in", only).select("classId", "status").get()).docs.filter((d) => ids.includes(d.id))
    : (await Promise.all(Array.from({ length: Math.ceil(ids.length / 300) }, (_, i) => db.getAll(...ids.slice(i * 300, (i + 1) * 300).map((x) => db.doc(`students/${x}`)))))).flat();
  for (const d of docs) {
    const c = d.get("classId") as string | undefined;
    if (!c || d.get("status") !== "active" || whole.includes(c)) continue;
    out.set(c, [...(out.get(c) ?? []), d.id]);
  }
  return out;
}

/** นับใหม่ทั้งกิจกรรม แล้วสร้างหรือปรับยอดสดให้ตรง */
export async function syncLive(id: string, given?: ActivityDoc): Promise<void> {
  const a = given ?? ((await db.doc(`activities/${id}`).get()).data() as ActivityDoc | undefined);
  if (!a || !isLive(a)) return;
  const times = timesOf(a, await getSettings());
  const { cells, at } = await count(id, a);
  await nodeRef(a.semesterId, id).transaction((cur: LiveNode | null): LiveNode => {
    const per: LiveNode["per"] = {};
    for (const [c, cell] of Object.entries(cells)) {
      const old = cur?.per?.[c];
      per[c] = old && old.r > at ? old : { ...cell, r: at };
    }
    return { name: a.name, inUntil: times.checkInClose, outUntil: times.checkOutClose, syncedAt: Math.max(at, cur?.syncedAt ?? 0), per };
  });
}

/** มีการเช็กอิน/เช็กเอาต์/แก้ไขในห้องนี้: นับใหม่เฉพาะห้อง · ครั้งแรกของกิจกรรมสร้างยอดของทุกห้อง */
export async function updateLive(id: string, classIds: string[]): Promise<void> {
  const a = (await db.doc(`activities/${id}`).get()).data() as ActivityDoc | undefined;
  if (!a || !isLive(a)) return;
  const ref = nodeRef(a.semesterId, id);
  if (!(await ref.child("outUntil").get()).exists()) return syncLive(id, a);
  const { cells, at } = await count(id, a, classIds);
  await Promise.all(
    Object.entries(cells).map(([c, cell]) =>
      ref.child(`per/${c}`).transaction((cur: (LiveCell & { r: number }) | null) => (cur && cur.r > at ? undefined : { ...cell, r: at })),
    ),
  );
}

export const removeLive = (semesterId: string, id: string): Promise<void> => nodeRef(semesterId, id).remove();

/**
 * ปรับคะแนนห้องทันทีหลังอนุมัติใบลา คำร้อง หรือแก้การเข้าร่วมรายคน
 * กิจกรรมที่ปิดแล้วคิดคะแนนของห้องใหม่ · ที่กำลังจัดปรับยอดสด (มีเมื่อเริ่มเช็กอินแล้ว)
 * งานหลักสำเร็จไปแล้ว จึงไม่ให้ความผิดพลาดตรงนี้กระทบ (รอบกลางคืนคำนวณใหม่ให้อยู่แล้ว)
 */
export async function refreshBoard(id: string, a: ActivityDoc, classIds: string[]): Promise<void> {
  try {
    if (!(await moduleOn("contest"))) return;
    if (a.status === "closed") await refreshRooms(a.semesterId, classIds);
    else if (isLive(a) && (await nodeRef(a.semesterId, id).child("outUntil").get()).exists()) await updateLive(id, classIds);
  } catch (e) {
    logger.warn("ปรับคะแนนห้องไม่สำเร็จ", { id, classIds, error: String(e) });
  }
}

/** ตรวจยอดสดที่ค้างอยู่: เอากิจกรรมที่จบแล้วออก และนับใหม่ทั้งกิจกรรม 1 ครั้งหลังปิดเช็กอิน และ 1 ครั้งหลังปิดเช็กเอาต์ */
export async function healLive(now = Date.now()): Promise<void> {
  const all = (await rtdb.ref("roomLive").get()).val() as Record<string, Record<string, Partial<LiveNode>>> | null;
  for (const [semesterId, nodes] of Object.entries(all ?? {})) {
    for (const [id, n] of Object.entries(nodes)) {
      const a = (await db.doc(`activities/${id}`).get()).data() as ActivityDoc | undefined;
      if (!isLive(a) || a!.semesterId !== semesterId) await removeLive(semesterId, id);
      else if ([n.inUntil ?? 0, n.outUntil ?? 0].some((t) => t <= now && (n.syncedAt ?? 0) < t)) await syncLive(id, a);
    }
  }
}
