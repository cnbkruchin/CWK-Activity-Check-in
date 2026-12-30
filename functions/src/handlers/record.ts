import type { DocumentSnapshot } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { db, Timestamp } from "../lib/firebase";
import { fail } from "../lib/errors";
import { canManageClass, ctxOf, requireStudent, requireTeacher, type StudentDoc } from "../lib/ctx";
import { obj, RE, str } from "../lib/validate";

/** แปลงเอกสารเป็นข้อมูลที่ส่งกลับได้ (เวลาเป็นมิลลิวินาที) */
function plain(v: unknown): unknown {
  if (v instanceof Timestamp) return v.toMillis();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}
const rowOf = (d: DocumentSnapshot) => ({ ...(plain(d.data()) as Record<string, unknown>), id: d.id });

const ACTIVITY_FIELDS = ["name", "type", "semesterId", "start", "end", "hours", "location", "isRemedial", "countsHours", "status", "ownerName"];

/**
 * ประวัติทุกปีการศึกษาของนักเรียน 1 คน: ผลประเมิน การเข้าร่วม คะแนน และรางวัล (ของตนและของห้องที่อยู่ในภาคเรียนนั้น)
 * เจ้าของข้อมูลและผู้สำเร็จการศึกษาดูของตน · ครูที่ปรึกษาปัจจุบัน ฝ่ายกิจการฯ ผู้ดูแลระบบ และผู้บริหารดูของนักเรียนที่รับผิดชอบ
 * (ผลและกิจกรรมของปีก่อนเป็นของห้องเดิม นักเรียนที่เลื่อนชั้นและครูที่ปรึกษาคนใหม่จึงอ่านตรงจากฐานข้อมูลไม่ได้)
 */
export const getStudentRecord = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  let sid: string;
  if (ctx.sid) {
    sid = (await requireStudent(ctx, { alumni: true })).id;
  } else {
    const t = await requireTeacher(ctx);
    sid = str(obj(req.data).studentId, "รหัสนักเรียน", { pattern: RE.studentId });
    const s = (await db.doc(`students/${sid}`).get()).data() as StudentDoc | undefined;
    if (!s) fail("not-found", "ไม่พบนักเรียนรหัสนี้");
    if (!t.roles.includes("executive") && !canManageClass(t, s.classId)) fail("permission-denied", "นักเรียนคนนี้ไม่อยู่ในห้องที่คุณรับผิดชอบ");
  }
  const mine = (col: string) => db.collection(col).where("studentId", "==", sid).get();
  const [results, points, awards, attendance, semesters] = await Promise.all([
    mine("results"),
    mine("pointsLedger"),
    mine("awards"),
    db.collectionGroup("attendance").where("studentId", "==", sid).get(),
    db.collection("semesters").select("label").get(),
  ]);
  const activityIds = attendance.docs.map((d) => d.ref.parent.parent!.id);
  const rooms = results.docs.map((r) => `awards/${r.get("semesterId")}_room_${r.get("classId")}`);
  const [activities, roomAwards] = await Promise.all([
    activityIds.length ? db.getAll(...activityIds.map((id) => db.doc(`activities/${id}`)), { fieldMask: ACTIVITY_FIELDS }) : [],
    rooms.length ? db.getAll(...rooms.map((p) => db.doc(p))) : [],
  ]);
  const label = new Map(semesters.docs.map((d) => [d.id, d.get("label") as string]));
  return {
    results: results.docs.map((d) => ({ ...rowOf(d), semesterLabel: label.get(d.get("semesterId") as string) ?? d.get("semesterId") })),
    points: points.docs.map(rowOf),
    attendance: attendance.docs.map((d, i) => ({ ...rowOf(d), activityId: activityIds[i], activity: activities[i].exists ? plain(activities[i].data()) : null })),
    awards: [...awards.docs, ...roomAwards.filter((d) => d.exists)].map(rowOf),
  };
});
