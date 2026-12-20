#!/usr/bin/env node
// ข้อมูลตัวอย่างสำหรับ Firebase Emulator (ห้ามรันกับโปรเจกต์จริง)
// ใช้: npm run emulators (อีกหน้าต่าง) แล้ว npm run seed
import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";

const PROJECT_ID = process.env.GCLOUD_PROJECT || "demo-cwk-activity";
if (!PROJECT_ID.startsWith("demo-")) {
  console.error("seed ใช้ได้กับโปรเจกต์ demo-* บน Emulator เท่านั้น");
  process.exit(1);
}
process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= "127.0.0.1:9099";
process.env.FIREBASE_DATABASE_EMULATOR_HOST ??= "127.0.0.1:9000";
process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= "127.0.0.1:9199";

const { initializeApp } = await import("firebase-admin/app");
const { getFirestore, Timestamp, FieldValue } = await import("firebase-admin/firestore");
const { getAuth } = await import("firebase-admin/auth");

initializeApp({ projectId: PROJECT_ID });
const db = getFirestore();
const auth = getAuth();
const scrypt = promisify(scryptCb);

const PASSWORD = "cwk-demo-2569";
const SEM = "2569-2";
const ROOMS = { 1: 6, 2: 6, 3: 6, 4: 5, 5: 5, 6: 4 }; // 32 ห้อง
const TOTAL = 1200;
const LOC = { lat: 19.3395, lng: 100.1359, name: "หอประชุมโรงเรียน" };
const MIN = 60_000;
const DAY = 86_400_000;

const FIRST_M = ["ธนกร", "ภูริ", "กิตติพัฒน์", "ณัฐวุฒิ", "ปิยะพงษ์", "ศุภกิจ", "อนุชา", "วรเมธ", "ธีรภัทร", "พงศกร", "จิรายุ", "ชยพล", "รัชพล", "ปัณณวัฒน์", "ภัทรพล"];
const FIRST_F = ["ณัฐธิดา", "พิมพ์ชนก", "กนกวรรณ", "ศิริพร", "ปวีณา", "ชนิดา", "อรอุมา", "สุภาวดี", "ธัญชนก", "วรัญญา", "ปภาวรินท์", "กชกร", "เบญจมาศ", "ลลิตา", "ภัทรา"];
const LAST = ["ใจดี", "สุขสวัสดิ์", "ศรีจันทร์", "คำแก้ว", "อินทะวงศ์", "ปัญญาดี", "แสงทอง", "บุญมา", "จันทร์แก้ว", "ทองคำ", "วงค์ษา", "กันทะวงค์", "ธรรมวงศ์", "ยอดคำ", "ปินตา", "สมบูรณ์", "ชัยมงคล", "พรหมมา"];

let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

async function hashBirth(iso) {
  const salt = randomBytes(16);
  const hash = await scrypt(iso, salt, 32, { N: 16384, r: 8, p: 1 });
  return ["s1", salt.toString("base64"), hash.toString("base64")].join("$");
}

/** เลขบัตรประชาชนสาธิต (หลักตรวจสอบถูกต้อง แต่ไม่ใช่ของบุคคลจริง) */
function demoNationalId(n) {
  const base = `19999${String(n).padStart(7, "0")}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(base[i]) * (13 - i);
  return `${base}${(11 - (sum % 11)) % 10}`;
}

async function commitAll(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = db.batch();
    for (const [ref, data] of ops.slice(i, i + 400)) b.set(ref, data, { merge: true });
    await b.commit();
  }
}

async function teacher(id, name, email, roles, homeroomClasses = [], extra = {}) {
  let uid;
  try {
    uid = (await auth.getUserByEmail(email)).uid;
  } catch {
    uid = (await auth.createUser({ email, password: PASSWORD, displayName: name, emailVerified: true })).uid;
  }
  await auth.setCustomUserClaims(uid, { roles, tid: id, hc: homeroomClasses, admin: roles.includes("admin") });
  await db.doc(`teachers/${id}`).set({
    name, email, roles, homeroomClasses, maxDevices: null, active: true, authUids: [uid],
    phone: extra.phone ?? null, department: extra.department ?? null, position: extra.position ?? null, createdAt: FieldValue.serverTimestamp(),
  });
  await db.doc(`emailIndex/${email}`).set({ type: "teacher", teacherId: id });
  return id;
}

console.log("กำลังสร้างข้อมูลตัวอย่าง…");

// ---------- ตั้งค่าและภาคเรียน ----------
await db.doc("settings/public").set({ schoolName: "โรงเรียนจุนวิทยาคม", schoolShortName: "จ.ว.", schoolAddress: "อำเภอจุน จังหวัดพะเยา", logoUrl: "", themeColor: "#5b2a86" });
const now = Date.now();
await db.doc(`semesters/${SEM}`).set({
  year: 2569, term: 2, label: "ภาคเรียนที่ 2/2569", startDate: "2026-11-01", endDate: "2027-03-31",
  requiredHours: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 }, passPercent: 80, riskMarginHours: 1, status: "active",
});
await db.doc("semesters/2569-1").set({
  year: 2569, term: 1, label: "ภาคเรียนที่ 1/2569", startDate: "2026-05-15", endDate: "2026-10-10",
  requiredHours: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 }, passPercent: 80, riskMarginHours: 1, status: "closed",
});

// ---------- ครู ----------
const classIds = Object.entries(ROOMS).flatMap(([g, n]) => Array.from({ length: n }, (_, i) => `m${g}-${i + 1}`));
await teacher("t-admin", "ผู้ดูแลระบบ (ตัวอย่าง)", "admin@demo-cwk.test", ["admin", "affairs"]);
await teacher("t-affairs", "หัวหน้างานกิจการนักเรียน", "affairs@demo-cwk.test", ["affairs", "activity_owner"]);
await teacher("t-exec", "ผู้อำนวยการ (ตัวอย่าง)", "director@demo-cwk.test", ["executive"]);
await teacher("t-owner", "ครูผู้รับผิดชอบกิจกรรม", "owner@demo-cwk.test", ["activity_owner"]);
const DEPARTMENTS = ["ภาษาไทย", "คณิตศาสตร์", "วิทยาศาสตร์และเทคโนโลยี", "สังคมศึกษา ศาสนาและวัฒนธรรม", "ภาษาต่างประเทศ", "สุขศึกษาและพลศึกษา", "ศิลปะ", "การงานอาชีพ"];
for (const [i, c] of classIds.entries()) {
  const roles = i % 4 === 0 ? ["homeroom", "activity_owner"] : ["homeroom"];
  const label = c.replace("m", "ม.").replace("-", "/");
  const name = `ครูที่ปรึกษา ${label}`;
  await teacher(`t-hr-${c}`, name, `hr-${c}@demo-cwk.test`, roles, [c], {
    department: DEPARTMENTS[i % DEPARTMENTS.length],
    position: "ครู",
    phone: `08${String(10000000 + i * 7919).slice(-8)}`,
  });
  await db.doc(`classes/${c}`).set(
    { classId: c, gradeLevel: Number(c[1]), room: Number(c.split("-")[1]), label, homeroomTeachers: [`t-hr-${c}`], advisors: [{ id: `t-hr-${c}`, name }] },
    { merge: true },
  );
}

// ---------- นักเรียน 1,200 คน ----------
const students = [];
const perClass = Math.floor(TOTAL / classIds.length);
let extra = TOTAL - perClass * classIds.length;
let sid = 10001;
for (const c of classIds) {
  const n = perClass + (extra-- > 0 ? 1 : 0);
  const grade = Number(c[1]);
  for (let k = 1; k <= n; k++) {
    const male = rnd() < 0.5;
    const first = pick(male ? FIRST_M : FIRST_F);
    const last = pick(LAST);
    const prefix = grade <= 3 ? (male ? "ด.ช." : "ด.ญ.") : male ? "นาย" : "นางสาว";
    const yearCE = 2026 - 12 - grade;
    const birth = `${yearCE}-${String(1 + Math.floor(rnd() * 12)).padStart(2, "0")}-${String(1 + Math.floor(rnd() * 28)).padStart(2, "0")}`;
    // ห้อง ม.1/1 มีเลขบัตรประชาชนสาธิต (ทดลองเข้าสู่ระบบด้วยรหัส + เลขบัตร)
    const nationalId = c === "m1-1" ? demoNationalId(sid) : null;
    students.push({ studentId: String(sid++), classId: c, grade, number: k, prefix, first, last, birth, nationalId });
  }
}
const ops = [];
for (let i = 0; i < students.length; i += 32) {
  const chunk = students.slice(i, i + 32);
  const hashes = await Promise.all(chunk.map((s) => hashBirth(s.birth)));
  const nidHashes = await Promise.all(chunk.map((s) => (s.nationalId ? hashBirth(s.nationalId) : null)));
  chunk.forEach((s, j) => {
    const email = `${s.studentId}@student.demo-cwk.test`;
    ops.push([db.doc(`students/${s.studentId}`), {
      studentId: s.studentId, prefix: s.prefix, firstName: s.first, lastName: s.last, fullName: `${s.prefix}${s.first} ${s.last}`,
      gradeLevel: s.grade, room: Number(s.classId.split("-")[1]), classId: s.classId, number: s.number,
      schoolEmail: email, personalEmail: null, boundDeviceId: null, faceStatus: "none", consent: null, status: "active", onTimeStreak: 0,
      hasNationalId: !!s.nationalId,
    }]);
    ops.push([db.doc(`studentSecrets/${s.studentId}`), nidHashes[j] ? { birthDateHash: hashes[j], nationalIdHash: nidHashes[j] } : { birthDateHash: hashes[j] }]);
    ops.push([db.doc(`emailIndex/${email}`), { type: "student", studentId: s.studentId }]);
  });
  process.stdout.write(`\rนักเรียน ${Math.min(i + 32, students.length)}/${students.length}`);
}
console.log();
await commitAll(ops);
for (const c of classIds) await db.doc(`classes/${c}`).set({ studentCount: students.filter((s) => s.classId === c).length }, { merge: true });

// ---------- iPad ----------
for (let k = 1; k <= 8; k++) {
  const id = `ipad-${String(k).padStart(2, "0")}`;
  await db.doc(`kiosks/${id}`).set({ name: `iPad-${String(k).padStart(2, "0")}`, status: "unpaired", measuredRate: {}, stats: {}, createdAt: FieldValue.serverTimestamp() });
}

// ---------- กิจกรรม ----------
const W = { openBeforeMin: 30, onTimeMin: 10, lateUntilMin: 30, checkoutBeforeEndMin: 15, checkoutAfterEndMin: 30, extendInMin: 0, extendOutMin: 0 };
const OWNER_NAME = { "t-owner": "ครูผู้รับผิดชอบกิจกรรม", "t-affairs": "หัวหน้างานกิจการนักเรียน" };
const LOW = [1, 2, 3];
const HIGH = [4, 5, 6];
const gradeLabel = (gs) => (gs.length === 6 ? "นักเรียนทุกคน" : gs.map((g) => `ม.${g} ทั้งระดับ`).join(", "));
function activity(id, { name, type, start, hours, status, grades = [1, 2, 3, 4, 5, 6], owners = ["t-owner"], modes = ["A", "B", "C", "D"], durMin = 60 * hours }) {
  const end = start + durMin * MIN;
  const targets = classIds.filter((c) => grades.includes(Number(c[1])));
  const targetCount = students.filter((s) => targets.includes(s.classId)).length;
  const owner = owners[0];
  const ownerNames = owners.map((o) => OWNER_NAME[o]);
  return [id, {
    name, type, description: "", semesterId: SEM, start: Timestamp.fromMillis(start), end: Timestamp.fromMillis(end), location: LOC, radiusM: 40,
    modes, hours, points: null, targets, targetGrades: grades, targetStudents: [], targetCount, owner, owners, ownerNames, ownerName: ownerNames.join(", "),
    targetSpec: { all: grades.length === 6, grades: grades.length === 6 ? [] : grades, classes: [], students: [], groups: [] }, targetLabel: gradeLabel(grades),
    status, windows: W,
    windowStart: Timestamp.fromMillis(start - 30 * MIN), windowEnd: Timestamp.fromMillis(end + 30 * MIN), kioskShare: null, noPhones: false,
    kioskMethod: "face", kioskSpare: null, kioskCountAuto: 0, kioskCountOverride: null, assignedKiosks: [], kioskPlan: null, isRemedial: false, photos: [],
    createdBy: "t-affairs", createdAt: FieldValue.serverTimestamp(), ...(status === "closed" ? { closedAt: Timestamp.fromMillis(end + 60 * MIN), closedBy: "system" } : {}),
  }];
}
const today9 = Date.parse(`${new Date(now + 7 * 3600_000).toISOString().slice(0, 10)}T09:00:00+07:00`);
const acts = [
  activity("seed-moral", { name: "อบรมคุณธรรมจริยธรรม", type: "อบรมคุณธรรม", start: today9 - 28 * DAY, hours: 1, status: "closed" }),
  activity("seed-drug", { name: "วันต้านยาเสพติดโลก", type: "วันต้านยาเสพติด", start: today9 - 21 * DAY, hours: 1, status: "closed", owners: ["t-affairs", "t-owner"] }),
  activity("seed-volunteer", { name: "จิตอาสาพัฒนาโรงเรียน", type: "จิตอาสา", start: today9 - 14 * DAY, hours: 1, status: "closed", grades: LOW }),
  activity("seed-develop", { name: "อบรมพัฒนาผู้เรียน (ม.ปลาย)", type: "อบรมพัฒนา", start: today9 - 7 * DAY, hours: 1, status: "closed", grades: HIGH }),
  activity("seed-today", { name: "กิจกรรมหน้าเสาธงพิเศษ (วันนี้)", type: "วันสำคัญ", start: now + 10 * MIN, hours: 1, status: "published", owners: ["t-owner", "t-affairs"] }),
  activity("seed-next", { name: "อบรมคุณธรรม ครั้งที่ 2", type: "อบรมคุณธรรม", start: today9 + 14 * DAY, hours: 1, status: "published" }),
];
for (const [id, data] of acts) {
  await db.doc(`activities/${id}`).set(data);
  await db.doc(`activities/${id}/private/secrets`).set({ kioskPin: "135790" });
}

// ---------- กลุ่มนักเรียนที่ตั้งไว้ล่วงหน้า ----------
const countOf = (pred) => students.filter(pred).length;
const athletes = students.filter((x) => x.number <= 2 && ["m2-3", "m4-1", "m5-2"].includes(x.classId)).map((x) => x.studentId);
const groups = [
  ["grp-all", { name: "นักเรียนทุกคน", description: "ทุกระดับชั้น", spec: { all: true, grades: [], classes: [], students: [], groups: [] }, label: "นักเรียนทุกคน", studentCount: students.length }],
  ["grp-low", { name: "ม.ต้น", description: "ม.1–ม.3", spec: { all: false, grades: LOW, classes: [], students: [], groups: [] }, label: gradeLabel(LOW), studentCount: countOf((x) => Number(x.classId[1]) <= 3) }],
  ["grp-high", { name: "ม.ปลาย", description: "ม.4–ม.6", spec: { all: false, grades: HIGH, classes: [], students: [], groups: [] }, label: gradeLabel(HIGH), studentCount: countOf((x) => Number(x.classId[1]) >= 4) }],
  ["grp-athletes", { name: "นักกีฬาโรงเรียน", description: "ตัวอย่างกลุ่มรายบุคคล", spec: { all: false, grades: [], classes: [], students: athletes, groups: [] }, label: `รายบุคคล ${athletes.length} คน`, studentCount: athletes.length }],
];
for (const [id, g] of groups) {
  const classCount = g.spec.all ? classIds.length : classIds.filter((c) => g.spec.grades.includes(Number(c[1]))).length;
  await db.doc(`studentGroups/${id}`).set({ ...g, classCount, createdBy: "t-affairs", createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), updatedBy: "t-affairs" });
}

// การเข้าร่วมของกิจกรรมที่ปิดแล้ว (~88% เข้าร่วม, 80% ตรงเวลา, 3% ไม่เช็กเอาต์)
const attOps = [];
for (const [id, a] of acts.filter(([, x]) => x.status === "closed")) {
  const start = a.start.toMillis();
  const end = a.end.toMillis();
  for (const s of students.filter((x) => a.targets.includes(x.classId))) {
    const r = rnd();
    if (r > 0.88) continue;
    const onTime = rnd() < 0.8;
    const inAt = onTime ? start - Math.floor(rnd() * 25) * MIN : start + (11 + Math.floor(rnd() * 15)) * MIN;
    const noOut = rnd() < 0.03;
    const outAt = noOut ? null : end - Math.floor(rnd() * 10) * MIN;
    const pct = noOut ? null : Math.round(((end - Math.max(inAt, start)) / (end - start)) * 1000) / 10;
    const hours = noOut || pct < 80 ? 0 : a.hours;
    const mode = rnd() < 0.85 ? "A" : rnd() < 0.5 ? "D" : "C";
    attOps.push([db.doc(`activities/${id}/attendance/${s.studentId}`), {
      studentId: s.studentId, studentName: `${s.prefix}${s.first} ${s.last}`, classId: s.classId, number: s.number, semesterId: SEM,
      checkInAt: Timestamp.fromMillis(inAt), checkOutAt: outAt ? Timestamp.fromMillis(outAt) : null, distanceM: Math.round(rnd() * 25), accuracyM: 8 + Math.round(rnd() * 15),
      mode, modeOut: outAt ? mode : null, kioskId: mode === "D" ? "ipad-01" : null, faceScore: mode === "C" ? null : Math.round((0.2 + rnd() * 0.2) * 1000) / 1000,
      onTime, late: !onTime, presencePercent: pct, hoursEarned: hours, pointsEarned: outAt ? 5 : 0, recordedBy: mode === "C" ? "t-owner" : mode === "D" ? "kiosk:ipad-01" : "self",
      flags: noOut ? ["no_checkout"] : [], deviceId: null,
    }]);
    if (outAt) {
      attOps.push([db.doc(`pointsLedger/${id}_${s.studentId}_attendance`), {
        studentId: s.studentId, classId: s.classId, semesterId: SEM, activityId: id, activityName: a.name, points: 5, source: "attendance",
        reason: "เข้าร่วมกิจกรรมครบ (เช็กอิน + เช็กเอาต์)", createdAt: Timestamp.fromMillis(outAt), createdBy: "self", exportedBatchId: null,
      }]);
    }
  }
}
await commitAll(attOps);
console.log(`การเข้าร่วม ${attOps.length} รายการ`);

// ---------- ประมวลผลผ่าน/ไม่ผ่าน + สรุป Dashboard ผ่าน Functions Emulator ----------
try {
  const token = await auth.createCustomToken("seed-runner", { roles: ["affairs", "admin"], tid: "t-admin", hc: [], admin: true });
  const r = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token, returnSecureToken: true }),
  });
  const { idToken } = await r.json();
  const res = await fetch(`http://127.0.0.1:5001/${PROJECT_ID}/asia-southeast1/processSemester`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ data: { semesterId: SEM, finalize: false } }),
  });
  const out = await res.json();
  console.log("ประมวลผลภาคเรียน:", out.result?.message ?? out.error?.message);
  await auth.deleteUser("seed-runner").catch(() => undefined);
} catch (e) {
  console.log("ข้ามการประมวลผล (Functions Emulator ไม่ทำงาน):", e.message);
}

console.log(`
เสร็จแล้ว ✔
บัญชีครู (รหัสผ่าน ${PASSWORD}):
  admin@demo-cwk.test      ผู้ดูแลระบบ + ฝ่ายกิจการฯ
  affairs@demo-cwk.test    ฝ่ายกิจการนักเรียน
  director@demo-cwk.test   ผู้บริหาร
  owner@demo-cwk.test      ครูผู้รับผิดชอบกิจกรรม
  hr-m1-1@demo-cwk.test    ครูที่ปรึกษา ม.1/1 (มีทุกห้อง hr-m<ชั้น>-<ห้อง>)
นักเรียน: รหัส 10001–${10000 + TOTAL} วันเกิดดูได้จาก Emulator UI ไม่ได้ (เก็บเป็น hash) → ตัวอย่าง: ${students[0].studentId} วันเกิด ${students[0].birth}
  เข้าด้วยเลขบัตรประชาชน (ห้อง ม.1/1): ${students[0].studentId} เลขบัตร ${students[0].nationalId}
PIN iPad ทุกกิจกรรม: 135790
`);
process.exit(0);
