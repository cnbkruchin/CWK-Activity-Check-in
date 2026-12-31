import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { db, FieldValue } from "../lib/firebase";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher, type StudentDoc } from "../lib/ctx";
import { bool, num, obj, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { hoursRuleOf, loadSemester, recomputeResults } from "../lib/results";
import { refreshRooms } from "../lib/awardScores";
import { rebuildSemesterSummary } from "../lib/summaries";
import { getSettings } from "../lib/settings";

/** สร้าง/แก้ภาคเรียน และเกณฑ์ชั่วโมงต่อระดับชั้น (ฝ่ายกิจการนักเรียน) */
export const upsertSemester = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const settings = await getSettings();
  const d = obj(req.data);
  const year = num(d.year, "ปีการศึกษา", { min: 2560, max: 2700, int: true });
  const term = num(d.term, "ภาคเรียน", { min: 1, max: 3, int: true });
  const id = `${year}-${term}`;
  const startDate = str(d.startDate, "วันเปิดภาค", { pattern: /^\d{4}-\d{2}-\d{2}$/ });
  const endDate = str(d.endDate, "วันปิดภาค", { pattern: /^\d{4}-\d{2}-\d{2}$/ });
  if (endDate <= startDate) fail("invalid-argument", "วันปิดภาคต้องหลังวันเปิดภาค");
  const rh = obj(d.requiredHours ?? settings.hoursByGrade);
  const requiredHours: Record<string, number> = {};
  for (let g = 1; g <= 6; g++) requiredHours[String(g)] = num(rh[String(g)] ?? settings.hoursByGrade[String(g)], `ชั่วโมงที่กำหนด ม.${g}`, { min: 0, max: 200 });
  const passPercent = num(d.passPercent ?? settings.passPercent, "เกณฑ์ผ่าน (%)", { min: 1, max: 100 });
  const riskMarginHours = num(d.riskMarginHours ?? settings.riskMarginHours, "ช่วงเสี่ยง (ชม.)", { min: 0, max: 50 });
  const active = bool(d.active, true);
  const ref = db.doc(`semesters/${id}`);
  const prev = await ref.get();
  if (active && prev.get("frozen") === true) fail("failed-precondition", `ขึ้นปีการศึกษาใหม่ไปแล้ว ตั้ง${prev.get("label")}เป็นภาคเรียนปัจจุบันไม่ได้`);
  if (active) {
    const others = await db.collection("semesters").where("status", "==", "active").get();
    const batch = db.batch();
    others.forEach((o) => {
      if (o.id !== id) batch.update(o.ref, { status: "closed", hoursRule: hoursRuleOf(o.data()) });
    });
    await batch.commit();
  }
  await ref.set(
    {
      year,
      term,
      label: `ภาคเรียนที่ ${term}/${year}`,
      startDate,
      endDate,
      requiredHours,
      passPercent,
      riskMarginHours,
      status: active ? "active" : prev.get("status") ?? "closed",
      hoursRule: prev.exists ? hoursRuleOf(prev.data() ?? {}) : "share",
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: prev.exists ? "update_semester" : "create_semester", target: `semesters/${id}`, before: prev.data(), after: { requiredHours, passPercent, riskMarginHours } });
  return { id };
});

/** ประมวลผลผ่าน/ไม่ผ่านทั้งโรงเรียน (finalize = ประมวลผลปลายภาค) */
export const processSemester = onCall(callOpts({ timeoutSeconds: 540, memory: "1GiB" }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const semesterId = str(d.semesterId, "ภาคเรียน", { pattern: RE.docId });
  const finalize = bool(d.finalize);
  const hoursRule = hoursRuleOf(await loadSemester(semesterId)); // จดไว้ก่อนปิด ปิดแล้วจะได้คิดด้วยสูตรเดิมตลอด
  if (finalize) await db.doc(`semesters/${semesterId}`).update({ status: "closed", hoursRule, finalizedAt: FieldValue.serverTimestamp(), finalizedBy: t.id });
  const res = await recomputeResults(semesterId, { finalize });
  await rebuildSemesterSummary(semesterId);
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: finalize ? "finalize_semester" : "process_semester", target: `semesters/${semesterId}`, after: res });
  return { ok: true, ...res, message: `ประมวลผล ${res.count} คนเรียบร้อย` };
});

/** ปรับคะแนนเชิงบวกด้วยมือ (ต้องระบุเหตุผล) */
export const adjustPoints = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const studentId = str(d.studentId, "รหัสนักเรียน", { pattern: RE.studentId });
  const semesterId = str(d.semesterId, "ภาคเรียน", { pattern: RE.docId });
  const points = num(d.points, "คะแนน", { min: -100, max: 100, int: true });
  if (points === 0) fail("invalid-argument", "คะแนนต้องไม่เป็น 0");
  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  const s = await db.doc(`students/${studentId}`).get();
  if (!s.exists) fail("not-found", "ไม่พบนักเรียน");
  const ref = await db.collection("pointsLedger").add({
    studentId,
    classId: (s.data() as StudentDoc).classId,
    semesterId,
    activityId: null,
    activityName: null,
    points,
    source: "manual",
    reason,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: t.id,
    exportedBatchId: null,
  });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "adjust_points", target: `pointsLedger/${ref.id}`, reason, after: { studentId, points } });
  await recomputeResults(semesterId, { studentIds: [studentId] });
  return { ok: true };
});

/** คำนวณผลของนักเรียนรายห้องใหม่ (ครูที่ปรึกษากดรีเฟรชได้) */
export const refreshClassResults = onCall(callOpts({ timeoutSeconds: 120 }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "homeroom", "affairs", "admin");
  const d = obj(req.data);
  const classId = str(d.classId, "ห้อง", { pattern: RE.classId });
  const semesterId = str(d.semesterId, "ภาคเรียน", { pattern: RE.docId });
  if (!t.roles.includes("affairs") && !t.roles.includes("admin") && !(t.data.homeroomClasses ?? []).includes(classId)) {
    fail("permission-denied", "คุณไม่ใช่ครูที่ปรึกษาของห้องนี้");
  }
  const res = await recomputeResults(semesterId, { classIds: [classId] });
  await refreshRooms(semesterId, [classId]);
  return { ok: true, ...res };
});
