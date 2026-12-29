import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { db, FieldValue } from "../lib/firebase";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher } from "../lib/ctx";
import { bool, num, obj, oneOf, RE, str } from "../lib/validate";
import { loadActivity } from "../lib/activity";
import { activityFootprint, findTwins, rebuildStreaks, removeAttendance, removeFollowUps, removePhotos, removeRequests } from "../lib/activityPurge";
import { finalizeActivity } from "../lib/finalize";
import { recomputeResults } from "../lib/results";
import { rebuildDaySummary, rebuildSemesterSummary } from "../lib/summaries";
import { writeAudit } from "../lib/audit";
import { releaseRequests } from "../lib/activityRequest";
import { sendToTeachers } from "../lib/notify";
import { dateKey } from "../lib/time";

/**
 * ลบถาวร (ฝ่ายกิจการนักเรียน/ผู้ดูแลระบบ) สำหรับกิจกรรมที่สร้างไว้ทดสอบหรือลงซ้ำ
 *  - what = "attendance": ล้างผลการเช็กอินทั้งกิจกรรม กิจกรรมยังอยู่ในสถานะเดิม
 *  - what = "activity": ลบกิจกรรมพร้อมผลการเช็กอิน คะแนน ใบลา คำร้อง และรูป
 * preview = true ส่งจำนวนข้อมูลที่จะถูกลบกลับไปให้ตรวจก่อน · ถ้าหยุดกลางทาง สั่งลบซ้ำจะทำต่อจนครบ
 */
export const purgeActivity = onCall(callOpts({ timeoutSeconds: 540, memory: "1GiB" }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const id = str(d.id, "รหัสกิจกรรม", { pattern: RE.docId });
  const what = oneOf(d.what, ["activity", "attendance"] as const, "คำสั่ง");
  const a = await loadActivity(id);
  const found = await activityFootprint(id, a);
  if (bool(d.preview)) return { ...found, twins: await findTwins(id, a) };

  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  // กันลบผิดรายการ และกันมีคนเช็กอินเพิ่มระหว่างที่เปิดกล่องยืนยันค้างไว้
  if (num(d.checkedIn, "จำนวนคนที่เช็กอิน", { min: 0, int: true }) !== found.checkedIn) {
    fail("failed-precondition", `ตอนนี้มีคนเช็กอิน ${found.checkedIn} คน ไม่ตรงกับจำนวนที่ยืนยัน กรุณาตรวจอีกครั้ง`);
  }

  // บันทึกประวัติก่อนลบ เพื่อให้มีหลักฐานครบแม้หยุดกลางทาง
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: what === "activity" ? "delete_activity" : "clear_attendance",
    target: `activities/${id}`,
    reason,
    before: { name: a.name, start: new Date(a.start.toMillis()).toISOString(), status: a.status, hours: a.hours, targets: a.targetLabel || a.targets, ownerName: a.ownerName, ...found },
  });

  const ref = db.doc(`activities/${id}`);
  const day = dateKey(a.start.toMillis());
  if (what === "attendance") {
    await ref.update({ attendanceClearedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), updatedBy: t.id });
    const students = await removeAttendance(id, t.id, reason);
    await removeFollowUps(id, false);
    await rebuildStreaks(students);
    await recomputeResults(a.semesterId, { studentIds: students });
    if (a.status === "closed") await finalizeActivity(id, "cleared"); // รวมสรุปภาคเรียน
    else await rebuildSemesterSummary(a.semesterId);
    await rebuildDaySummary(day);
    return { ok: true, ...found };
  }

  // หยุดรับเช็กอินก่อน (iPad ที่เปิดกิจกรรมนี้อยู่จะออกเอง) แล้วลบตัวกิจกรรมเป็นลำดับสุดท้าย
  await ref.update({ status: "cancelled", assignedKiosks: [], reopenUntil: null, cancelledAt: FieldValue.serverTimestamp(), cancelReason: `กำลังลบ: ${reason}` });
  const students = await removeAttendance(id, t.id, reason);
  await removeFollowUps(id, true);
  await removeRequests(id);
  await removePhotos(id);
  await rebuildStreaks(students);
  if (a.status !== "draft") {
    await recomputeResults(a.semesterId, { classIds: a.targets ?? [], studentIds: [...new Set([...(a.targetStudents ?? []), ...students])] });
    await rebuildSemesterSummary(a.semesterId);
    await rebuildDaySummary(day);
  }
  // เปิดระบบให้ตามคำขอของครู: คำขอกลับไปรอพิจารณา ไม่ค้างว่าเปิดให้แล้วทั้งที่ไม่มีกิจกรรม
  for (const r of await releaseRequests(id, t, reason)) {
    await sendToTeachers([r.data.teacherId], { title: `กิจกรรมถูกลบ: ${a.name}`, body: `คำขอกลับไปรอพิจารณา · ${reason}`, link: "/t/requests" });
  }
  await db.recursiveDelete(ref);
  return { ok: true, ...found };
});
