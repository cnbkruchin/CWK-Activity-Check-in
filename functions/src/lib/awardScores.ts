import type { QueryDocumentSnapshot } from "firebase-admin/firestore";
import { db, FieldValue } from "./firebase";
import type { ActivityDoc } from "./activity";
import type { StudentDoc, TeacherDoc } from "./ctx";
import type { ResultRow, SemesterDoc } from "./results";
import { awardRulesOf, computeAwardScores, isTracked, rankRooms, type ActivityInput, type AwardKind, type AwardRules, type CareInput, type RegisterInput, type ResultInput, type RoomRow, type Tracking } from "./awards";
import { careOf, type CareRequest } from "./care";
import { classLabel } from "./validate";
import { isOn } from "./modules";
import { ahead } from "./pool";
import { readDocs } from "./read";
import { getSettings } from "./settings";
import { dayRange, toMs } from "./time";

export const GRADES = [1, 2, 3, 4, 5, 6] as const;

export async function loadAwardRules(): Promise<AwardRules> {
  return awardRulesOf((await db.doc("settings/awards").get()).data() as Partial<AwardRules> | undefined);
}

/** เอกสารที่เก็บคะแนนของแต่ละประเภท (นักเรียนแยกตามระดับชั้น เพื่อไม่ให้เอกสารใหญ่เกิน) */
export const scoreDocId = (semesterId: string, kind: AwardKind, grade?: number) => `${semesterId}_${kind === "room" ? "rooms" : kind === "student" ? `m${grade}` : "teachers"}`;

/** คะแนนของห้อง 1 ห้องที่บันทึกไว้ · prevRank = อันดับในชั้นก่อนปิดกิจกรรมล่าสุด (ใช้แสดงอันดับขึ้น/ลง) */
export type StoredRoom = RoomRow & { prevRank: number | null };

/**
 * เวลาที่เริ่มมีการประเมินกิจกรรม การเช็กอินของครูที่ปรึกษา และรายงานผลในระบบ (บันทึกครั้งแรกที่คิดคะแนนหลังอัปเดตเป็น 1.14.0)
 * กิจกรรมที่จบไปก่อนหน้านั้นไม่มีใครทำ 3 อย่างนี้ได้ จึงไม่นำมาหักคะแนน
 */
export const TRACKING = db.doc("counters/contest");
async function trackedSince(): Promise<Tracking & { since: number }> {
  let doc = await TRACKING.get();
  if (doc.get("since") === undefined) {
    await TRACKING.set({ since: Date.now() }, { merge: true });
    doc = await TRACKING.get();
  }
  const paused = doc.get("pausedAt") as number | undefined;
  return { since: doc.get("since") as number, gaps: [...((doc.get("gaps") as Tracking["gaps"] | undefined) ?? []), ...(paused ? [{ from: paused, to: Infinity }] : [])] };
}

const msOrNull = (v: unknown): number | null => (v ? toMs(v) : null);

/** นักเรียนที่ยังใช้งานอยู่ จำนวนผู้ที่อนุมัติใบหน้าแล้ว/ไม่ยินยอม แยกตามห้อง และใบหน้าที่ส่งให้ครูที่ปรึกษาพิจารณา */
async function currentStudents(): Promise<{ ids: Set<string>; register: Record<string, RegisterInput>; faces: CareRequest[] }> {
  const snap = await db
    .collection("students")
    .where("status", "==", "active")
    .select("classId", "faceStatus", "consent.declined", "consent.withdrawnAt", "consent.version", "faceSentAt", "faceReviewedAt", "faceReviewedBy")
    .get();
  const ids = new Set<string>();
  const faces: CareRequest[] = [];
  const register: Record<string, RegisterInput> = {};
  snap.forEach((d) => {
    const s = d.data() as Pick<StudentDoc, "classId" | "faceStatus" | "consent">;
    ids.add(d.id);
    const sent = msOrNull(d.get("faceSentAt"));
    if (sent) faces.push({ classId: s.classId, at: sent, doneAt: msOrNull(d.get("faceReviewedAt")), doneBy: (d.get("faceReviewedBy") as string | null) ?? null });
    const r = (register[s.classId] ??= { students: 0, approved: 0, declined: 0 });
    r.students++;
    if (s.faceStatus === "approved") r.approved++;
    else if ((s.faceStatus ?? "none") === "none" && (s.consent?.declined || (s.consent?.withdrawnAt && s.consent.version))) r.declined++;
  });
  return { ids, register, faces };
}

/** คำขอที่ครูที่ปรึกษาต้องพิจารณาในภาคเรียนนี้ (ไม่นับการลาที่ครูบันทึกให้เอง) */
async function careOfSemester(semesterId: string, sem: Pick<SemesterDoc, "startDate" | "endDate">, faces: CareRequest[], teachers: { id: string; homeroomClasses: string[] }[]): Promise<Record<string, CareInput>> {
  const from = dayRange(sem.startDate).start;
  const until = Math.min(Date.now(), dayRange(sem.endDate).end);
  const [leaves, devices] = await Promise.all([db.collection("leaves").where("semesterId", "==", semesterId).get(), db.collection("deviceRequests").where("createdAt", ">=", new Date(from)).get()]);
  const asked = [...leaves.docs.filter((d) => !d.get("recordedBy")), ...devices.docs].map(
    (d): CareRequest => ({ classId: d.get("classId") as string, at: toMs(d.get("createdAt")), doneAt: msOrNull(d.get("reviewedAt")), doneBy: (d.get("reviewedBy") as string | undefined) ?? null }),
  );
  const advisorsOf = new Map<string, Set<string>>();
  for (const t of teachers) for (const c of t.homeroomClasses) advisorsOf.set(c, (advisorsOf.get(c) ?? new Set()).add(t.id));
  return careOf([...asked, ...faces].filter((r) => r.at >= from && r.at < until), advisorsOf, until);
}

/**
 * คำนวณคะแนนห้อง นักเรียน และครูของภาคเรียน แล้วบันทึกที่ awardScores/{semesterId}_…
 * เรียกพร้อมการสรุปภาคเรียน (ปิดกิจกรรม ทุกคืน และเมื่อกดคำนวณใหม่) จึงใช้ข้อมูลชุดเดียวกับแดชบอร์ด
 */
export async function rebuildAwardScores(
  semesterId: string,
  sem: SemesterDoc,
  results: ResultRow[],
  held: { doc: QueryDocumentSnapshot; totals: { e: number; a: number; c: number } }[],
): Promise<void> {
  const finalized = sem.status === "closed";
  const perActivity = (col: string) => readDocs(held.map(({ doc }) => `${col}/${doc.id}`));
  const roomRef = db.doc(`awardScores/${scoreDocId(semesterId, "room")}`);
  const oldRooms = ahead(roomRef.get());
  const [rules, teacherSnap, students, ratings, presence, tracking, settings] = await Promise.all([
    loadAwardRules(),
    db.collection("teachers").where("active", "==", true).get(),
    currentStudents(),
    perActivity("ratingSums"),
    perActivity("advisorPresence"),
    trackedSince(),
    getSettings(),
  ]);
  const faces = isOn(settings, "face"); // ปิดโมดูลใบหน้า: ไม่นำการลงทะเบียนและการอนุมัติใบหน้ามาคิดคะแนนครูที่ปรึกษา
  const activities = held.map(({ doc, totals }, i): ActivityInput => {
    const a = doc.data() as ActivityDoc;
    const rating = ratings[i].exists ? { n: ratings[i].get("n") as number, sum: ratings[i].get("sum") as number } : undefined;
    return {
      id: doc.id,
      targets: a.targets ?? [],
      isRemedial: !!a.isRemedial,
      closed: a.status === "closed",
      owners: [...new Set([a.owner, ...(a.owners ?? [])])].filter(Boolean),
      photos: a.photos?.length ?? 0,
      totals,
      rating,
      tracked: isTracked((a.windowEnd ?? a.end).toMillis(), tracking),
      present: Object.keys((presence[i].get("people") as Record<string, unknown> | undefined) ?? {}),
      reported: !!a.reportedAt,
    };
  });
  const teachers = teacherSnap.docs.map((d) => {
    const t = d.data() as TeacherDoc;
    return { id: d.id, name: t.name, position: t.position ?? "", department: t.department ?? "", homeroomClasses: t.homeroomClasses ?? [] };
  });
  const care = await careOfSemester(semesterId, sem, faces ? students.faces : [], teachers);
  // ระหว่างภาค: ไม่นำผลของนักเรียนที่ย้ายออกมาจัดอันดับ · ปิดภาคแล้วใช้รายชื่อ ณ วันปิด (รวมคนที่จบการศึกษาไปแล้ว)
  const rows = results.filter((r) => finalized || students.ids.has(r.studentId as string));
  const scores = computeAwardScores({ results: rows.map((r) => ({ activities: [], points: 0, ...r }) as unknown as ResultInput), activities, teachers, register: faces ? students.register : {}, care, rules });

  const counted = activities.filter((a) => a.closed && !a.isRemedial).map((a) => a.id).sort();
  const base = { semesterId, finalized, rules, activities: counted.length, trackedSince: tracking.since, updatedAt: FieldValue.serverTimestamp() };
  const old = await oldRooms;
  const before = new Map(((old.get("rows") as StoredRoom[] | undefined) ?? []).map((r) => [r.id, r]));
  // มีกิจกรรมปิดเพิ่ม: อันดับที่เคยเห็นกลายเป็นอันดับก่อนหน้า · คิดซ้ำด้วยกิจกรรมชุดเดิม: คงอันดับก่อนหน้าไว้
  const same = JSON.stringify(old.get("counted") ?? []) === JSON.stringify(counted);
  const prevRank = (id: string) => (same ? before.get(id)?.prevRank : before.get(id)?.gradeRank) ?? null;

  const batch = db.batch();
  batch.set(roomRef, { ...base, counted, rows: scores.room.map((r): StoredRoom => ({ ...r, name: classLabel(r.id), prevRank: prevRank(r.id) })) });
  batch.set(db.doc(`awardScores/${scoreDocId(semesterId, "advisor")}`), { ...base, advisor: scores.advisor, organizer: scores.organizer });
  for (const g of GRADES) batch.set(db.doc(`awardScores/${scoreDocId(semesterId, "student", g)}`), { ...base, grade: g, rows: scores.student.filter((r) => r.grade === g) });
  await batch.commit();
}

/**
 * คิดคะแนนใหม่เฉพาะบางห้อง แล้วจัดอันดับใหม่ (หลังอนุมัติใบลา คำร้อง หรือแก้การเข้าร่วมรายคนของกิจกรรมที่ปิดแล้ว)
 * อ่านเฉพาะผลของห้องนั้น กระดานคะแนนจึงเปลี่ยนทันทีโดยไม่ต้องคำนวณทั้งโรงเรียน
 */
export async function refreshRooms(semesterId: string, classIds: string[]): Promise<void> {
  const ref = db.doc(`awardScores/${scoreDocId(semesterId, "room")}`);
  const doc = await ref.get();
  const counted = doc.get("counted") as string[] | undefined;
  if (!counted?.length || !classIds.length) return; // ยังไม่เคยคิดคะแนนด้วยรุ่นนี้ รอรอบปกติ
  const [acts, results, active] = await Promise.all([
    db.getAll(...counted.map((id) => db.doc(`activities/${id}`)), { fieldMask: ["targets"] }),
    db.collection("results").where("semesterId", "==", semesterId).where("classId", "in", classIds).get(),
    db.collection("students").where("classId", "in", classIds).where("status", "==", "active").select().get(),
  ]);
  const ids = new Set(active.docs.map((d) => d.id));
  const rules = doc.get("rules") as AwardRules;
  const activities = acts.filter((a) => a.exists).map((a): ActivityInput => ({ id: a.id, targets: (a.get("targets") as string[] | undefined) ?? [], isRemedial: false, closed: true, owners: [], photos: 0, totals: { e: 0, a: 0, c: 0 } }));
  const rows = results.docs.filter((d) => doc.get("finalized") === true || ids.has(d.get("studentId") as string)).map((d) => ({ activities: [], points: 0, ...d.data() }) as unknown as ResultInput);
  const fresh = new Map(computeAwardScores({ results: rows, activities, teachers: [], register: {}, rules }).room.map((r) => [r.id, r]));
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    // มีการคิดคะแนนทั้งโรงเรียนแทรกเข้ามา ผลนั้นใหม่กว่าอยู่แล้ว
    if (JSON.stringify(cur.get("counted")) !== JSON.stringify(counted)) return;
    const next = (cur.get("rows") as StoredRoom[]).map((r) => (fresh.has(r.id) ? { ...r, ...fresh.get(r.id)!, name: r.name } : r));
    tx.update(ref, { rows: rankRooms(next, cur.get("rules") as AwardRules), updatedAt: FieldValue.serverTimestamp() });
  });
}
