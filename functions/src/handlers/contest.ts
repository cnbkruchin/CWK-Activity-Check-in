import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { db, FieldValue } from "../lib/firebase";
import { requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { ctxOf, requireStudent, requireTeacher, type StudentDoc } from "../lib/ctx";
import { bool, obj, oneOf, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { sendToTopic } from "../lib/notify";
import { loadSemester } from "../lib/results";
import { scoreDocId } from "../lib/awardScores";
import { writeBoard } from "../lib/awardBoard";
import type { AdvisorRow, OrganizerRow, StudentRow } from "../lib/awards";

type Row = StudentRow | AdvisorRow | OrganizerRow;
const semesterArg = (d: Record<string, unknown>) => str(d.semesterId, "ภาคเรียน", { pattern: RE.docId });

/** คะแนนของผู้ขอ พร้อมจำนวนผู้ที่จัดอันดับแล้วและคะแนนสูงสุดของกลุ่ม (ไม่บอกว่าเป็นของใคร) */
function mine(rows: Row[], id: string, groups: Record<string, (r: Row) => boolean>) {
  const row = rows.find((r) => r.id === id);
  if (!row) return null;
  const of = Object.fromEntries(
    Object.entries(groups).map(([k, same]) => {
      const ranked = rows.filter((r) => r.rank !== null && same(r));
      return [k, { count: ranked.length, best: ranked.length ? Math.max(...ranked.map((r) => r.score)) : null }];
    }),
  );
  return { row, of };
}

/**
 * คะแนนการประกวดของตนเอง: นักเรียนได้ของตน · ครูได้ของตนทั้งในฐานะที่ปรึกษาและผู้จัดกิจกรรม และของนักเรียนในห้องที่ปรึกษา
 * คะแนนรายคนของผู้อื่นไม่เปิดเผย (คะแนนห้องเปิดให้ทุกคนดูได้ ดู awardScores/{semesterId}_rooms)
 */
export const getContest = onCall(callOpts(), async (req) => {
  await requireModule("contest");
  const ctx = ctxOf(req);
  const semesterId = semesterArg(obj(req.data));
  const read = async (id: string) => (await db.doc(`awardScores/${id}`).get()).data();
  if (ctx.sid) {
    const s = await requireStudent(ctx);
    // ภาคเรียนก่อนเลื่อนชั้น คะแนนอยู่ในเอกสารของระดับชั้นเดิม
    const grade = ((await db.doc(`results/${semesterId}_${s.id}`).get()).get("gradeLevel") as number | undefined) ?? s.data.gradeLevel;
    const doc = await read(scoreDocId(semesterId, "student", grade));
    const rows = (doc?.rows as StudentRow[] | undefined) ?? [];
    const cls = rows.find((r) => r.id === s.id)?.classId;
    return { student: mine(rows, s.id, { class: (r) => (r as StudentRow).classId === cls, grade: () => true }), finalized: doc?.finalized === true };
  }
  const t = await requireTeacher(ctx);
  const doc = await read(scoreDocId(semesterId, "advisor"));
  const advisors = (doc?.advisor as AdvisorRow[] | undefined) ?? [];
  const organizers = (doc?.organizer as OrganizerRow[] | undefined) ?? [];
  const grade = advisors.find((r) => r.id === t.id)?.grade;
  const homeroom = t.roles.includes("homeroom") ? (t.data.homeroomClasses ?? []) : [];
  const students: Record<string, StudentRow[]> = {};
  for (const g of new Set(homeroom.map((c) => Number(c[1])))) {
    const rows = ((await read(scoreDocId(semesterId, "student", g)))?.rows as StudentRow[] | undefined) ?? [];
    for (const c of homeroom.filter((x) => Number(x[1]) === g)) students[c] = rows.filter((r) => r.classId === c);
  }
  return {
    advisor: mine(advisors, t.id, { grade: (r) => r.grade === grade, school: () => true }),
    organizer: mine(organizers, t.id, { school: () => true }),
    students,
    finalized: doc?.finalized === true,
  };
});

/** ความเห็นของครูที่ปรึกษาต่อการเสนอชื่อนักเรียนในห้อง (ฝ่ายกิจการฯ เห็นก่อนอนุมัติ นักเรียนไม่เห็น) */
export const saveAwardOpinion = onCall(callOpts(), async (req) => {
  await requireModule("contest");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "homeroom");
  const d = obj(req.data);
  const semesterId = semesterArg(d);
  const studentId = str(d.studentId, "รหัสนักเรียน", { pattern: RE.studentId });
  const opinion = oneOf(d.opinion, ["support", "object", "none"] as const, "ความเห็น");
  const note = str(d.note, "เหตุผล", { optional: true, max: 300 });
  const [snap, award] = await db.getAll(db.doc(`students/${studentId}`), db.doc(`awards/${semesterId}_student_${studentId}`));
  if (!snap.exists) fail("not-found", "ไม่พบนักเรียน");
  const s = snap.data() as StudentDoc;
  if (!(t.data.homeroomClasses ?? []).includes(s.classId)) fail("permission-denied", "ให้ความเห็นได้เฉพาะครูที่ปรึกษาของห้องนี้");
  if (award.exists) fail("failed-precondition", "อนุมัติรางวัลของนักเรียนคนนี้ไปแล้ว");
  if (opinion === "object" && note.length < 3) fail("invalid-argument", "กรุณาระบุเหตุผลที่ไม่เห็นด้วย");
  await loadSemester(semesterId);
  const ref = db.doc(`awardOpinions/${semesterId}_${studentId}`);
  if (opinion === "none") await ref.delete();
  else await ref.set({ semesterId, studentId, studentName: s.fullName, classId: s.classId, opinion, note, by: t.id, byName: t.data.name, at: FieldValue.serverTimestamp() });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "award_opinion", target: ref.path, reason: note, after: { opinion } });
  return { ok: true };
});

/** ประกาศผลรางวัลของภาคเรียนให้นักเรียนและครูทุกคนเห็น หรือยกเลิกการประกาศ (อนุมัติ/ยกเลิกรางวัลภายหลัง ประกาศปรับตามเอง) */
export const announceAwards = onCall(callOpts(), async (req) => {
  await requireModule("contest");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const semesterId = semesterArg(d);
  const on = bool(d.on);
  const sem = await loadSemester(semesterId);
  const ref = db.doc(`awardBoards/${semesterId}`);
  let count = 0;
  if (on) {
    if ((await db.collection("awards").where("semesterId", "==", semesterId).limit(1).get()).empty) fail("failed-precondition", "ยังไม่มีรางวัลที่อนุมัติในภาคเรียนนี้");
    count = await writeBoard(semesterId, { semesterLabel: sem.label, announcedAt: FieldValue.serverTimestamp(), announcedByName: t.data.name });
    const message = { title: "ประกาศผลรางวัลดีเด่นด้านกิจกรรม", body: `${sem.label} · ดูรายชื่อผู้ได้รับรางวัลได้ในแอป` };
    await sendToTopic("role_student", { ...message, link: "/s/contest?tab=results" });
    await Promise.all(["role_homeroom", "role_activity_owner"].map((topic) => sendToTopic(topic, { ...message, link: "/t/contest?tab=results" })));
  } else await ref.delete();
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: on ? "announce_awards" : "unannounce_awards", target: ref.path, after: { count } });
  return { ok: true, count };
});
