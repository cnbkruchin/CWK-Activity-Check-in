import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { auth, db, FieldValue, rtdb, Timestamp } from "../lib/firebase";
import { fail } from "../lib/errors";
import { ALUMNI_DAYS, ctxOf, requireTeacher, type StudentDoc, type TeacherDoc } from "../lib/ctx";
import { clearSettingsCache, DEFAULT_SETTINGS, getSettings, mergeDeep, publicSettings, TEACHER_ROLES, type AppSettings, type Role } from "../lib/settings";
import { bool, classIdOf, classLabel, num, obj, oneOf, RE, str, strArr } from "../lib/validate";
import { hashBirthDate, hashSecret } from "../lib/birthdate";
import { pool } from "../lib/pool";
import { readDocs } from "../lib/read";
import { parseStudentRows } from "../lib/studentImport";
import { writeAudit } from "../lib/audit";
import { studentUid, syncStudentClaims, syncTeacherClaims } from "../lib/claims";
import { loginUserByEmail } from "../lib/mailUser";
import { deleteFaceData } from "./face";
import { currentYear } from "../lib/results";
import { resyncActivityTargets } from "../lib/targets";
import { MAX_ADVISORS_PER_CLASS, MAX_HOMEROOM_CLASSES, mergeTeacherRow, normalizePhone, parseTeacherRow } from "../lib/teacherImport";

/**
 * ห้องว่างจริง: ไม่มีนักเรียน (ทุกสถานะ) ไม่มีครูที่ปรึกษา และไม่มีผลการประเมินย้อนหลัง
 * เช่น ห้องที่เกิดจากพิมพ์ห้องผิด (ม.1/13 แทน ม.1/3) แล้วนำเข้าไฟล์ที่แก้แล้ว
 */
async function isEmptyClass(cid: string): Promise<boolean> {
  const [stu, adv, res] = await Promise.all([
    db.collection("students").where("classId", "==", cid).limit(1).get(),
    db.collection("teachers").where("homeroomClasses", "array-contains", cid).where("active", "==", true).limit(1).get(),
    db.collection("results").where("classId", "==", cid).limit(1).get(),
  ]);
  return stu.empty && adv.empty && res.empty;
}

/** นับจำนวนนักเรียนต่อห้องใหม่ สร้างเอกสารห้องถ้ายังไม่มี และลบห้องที่ว่างจริงออกจากรายการ */
export async function recountClasses(classIds: string[]): Promise<void> {
  await pool([...new Set(classIds)], 8, async (cid) => {
    const m = cid.match(/^m([1-6])-(\d{1,2})$/);
    if (!m) return;
    const count = (await db.collection("students").where("classId", "==", cid).where("status", "==", "active").count().get()).data().count;
    if (count === 0 && (await isEmptyClass(cid))) {
      await db.doc(`classes/${cid}`).delete();
      return;
    }
    await db.doc(`classes/${cid}`).set(
      { classId: cid, gradeLevel: Number(m[1]), room: Number(m[2]), label: classLabel(cid), studentCount: count, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  });
}

/** กลับเข้าเรียน: ข้อมูลใบหน้าถูกลบไปแล้วตอนออก จึงถามความยินยอมใหม่ (ไม่นับว่านักเรียนเป็นผู้ถอนความยินยอม) */
export const RETURNED = { status: "active", consent: null, statusReason: "กลับเข้าเรียน", leftYear: FieldValue.delete(), accessUntil: FieldValue.delete() } as const;

/** นำเข้านักเรียนจาก Excel (ฝั่ง client อ่านไฟล์แล้วส่งเป็นชุด ชุดละไม่เกิน 300 แถว) */
export const importStudents = onCall(callOpts({ timeoutSeconds: 540, memory: "1GiB", cpu: 2 }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  if (!Array.isArray(d.rows) || d.rows.length === 0) fail("invalid-argument", "ไม่พบข้อมูลนักเรียนในไฟล์");
  if (d.rows.length > 300) fail("invalid-argument", "ส่งได้ครั้งละไม่เกิน 300 แถว");
  const reactivate = bool(d.reactivate); // ผู้ใช้ยืนยันแล้วว่าให้คนที่จบหรือย้ายออกกลับเข้าเรียน
  const { rows, errors } = parseStudentRows(d.rows as Record<string, unknown>[], { full: true });

  let created = 0;
  let updated = 0;
  let moved = 0;
  let returned = 0;
  let nationalIds = 0;
  const classes = new Set<string>();
  // อ่านข้อมูลเดิมของทุกแถวพร้อมกัน แล้วบันทึกครั้งละหลายคน
  const emails = [...new Set(rows.flatMap((r) => (r.schoolEmail ? [r.schoolEmail] : [])))];
  const [before, emailDocs] = await Promise.all([readDocs(rows.map((r) => `students/${r.studentId}`)), readDocs(emails.map((e) => `emailIndex/${e}`))]);
  const prevOf = new Map(before.filter((x) => x.exists).map((x) => [x.id, x.data() as StudentDoc]));
  /** เจ้าของอีเมลแต่ละรายการ ปรับตามแถวที่บันทึกไปแล้ว ("" = บัญชีครู) */
  const emailOwner = new Map(emailDocs.filter((x) => x.exists).map((x) => [x.id, x.get("type") === "student" ? (x.get("studentId") as string) : ""]));
  // ไฟล์ที่ย้ายอีเมลจากคนหนึ่งไปให้อีกคน ต้องบันทึกทีละแถวตามลำดับ ไม่ให้การลบกับการตั้งใหม่สลับกัน
  const freed = new Set(rows.map((r) => ({ old: prevOf.get(r.studentId)?.schoolEmail, now: r.schoolEmail })).filter((x) => x.old && x.old !== x.now).map((x) => x.old));
  await pool(rows, emails.some((e) => freed.has(e)) ? 1 : 8, async (r) => {
    try {
      const ref = db.doc(`students/${r.studentId}`);
      const prev = prevOf.get(r.studentId) ?? null;
      const back = prev?.status === "graduated" || prev?.status === "transferred";
      if (back && !reactivate) throw new Error(`${prev.fullName} ${prev.status === "graduated" ? "จบการศึกษา" : "ย้ายออก"}ไปแล้ว ถ้ากลับเข้าเรียนให้ยืนยันก่อนนำเข้า`);
      const dropped = prev?.schoolEmail && prev.schoolEmail !== r.schoolEmail && prev.schoolEmail !== prev.personalEmail ? prev.schoolEmail : null;
      if (r.schoolEmail) {
        const owner = emailOwner.get(r.schoolEmail);
        if (owner !== undefined && owner !== r.studentId) throw new Error("อีเมลโรงเรียนนี้ถูกใช้กับบัญชีอื่นแล้ว");
        emailOwner.set(r.schoolEmail, r.studentId);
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
      // เก็บเพียงสถานะว่ามีเลขบัตรแล้ว (เลขจริงไม่ถูกบันทึกที่ใด มีแต่ค่าแฮชใน studentSecrets)
      if (r.nationalId) doc.hasNationalId = true;
      if (!prev) {
        Object.assign(doc, { personalEmail: null, boundDeviceId: null, faceStatus: "none", consent: null, status: "active", onTimeStreak: 0, createdAt: FieldValue.serverTimestamp() });
      }
      if (back) Object.assign(doc, RETURNED);
      const secrets: Record<string, unknown> = { birthDateHash: await hashBirthDate(r.birthDate), updatedAt: FieldValue.serverTimestamp() };
      if (r.nationalId) secrets.nationalIdHash = await hashSecret(r.nationalId);
      const batch = db.batch();
      batch.set(ref, doc, { merge: true });
      // merge: นำเข้าซ้ำโดยไม่มีคอลัมน์เลขบัตร จะไม่ลบเลขบัตรที่เคยนำเข้าไว้
      batch.set(db.doc(`studentSecrets/${r.studentId}`), secrets, { merge: true });
      if (dropped) batch.delete(db.doc(`emailIndex/${dropped}`));
      if (r.schoolEmail) batch.set(db.doc(`emailIndex/${r.schoolEmail}`), { type: "student", studentId: r.studentId });
      await batch.commit();
      if (dropped) emailOwner.delete(dropped);
      if (prev && (back || prev.classId !== classId)) {
        classes.add(prev.classId);
        if (back) returned++;
        else moved++;
        await syncStudentClaims(r.studentId, { ...prev, status: back ? "active" : prev.status, classId, gradeLevel: r.gradeLevel });
      }
      classes.add(classId);
      if (prev) updated++;
      else created++;
      if (r.nationalId) nationalIds++;
    } catch (e) {
      errors.push({ row: r.row, message: (e as Error).message });
    }
  });
  errors.sort((a, b) => a.row - b.row);
  await recountClasses([...classes]);
  // กิจกรรมที่ยังไม่ปิดซึ่งเลือก "ทุกคน/ทั้งระดับชั้น/กลุ่ม" จะได้ห้องที่เพิ่งนำเข้าโดยอัตโนมัติ
  const activitiesSynced = await resyncActivityTargets();
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: "import_students",
    target: "students",
    after: { created, updated, moved, returned, nationalIds, errors: errors.length, activitiesSynced, classes: [...classes].sort() },
  });
  return { created, updated, moved, returned, nationalIds, errors, activitiesSynced };
});

/** ปรับรายชื่อครูที่ปรึกษาบนเอกสารห้อง (ใช้แสดงผลให้นักเรียนและหน้าภาพรวม) จากข้อมูลครูจริง */
export async function syncClassAdvisors(classIds: string[]): Promise<void> {
  await pool([...new Set(classIds)], 8, async (cid) => {
    const m = cid.match(/^m([1-6])-(\d{1,2})$/);
    if (!m) return;
    const snap = await db.collection("teachers").where("homeroomClasses", "array-contains", cid).where("active", "==", true).get();
    const advisors = snap.docs
      .filter((d) => ((d.get("roles") as Role[] | undefined) ?? []).includes("homeroom"))
      .map((d) => ({ id: d.id, name: String(d.get("name") ?? "") }))
      .sort((a, b) => a.name.localeCompare(b.name, "th"));
    // ห้องที่ไม่มีนักเรียนและไม่เหลือครูที่ปรึกษา (เช่น เพิ่มห้องผิดแล้วเอาครูออก) ไม่ต้องแสดงในรายการ
    if (!advisors.length && (await isEmptyClass(cid))) {
      await db.doc(`classes/${cid}`).delete();
      return;
    }
    await db.doc(`classes/${cid}`).set(
      {
        classId: cid,
        gradeLevel: Number(m[1]),
        room: Number(m[2]),
        label: classLabel(cid),
        homeroomTeachers: advisors.map((a) => a.id),
        advisors,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  });
}

interface SaveTeacherInput {
  ref: FirebaseFirestore.DocumentReference;
  prev: TeacherDoc | null;
  name: string;
  email: string;
  roles: Role[];
  homeroomClasses: string[];
  phone: string | null;
  department: string | null;
  position: string | null;
  maxDevices: number | null;
  active: boolean;
  password?: string;
}

/** บันทึกบัญชีครู 1 คน (ใช้ร่วมกันระหว่างฟอร์มและการนำเข้า) คืนรายการห้องที่ต้องปรับรายชื่อครูที่ปรึกษา */
async function saveTeacher(i: SaveTeacherInput): Promise<string[]> {
  const { ref, prev, email } = i;
  const idx = await db.doc(`emailIndex/${email}`).get();
  if (idx.exists && !(idx.get("type") === "teacher" && idx.get("teacherId") === ref.id)) {
    fail("already-exists", "อีเมลนี้ถูกใช้กับบัญชีอื่นในระบบแล้ว");
  }

  const authUids = new Set(prev?.authUids ?? []);
  const u = await loginUserByEmail(email);
  if (!u) {
    if (i.password) authUids.add((await auth.createUser({ email, password: i.password, displayName: i.name, emailVerified: false })).uid);
  } else if (u.emailVerified || authUids.has(u.uid)) {
    authUids.add(u.uid);
    if (i.password && !u.providerData.some((p) => p.providerId === "password")) await auth.updateUser(u.uid, { password: i.password });
  } else if (i.password) {
    // มีคนสมัครด้วยอีเมลนี้ไว้ก่อนโดยไม่ได้ยืนยันว่าเป็นเจ้าของ: เปลี่ยนรหัสผ่านและให้ออกจากระบบก่อนผูกกับครู
    await auth.updateUser(u.uid, { password: i.password });
    await auth.revokeRefreshTokens(u.uid);
    authUids.add(u.uid);
  }

  const doc: TeacherDoc & Record<string, unknown> = {
    name: i.name,
    email,
    roles: i.roles,
    homeroomClasses: i.roles.includes("homeroom") ? i.homeroomClasses : [],
    phone: i.phone,
    department: i.department,
    position: i.position,
    maxDevices: i.maxDevices,
    active: i.active,
    authUids: [...authUids],
    updatedAt: FieldValue.serverTimestamp(),
  };
  await db.runTransaction(async (tx) => {
    tx.set(ref, prev ? doc : { ...doc, createdAt: FieldValue.serverTimestamp() }, { merge: true });
    if (prev && prev.email !== email) {
      tx.delete(db.doc(`emailIndex/${prev.email}`));
      tx.update(ref, { previousEmails: [...new Set([...(prev.previousEmails ?? []), prev.email])].filter((x) => x !== email) });
    }
    tx.set(db.doc(`emailIndex/${email}`), { type: "teacher", teacherId: ref.id });
  });

  await syncTeacherClaims(ref.id, doc);
  if (!i.active) {
    for (const uid of authUids) {
      await rtdb.ref(`presence/${uid}`).remove();
      await auth.revokeRefreshTokens(uid).catch(() => undefined);
    }
  }
  return [...new Set([...(prev?.homeroomClasses ?? []), ...doc.homeroomClasses])];
}

const optText = (v: unknown, label: string, max: number): string | null => str(v, label, { optional: true, max }) || null;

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
  const homeroomClasses = strArr(d.homeroomClasses, "ห้องที่ปรึกษา", { pattern: RE.classId, max: MAX_HOMEROOM_CLASSES });
  if (homeroomClasses.length > 0 && !roles.includes("homeroom")) fail("invalid-argument", "ต้องมีบทบาทครูที่ปรึกษาจึงกำหนดห้องที่ปรึกษาได้");
  const phone = normalizePhone(d.phone);
  if (phone === null) fail("invalid-argument", "เบอร์โทรศัพท์ไม่ถูกต้อง");
  const maxRaw = num(d.maxDevices, "จำนวนเครื่องสูงสุด", { optional: true, min: 1, max: 10, int: true });
  const active = bool(d.active, true);
  const password = str(d.password, "รหัสผ่านเริ่มต้น", { optional: true, min: 8, max: 64 });
  if (id === admin.id && (!active || !roles.includes("admin"))) fail("failed-precondition", "ไม่สามารถถอดสิทธิ์ผู้ดูแลระบบหรือปิดบัญชีของตนเองได้");

  const ref = id ? db.doc(`teachers/${id}`) : db.collection("teachers").doc();
  const prevSnap = await ref.get();
  if (id && !prevSnap.exists) fail("not-found", "ไม่พบครู");
  const prev = prevSnap.exists ? (prevSnap.data() as TeacherDoc) : null;

  const classes = await saveTeacher({
    ref,
    prev,
    name,
    email,
    roles,
    homeroomClasses,
    phone: phone || null,
    department: optText(d.department, "กลุ่มสาระ/ฝ่าย", 100),
    position: optText(d.position, "ตำแหน่ง", 100),
    maxDevices: Number.isNaN(maxRaw) ? null : maxRaw,
    active,
    password: password || undefined,
  });
  await syncClassAdvisors(classes);
  await writeAudit({
    actorUid: ctx.uid,
    actorName: admin.data.name,
    action: prev ? "update_teacher" : "create_teacher",
    target: `teachers/${ref.id}`,
    before: prev ? { roles: prev.roles, homeroomClasses: prev.homeroomClasses, active: prev.active, maxDevices: prev.maxDevices } : undefined,
    after: { roles, homeroomClasses, active, maxDevices: Number.isNaN(maxRaw) ? null : maxRaw },
  });
  return { id: ref.id };
});

/** ครูที่เปลี่ยนอีเมลไปแล้ว แต่ไฟล์ Excel ยังเป็นอีเมลเดิม (ชื่อต้องตรงกัน เพราะอีเมลเดิมอาจยกให้ครูคนอื่น) */
async function formerOwner(email: string, name: string) {
  const snap = await db.collection("teachers").where("previousEmails", "array-contains", email).get();
  const norm = (s: string) => s.replace(/\s+/g, "");
  return snap.docs.find((d) => norm(d.get("name") as string) === norm(name)) ?? null;
}

/**
 * นำเข้าบัญชีครูจาก Excel (ฝั่ง client อ่านไฟล์แล้วส่งเป็นชุด ชุดละไม่เกิน 200 แถว)
 * จับคู่ครูเดิมด้วยอีเมล ช่องที่ว่างจะคงค่าเดิม ไม่เปลี่ยนสถานะเปิด/ปิดบัญชี และไม่ตั้งรหัสผ่าน
 */
export const importTeachers = onCall(callOpts({ timeoutSeconds: 300 }), async (req) => {
  const ctx = ctxOf(req);
  const admin = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  if (!Array.isArray(d.rows) || d.rows.length === 0) fail("invalid-argument", "ไม่พบข้อมูลครูในไฟล์");
  if (d.rows.length > 200) fail("invalid-argument", "ส่งได้ครั้งละไม่เกิน 200 แถว");

  const errors: { row: number; message: string }[] = [];
  const seen = new Set<string>();
  const touched = new Set<string>();
  let created = 0;
  let updated = 0;
  const failed = (row: number, e: unknown) => void errors.push({ row, message: (e as Error).message });

  // จับคู่ทุกแถวกับครูเดิมพร้อมกันก่อน แล้วจึงบันทึกครั้งละหลายคน
  const found = await pool(d.rows as Record<string, unknown>[], 8, async (r, i) => {
    const rowNo = typeof r?.row === "number" ? r.row : i + 2;
    try {
      if (!r || typeof r !== "object") throw new Error("ข้อมูลแถวไม่ถูกต้อง");
      const p = parseTeacherRow(r);
      if (seen.has(p.email)) throw new Error("อีเมลซ้ำในไฟล์");
      seen.add(p.email);

      const idx = await db.doc(`emailIndex/${p.email}`).get();
      if (idx.exists && idx.get("type") !== "teacher") throw new Error("อีเมลนี้เป็นบัญชีนักเรียน");
      const moved = idx.exists ? null : await formerOwner(p.email, p.name);
      const ref = idx.exists ? db.doc(`teachers/${idx.get("teacherId") as string}`) : moved?.ref ?? db.collection("teachers").doc();
      return { rowNo, p, ref, moved: !!moved };
    } catch (e) {
      failed(rowNo, e);
      return null;
    }
  });
  const ready = found.filter((x) => x !== null);
  // สองแถวเป็นครูคนเดียวกัน (อีเมลเดิมและอีเมลใหม่): บันทึกทีละแถวตามลำดับในไฟล์
  const repeated = new Set(ready.map((x) => x.ref.id)).size < ready.length;
  await pool(ready, repeated ? 1 : 5, async ({ rowNo, p, ref, moved }) => {
    try {
      const prevSnap = await ref.get();
      const prev = prevSnap.exists ? (prevSnap.data() as TeacherDoc) : null;
      const { roles, homeroomClasses } = mergeTeacherRow(p, prev);
      if (ref.id === admin.id && !roles.includes("admin")) throw new Error("ไม่สามารถถอดสิทธิ์ผู้ดูแลระบบของตนเองได้");

      const classes = await saveTeacher({
        ref,
        prev,
        name: p.name,
        email: moved ? prev!.email : p.email,
        roles,
        homeroomClasses,
        phone: p.phone ?? prev?.phone ?? null,
        department: p.department ?? prev?.department ?? null,
        position: p.position ?? prev?.position ?? null,
        maxDevices: prev?.maxDevices ?? null,
        active: prev?.active ?? true,
      });
      classes.forEach((c) => touched.add(c));
      if (prev) updated++;
      else created++;
    } catch (e) {
      failed(rowNo, e);
    }
  });
  errors.sort((x, y) => x.row - y.row);
  await syncClassAdvisors([...touched]);
  await writeAudit({ actorUid: ctx.uid, actorName: admin.data.name, action: "import_teachers", target: "teachers", after: { created, updated, errors: errors.length } });
  return { created, updated, errors };
});

/** กำหนดครูที่ปรึกษาของห้อง (ผู้ดูแลระบบ) ครูที่เพิ่มจะได้บทบาทครูที่ปรึกษาอัตโนมัติ */
export const setClassAdvisors = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const admin = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  const classId = str(d.classId, "ห้อง", { pattern: RE.classId });
  const teacherIds = strArr(d.teacherIds, "ครูที่ปรึกษา", { pattern: RE.docId, max: MAX_ADVISORS_PER_CLASS });

  const current = await db.collection("teachers").where("homeroomClasses", "array-contains", classId).get();
  const before = current.docs.map((x) => x.id);
  const changes: { id: string; data: TeacherDoc }[] = [];

  for (const doc of current.docs) {
    if (teacherIds.includes(doc.id)) continue;
    const t = doc.data() as TeacherDoc;
    changes.push({ id: doc.id, data: { ...t, homeroomClasses: (t.homeroomClasses ?? []).filter((c) => c !== classId) } });
  }
  for (const id of teacherIds) {
    const snap = await db.doc(`teachers/${id}`).get();
    if (!snap.exists) fail("not-found", "ไม่พบครูที่เลือก");
    const t = snap.data() as TeacherDoc;
    if (!t.active) fail("failed-precondition", `บัญชีของ ${t.name} ถูกปิดการใช้งาน`);
    const hc = t.homeroomClasses ?? [];
    if (hc.includes(classId) && t.roles.includes("homeroom")) continue;
    if (!hc.includes(classId) && hc.length >= MAX_HOMEROOM_CLASSES) {
      fail("failed-precondition", `${t.name} เป็นครูที่ปรึกษาครบ ${MAX_HOMEROOM_CLASSES} ห้องแล้ว`);
    }
    const roles: Role[] = t.roles.includes("homeroom") ? t.roles : ["homeroom", ...t.roles];
    changes.push({ id, data: { ...t, roles, homeroomClasses: hc.includes(classId) ? hc : [...hc, classId] } });
  }

  for (const c of changes) {
    await db.doc(`teachers/${c.id}`).update({ roles: c.data.roles, homeroomClasses: c.data.homeroomClasses, updatedAt: FieldValue.serverTimestamp() });
    await syncTeacherClaims(c.id, c.data);
  }
  await syncClassAdvisors([classId]);
  await writeAudit({
    actorUid: ctx.uid,
    actorName: admin.data.name,
    action: "set_class_advisors",
    target: `classes/${classId}`,
    before: { teacherIds: before },
    after: { teacherIds },
  });
  return { ok: true, changed: changes.length };
});

/**
 * เปลี่ยนสถานะนักเรียน (จบการศึกษา/ย้ายออก → ลบข้อมูลใบหน้าทันที)
 * ผู้สำเร็จการศึกษายังเข้าดูผลและดาวน์โหลดเกียรติบัตรของตนได้ถึงวันที่กำหนด จึงคงวิธีเข้าสู่ระบบไว้จนถึงวันนั้น
 */
export const setStudentStatus = onCall(callOpts({ timeoutSeconds: 300 }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  const studentIds = strArr(d.studentIds, "นักเรียน", { min: 1, max: 1500, pattern: RE.studentId });
  const status = oneOf(d.status, ["active", "graduated", "transferred", "suspended"] as const, "สถานะ");
  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  const classes = new Set<string>();
  const year = await currentYear();
  const accessUntil = Timestamp.fromMillis(Date.now() + ALUMNI_DAYS * 86_400_000);
  const found = (await readDocs([...new Set(studentIds)].map((x) => `students/${x}`))).filter((x) => x.exists);
  // ตรวจให้ครบทุกคนก่อน จึงเริ่มเปลี่ยน (ไม่ค้างครึ่งทาง)
  for (const x of found) {
    const s = x.data() as StudentDoc;
    if (!s.classId && status !== s.status) fail("failed-precondition", `${s.fullName} ออกจากห้องเรียนไปแล้วตอนขึ้นปีการศึกษาใหม่ ถ้ากลับเข้าเรียนให้นำเข้าด้วยไฟล์ Excel พร้อมระบุห้องใหม่`);
  }
  await pool(found, 10, async (snap) => {
    const { ref, id: sid } = snap;
    const s = snap.data() as StudentDoc;
    classes.add(s.classId);
    const patch: Record<string, unknown> = { status, statusReason: reason, statusAt: FieldValue.serverTimestamp() };
    if (status === "graduated" || status === "transferred") {
      await deleteFaceData(sid);
      Object.assign(patch, { faceStatus: "none", boundDeviceId: null, "consent.withdrawnAt": FieldValue.serverTimestamp(), leftYear: s.leftYear ?? year, accessUntil: status === "graduated" ? accessUntil : null });
    }
    if (status === "transferred") {
      // เข้าสู่ระบบไม่ได้อีก ลบค่าแฮชเลขบัตรประชาชนด้วย (คงแฮชวันเกิดไว้สำหรับคืนสถานะ)
      await db.doc(`studentSecrets/${sid}`).set({ nationalIdHash: FieldValue.delete() }, { merge: true });
      patch.hasNationalId = false;
    }
    if (status === "active" && (s.status === "graduated" || s.status === "transferred")) Object.assign(patch, RETURNED, { statusReason: reason });
    if (status !== "active") {
      await rtdb.ref(`presence/${studentUid(sid)}`).remove();
      await auth.revokeRefreshTokens(studentUid(sid)).catch(() => undefined);
    }
    await ref.update(patch);
  });
  const changed = found.length;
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
    requestLeadDays: n(s.requestLeadDays, "จำนวนวันทำการที่ต้องส่งคำขอล่วงหน้า", 0, 30, true),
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
    modules: cur.modules, // เปลี่ยนที่หน้าโมดูลเท่านั้น (manageModules)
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
