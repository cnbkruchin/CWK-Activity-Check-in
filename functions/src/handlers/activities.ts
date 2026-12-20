import { onCall } from "firebase-functions/v2/https";
import { randomInt } from "node:crypto";
import { APP_URL, callOpts, QR_SECRET } from "../config";
import { db, FieldValue, Timestamp } from "../lib/firebase";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher, type TeacherDoc } from "../lib/ctx";
import { getSettings, type WindowSettings } from "../lib/settings";
import { bool, num, obj, oneOf, RE, str, strArr } from "../lib/validate";
import { isValidLatLng } from "../lib/geo";
import { computeWindowTimes } from "../lib/windows";
import { writeAudit } from "../lib/audit";
import { sendToTopic } from "../lib/notify";
import { loadActivity, requireActivityManager, type ActivityDoc, type CheckMode } from "../lib/activity";
import { assignKiosks, availableKiosks, countTargets, planContext } from "../lib/kioskAssign";
import { currentSlot, signActivityToken } from "../lib/qr";
import { finalizeActivity } from "../lib/finalize";
import { thaiDateShort, thaiTime } from "../lib/time";
import { isEmptySpec, MAX_SPEC_CLASSES, MAX_SPEC_STUDENTS, specFromLegacy } from "../lib/targetSpec";
import { expandTargetSpec, readSpec, unknownStudentsMessage } from "../lib/targets";

/** ครูผู้รับผิดชอบต่อกิจกรรมได้สูงสุด */
const MAX_OWNERS = 10;

const MODES: CheckMode[] = ["A", "B", "C", "D"];

function parseWindows(v: unknown, def: WindowSettings, prev?: WindowSettings): WindowSettings {
  const w = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const pick = (k: keyof WindowSettings, label: string, max: number) => {
    const x = w[k];
    if (x === undefined || x === null || x === "") return (prev?.[k] as number | undefined) ?? (def[k] as number | undefined) ?? 0;
    return num(x, label, { min: 0, max, int: true });
  };
  return {
    openBeforeMin: pick("openBeforeMin", "เวลาเปิดเช็กอินก่อนเริ่ม", 240),
    onTimeMin: pick("onTimeMin", "ช่วงตรงเวลา", 120),
    lateUntilMin: pick("lateUntilMin", "ช่วงสาย", 240),
    checkoutBeforeEndMin: pick("checkoutBeforeEndMin", "เวลาเปิดเช็กเอาต์ก่อนจบ", 240),
    checkoutAfterEndMin: pick("checkoutAfterEndMin", "เวลาปิดเช็กเอาต์หลังจบ", 240),
    extendInMin: prev?.extendInMin ?? 0,
    extendOutMin: prev?.extendOutMin ?? 0,
  };
}

function newPin(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * สร้าง/แก้ไขกิจกรรม (ฝ่ายกิจการนักเรียน)
 * คำนวณจำนวน iPad อัตโนมัติ และจองเครื่องว่างไม่ให้ชนกับกิจกรรมที่เวลาทับกัน
 * dryRun = true ใช้แสดงตัวอย่างแผน iPad ในฟอร์มโดยไม่บันทึก
 */
export const upsertActivity = onCall(callOpts({ timeoutSeconds: 120 }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const settings = await getSettings();
  const d = obj(req.data);
  const id = str(d.id, "รหัสกิจกรรม", { optional: true, pattern: RE.docId });
  const dryRun = bool(d.dryRun);
  const prevSnap = id ? await db.doc(`activities/${id}`).get() : null;
  if (id && !prevSnap?.exists) fail("not-found", "ไม่พบกิจกรรมที่ต้องการแก้ไข");
  const prev = prevSnap?.data() as ActivityDoc | undefined;
  if (prev && (prev.status === "closed" || prev.status === "cancelled") && !dryRun) {
    fail("failed-precondition", "กิจกรรมนี้ปิดหรือยกเลิกแล้ว ต้องเปิดใหม่ก่อนแก้ไข");
  }

  const name = str(d.name, "ชื่อกิจกรรม", { max: 150 });
  const type = str(d.type, "ประเภทกิจกรรม", { max: 60 });
  const description = str(d.description, "รายละเอียด", { optional: true, max: 2000 });
  const semesterId = str(d.semesterId, "ภาคเรียน", { pattern: RE.docId });
  const start = Date.parse(str(d.start, "เวลาเริ่ม"));
  const end = Date.parse(str(d.end, "เวลาจบ"));
  if (!Number.isFinite(start) || !Number.isFinite(end)) fail("invalid-argument", "รูปแบบวันเวลาไม่ถูกต้อง");
  if (end <= start) fail("invalid-argument", "เวลาจบต้องหลังเวลาเริ่ม");
  if (end - start > 24 * 3_600_000) fail("invalid-argument", "กิจกรรมต้องไม่ยาวเกิน 24 ชั่วโมง");
  const loc = obj(d.location);
  const lat = num(loc.lat, "ละติจูด");
  const lng = num(loc.lng, "ลองจิจูด");
  if (!isValidLatLng(lat, lng)) fail("invalid-argument", "พิกัดจุดกิจกรรมไม่ถูกต้อง");
  const locationName = str(loc.name, "ชื่อสถานที่", { optional: true, max: 120 });
  const radiusM = num(d.radiusM ?? settings.gps.defaultRadiusM, "รัศมี", { min: 20, max: 50, int: true });
  const modes = strArr(d.modes, "รูปแบบการเช็กอิน", { min: 1, max: 4 }) as CheckMode[];
  if (modes.some((m) => !MODES.includes(m))) fail("invalid-argument", "รูปแบบการเช็กอินไม่ถูกต้อง");
  const hours = num(d.hours, "ชั่วโมงกิจกรรม", { min: 0.25, max: 24 });
  const pointsRaw = num(d.points, "คะแนน", { optional: true, min: 0, max: 100, int: true });
  const points = Number.isNaN(pointsRaw) ? null : pointsRaw;
  // กลุ่มเป้าหมาย: รูปแบบใหม่ targetSpec (ทุกคน/ระดับชั้น/ห้อง/กลุ่ม/รายบุคคล) หรือรูปแบบเดิม targets + targetStudents
  const targetSpec =
    d.targetSpec !== undefined && d.targetSpec !== null
      ? readSpec(d.targetSpec, { allowGroups: true })
      : specFromLegacy(
          strArr(d.targets, "ห้องเป้าหมาย", { pattern: RE.classId, max: MAX_SPEC_CLASSES }),
          strArr(d.targetStudents, "นักเรียนเป้าหมาย", { pattern: RE.studentId, max: MAX_SPEC_STUDENTS }),
        );
  if (isEmptySpec(targetSpec)) {
    fail("invalid-argument", "กรุณาเลือกกลุ่มเป้าหมายอย่างน้อย 1 รายการ (ทุกคน ระดับชั้น ห้อง กลุ่มนักเรียน หรือรายบุคคล)");
  }
  // ครูผู้รับผิดชอบได้หลายคน (owners) รองรับรูปแบบเดิม owner คนเดียว
  const owners =
    d.owners !== undefined && d.owners !== null
      ? strArr(d.owners, "ครูผู้รับผิดชอบ", { pattern: RE.docId, min: 1, max: MAX_OWNERS })
      : [str(d.owner, "ครูผู้รับผิดชอบ", { pattern: RE.docId })];
  if (owners.length === 0) fail("invalid-argument", "กรุณาเลือกครูผู้รับผิดชอบอย่างน้อย 1 คน");
  const noPhones = bool(d.noPhones);
  const kioskMethod = oneOf(d.kioskMethod ?? "face", ["face", "qr"] as const, "วิธีเช็กอินบน iPad");
  const shareRaw = num(d.kioskShare, "สัดส่วนผู้ใช้ iPad", { optional: true, min: 1, max: 100 });
  const kioskShare = Number.isNaN(shareRaw) ? null : shareRaw;
  const spareRaw = num(d.kioskSpare, "เครื่องสำรอง", { optional: true, min: 0, max: 5, int: true });
  const kioskSpare = Number.isNaN(spareRaw) ? null : spareRaw;
  const overrideRaw = num(d.kioskCountOverride, "จำนวน iPad", { optional: true, min: 0, max: 50, int: true });
  const kioskCountOverride = Number.isNaN(overrideRaw) ? null : overrideRaw;
  const isRemedial = bool(d.isRemedial);
  const status = oneOf(d.status ?? prev?.status ?? "draft", ["draft", "published"] as const, "สถานะ");
  const windows = parseWindows(d.windows, settings.windows, prev?.windows);

  const [semSnap, ...ownerSnaps] = await Promise.all([
    db.doc(`semesters/${semesterId}`).get(),
    ...owners.map((o) => db.doc(`teachers/${o}`).get()),
  ]);
  if (!semSnap.exists) fail("invalid-argument", "ไม่พบภาคเรียนที่เลือก");
  const ownerNames: string[] = [];
  for (const os of ownerSnaps) {
    if (!os.exists || os.get("active") !== true) fail("invalid-argument", "ไม่พบครูผู้รับผิดชอบ หรือบัญชีถูกปิดใช้งาน");
    const od = os.data() as TeacherDoc;
    if (!od.roles.some((r) => ["activity_owner", "affairs", "admin"].includes(r))) {
      fail("invalid-argument", `${od.name} ยังไม่มีบทบาท 'ครูผู้รับผิดชอบกิจกรรม' กรุณาให้ผู้ดูแลระบบเพิ่มบทบาทก่อน`);
    }
    ownerNames.push(od.name);
  }
  const owner = owners[0];

  const expanded = await expandTargetSpec(targetSpec);
  if (expanded.unknownStudents.length) fail("invalid-argument", unknownStudentsMessage(expanded.unknownStudents));
  if (expanded.missingGroups.length) fail("invalid-argument", "ไม่พบกลุ่มนักเรียนที่เลือก (อาจถูกลบไปแล้ว)");
  const { targets, targetStudents } = expanded;
  if (targets.length === 0 && targetStudents.length === 0 && status === "published" && !dryRun) {
    fail(
      "failed-precondition",
      "กลุ่มเป้าหมายที่เลือกยังไม่มีนักเรียนในระบบ กรุณานำเข้านักเรียนก่อนเผยแพร่ (บันทึกเป็นฉบับร่างได้ ระบบจะเติมห้องให้อัตโนมัติเมื่อนำเข้านักเรียน)",
    );
  }

  const times = computeWindowTimes(start, end, { ...settings.windows, ...windows });
  const windowStart = times.checkInOpen;
  const windowEnd = Math.max(times.checkOutClose, times.checkInClose);
  const targetCount = await countTargets(targets, targetStudents);
  const draft = {
    start: Timestamp.fromMillis(start),
    end: Timestamp.fromMillis(end),
    windows,
    noPhones,
    kioskShare,
    kioskMethod,
  };
  const pctx = await planContext(draft, settings);
  const enabled = modes.includes("D");

  if (dryRun) {
    const result = await db.runTransaction(async (tx) => {
      const avail = await availableKiosks(tx, windowStart, windowEnd, id || null);
      return assignKiosks({ ctx: pctx, targetCount, settings, method: kioskMethod, spare: kioskSpare, override: kioskCountOverride, enabled, available: avail, current: prev?.assignedKiosks ?? [] });
    });
    return { plan: result.plan, assigned: result.assigned, targetCount };
  }

  const ref = id ? db.doc(`activities/${id}`) : db.collection("activities").doc();
  const out = await db.runTransaction(async (tx) => {
    const avail = await availableKiosks(tx, windowStart, windowEnd, ref.id);
    const { plan, assigned } = assignKiosks({
      ctx: pctx,
      targetCount,
      settings,
      method: kioskMethod,
      spare: kioskSpare,
      override: kioskCountOverride,
      enabled,
      available: avail,
      current: prev?.assignedKiosks ?? [],
    });
    const doc: Partial<ActivityDoc> & Record<string, unknown> = {
      name,
      type,
      description,
      semesterId,
      start: Timestamp.fromMillis(start),
      end: Timestamp.fromMillis(end),
      location: { lat, lng, name: locationName },
      radiusM,
      modes,
      hours,
      points,
      targetSpec,
      targetLabel: expanded.targetLabel,
      targetGroupNames: expanded.groupNames,
      targets,
      targetGrades: expanded.targetGrades,
      targetStudents,
      targetCount,
      owner,
      owners,
      ownerNames,
      ownerName: ownerNames.join(", "),
      status,
      windows,
      windowStart: Timestamp.fromMillis(windowStart),
      windowEnd: Timestamp.fromMillis(windowEnd),
      kioskShare,
      noPhones,
      kioskMethod,
      kioskSpare,
      kioskCountAuto: plan.total,
      kioskCountOverride,
      assignedKiosks: assigned,
      kioskPlan: plan,
      isRemedial,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: t.id,
    };
    if (!prev) {
      doc.photos = [];
      doc.createdAt = FieldValue.serverTimestamp();
      doc.createdBy = t.id;
      tx.set(ref, doc);
      tx.set(db.doc(`activities/${ref.id}/private/secrets`), { kioskPin: newPin(), createdAt: FieldValue.serverTimestamp() });
    } else {
      tx.update(ref, doc);
    }
    return { plan, assigned };
  });

  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: prev ? "update_activity" : "create_activity",
    target: `activities/${ref.id}`,
    before: prev ? { name: prev.name, start: prev.start?.toMillis(), end: prev.end?.toMillis(), status: prev.status, hours: prev.hours, targets: prev.targets, owners: prev.owners ?? [prev.owner] } : undefined,
    after: { name, start, end, status, hours, targets, targetLabel: expanded.targetLabel, owners, kioskCount: out.assigned.length },
  });
  if (status === "published" && prev?.status !== "published") {
    await notifyTargets(targets, {
      title: `กิจกรรมใหม่: ${name}`,
      body: `${thaiDateShort(start)} เวลา ${thaiTime(start)} ณ ${locationName || "จุดกิจกรรม"}`,
      link: "/s",
    });
  }
  return { id: ref.id, plan: out.plan, assigned: out.assigned, targetCount };
});

async function notifyTargets(classIds: string[], m: { title: string; body: string; link: string }) {
  await Promise.all(classIds.map((c) => sendToTopic(`class_${c}`, m)));
}

/** เผยแพร่ / ปิด / ยกเลิก / เปิดใหม่ กิจกรรม */
export const setActivityStatus = onCall(callOpts({ timeoutSeconds: 300, memory: "512MiB" }), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = str(d.id, "รหัสกิจกรรม", { pattern: RE.docId });
  const action = oneOf(d.action, ["publish", "close", "cancel", "reopen"] as const, "คำสั่ง");
  const reason = str(d.reason, "เหตุผล", { optional: true, max: 300 });
  const a = await loadActivity(id);
  const t = await requireActivityManager(ctx, a);
  const isAffairs = t.roles.includes("affairs") || t.roles.includes("admin");
  const ref = db.doc(`activities/${id}`);

  if (action === "publish") {
    if (!isAffairs) fail("permission-denied", "เฉพาะฝ่ายกิจการนักเรียนเท่านั้น");
    if (a.status !== "draft") fail("failed-precondition", "เผยแพร่ได้เฉพาะกิจกรรมที่เป็นฉบับร่าง");
    if (!(a.targets ?? []).length && !(a.targetStudents ?? []).length) {
      fail("failed-precondition", "กิจกรรมนี้ยังไม่มีนักเรียนกลุ่มเป้าหมาย กรุณานำเข้านักเรียนหรือแก้ไขกลุ่มเป้าหมายก่อนเผยแพร่");
    }
    await ref.update({ status: "published", updatedAt: FieldValue.serverTimestamp() });
    await notifyTargets(a.targets, {
      title: `กิจกรรมใหม่: ${a.name}`,
      body: `${thaiDateShort(a.start.toMillis())} เวลา ${thaiTime(a.start.toMillis())}`,
      link: "/s",
    });
  } else if (action === "close") {
    if (a.status !== "published") fail("failed-precondition", "ปิดได้เฉพาะกิจกรรมที่เผยแพร่อยู่");
    await ref.update({ status: "closed", closedAt: FieldValue.serverTimestamp(), closedBy: t.id });
    await finalizeActivity(id);
  } else if (action === "cancel") {
    if (!isAffairs) fail("permission-denied", "เฉพาะฝ่ายกิจการนักเรียนเท่านั้น");
    if (!reason) fail("invalid-argument", "กรุณาระบุเหตุผลการยกเลิก");
    await ref.update({ status: "cancelled", assignedKiosks: [], cancelledAt: FieldValue.serverTimestamp(), cancelReason: reason });
    await notifyTargets(a.targets, { title: `ยกเลิกกิจกรรม: ${a.name}`, body: reason, link: "/s" });
  } else {
    if (!isAffairs) fail("permission-denied", "เฉพาะฝ่ายกิจการนักเรียนเท่านั้น");
    if (a.status !== "closed" && a.status !== "cancelled") fail("failed-precondition", "เปิดใหม่ได้เฉพาะกิจกรรมที่ปิดหรือยกเลิกแล้ว");
    if (!reason) fail("invalid-argument", "กรุณาระบุเหตุผลการเปิดกิจกรรมใหม่");
    await ref.update({ status: "published", reopenedAt: FieldValue.serverTimestamp() });
  }
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: `activity_${action}`,
    target: `activities/${id}`,
    reason,
    before: { status: a.status },
  });
  return { ok: true };
});

/** ขยายเวลาปิดเช็กอิน/เช็กเอาต์ (ครูผู้รับผิดชอบ) */
export const extendActivity = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = str(d.id, "รหัสกิจกรรม", { pattern: RE.docId });
  const inMin = num(d.inMin ?? 0, "นาทีที่ขยายเช็กอิน", { min: 0, max: 120, int: true });
  const outMin = num(d.outMin ?? 0, "นาทีที่ขยายเช็กเอาต์", { min: 0, max: 120, int: true });
  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  if (inMin === 0 && outMin === 0) fail("invalid-argument", "กรุณาระบุจำนวนนาทีที่ต้องการขยาย");
  const a = await loadActivity(id);
  const t = await requireActivityManager(ctx, a);
  if (a.status !== "published") fail("failed-precondition", "ขยายเวลาได้เฉพาะกิจกรรมที่เผยแพร่อยู่");
  const settings = await getSettings();
  const windows: WindowSettings = {
    ...settings.windows,
    ...a.windows,
    extendInMin: Math.min(240, (a.windows.extendInMin ?? 0) + inMin),
    extendOutMin: Math.min(240, (a.windows.extendOutMin ?? 0) + outMin),
  };
  const times = computeWindowTimes(a.start.toMillis(), a.end.toMillis(), windows);
  await db.doc(`activities/${id}`).update({
    windows,
    windowEnd: Timestamp.fromMillis(Math.max(times.checkOutClose, times.checkInClose)),
    updatedAt: FieldValue.serverTimestamp(),
  });
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: "extend_activity",
    target: `activities/${id}`,
    reason,
    before: { extendInMin: a.windows.extendInMin ?? 0, extendOutMin: a.windows.extendOutMin ?? 0 },
    after: { extendInMin: windows.extendInMin, extendOutMin: windows.extendOutMin },
  });
  return {
    ok: true,
    message: `ขยายเวลาแล้ว ปิดเช็กอิน ${thaiTime(times.checkInClose)} ปิดเช็กเอาต์ ${thaiTime(times.checkOutClose)}`,
  };
});

/** ครูปรับจำนวน iPad เอง (null = กลับไปใช้ค่าที่คำนวณอัตโนมัติ) */
export const setKioskOverride = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = str(d.id, "รหัสกิจกรรม", { pattern: RE.docId });
  const raw = num(d.count, "จำนวน iPad", { optional: true, min: 0, max: 50, int: true });
  const override = Number.isNaN(raw) ? null : raw;
  const reason = str(d.reason, "เหตุผล", { optional: true, max: 300 });
  const a = await loadActivity(id);
  const t = await requireActivityManager(ctx, a);
  if (a.status !== "published" && a.status !== "draft") fail("failed-precondition", "ปรับจำนวน iPad ได้เฉพาะกิจกรรมที่ยังไม่ปิด");
  const settings = await getSettings();
  const pctx = await planContext(a, settings);
  const out = await db.runTransaction(async (tx) => {
    const avail = await availableKiosks(tx, a.windowStart.toMillis(), a.windowEnd.toMillis(), id);
    const r = assignKiosks({
      ctx: pctx,
      targetCount: a.targetCount,
      settings,
      method: a.kioskMethod,
      spare: a.kioskSpare,
      override,
      enabled: a.modes.includes("D"),
      available: avail,
      current: a.assignedKiosks ?? [],
    });
    tx.update(db.doc(`activities/${id}`), {
      kioskCountOverride: override,
      kioskCountAuto: r.plan.total,
      assignedKiosks: r.assigned,
      kioskPlan: r.plan,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return r;
  });
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: "set_kiosk_override",
    target: `activities/${id}`,
    reason,
    before: { override: a.kioskCountOverride, assigned: a.assignedKiosks },
    after: { override, assigned: out.assigned },
  });
  return { plan: out.plan, assigned: out.assigned };
});

/** QR หมุนสำหรับจอหน้างาน (ลงลายมือชื่อ HMAC, หมุนตามรอบที่ตั้งค่า) */
export const getQrToken = onCall(callOpts({ secrets: [QR_SECRET] }), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = str(d.activityId, "รหัสกิจกรรม", { pattern: RE.docId });
  const kind = oneOf(d.kind, ["in", "out"] as const, "ประเภท QR");
  const a = await loadActivity(id);
  await requireActivityManager(ctx, a);
  if (a.status !== "published") fail("failed-precondition", "กิจกรรมนี้ยังไม่เผยแพร่หรือปิดไปแล้ว");
  if (!a.modes.includes("A")) fail("failed-precondition", "กิจกรรมนี้ไม่ได้เปิดใช้การสแกน QR (รูปแบบ A)");
  const settings = await getSettings();
  const now = Date.now();
  const rot = settings.qr.rotationSec;
  const slot = currentSlot(now, rot);
  const token = signActivityToken(QR_SECRET.value(), id, kind, slot);
  const base = APP_URL.value() || "";
  return {
    token,
    url: base ? `${base.replace(/\/$/, "")}/q/${token}` : token,
    rotationSec: rot,
    serverNow: now,
    nextAt: (slot + 1) * rot * 1000,
  };
});

/** เพิ่มรูปกิจกรรมที่อัปโหลดแล้ว (Storage: activities/{id}/photos/...) */
export const addActivityPhoto = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = str(d.activityId, "รหัสกิจกรรม", { pattern: RE.docId });
  const path = str(d.path, "ไฟล์รูป", { max: 300 });
  if (!path.startsWith(`activities/${id}/photos/`) || path.includes("..")) fail("invalid-argument", "ตำแหน่งไฟล์รูปไม่ถูกต้อง");
  const a = await loadActivity(id);
  await requireActivityManager(ctx, a);
  if ((a.photos ?? []).length >= 30) fail("resource-exhausted", "แนบรูปได้สูงสุด 30 รูปต่อกิจกรรม");
  await db.doc(`activities/${id}`).update({ photos: FieldValue.arrayUnion(path) });
  return { ok: true };
});

/** PIN สำหรับเปิดกิจกรรมบน iPad (เห็นเฉพาะครูผู้รับผิดชอบ/ฝ่ายกิจการฯ) — สร้างใหม่ได้ */
export const regenerateKioskPin = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = str(d.activityId, "รหัสกิจกรรม", { pattern: RE.docId });
  const a = await loadActivity(id);
  const t = await requireActivityManager(ctx, a);
  const pin = newPin();
  await db.doc(`activities/${id}/private/secrets`).set({ kioskPin: pin, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "regenerate_kiosk_pin", target: `activities/${id}` });
  return { pin };
});

