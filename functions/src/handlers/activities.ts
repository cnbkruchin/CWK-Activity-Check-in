import { onCall } from "firebase-functions/v2/https";
import { randomInt } from "node:crypto";
import { APP_URL, callOpts, QR_SECRET } from "../config";
import type { Transaction } from "firebase-admin/firestore";
import { db, FieldValue, Timestamp } from "../lib/firebase";
import { isOn, requireModule, usableModes } from "../lib/modules";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher, type TeacherDoc } from "../lib/ctx";
import { getSettings, type AppSettings, type WindowSettings } from "../lib/settings";
import { bool, num, obj, oneOf, RE, str, strArr } from "../lib/validate";
import { isValidLatLng } from "../lib/geo";
import { computeWindowTimes } from "../lib/windows";
import { writeAudit } from "../lib/audit";
import { sendToTeachers, sendToTopic } from "../lib/notify";
import { syncTeacherClaims } from "../lib/claims";
import { approveInTx, canOwn, peopleOf, requestRef, requirePending, type ActivityRequestDoc } from "../lib/activityRequest";
import { loadActivity, requireActivityManager, type ActivityDoc, type ActivityStatus, type CheckMode } from "../lib/activity";
import { assignKiosks, availableKiosks, countTargets, planContext, type PlanContext } from "../lib/kioskAssign";
import { currentSlot, signActivityToken } from "../lib/qr";
import { finalizeActivity } from "../lib/finalize";
import { frozenYear } from "../lib/results";
import { thaiDateShort, thaiTime } from "../lib/time";
import { MAX_KEEP_OPEN_DAYS, planReopen, type ReopenPlan } from "../lib/activityEdit";
import { clearNoCheckout, refreshAfterEdit, syncActivityRecords } from "../lib/activityRecords";
import { describeSpec, isEmptySpec, MAX_SPEC_CLASSES, MAX_SPEC_STUDENTS, specFromLegacy } from "../lib/targetSpec";
import { expandTargetSpec, readSpec, unknownStudentsMessage, type ExpandedTargets } from "../lib/targets";

/** ครูผู้รับผิดชอบต่อกิจกรรมได้สูงสุด */
const MAX_OWNERS = 10;

const MODES: CheckMode[] = ["A", "B", "C", "D"];
/** ห้องของปีก่อนเป็นนักเรียนรุ่นใหม่ไปแล้ว กิจกรรมที่เปิดเพิ่มให้ปีก่อน (เช่น กิจกรรมซ่อม) จึงเลือกได้เฉพาะรายบุคคล */
const PAST_YEAR = "ภาคเรียนนี้ขึ้นปีการศึกษาใหม่ไปแล้ว เปิดกิจกรรมได้เฉพาะแบบเลือกนักเรียนรายบุคคล (เช่น กิจกรรมซ่อม)";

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
export const upsertActivity = onCall(callOpts({ timeoutSeconds: 300, memory: "512MiB" }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const settings = await getSettings();
  const d = obj(req.data);
  const id = str(d.id, "รหัสกิจกรรม", { optional: true, pattern: RE.docId });
  const dryRun = bool(d.dryRun);
  const prevSnap = id ? await db.doc(`activities/${id}`).get() : null;
  if (id && !prevSnap?.exists) fail("not-found", "ไม่พบกิจกรรมที่ต้องการแก้ไข");
  const prev = prevSnap?.data() as ActivityDoc | undefined;
  // กิจกรรมที่ปิด/ยกเลิกแล้ว: แก้ข้อมูลโดยคงสถานะเดิม หรือแก้แล้วเปิดอีกครั้ง (ต้องระบุเหตุผลทั้งสองแบบ)
  const ended = prev?.status === "closed" || prev?.status === "cancelled";
  const reason = str(d.reason, "เหตุผล", { optional: true, max: 300 });
  if (ended && !dryRun && reason.length < 3) fail("invalid-argument", "กิจกรรมนี้ปิดหรือยกเลิกแล้ว กรุณาระบุเหตุผลของการแก้ไข");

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
  // กิจกรรมซ่อมใช้คิดชั่วโมงเสมอ (ชดเชยชั่วโมงที่ขาด)
  const countsHours = isRemedial || bool(d.countsHours ?? prev?.countsHours, true);
  const remedialFor = isRemedial ? str(d.remedialFor === undefined ? prev?.remedialFor : d.remedialFor, "กิจกรรมที่ซ่อมให้", { optional: true, pattern: RE.docId }) || null : null;
  if (ended && d.status === "draft") fail("failed-precondition", "กิจกรรมที่ปิดหรือยกเลิกแล้วเปลี่ยนเป็นฉบับร่างไม่ได้ เลือกคงสถานะเดิมหรือเปิดอีกครั้ง");
  const status = oneOf<ActivityStatus>(d.status ?? prev?.status ?? "draft", ended && prev ? [prev.status, "published"] : ["draft", "published"], "สถานะ");
  const reopening = ended && status === "published";
  const rescheduled = !!prev && (prev.start.toMillis() !== start || prev.end.toMillis() !== end);
  // เปิดอีกครั้งด้วยวันเวลาใหม่ = รอบใหม่ เวลาที่เคยขยายไว้ของรอบเดิมไม่ตามมาด้วย
  const windows = parseWindows(d.windows, settings.windows, reopening && rescheduled ? undefined : prev?.windows);
  const copiedFrom = str(d.copiedFrom, "กิจกรรมต้นฉบับ", { optional: true, pattern: RE.docId });

  // เปิดระบบให้ตามคำขอของครู: คำขอเปลี่ยนเป็น "เปิดระบบให้แล้ว" พร้อมกับสร้างกิจกรรม
  const requestId = id ? "" : str(d.requestId, "คำขอจัดกิจกรรม", { optional: true, pattern: RE.docId });
  const requestRev = requestId ? num(d.requestRev, "รุ่นของคำขอ", { int: true, min: 1 }) : 0;
  const readRequest = (snap: { data(): unknown }) => requirePending(snap.data() as ActivityRequestDoc | undefined, requestRev);
  const request = requestId ? readRequest(await requestRef(requestId).get()) : null;
  if (request && !dryRun && !bool(d.directorApproved)) fail("failed-precondition", "กรุณายืนยันว่าผู้อำนวยการอนุญาตแล้วก่อนเปิดระบบ");
  const requesters = request ? peopleOf(request) : [];

  const [semSnap, original, ...ownerSnaps] = await Promise.all([
    db.doc(`semesters/${semesterId}`).get(),
    remedialFor ? db.doc(`activities/${remedialFor}`).get() : null,
    ...owners.map((o) => db.doc(`teachers/${o}`).get()),
  ]);
  if (!semSnap.exists) fail("invalid-argument", "ไม่พบภาคเรียนที่เลือก");
  if (original) checkOriginal(original.data() as ActivityDoc | undefined, original.id === id, semesterId);
  const ownerNames: string[] = [];
  const newOwners: { id: string; data: TeacherDoc }[] = []; // ครูในคำขอที่จะได้หน้าที่ครูผู้รับผิดชอบกิจกรรมเพิ่ม
  const prevOwners = prev?.owners ?? (prev?.owner ? [prev.owner] : []);
  for (const os of ownerSnaps) {
    // แก้ข้อมูลย้อนหลังโดยไม่เปิดใหม่ ครูคนเดิมที่ย้ายหรือปิดบัญชีแล้วยังเป็นชื่อผู้รับผิดชอบได้
    if (ended && !reopening && prevOwners.includes(os.id)) {
      ownerNames.push((os.get("name") as string | undefined) ?? prev?.ownerNames?.[prevOwners.indexOf(os.id)] ?? os.id);
      continue;
    }
    if (!os.exists || os.get("active") !== true) {
      const name = (os.get("name") as string | undefined) ?? prev?.ownerNames?.[prevOwners.indexOf(os.id)];
      fail("invalid-argument", `ไม่พบครูผู้รับผิดชอบ${name ? ` ${name}` : ""} หรือบัญชีถูกปิดใช้งาน`);
    }
    const od = os.data() as TeacherDoc;
    if (!canOwn(od)) {
      if (requesters.includes(os.id)) newOwners.push({ id: os.id, data: { ...od, roles: [...od.roles, "activity_owner"] } });
      else fail("invalid-argument", `${od.name} ยังไม่มีบทบาท 'ครูผู้รับผิดชอบกิจกรรม' กรุณาให้ผู้ดูแลระบบเพิ่มบทบาทก่อน`);
    }
    ownerNames.push(od.name);
  }
  const owner = owners[0];

  const prevSpec = !prev ? null : prev.targetSpec ? readSpec(prev.targetSpec, { allowGroups: true }) : specFromLegacy(prev.targets, prev.targetStudents);
  // แก้ย้อนหลังโดยไม่ได้แตะกลุ่มเป้าหมาย ให้คงรายชื่อห้องและนักเรียนของวันนั้นไว้ (กลุ่มหรือห้องอาจเปลี่ยนไปแล้ว)
  const keepTargets = !!prev && ended && !reopening && JSON.stringify(prevSpec) === JSON.stringify(targetSpec);
  const expanded: ExpandedTargets =
    prev && keepTargets
      ? {
          targets: prev.targets ?? [],
          targetStudents: prev.targetStudents ?? [],
          targetGrades: prev.targetGrades ?? [],
          targetLabel: prev.targetLabel ?? describeSpec(targetSpec),
          groupNames: prev.targetGroupNames ?? {},
          unknownStudents: [],
          missingGroups: [],
        }
      : await expandTargetSpec(targetSpec);
  if (expanded.unknownStudents.length) fail("invalid-argument", unknownStudentsMessage(expanded.unknownStudents));
  if (expanded.missingGroups.length) fail("invalid-argument", "ไม่พบกลุ่มนักเรียนที่เลือก (อาจถูกลบไปแล้ว)");
  const { targets, targetStudents } = expanded;
  if (semSnap.get("frozen") === true && targets.length && !keepTargets) fail("failed-precondition", PAST_YEAR);
  if (targets.length === 0 && targetStudents.length === 0 && status === "published" && !dryRun) {
    fail(
      "failed-precondition",
      "กลุ่มเป้าหมายที่เลือกยังไม่มีนักเรียนในระบบ กรุณานำเข้านักเรียนก่อนเผยแพร่ (บันทึกเป็นฉบับร่างได้ ระบบจะเติมห้องให้อัตโนมัติเมื่อนำเข้านักเรียน)",
    );
  }

  const times = computeWindowTimes(start, end, { ...settings.windows, ...windows });
  const windowStart = times.checkInOpen;
  const windowEnd = Math.max(times.checkOutClose, times.checkInClose);
  const reopen = reopening && !dryRun ? requireReopenPlan(windowEnd, d.keepOpenDays) : null;
  const targetCount = prev && keepTargets ? prev.targetCount : await countTargets(targets, targetStudents);
  const draft = {
    start: Timestamp.fromMillis(start),
    end: Timestamp.fromMillis(end),
    windows,
    noPhones,
    kioskShare,
    kioskMethod,
  };
  const pctx = await planContext(draft, settings);
  const enabled = modes.includes("D") && isOn(settings, "kiosk");

  if (dryRun) {
    const result = await db.runTransaction(async (tx) => {
      const avail = await availableKiosks(tx, windowStart, windowEnd, id || null);
      return assignKiosks({ ctx: pctx, targetCount, settings, method: kioskMethod, spare: kioskSpare, override: kioskCountOverride, enabled, available: avail, current: prev?.assignedKiosks ?? [] });
    });
    return { plan: result.plan, assigned: result.assigned, targetCount };
  }

  const ref = id ? db.doc(`activities/${id}`) : db.collection("activities").doc();
  const changed =
    prev && prev.status !== "draft" ? await syncActivityRecords(ref.id, prev, { name, semesterId, hours, points }, settings, t.id) : { hours: 0, points: 0 };
  // คงปิด/ยกเลิกไว้ตามเดิม ไม่ต้องจอง iPad ใหม่
  const booking = !ended || reopening;
  const out = await db.runTransaction(async (tx) => {
    // อ่านซ้ำใน transaction กันสองคนเปิดระบบจากคำขอเดียวกัน หรือครูแก้คำขอพอดี
    const asked = requestId ? readRequest(await tx.get(requestRef(requestId))) : null;
    const avail = booking ? await availableKiosks(tx, windowStart, windowEnd, ref.id) : [];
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
      kioskCountOverride,
      ...(booking ? { kioskCountAuto: plan.total, assignedKiosks: assigned, kioskPlan: plan } : {}),
      isRemedial,
      countsHours,
      remedialFor,
      ...(reopen ? reopenFields(reopen, t.id) : rescheduled && prev?.reopenUntil ? { reopenUntil: null } : {}),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: t.id,
    };
    if (!prev) {
      if (copiedFrom) doc.copiedFrom = copiedFrom;
      if (asked) {
        doc.requestId = requestId;
        approveInTx(tx, requestId, asked, t, ref.id, semesterId);
        for (const o of newOwners) tx.update(db.doc(`teachers/${o.id}`), { roles: FieldValue.arrayUnion("activity_owner"), updatedAt: FieldValue.serverTimestamp() });
      }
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
  for (const o of newOwners) {
    await syncTeacherClaims(o.id, o.data);
    await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "grant_activity_owner", target: `teachers/${o.id}`, reason: `เปิดระบบตามคำขอ: ${name}`, after: { name: o.data.name, roles: o.data.roles } });
  }

  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: prev ? "update_activity" : "create_activity",
    target: `activities/${ref.id}`,
    reason,
    before: prev ? { name: prev.name, start: prev.start?.toMillis(), end: prev.end?.toMillis(), status: prev.status, semesterId: prev.semesterId, hours: prev.hours, points: prev.points, countsHours: prev.countsHours !== false, targets: prev.targets, owners: prevOwners } : undefined,
    after: { name, start, end, status, semesterId, hours, points, countsHours, ...(remedialFor ? { remedialFor } : {}), targets, targetLabel: expanded.targetLabel, owners, kioskCount: booking ? out.assigned.length : (prev?.assignedKiosks ?? []).length, ...(copiedFrom && !prev ? { copiedFrom } : {}), ...(request ? { requestId, requestedBy: request.teacherName, directorApproved: true } : {}), ...(changed.hours || changed.points ? { recordsUpdated: changed } : {}) },
  });
  if (reopen && prev) {
    await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "activity_reopen", target: `activities/${ref.id}`, reason, before: { status: prev.status }, after: { until: reopen.until } });
    await clearNoCheckout(ref.id);
  }
  const recount = !!prev && prev.status === "published" && ((prev.countsHours !== false) !== countsHours || (prev.remedialFor ?? null) !== remedialFor || !!prev.isRemedial !== isRemedial);
  if (prev && (reopening || prev.status === "closed" || changed.hours || changed.points || recount)) await refreshAfterEdit(ref.id, prev);
  if (status === "published" && prev?.status !== "published" && (!reopen || reopen.live)) {
    await notifyTargets(targets, {
      title: `${reopen ? "เปิดกิจกรรมอีกครั้ง" : "กิจกรรมใหม่"}: ${name}`,
      body: `${thaiDateShort(start)} เวลา ${thaiTime(start)} ณ ${locationName || "จุดกิจกรรม"}`,
      link: "/s",
    });
  }
  if (request) {
    await sendToTeachers(requesters, {
      title: status === "published" ? `เปิดระบบให้แล้ว: ${name}` : `อนุมัติแล้ว: ${name}`,
      body: status === "published" ? `${thaiDateShort(start)} เวลา ${thaiTime(start)} ณ ${locationName || "จุดกิจกรรม"}` : "ฝ่ายกิจการนักเรียนกำลังเตรียมกิจกรรมในระบบ",
      link: "/t/requests",
    });
  }
  if (status === "published") {
    // ผู้รับผิดชอบที่ยังไม่รู้: ทุกคนเมื่อเพิ่งเผยแพร่ หรือเฉพาะคนที่เพิ่มเข้ามาทีหลัง
    const told = [t.id, ...requesters, ...(prev?.status === "published" ? prevOwners : [])];
    await notifyOwners(ref.id, { name, start }, owners.filter((o) => !told.includes(o)));
  }
  return { id: ref.id, plan: booking ? out.plan : (prev?.kioskPlan ?? null), assigned: booking ? out.assigned : (prev?.assignedKiosks ?? []), targetCount, recordsUpdated: changed, ...(reopen ? { reopenUntil: reopen.until } : {}) };
});

/** กิจกรรมซ่อมต้องซ่อมให้กิจกรรมปกติของภาคเรียนเดียวกัน */
function checkOriginal(o: ActivityDoc | undefined, isSelf: boolean, semesterId: string): void {
  if (!o || isSelf) fail("invalid-argument", "ไม่พบกิจกรรมที่เลือกซ่อม (อาจถูกลบไปแล้ว) กรุณาเลือกใหม่");
  if (o.isRemedial) fail("invalid-argument", `“${o.name}” เป็นกิจกรรมซ่อมอยู่แล้ว กรุณาเลือกกิจกรรมเดิมที่นักเรียนไม่ผ่าน`);
  if (o.semesterId !== semesterId) fail("invalid-argument", `“${o.name}” อยู่คนละภาคเรียนกับกิจกรรมซ่อมนี้`);
}

/** เปิดกิจกรรมอีกครั้งได้ไหม: เลยเวลาแล้วต้องบอกว่าจะเปิดไว้ให้ครูบันทึกแทนกี่วัน ไม่เช่นนั้นระบบจะปิดซ้ำเอง */
function requireReopenPlan(windowEnd: number, keepOpenDays: unknown): ReopenPlan {
  const days = num(keepOpenDays, "จำนวนวันที่เปิดไว้", { optional: true, min: 0, max: MAX_KEEP_OPEN_DAYS, int: true });
  const plan = planReopen(windowEnd, Date.now(), Number.isNaN(days) ? null : days);
  if (!plan) {
    fail(
      "failed-precondition",
      `เลยเวลาเช็กเอาต์ของกิจกรรมนี้แล้ว (${thaiDateShort(windowEnd)} ${thaiTime(windowEnd)}) กรุณาเปลี่ยนวันเวลา หรือเลือกเปิดไว้ให้ครูบันทึกแทน`,
    );
  }
  return plan;
}

const reopenFields = (p: ReopenPlan, by: string) => ({
  reopenedAt: FieldValue.serverTimestamp(),
  reopenedBy: by,
  reopenUntil: p.until === null ? null : Timestamp.fromMillis(p.until),
  closedAt: FieldValue.delete(),
  closedBy: FieldValue.delete(),
  cancelledAt: FieldValue.delete(),
  cancelReason: FieldValue.delete(),
});

/** จัดเครื่อง iPad ให้กิจกรรมที่มีอยู่แล้ว (ปรับจำนวนเครื่อง / เปิดอีกครั้ง) */
async function kioskFields(tx: Transaction, id: string, a: ActivityDoc, pctx: PlanContext, settings: AppSettings, override: number | null) {
  const r = assignKiosks({
    ctx: pctx,
    targetCount: a.targetCount,
    settings,
    method: a.kioskMethod,
    spare: a.kioskSpare,
    override,
    enabled: a.modes.includes("D") && isOn(settings, "kiosk"),
    available: await availableKiosks(tx, a.windowStart.toMillis(), a.windowEnd.toMillis(), id),
    current: a.assignedKiosks ?? [],
  });
  return { ...r, fields: { kioskCountOverride: override, kioskCountAuto: r.plan.total, assignedKiosks: r.assigned, kioskPlan: r.plan } };
}

const notifyOwners = (id: string, a: { name: string; start: number }, owners: string[]) =>
  sendToTeachers(owners, { title: `คุณรับผิดชอบกิจกรรม: ${a.name}`, body: `${thaiDateShort(a.start)} เวลา ${thaiTime(a.start)}`, link: `/t/activities/${id}` });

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
  let reopenUntil: number | null | undefined;
  if ((action === "publish" || action === "reopen") && (a.targets ?? []).length && (await frozenYear(a.semesterId)) !== null) fail("failed-precondition", PAST_YEAR);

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
    await notifyOwners(id, { name: a.name, start: a.start.toMillis() }, (a.owners ?? [a.owner]).filter((o) => o !== t.id));
  } else if (action === "close") {
    if (a.status !== "published") fail("failed-precondition", "ปิดได้เฉพาะกิจกรรมที่เผยแพร่อยู่");
    await ref.update({ status: "closed", closedAt: FieldValue.serverTimestamp(), closedBy: t.id, reopenUntil: null });
    await finalizeActivity(id, "close");
  } else if (action === "cancel") {
    if (!isAffairs) fail("permission-denied", "เฉพาะฝ่ายกิจการนักเรียนเท่านั้น");
    if (a.status !== "draft" && a.status !== "published") fail("failed-precondition", "ยกเลิกได้เฉพาะกิจกรรมที่ยังไม่ปิด");
    if (!reason) fail("invalid-argument", "กรุณาระบุเหตุผลการยกเลิก");
    await ref.update({ status: "cancelled", assignedKiosks: [], cancelledAt: FieldValue.serverTimestamp(), cancelReason: reason, reopenUntil: null });
    // ฉบับร่างนักเรียนยังไม่เคยเห็น ไม่ต้องแจ้ง
    if (a.status === "published") await notifyTargets(a.targets, { title: `ยกเลิกกิจกรรม: ${a.name}`, body: reason, link: "/s" });
    await sendToTeachers((a.owners ?? [a.owner]).filter((o) => o !== t.id), { title: `ยกเลิกกิจกรรม: ${a.name}`, body: reason, link: `/t/activities/${id}` });
  } else {
    if (!isAffairs) fail("permission-denied", "เฉพาะฝ่ายกิจการนักเรียนเท่านั้น");
    if (a.status !== "closed" && a.status !== "cancelled") fail("failed-precondition", "เปิดใหม่ได้เฉพาะกิจกรรมที่ปิดหรือยกเลิกแล้ว");
    if (!reason) fail("invalid-argument", "กรุณาระบุเหตุผลการเปิดกิจกรรมใหม่");
    if (!(a.targets ?? []).length && !(a.targetStudents ?? []).length) fail("failed-precondition", "กิจกรรมนี้ยังไม่มีนักเรียนกลุ่มเป้าหมาย กรุณาแก้ไขกลุ่มเป้าหมายก่อนเปิดอีกครั้ง");
    const plan = requireReopenPlan(a.windowEnd.toMillis(), d.keepOpenDays);
    const settings = await getSettings();
    const pctx = await planContext(a, settings);
    await db.runTransaction(async (tx) => {
      const k = await kioskFields(tx, id, a, pctx, settings, a.kioskCountOverride ?? null);
      tx.update(ref, { status: "published", ...reopenFields(plan, t.id), ...k.fields, updatedAt: FieldValue.serverTimestamp(), updatedBy: t.id });
    });
    reopenUntil = plan.until;
    await clearNoCheckout(id);
    await refreshAfterEdit(id, a);
    if (plan.live) {
      await notifyTargets(a.targets, {
        title: `เปิดกิจกรรมอีกครั้ง: ${a.name}`,
        body: `${thaiDateShort(a.start.toMillis())} เวลา ${thaiTime(a.start.toMillis())}`,
        link: "/s",
      });
    }
  }
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: `activity_${action}`,
    target: `activities/${id}`,
    reason,
    before: { status: a.status },
    ...(reopenUntil === undefined ? {} : { after: { until: reopenUntil } }),
  });
  return { ok: true, ...(reopenUntil === undefined ? {} : { reopenUntil }) };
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
  await requireModule("kiosk");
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
    const r = await kioskFields(tx, id, a, pctx, settings, override);
    tx.update(db.doc(`activities/${id}`), { ...r.fields, updatedAt: FieldValue.serverTimestamp() });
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
  if (!usableModes(a.modes, settings).includes("A")) fail("failed-precondition", "โรงเรียนปิดการเช็กอินด้วยใบหน้าอยู่ ให้ใช้ปุ่ม “สแกนบัตรนักเรียน” แทน");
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

