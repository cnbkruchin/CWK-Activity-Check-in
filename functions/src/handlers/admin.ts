import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { auth, db, FieldValue, rtdb } from "../lib/firebase";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher, type StudentDoc, type TeacherDoc } from "../lib/ctx";
import { clearSettingsCache, DEFAULT_SETTINGS, getSettings, mergeDeep, publicSettings, TEACHER_ROLES, type AppSettings, type Role } from "../lib/settings";
import { bool, classIdOf, classLabel, num, obj, oneOf, RE, str, strArr } from "../lib/validate";
import { hashBirthDate, normalizeBirthDate } from "../lib/birthdate";
import { writeAudit } from "../lib/audit";
import { studentUid, syncStudentClaims, syncTeacherClaims } from "../lib/claims";
import { deleteFaceData } from "./face";

/** นับจำนวนนักเรียนต่อห้องใหม่ และสร้างเอกสารห้องถ้ายังไม่มี */
export async function recountClasses(classIds: string[]): Promise<void> {
  for (const cid of [...new Set(classIds)]) {
    const m = cid.match(/^m([1-6])-(\d{1,2})$/);
    if (!m) continue;
    const count = (await db.collection("students").where("classId", "==", cid).where("status", "==", "active").count().get()).data().count;
    await db.doc(`classes/${cid}`).set(
      { classId: cid, gradeLevel: Number(m[1]), room: Number(m[2]), label: classLabel(cid), studentCount: count, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }
}

interface ImportRow {
  row: number;
  studentId: string;
  prefix: string;
  firstName: string;
  lastName: string;
  gradeLevel: number;
  room: number;
  number: number;
  birthDate: string;
  schoolEmail: string;
}

/** นำเข้านักเรียนจาก Excel (ฝั่ง client อ่านไฟล์แล้วส่งเป็นชุด ชุดละไม่เกิน 300 แถว) */
export const importStudents = onCall(callOpts({ timeoutSeconds: 540, memory: "1GiB" }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  if (!Array.isArray(d.rows) || d.rows.length === 0) fail("invalid-argument", "ไม่พบข้อมูลนักเรียนในไฟล์");
  if (d.rows.length > 300) fail("invalid-argument", "ส่งได้ครั้งละไม่เกิน 300 แถว");
  const errors: { row: number; message: string }[] = [];
  const rows: ImportRow[] = [];
  const seen = new Set<string>();
  (d.rows as Record<string, unknown>[]).forEach((r, i) => {
    const rowNo = typeof r.row === "number" ? r.row : i + 2;
    try {
      const studentId = String(r.studentId ?? "").trim();
      if (!RE.studentId.test(studentId)) throw new Error("รหัสนักเรียนไม่ถูกต้อง");
      if (seen.has(studentId)) throw new Error("รหัสนักเรียนซ้ำในไฟล์");
      seen.add(studentId);
      const gradeLevel = Number(String(r.gradeLevel ?? "").replace(/[^\d]/g, ""));
      const room = Number(r.room);
      const number = Number(r.number);
      if (!(gradeLevel >= 1 && gradeLevel <= 6)) throw new Error("ระดับชั้นต้องเป็น 1–6");
      if (!(Number.isInteger(room) && room >= 1 && room <= 20)) throw new Error("ห้องไม่ถูกต้อง");
      if (!(Number.isInteger(number) && number >= 1 && number <= 80)) throw new Error("เลขที่ไม่ถูกต้อง");
      const firstName = String(r.firstName ?? "").trim();
      const lastName = String(r.lastName ?? "").trim();
      if (!firstName || !lastName || firstName.length > 60 || lastName.length > 60) throw new Error("ชื่อหรือนามสกุลไม่ถูกต้อง");
      const birthDate = normalizeBirthDate(r.birthDate);
      if (!birthDate) throw new Error("วันเกิดไม่ถูกต้อง (ใช้รูปแบบ วว/ดด/ปปปป พ.ศ.)");
      const schoolEmail = String(r.schoolEmail ?? "").trim().toLowerCase();
      if (schoolEmail && !RE.email.test(schoolEmail)) throw new Error("อีเมลโรงเรียนไม่ถูกต้อง");
      rows.push({ row: rowNo, studentId, prefix: String(r.prefix ?? "").trim().slice(0, 20), firstName, lastName, gradeLevel, room, number, birthDate, schoolEmail });
    } catch (e) {
      errors.push({ row: rowNo, message: (e as Error).message });
    }
  });

  let created = 0;
  let updated = 0;
  const classes = new Set<string>();
  for (const r of rows) {
    try {
      const ref = db.doc(`students/${r.studentId}`);
      const snap = await ref.get();
      const prev = snap.exists ? (snap.data() as StudentDoc) : null;
      if (r.schoolEmail) {
        const idx = await db.doc(`emailIndex/${r.schoolEmail}`).get();
        if (idx.exists && !(idx.get("type") === "student" && idx.get("studentId") === r.studentId)) {
          throw new Error("อีเมลโรงเรียนนี้ถูกใช้กับบัญชีอื่นแล้ว");
        }
      }
      const classId = classIdOf(r.gradeLevel, r.room);
      const fullName = `${r.prefix}${r.firstName} ${r.lastName}`.trim();
      const doc: Partial<StudentDoc> & Record<string, unknown> = {
        studentId: r.studentId,
        prefix: r.prefix,
        firstName: r.firstName,
        lastName: r.lastName,
        fullName,
        gradeLevel: r.gradeLevel,
        room: r.room,
        classId,
        number: r.number,
        schoolEmail: r.schoolEmail || null,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (!prev) {
        Object.assign(doc, { personalEmail: null, boundDeviceId: null, faceStatus: "none", consent: null, status: "active", onTimeStreak: 0, createdAt: FieldValue.serverTimestamp() });
      }
      await db.runTransaction(async (tx) => {
        tx.set(ref, doc, { merge: true });
        tx.set(db.doc(`studentSecrets/${r.studentId}`), { birthDateHash: hashBirthDate(r.birthDate), updatedAt: FieldValue.serverTimestamp() });
        if (prev?.schoolEmail && prev.schoolEmail !== r.schoolEmail) tx.delete(db.doc(`emailIndex/${prev.schoolEmail}`));
        if (r.schoolEmail) tx.set(db.doc(`emailIndex/${r.schoolEmail}`), { type: "student", studentId: r.studentId });
      });
      if (prev && prev.classId !== classId) {
        classes.add(prev.classId);
        await syncStudentClaims(r.studentId, { ...prev, classId, gradeLevel: r.gradeLevel });
      }
      classes.add(classId);
      if (prev) updated++;
      else created++;
    } catch (e) {
      errors.push({ row: r.row, message: (e as Error).message });
    }
  }
  await recountClasses([...classes]);
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "import_students", target: "students", after: { created, updated, errors: errors.length } });
  return { created, updated, errors };
});

/** เพิ่ม/แก้ไขบัญชีครูและบทบาท (ผู้ดูแลระบบ) */
export const upsertTeacher = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const admin = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  const id = str(d.id, "รหัสครู", { optional: true, pattern: RE.docId });
  const name = str(d.name, "ชื่อ-สกุล", { max: 120 });
  const email = str(d.email, "อีเมล", { pattern: RE.email, max: 200 }).toLowerCase();
  const roles = strArr(d.roles, "บทบาท", { min: 1, max: 6 }) as Role[];
  if (roles.some((r) => !TEACHER_ROLES.includes(r))) fail("invalid-argument", "บทบาทไม่ถูกต้อง");
  const homeroomClasses = strArr(d.homeroomClasses, "ห้องที่ปรึกษา", { pattern: RE.classId, max: 6 });
  if (homeroomClasses.length > 0 && !roles.includes("homeroom")) fail("invalid-argument", "ต้องมีบทบาทครูประจำชั้นจึงกำหนดห้องที่ปรึกษาได้");
  const maxRaw = num(d.maxDevices, "จำนวนเครื่องสูงสุด", { optional: true, min: 1, max: 10, int: true });
  const maxDevices = Number.isNaN(maxRaw) ? null : maxRaw;
  const active = bool(d.active, true);
  const password = str(d.password, "รหัสผ่านเริ่มต้น", { optional: true, min: 8, max: 64 });
  if (id === admin.id && (!active || !roles.includes("admin"))) fail("failed-precondition", "ไม่สามารถถอดสิทธิ์ผู้ดูแลระบบหรือปิดบัญชีของตนเองได้");

  const ref = id ? db.doc(`teachers/${id}`) : db.collection("teachers").doc();
  const prevSnap = await ref.get();
  if (id && !prevSnap.exists) fail("not-found", "ไม่พบครู");
  const prev = prevSnap.exists ? (prevSnap.data() as TeacherDoc) : null;
  const idx = await db.doc(`emailIndex/${email}`).get();
  if (idx.exists && !(idx.get("type") === "teacher" && idx.get("teacherId") === ref.id)) {
    fail("already-exists", "อีเมลนี้ถูกใช้กับบัญชีอื่นในระบบแล้ว");
  }

  const authUids = new Set(prev?.authUids ?? []);
  try {
    const u = await auth.getUserByEmail(email);
    authUids.add(u.uid);
    if (password && !u.providerData.some((p) => p.providerId === "password")) {
      await auth.updateUser(u.uid, { password });
    }
  } catch (e) {
    if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
    if (password) {
      const u = await auth.createUser({ email, password, displayName: name, emailVerified: false });
      authUids.add(u.uid);
    }
  }

  const doc: TeacherDoc & Record<string, unknown> = {
    name,
    email,
    roles,
    homeroomClasses,
    maxDevices,
    active,
    authUids: [...authUids],
    updatedAt: FieldValue.serverTimestamp(),
  };
  await db.runTransaction(async (tx) => {
    tx.set(ref, prev ? doc : { ...doc, createdAt: FieldValue.serverTimestamp() }, { merge: true });
    if (prev && prev.email !== email) tx.delete(db.doc(`emailIndex/${prev.email}`));
    tx.set(db.doc(`emailIndex/${email}`), { type: "teacher", teacherId: ref.id });
  });
  const removed = (prev?.homeroomClasses ?? []).filter((c) => !homeroomClasses.includes(c));
  for (const c of removed) await db.doc(`classes/${c}`).set({ homeroomTeachers: FieldValue.arrayRemove(ref.id) }, { merge: true });
  for (const c of homeroomClasses) await db.doc(`classes/${c}`).set({ homeroomTeachers: FieldValue.arrayUnion(ref.id) }, { merge: true });

  await syncTeacherClaims(ref.id, doc);
  if (!active) {
    for (const uid of authUids) {
      await rtdb.ref(`presence/${uid}`).remove();
      await auth.revokeRefreshTokens(uid).catch(() => undefined);
    }
  }
  await writeAudit({
    actorUid: ctx.uid,
    actorName: admin.data.name,
    action: prev ? "update_teacher" : "create_teacher",
    target: `teachers/${ref.id}`,
    before: prev ? { roles: prev.roles, homeroomClasses: prev.homeroomClasses, active: prev.active, maxDevices: prev.maxDevices } : undefined,
    after: { roles, homeroomClasses, active, maxDevices },
  });
  return { id: ref.id };
});

/** เปลี่ยนสถานะนักเรียน (จบการศึกษา/ย้ายออก → ลบข้อมูลใบหน้าทันที) */
export const setStudentStatus = onCall(callOpts({ timeoutSeconds: 300 }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  const studentIds = strArr(d.studentIds, "นักเรียน", { min: 1, max: 1500, pattern: RE.studentId });
  const status = oneOf(d.status, ["active", "graduated", "transferred", "suspended"] as const, "สถานะ");
  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  const classes = new Set<string>();
  let changed = 0;
  for (const sid of studentIds) {
    const ref = db.doc(`students/${sid}`);
    const snap = await ref.get();
    if (!snap.exists) continue;
    const s = snap.data() as StudentDoc;
    classes.add(s.classId);
    const patch: Record<string, unknown> = { status, statusReason: reason, statusAt: FieldValue.serverTimestamp() };
    if (status === "graduated" || status === "transferred") {
      await deleteFaceData(sid);
      Object.assign(patch, { faceStatus: "none", boundDeviceId: null, "consent.withdrawnAt": FieldValue.serverTimestamp() });
    }
    if (status !== "active") {
      await rtdb.ref(`presence/${studentUid(sid)}`).remove();
      await auth.revokeRefreshTokens(studentUid(sid)).catch(() => undefined);
    }
    await ref.update(patch);
    changed++;
  }
  await recountClasses([...classes]);
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "set_student_status", target: "students", reason, after: { status, studentIds } });
  return { ok: true, changed };
});

function validateSettings(input: Record<string, unknown>, cur: AppSettings): AppSettings {
  const s = mergeDeep(cur, input);
  const n = (v: unknown, label: string, min: number, max: number, int = false) => num(v, label, { min, max, int });
  const out: AppSettings = {
    schoolName: str(s.schoolName, "ชื่อโรงเรียน", { max: 120 }),
    schoolShortName: str(s.schoolShortName, "ชื่อย่อโรงเรียน", { optional: true, max: 30 }),
    schoolAddress: str(s.schoolAddress, "ที่อยู่โรงเรียน", { optional: true, max: 200 }),
    logoUrl: str(s.logoUrl, "โลโก้", { optional: true, max: 400_000, pattern: /^(https:\/\/\S+|data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+)$/ }),
    logoPath: str(s.logoPath, "ตำแหน่งไฟล์โลโก้", { optional: true, max: 200, pattern: /^branding\/[A-Za-z0-9._-]+$/ }),
    themeColor: str(s.themeColor, "สีธีม", { pattern: /^#[0-9a-fA-F]{6}$/ }),
    qr: { rotationSec: n(s.qr.rotationSec, "รอบหมุน QR (วินาที)", 10, 120, true), graceSec: n(s.qr.graceSec, "เวลาผ่อนผัน QR (วินาที)", 0, 120, true) },
    face: { threshold: n(s.face.threshold, "เกณฑ์ใบหน้า", 0.3, 0.7), kioskThreshold: n(s.face.kioskThreshold, "เกณฑ์ใบหน้า iPad (1:N)", 0.3, 0.7) },
    gps: { maxAccuracyM: n(s.gps.maxAccuracyM, "ความแม่นยำ GPS สูงสุด", 5, 100, true), defaultRadiusM: n(s.gps.defaultRadiusM, "รัศมีเริ่มต้น", 20, 50, true) },
    windows: {
      openBeforeMin: n(s.windows.openBeforeMin, "เปิดเช็กอินก่อนเริ่ม", 0, 240, true),
      onTimeMin: n(s.windows.onTimeMin, "ช่วงตรงเวลา", 0, 120, true),
      lateUntilMin: n(s.windows.lateUntilMin, "ช่วงสาย", 0, 240, true),
      checkoutBeforeEndMin: n(s.windows.checkoutBeforeEndMin, "เปิดเช็กเอาต์ก่อนจบ", 0, 240, true),
      checkoutAfterEndMin: n(s.windows.checkoutAfterEndMin, "ปิดเช็กเอาต์หลังจบ", 0, 240, true),
    },
    presence: { minPercent: n(s.presence.minPercent, "ร้อยละเวลาที่ต้องอยู่", 1, 100), checkoutWindowCountsAsEnd: bool(s.presence.checkoutWindowCountsAsEnd, true) },
    hoursByGrade: Object.fromEntries([1, 2, 3, 4, 5, 6].map((g) => [String(g), n(s.hoursByGrade[String(g)], `ชั่วโมง ม.${g}`, 0, 200)])),
    passPercent: n(s.passPercent, "เกณฑ์ผ่าน (%)", 1, 100),
    riskMarginHours: n(s.riskMarginHours, "ช่วงเสี่ยง (ชม.)", 0, 50),
    points: {
      perActivity: n(s.points.perActivity, "คะแนนต่อกิจกรรม", 0, 100, true),
      onTimeBonus: { enabled: bool(s.points.onTimeBonus.enabled), points: n(s.points.onTimeBonus.points, "โบนัสตรงเวลา", 0, 50, true) },
      streakBonus: {
        enabled: bool(s.points.streakBonus.enabled),
        streak: n(s.points.streakBonus.streak, "จำนวนครั้งต่อเนื่อง", 2, 50, true),
        points: n(s.points.streakBonus.points, "โบนัสต่อเนื่อง", 0, 50, true),
      },
    },
    maxDevicesByRole: Object.fromEntries(
      ["student", ...TEACHER_ROLES].map((r) => [r, n(s.maxDevicesByRole[r], `จำนวนเครื่อง (${r})`, 1, 10, true)]),
    ),
    sessionTtlDays: n(s.sessionTtlDays, "อายุ session (วัน)", 1, 90, true),
    maxKiosks: n(s.maxKiosks, "จำนวน iPad สูงสุด", 0, 100, true),
    kiosk: {
      rateFacePerMin: n(s.kiosk.rateFacePerMin, "ความเร็วใบหน้า (คน/นาที)", 1, 60),
      rateQrPerMin: n(s.kiosk.rateQrPerMin, "ความเร็ว QR (คน/นาที)", 1, 60),
      defaultSharePercent: n(s.kiosk.defaultSharePercent, "สัดส่วนผู้ใช้ iPad เริ่มต้น", 1, 100),
      spare: n(s.kiosk.spare, "เครื่องสำรอง", 0, 5, true),
      historyMinActivities: n(s.kiosk.historyMinActivities, "จำนวนกิจกรรมที่ใช้คิดค่าเฉลี่ย", 1, 50, true),
      utilization: n(s.kiosk.utilization, "อัตราการใช้งานเครื่อง", 0.1, 1),
    },
    behaviorExport: {
      columns: Object.fromEntries(
        Object.keys(DEFAULT_SETTINGS.behaviorExport.columns).map((k) => [
          k,
          str((s.behaviorExport.columns as Record<string, unknown>)[k], `ชื่อคอลัมน์ ${k}`, { max: 60 }),
        ]),
      ) as AppSettings["behaviorExport"]["columns"],
      sheetName: str(s.behaviorExport.sheetName, "ชื่อชีต", { max: 31 }),
    },
    consent: {
      version: str(s.consent.version, "เวอร์ชันข้อความยินยอม", { max: 20 }),
      title: str(s.consent.title, "หัวข้อความยินยอม", { max: 200 }),
      text: str(s.consent.text, "ข้อความยินยอม", { max: 10000 }),
    },
  };
  if (out.windows.onTimeMin > out.windows.lateUntilMin) fail("invalid-argument", "ช่วงตรงเวลาต้องไม่เกินช่วงสาย");
  return out;
}

/** บันทึกหน้าตั้งค่า (ทุกค่าแก้ได้โดยไม่ต้องแก้โค้ด) */
export const saveSettings = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  const cur = await getSettings(true);
  const next = validateSettings(obj(d.settings), cur);
  const consentChanged = next.consent.version !== cur.consent.version;
  await db.doc("settings/app").set(next);
  await db.doc("settings/public").set({ ...publicSettings(next), updatedAt: FieldValue.serverTimestamp() });
  clearSettingsCache();
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "save_settings", target: "settings/app", before: cur, after: next });
  return { ok: true, consentChanged };
});
