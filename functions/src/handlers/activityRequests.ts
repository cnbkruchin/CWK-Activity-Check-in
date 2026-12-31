import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { callOpts } from "../config";
import { bucket, db, FieldValue, Timestamp } from "../lib/firebase";
import { requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher, type TeacherDoc } from "../lib/ctx";
import { bool, num, obj, oneOf, RE, str, strArr } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { sendToTeachers, sendToTopic } from "../lib/notify";
import { getSettings } from "../lib/settings";
import { activeSemesterId } from "../lib/results";
import { countTargets } from "../lib/kioskAssign";
import { isEmptySpec } from "../lib/targetSpec";
import { expandTargetSpec, readSpec, unknownStudentsMessage } from "../lib/targets";
import { thaiDateShort, thaiTime } from "../lib/time";
import {
  clashText,
  findClashes,
  kioskOutlook,
  leadOf,
  MAX_CO_TEACHERS,
  MAX_FILES,
  NEEDS,
  peopleOf,
  requestRef,
  requirePending,
  stepOf,
  STATUS_TEXT,
  type ActivityRequestDoc,
} from "../lib/activityRequest";

const TEACHERS = ["homeroom", "activity_owner"] as const;
const idArg = (v: unknown, optional = false) => str(v, "คำขอ", { pattern: RE.docId, optional });

function readTimes(d: Record<string, unknown>) {
  const start = Date.parse(str(d.start, "เวลาเริ่ม"));
  const end = Date.parse(str(d.end, "เวลาจบ"));
  if (!Number.isFinite(start) || !Number.isFinite(end)) fail("invalid-argument", "รูปแบบวันเวลาไม่ถูกต้อง");
  if (end <= start) fail("invalid-argument", "เวลาจบต้องหลังเวลาเริ่ม");
  if (end - start > 24 * 3_600_000) fail("invalid-argument", "กิจกรรมต้องไม่ยาวเกิน 24 ชั่วโมง");
  return { start, end };
}

/**
 * ตรวจก่อนส่งคำขอ พิจารณาคำขอ หรือสร้างกิจกรรม: จำนวนนักเรียน เวลาที่ทับกัน iPad ที่ว่าง และส่งทันกำหนดหรือไม่
 * ยังไม่เลือกนักเรียนก็ตรวจสถานที่ให้ได้ · ไม่บันทึกข้อมูลใด ๆ
 */
export const checkActivityRequest = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  await requireTeacher(ctx, ...TEACHERS, "affairs", "admin");
  const d = obj(req.data);
  const { start, end } = readTimes(d);
  const spec = readSpec(d.targetSpec, { allowGroups: true });
  const place = str(d.locationName, "สถานที่", { optional: true, max: 120 });
  const activityId = str(d.activityId, "กิจกรรม", { optional: true, pattern: RE.docId }) || null;
  const settings = await getSettings();
  const ex = await expandTargetSpec(spec);
  const targetCount = await countTargets(ex.targets, ex.targetStudents);
  const [clashes, ipad] = await Promise.all([
    findClashes({ start, end, place, classes: ex.targets, students: ex.targetStudents }, { activityId, requestId: idArg(d.id, true) || null }),
    bool(d.ipad) && targetCount ? kioskOutlook({ start, end }, targetCount, settings, activityId) : null,
  ]);
  return {
    targetCount,
    classCount: ex.targets.length,
    individualCount: ex.targetStudents.length,
    unknownStudents: ex.unknownStudents.slice(0, 50),
    missingGroups: ex.missingGroups.length,
    clashes,
    ipad,
    ...leadOf(Date.now(), start, settings.requestLeadDays),
    minLeadDays: settings.requestLeadDays,
  };
});

/** ครูส่งคำขอใหม่ หรือแก้คำขอของตนที่ยังไม่ได้ข้อสรุป (แก้คำขอที่ถูกส่งกลับ = ส่งใหม่) */
export const saveActivityRequest = onCall(callOpts(), async (req) => {
  await requireModule("requests");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, ...TEACHERS);
  const d = obj(req.data);
  const id = idArg(d.id, true);
  const { start, end } = readTimes(d);
  const name = str(d.name, "ชื่อกิจกรรม", { max: 150 });
  const objective = str(d.objective, "วัตถุประสงค์", { min: 5, max: 1500 });
  const locationName = str(d.locationName, "สถานที่", { max: 120 });
  const needs = strArr(d.needs, "สิ่งที่ขอให้เตรียม", { max: NEEDS.length }) as ActivityRequestDoc["needs"];
  if (needs.some((n) => !NEEDS.includes(n))) fail("invalid-argument", "สิ่งที่ขอให้เตรียมไม่ถูกต้อง");
  const needsNote = str(d.needsNote, "สิ่งที่ขอให้เตรียมเพิ่มเติม", { optional: true, max: 500 });
  const exceptionReason = str(d.exceptionReason, "เหตุผล", { optional: true, max: 500 });
  const spec = readSpec(d.targetSpec, { allowGroups: true });
  if (isEmptySpec(spec)) fail("invalid-argument", "กรุณาเลือกนักเรียนที่เข้าร่วม");
  const coTeachers = strArr(d.coTeachers, "ครูผู้ร่วมจัด", { pattern: RE.docId, max: MAX_CO_TEACHERS }).filter((x) => x !== t.id);

  if (d.files !== undefined && !Array.isArray(d.files)) fail("invalid-argument", "ไฟล์แนบไม่ถูกต้อง");
  const files = ((d.files as unknown[] | undefined) ?? []).map((x) => {
    const o = obj(x);
    return { path: str(o.path, "ไฟล์แนบ", { max: 250 }), name: str(o.name, "ชื่อไฟล์แนบ", { max: 150 }) };
  });
  const fresh = new RegExp(`^requestUploads/${t.id}/[A-Za-z0-9._-]{1,100}$`); // ไฟล์ที่เพิ่งอัปโหลด ยังไม่ได้เก็บ
  if (files.length > MAX_FILES) fail("invalid-argument", `แนบไฟล์ได้ไม่เกิน ${MAX_FILES} ไฟล์`);

  const settings = await getSettings();
  const [prevSnap, semesterId, ex, coSnaps, uploaded] = await Promise.all([
    id ? requestRef(id).get() : null,
    activeSemesterId(),
    expandTargetSpec(spec),
    coTeachers.length ? db.getAll(...coTeachers.map((x) => db.doc(`teachers/${x}`))) : [],
    Promise.all(files.map(async (f) => !fresh.test(f.path) || (await bucket().file(f.path).exists())[0])),
  ]);
  const seen = prevSnap?.data() as ActivityRequestDoc | undefined;
  if (id) requireEditable(seen, t.id);
  const kept = new Set((seen?.files ?? []).map((f) => f.path));
  if (files.some((f) => !fresh.test(f.path) && !kept.has(f.path))) fail("invalid-argument", "ไฟล์แนบไม่ถูกต้อง");
  if (!semesterId) fail("failed-precondition", "ยังไม่ได้เปิดภาคเรียน กรุณาแจ้งฝ่ายกิจการนักเรียน");
  if (uploaded.includes(false)) fail("failed-precondition", "อัปโหลดไฟล์แนบไม่สมบูรณ์ กรุณาแนบใหม่");
  if (ex.unknownStudents.length) fail("invalid-argument", unknownStudentsMessage(ex.unknownStudents));
  if (ex.missingGroups.length) fail("invalid-argument", "ไม่พบกลุ่มนักเรียนที่เลือก (อาจถูกลบไปแล้ว) กรุณาเลือกใหม่");
  const targetCount = await countTargets(ex.targets, ex.targetStudents);
  if (!targetCount) fail("failed-precondition", "กลุ่มที่เลือกยังไม่มีนักเรียนในระบบ กรุณาเลือกใหม่");
  const coTeacherNames = coSnaps.map((s) => {
    const c = s.data() as TeacherDoc | undefined;
    if (!c?.active) fail("invalid-argument", `ไม่พบครูผู้ร่วมจัด${c ? ` ${c.name}` : ""} หรือบัญชีถูกปิดใช้งาน`);
    return c.name;
  });

  // วันเดิมที่ส่งทันไว้แล้ว ไม่นับว่าช้าเมื่อกลับมาแก้รายละเอียด
  const moved = seen?.start.toMillis() !== start;
  if (moved && start <= Date.now()) fail("invalid-argument", "วันเวลาที่เลือกผ่านไปแล้ว กรุณาเลือกใหม่");
  const lead = seen && !moved ? { leadDays: seen.leadDays, late: seen.late } : leadOf(Date.now(), start, settings.requestLeadDays);
  const clashes = await findClashes({ start, end, place: locationName, classes: ex.targets, students: ex.targetStudents }, { requestId: id || null });
  if (exceptionReason.length < 3) {
    if (clashes.length) fail("failed-precondition", `เวลาทับกับ ${clashText(clashes[0])}${clashes.length > 1 ? ` และอีก ${clashes.length - 1} รายการ` : ""} กรุณาเปลี่ยนเวลาหรือบอกเหตุผล`);
    if (lead.late) fail("failed-precondition", `ส่งล่วงหน้าน้อยกว่า ${settings.requestLeadDays} วันทำการ กรุณาบอกเหตุผล`);
  }

  const ref = id ? requestRef(id) : db.collection("activityRequests").doc();
  const uploads = files.filter((f) => fresh.test(f.path)).map((f) => f.path);
  const stored = (path: string) => path.replace("requestUploads/", "activityRequests/");
  const saved = files.map((f) => ({ ...f, path: stored(f.path) }));
  await Promise.all(uploads.map((p) => bucket().file(p).copy(bucket().file(stored(p)))));
  const fields = {
    teacherId: t.id,
    teacherName: t.data.name,
    department: String(t.data.department ?? ""),
    position: String(t.data.position ?? ""),
    coTeachers,
    coTeacherNames,
    name,
    objective,
    start: Timestamp.fromMillis(start),
    end: Timestamp.fromMillis(end),
    locationName,
    targetSpec: spec,
    targetLabel: ex.targetLabel,
    targetGroupNames: ex.groupNames,
    targets: ex.targets,
    targetStudents: ex.targetStudents,
    targetCount,
    needs,
    needsNote,
    files: saved,
    ...lead,
    exceptionReason,
    semesterId,
    status: "pending" as const,
    activityId: null,
    updatedAt: FieldValue.serverTimestamp(),
  };
  const step = await db.runTransaction(async (tx) => {
    if (!id) {
      tx.set(ref, { ...fields, rev: 1, history: [stepOf(t, "submit")], createdAt: FieldValue.serverTimestamp() });
      return "submit" as const;
    }
    const cur = requireEditable((await tx.get(ref)).data() as ActivityRequestDoc | undefined, t.id);
    const next = cur.status === "returned" ? ("resubmit" as const) : ("edit" as const);
    // แก้ติดกันหลายครั้งก่อนพิจารณา เก็บเป็นรายการเดียว (เวลาล่าสุด)
    const past = next === "edit" && cur.history.at(-1)?.step === "edit" ? cur.history.slice(0, -1) : cur.history;
    tx.update(ref, { ...fields, rev: cur.rev + 1, history: [...past, stepOf(t, next)] });
    return next;
  }).catch(async (e) => {
    await removeFiles(uploads.map(stored)); // คำขอเปลี่ยนสถานะไปก่อน ไม่ทิ้งสำเนาไว้
    throw e;
  });

  const now = new Set(saved.map((f) => f.path));
  await removeFiles([...uploads, ...[...kept].filter((p) => !now.has(p))]);
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: `activity_request_${step}`,
    target: `activityRequests/${ref.id}`,
    reason: exceptionReason,
    after: { name, start, end, locationName, targetLabel: ex.targetLabel, targetCount, late: lead.late, clashes: clashes.length },
  });
  if (step !== "edit") {
    await sendToTopic("role_affairs", {
      title: step === "submit" ? "ครูขอจัดกิจกรรม" : "ครูแก้คำขอจัดกิจกรรมแล้ว",
      body: `${t.data.name}: ${name} · ${thaiDateShort(start)} ${thaiTime(start)}`,
      link: "/t/approvals?tab=requests",
    });
  }
  return { ok: true, id: ref.id };
});

const removeFiles = (paths: string[]) =>
  Promise.all(paths.map((p) => bucket().file(p).delete({ ignoreNotFound: true }).catch((e) => logger.warn("ลบไฟล์แนบไม่สำเร็จ", { path: p, error: String(e) }))));

function requireEditable(r: ActivityRequestDoc | undefined, teacherId: string): ActivityRequestDoc {
  if (!r || r.teacherId !== teacherId) fail("not-found", "ไม่พบคำขอนี้");
  if (r.status !== "pending" && r.status !== "returned") fail("failed-precondition", `แก้ไขไม่ได้ คำขอนี้${STATUS_TEXT[r.status]}`);
  return r;
}

/** ครูถอนคำขอของตนก่อนได้ข้อสรุป */
export const withdrawActivityRequest = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, ...TEACHERS);
  const ref = requestRef(idArg(obj(req.data).id));
  const r = await db.runTransaction(async (tx) => {
    const cur = requireEditable((await tx.get(ref)).data() as ActivityRequestDoc | undefined, t.id);
    tx.update(ref, { status: "withdrawn", rev: cur.rev + 1, history: [...cur.history, stepOf(t, "withdraw")], updatedAt: FieldValue.serverTimestamp() });
    return cur;
  });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "activity_request_withdraw", target: `activityRequests/${ref.id}`, before: { name: r.name, status: r.status } });
  return { ok: true };
});

/** ฝ่ายกิจการนักเรียนส่งคำขอกลับให้แก้ไข หรือไม่อนุมัติ · การอนุมัติคือการเปิดระบบให้ผ่าน upsertActivity */
export const reviewActivityRequest = onCall(callOpts(), async (req) => {
  await requireModule("requests");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const ref = requestRef(idArg(d.id));
  const decision = oneOf(d.decision, ["return", "reject"] as const, "ผลการพิจารณา");
  const note = str(d.note, "เหตุผล", { min: 3, max: 500 });
  const rev = num(d.rev, "รุ่นของคำขอ", { int: true, min: 1 });
  const r = await db.runTransaction(async (tx) => {
    const cur = requirePending((await tx.get(ref)).data() as ActivityRequestDoc | undefined, rev);
    tx.update(ref, {
      status: decision === "return" ? "returned" : "rejected",
      rev: cur.rev + 1,
      history: [...cur.history, stepOf(t, decision, note)],
      reviewedBy: t.id,
      reviewerName: t.data.name,
      reviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return cur;
  });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: `activity_request_${decision}`, target: `activityRequests/${ref.id}`, reason: note, before: { name: r.name, teacherName: r.teacherName } });
  await sendToTeachers(decision === "return" ? [r.teacherId] : peopleOf(r), {
    title: decision === "return" ? `ขอให้แก้คำขอ: ${r.name}` : `ไม่อนุมัติ: ${r.name}`,
    body: note,
    link: "/t/requests",
  });
  return { ok: true };
});
