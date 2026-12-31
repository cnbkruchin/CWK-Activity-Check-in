import { onDocumentWritten } from "firebase-functions/v2/firestore";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { REGION } from "../config";
import { db } from "../lib/firebase";
import type { ActivityDoc } from "../lib/activity";
import { moduleOn } from "../lib/modules";
import { isLive, removeLive, syncLive, updateLive } from "../lib/roomLive";

/** เฉพาะข้อมูลที่ทำให้คะแนนห้องเปลี่ยน (แก้ชั่วโมง บันทึกความดี หรือให้คะแนนกิจกรรม ไม่ต้องนับใหม่) */
function countable(s: DocumentSnapshot | undefined): string {
  if (!s?.exists) return "";
  const flags = (s.get("flags") as string[] | undefined) ?? [];
  return JSON.stringify([s.get("classId"), !!s.get("checkInAt"), s.get("onTime") === true, ((s.get("hoursEarned") as number | undefined) ?? 0) > 0, flags.includes("fraud_confirmed")]);
}

/** นักเรียนเช็กอิน เช็กเอาต์ หรือครูแก้รายการ → ปรับยอดสดของห้อง */
export const onAttendanceWritten = onDocumentWritten({ document: "activities/{activityId}/attendance/{studentId}", region: REGION }, async (ev) => {
  const { before, after } = ev.data ?? {};
  if (countable(before) === countable(after) || !(await moduleOn("contest"))) return;
  const classIds = [...new Set([before?.get("classId"), after?.get("classId")])].filter((c): c is string => typeof c === "string");
  if (classIds.length) await updateLive(ev.params.activityId, classIds);
});

const setup = (a: ActivityDoc) => JSON.stringify([a.name, a.semesterId, a.targets, a.targetStudents, a.start, a.end, a.windows]);

/** แก้ ขยายเวลา เปิดอีกครั้ง ยกเลิก หรือลบกิจกรรม → ปรับหรือเอายอดสดออก (ปิดกิจกรรม: เอาออกหลังคิดคะแนนเสร็จ ดู finalizeActivity) */
export const onActivityWritten = onDocumentWritten({ document: "activities/{activityId}", region: REGION }, async (ev) => {
  const id = ev.params.activityId;
  const before = ev.data?.before.data() as ActivityDoc | undefined;
  const after = ev.data?.after.data() as ActivityDoc | undefined;
  if (isLive(before) && (!after || (!isLive(after) && after.status !== "closed") || after.semesterId !== before!.semesterId)) await removeLive(before!.semesterId, id);
  if (!after || !isLive(after)) return;
  if (isLive(before) && setup(before!) === setup(after)) return;
  if (!(await moduleOn("contest")) || (await db.collection(`activities/${id}/attendance`).limit(1).get()).empty) return; // เริ่มนับเมื่อมีคนแรกเช็กอิน
  await syncLive(id);
});
