import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { bucket, db, FieldValue } from "../lib/firebase";
import { requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher, type TeacherDoc } from "../lib/ctx";
import { bool, num, obj, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { loadActivity, requireActivityManager, timesOf, type ActivityDoc } from "../lib/activity";
import { haversineM, isValidLatLng } from "../lib/geo";
import { loadSemester } from "../lib/results";
import { getSettings } from "../lib/settings";
import { thaiTime } from "../lib/time";

const activityArg = (d: Record<string, unknown>) => str(d.activityId, "กิจกรรม", { pattern: RE.docId });
const roomsIn = (a: ActivityDoc, t: Pick<TeacherDoc, "homeroomClasses">) => (t.homeroomClasses ?? []).filter((c) => (a.targets ?? []).includes(c));

async function requireRunning(a: ActivityDoc): Promise<void> {
  if (a.status !== "published" && a.status !== "closed") fail("failed-precondition", "กิจกรรมนี้ยังไม่เผยแพร่หรือถูกยกเลิก");
  if ((await loadSemester(a.semesterId)).status !== "active") fail("failed-precondition", "ปิดภาคเรียนนี้แล้ว แก้ไขไม่ได้");
}

/** ครูที่ปรึกษาเช็กอินว่าอยู่ร่วมกิจกรรมกับนักเรียน (อยู่ในพื้นที่และในเวลากิจกรรม) */
export const advisorCheckIn = onCall(callOpts(), async (req) => {
  await requireModule("followUp");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "homeroom");
  const d = obj(req.data);
  const id = activityArg(d);
  const a = await loadActivity(id);
  if (a.status !== "published") fail("failed-precondition", a.status === "closed" ? "กิจกรรมนี้ปิดแล้ว ให้ครูผู้รับผิดชอบกิจกรรมบันทึกให้" : "กิจกรรมนี้ยังไม่เปิด");
  const rooms = roomsIn(a, t.data);
  if (!rooms.length) fail("permission-denied", "กิจกรรมนี้ไม่ได้กำหนดให้ห้องที่คุณเป็นครูที่ปรึกษาเข้าร่วม");

  const settings = await getSettings();
  const now = Date.now();
  const times = timesOf(a, settings);
  if (now < times.checkInOpen) fail("failed-precondition", `เช็กอินได้ตั้งแต่ ${thaiTime(times.checkInOpen)}`);
  if (now > times.end) fail("failed-precondition", "กิจกรรมจบแล้ว ให้ครูผู้รับผิดชอบกิจกรรมบันทึกให้");
  const [lat, lng] = [num(d.lat, "ละติจูด"), num(d.lng, "ลองจิจูด")];
  const accuracy = num(d.accuracy, "ความแม่นยำ GPS", { min: 0 });
  if (!isValidLatLng(lat, lng)) fail("invalid-argument", "พิกัด GPS ไม่ถูกต้อง");
  if (accuracy > settings.gps.maxAccuracyM) fail("failed-precondition", `สัญญาณ GPS คลาดเคลื่อน ±${Math.round(accuracy)} ม. เกินเกณฑ์ ${settings.gps.maxAccuracyM} ม. กรุณาออกไปที่โล่งแล้วลองใหม่ หรือให้ครูผู้รับผิดชอบกิจกรรมบันทึกให้`);
  const distance = Math.round(haversineM({ lat, lng }, a.location));
  if (distance > a.radiusM) fail("failed-precondition", `อยู่ห่างจากจุดกิจกรรม ${distance} ม. (ต้องอยู่ในรัศมี ${a.radiusM} ม.)`);

  const ref = db.doc(`advisorPresence/${id}`);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).get(`people.${t.id}`)) fail("already-exists", "เช็กอินกิจกรรมนี้ไปแล้ว");
    tx.set(ref, { activityId: id, semesterId: a.semesterId, people: { [t.id]: { name: t.data.name, rooms, at: FieldValue.serverTimestamp(), by: "self", byName: null, distanceM: distance } } }, { merge: true });
  });
  return { ok: true, at: now };
});

/** ครูผู้รับผิดชอบกิจกรรม/ฝ่ายกิจการฯ บันทึกหรือยกเลิกการอยู่ร่วมของครูที่ปรึกษา (กรณี GPS ใช้ไม่ได้ หรือเช็กอินแล้วไม่อยู่) */
export const setAdvisorPresence = onCall(callOpts(), async (req) => {
  await requireModule("followUp");
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = activityArg(d);
  const teacherId = str(d.teacherId, "ครูที่ปรึกษา", { pattern: RE.docId });
  const present = bool(d.present);
  const a = await loadActivity(id);
  const t = await requireActivityManager(ctx, a);
  if (teacherId === t.id) fail("permission-denied", "บันทึกให้ตนเองไม่ได้ กรุณากดเช็กอินที่จุดกิจกรรม หรือให้ผู้อื่นบันทึกให้");
  await requireRunning(a);
  if (a.start.toMillis() > Date.now()) fail("failed-precondition", "กิจกรรมยังไม่เริ่ม");
  const other = (await db.doc(`teachers/${teacherId}`).get()).data() as TeacherDoc | undefined;
  const rooms = other ? roomsIn(a, other) : [];
  if (present && !rooms.length) fail("failed-precondition", "ครูคนนี้ไม่ได้เป็นที่ปรึกษาของห้องที่เข้าร่วมกิจกรรมนี้");
  const person = present ? { name: other!.name, rooms, at: FieldValue.serverTimestamp(), by: t.id, byName: t.data.name, distanceM: null } : FieldValue.delete();
  await db.doc(`advisorPresence/${id}`).set({ activityId: id, semesterId: a.semesterId, people: { [teacherId]: person } }, { merge: true });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: present ? "advisor_present" : "advisor_absent", target: `activities/${id}`, after: { teacherId, name: other?.name ?? "" } });
  return { ok: true };
});

/** รายงานผลการจัดกิจกรรม (ครูผู้รับผิดชอบกิจกรรม/ฝ่ายกิจการฯ) ส่งหลังกิจกรรมจบ แก้ไขได้จนกว่าจะปิดภาคเรียน */
export const saveActivityReport = onCall(callOpts(), async (req) => {
  await requireModule("followUp");
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = activityArg(d);
  const result = str(d.result, "ผลการดำเนินงาน", { min: 20, max: 3000 });
  const problems = str(d.problems, "ปัญหาและอุปสรรค", { optional: true, max: 2000 });
  const suggestions = str(d.suggestions, "ข้อเสนอแนะ", { optional: true, max: 2000 });
  const a = await loadActivity(id);
  const t = await requireActivityManager(ctx, a);
  await requireRunning(a);
  if (a.status !== "closed" && a.end.toMillis() > Date.now()) fail("failed-precondition", "ส่งรายงานได้หลังกิจกรรมจบ");
  const ref = db.doc(`activityReports/${id}`);
  const first = await db.runTransaction(async (tx) => {
    const old = await tx.get(ref);
    tx.set(ref, {
      activityId: id,
      semesterId: a.semesterId,
      result,
      problems,
      suggestions,
      createdAt: old.get("createdAt") ?? FieldValue.serverTimestamp(),
      createdByName: old.get("createdByName") ?? t.data.name,
      updatedAt: FieldValue.serverTimestamp(),
      updatedByName: t.data.name,
    });
    if (!a.reportedAt) tx.update(db.doc(`activities/${id}`), { reportedAt: FieldValue.serverTimestamp() });
    return !old.exists;
  });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "activity_report", target: `activities/${id}`, after: { first } });
  return { ok: true, first };
});

/** ภาพกิจกรรมสำหรับฝังในรายงาน A4 (เบราว์เซอร์อ่านไฟล์จาก Storage มาฝังเองไม่ได้ถ้าไม่ได้ตั้ง CORS) */
const PDF_PHOTOS = 6;
const PDF_PHOTO_BYTES = 1_200_000;
export const getActivityPhotos = onCall(callOpts({ memory: "512MiB" }), async (req) => {
  await requireTeacher(ctxOf(req));
  const a = await loadActivity(activityArg(obj(req.data)));
  const images: string[] = [];
  for (const path of a.photos ?? []) {
    if (images.length >= PDF_PHOTOS) break;
    const file = bucket().file(path);
    const [meta] = await file.getMetadata().catch(() => [null]);
    // ไฟล์ที่ใหญ่เกินไปหรือไม่ใช่ JPG/PNG ฝังใน PDF ไม่ได้ ข้ามไปใช้ภาพถัดไป
    if (!meta || Number(meta.size) > PDF_PHOTO_BYTES || !/^image\/(jpeg|png)$/.test(meta.contentType ?? "")) continue;
    const [data] = await file.download();
    images.push(`data:${meta.contentType};base64,${data.toString("base64")}`);
  }
  return { images, total: (a.photos ?? []).length };
});
