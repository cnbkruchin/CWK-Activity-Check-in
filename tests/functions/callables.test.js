import { webcrypto } from "node:crypto";
import { getStorage } from "firebase-admin/storage";
import {
  applyActionCode,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  updatePassword,
} from "firebase/auth";
import { beforeAll, describe, expect, it } from "vitest";
import releases from "../../web/src/releases.json";
import {
  aauth,
  adb,
  artdb,
  clearAll,
  clientFor,
  expectError,
  faceVector,
  jitter,
  northOf,
  readSecret,
  seedStudent,
  seedTeacher,
  signQr,
  Timestamp,
} from "./helpers.js";

const SEM = "2569-2";
const LOC = { lat: 19.4197, lng: 100.1355, name: "หอประชุม" };
const FACE_A = faceVector(1);
const FACE_B = faceVector(2);
const MIN = 60_000;

let owner; // ครูผู้รับผิดชอบ + ครูที่ปรึกษา ม.1/1
let affairs; // ฝ่ายกิจการฯ + ผู้ดูแลระบบ
let student; // 10001 (มีใบหน้า A)
const now = Date.now();

async function seedActivity(id, { start, end, status = "published", targets = ["m1-1"], hours = 2, semesterId = SEM, modes = ["A", "B", "C", "D"] }) {
  const w = { openBeforeMin: 30, onTimeMin: 10, lateUntilMin: 30, checkoutBeforeEndMin: 15, checkoutAfterEndMin: 30, extendInMin: 0, extendOutMin: 0 };
  await adb.doc(`activities/${id}`).set({
    name: `กิจกรรม ${id}`,
    type: "อบรมคุณธรรม",
    description: "",
    semesterId,
    start: Timestamp.fromMillis(start),
    end: Timestamp.fromMillis(end),
    location: LOC,
    radiusM: 30,
    modes,
    hours,
    points: null,
    targets,
    targetGrades: [1],
    targetStudents: [],
    targetCount: 2,
    owner: "t-owner",
    ownerName: "ครูผู้รับผิดชอบ",
    status,
    windows: w,
    windowStart: Timestamp.fromMillis(start - 30 * MIN),
    windowEnd: Timestamp.fromMillis(end + 30 * MIN),
    kioskShare: null,
    noPhones: false,
    kioskMethod: "face",
    kioskSpare: null,
    kioskCountAuto: 0,
    kioskCountOverride: null,
    assignedKiosks: [],
    isRemedial: false,
    photos: [],
  });
  await adb.doc(`activities/${id}/private/secrets`).set({ kioskPin: "246810" });
}

const checkPayload = (over = {}) => ({
  activityId: "act-in",
  mode: "A",
  lat: northOf(LOC, 5).lat,
  lng: LOC.lng,
  accuracy: 10,
  descriptor: jitter(FACE_A, 0.01),
  liveness: { passed: true, challenge: "blink" },
  deviceId: "dev-aaaa-0001",
  sessionId: "sess-aaaa-0001",
  ...over,
});

beforeAll(async () => {
  await clearAll();
  await adb.doc("settings/app").set({ maxKiosks: 20 });
  await adb.doc(`semesters/${SEM}`).set({ year: 2569, term: 2, label: "ภาคเรียนที่ 2/2569", startDate: "2026-11-01", endDate: "2027-03-31", requiredHours: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 }, passPercent: 80, riskMarginHours: 1, status: "active" });
  await adb.doc("classes/m1-1").set({ classId: "m1-1", gradeLevel: 1, room: 1, label: "ม.1/1", studentCount: 2 });
  await adb.doc("classes/m1-2").set({ classId: "m1-2", gradeLevel: 1, room: 2, label: "ม.1/2", studentCount: 2 });
  owner = await seedTeacher("t-owner", { roles: ["activity_owner", "homeroom"], homeroomClasses: ["m1-1"], name: "ครูผู้รับผิดชอบ" });
  affairs = await seedTeacher("t-affairs", { roles: ["affairs", "admin"], name: "ฝ่ายกิจการ" });
  await seedStudent("10001", "m1-1", 1, { birth: "2012-05-20", face: FACE_A });
  await seedStudent("10002", "m1-1", 2, { birth: "2012-06-01", face: FACE_B });
  await seedStudent("10003", "m1-2", 1, { birth: "2012-07-07" });
  await seedActivity("act-in", { start: now + 10 * MIN, end: now + 130 * MIN });
  await seedActivity("act-out", { start: now - 120 * MIN, end: now + 5 * MIN, hours: 2 });
  await adb.doc("activities/act-out/attendance/10001").set({
    studentId: "10001", studentName: "x", classId: "m1-1", number: 1, semesterId: SEM,
    checkInAt: Timestamp.fromMillis(now - 125 * MIN), checkOutAt: null, mode: "A", onTime: true, late: false,
    hoursEarned: 0, pointsEarned: 0, flags: [], recordedBy: "self", kioskId: null, faceScore: 0.1, distanceM: 3, accuracyM: 8,
  });
}, 120_000);

describe("เข้าสู่ระบบนักเรียน (รหัส + วันเกิด / เลขบัตรประชาชน)", () => {
  it("วันเกิดผิดแจ้งจำนวนครั้งที่เหลือ และใส่ผิด 5 ครั้งล็อก 15 นาที", async () => {
    const anon = await clientFor();
    await expectError(anon.call("studentLogin", { studentId: "10003", birthDate: "2012-01-01" }), /เหลืออีก 4 ครั้ง/);
    for (let i = 0; i < 3; i++) await expectError(anon.call("studentLogin", { studentId: "10003", birthDate: "2012-01-01" }));
    await expectError(anon.call("studentLogin", { studentId: "10003", birthDate: "2012-01-01" }), /ล็อก/);
    await expectError(anon.call("studentLogin", { studentId: "10003", birthDate: "2012-07-07" }), /ล็อก/);
  });

  it("รหัส + วันเกิดถูกต้อง ได้บัญชีนักเรียน uid เดียว (stu_รหัส)", async () => {
    const anon = await clientFor();
    const { token } = await anon.call("studentLogin", { studentId: "10001", birthDate: "2012-05-20" });
    student = await clientFor(token);
    expect(student.auth.currentUser.uid).toBe("stu_10001");
    const claims = (await student.auth.currentUser.getIdTokenResult()).claims;
    expect(claims.sid).toBe("10001");
    expect(claims.classId).toBe("m1-1");
  });

  it("นำเข้าเลขบัตรประชาชน (เก็บเป็นแฮช) แล้วเข้าสู่ระบบด้วยรหัส + เลขบัตรได้อีกทางหนึ่ง", async () => {
    const NID = "1100800123457";
    const row = (over) => ({ row: 2, studentId: "40001", gradeLevel: 4, room: 9, number: 1, prefix: "นาย", firstName: "บัตร", lastName: "ทดสอบ", birthDate: "15/03/2553", ...over });
    const imp = await affairs.call("importStudents", {
      rows: [
        row({ nationalId: "1-1008-00123-45-7" }),
        row({ row: 3, studentId: "40002", number: 2, nationalId: "1100800123458" }),
        row({ row: 4, studentId: "40003", number: 3, nationalId: NID }),
        row({ row: 5, studentId: "40004", number: 4, nationalId: 5701001234566 }),
      ],
    });
    expect(imp.created).toBe(2);
    expect(imp.nationalIds).toBe(2);
    expect(imp.errors).toEqual([
      { row: 3, message: expect.stringMatching(/เลขบัตรประจำตัวประชาชนไม่ถูกต้อง/) },
      { row: 4, message: expect.stringMatching(/ซ้ำกับรหัสนักเรียน 40001/) },
    ]);
    // ไม่มีเลขจริงในฐานข้อมูล มีเพียงค่าแฮช
    const stu = (await adb.doc("students/40001").get()).data();
    const sec = (await adb.doc("studentSecrets/40001").get()).data();
    expect(stu.hasNationalId).toBe(true);
    expect(JSON.stringify(stu)).not.toContain(NID);
    expect(sec.nationalIdHash).toMatch(/^s1\$/);
    expect(JSON.stringify(sec)).not.toContain(NID);

    const anon = await clientFor();
    await expectError(anon.call("studentLogin", { studentId: "40001", nationalId: "5701001234566" }), /เลขบัตรประจำตัวประชาชนไม่ถูกต้อง \(เหลืออีก 4 ครั้ง\)/);
    const { token } = await anon.call("studentLogin", { studentId: "40001", nationalId: "1-1008-00123-45-7" });
    const c = await clientFor(token);
    expect(c.auth.currentUser.uid).toBe("stu_40001");
    // วันเกิดยังใช้ได้เหมือนเดิม
    await anon.call("studentLogin", { studentId: "40001", birthDate: "15/03/2553" });
    // นักเรียนที่ยังไม่มีเลขบัตรในระบบ เข้าด้วยเลขบัตรไม่ได้ (ข้อความไม่บอกว่ามีหรือไม่มี)
    await expectError(anon.call("studentLogin", { studentId: "10002", nationalId: NID }), /รหัสประจำตัวหรือเลขบัตรประจำตัวประชาชนไม่ถูกต้อง/);
    await expectError(anon.call("studentLogin", { studentId: "40001" }), /กรุณากรอกวันเกิด หรือเลขบัตรประจำตัวประชาชน/);

    // นำเข้าซ้ำโดยไม่มีคอลัมน์เลขบัตร → คงเลขบัตรเดิม
    const again = await affairs.call("importStudents", { rows: [row({ firstName: "บัตรใหม่" })] });
    expect(again).toMatchObject({ updated: 1, nationalIds: 0, errors: [] });
    await anon.call("studentLogin", { studentId: "40001", nationalId: NID });
    expect((await adb.doc("students/40001").get()).get("hasNationalId")).toBe(true);
    // เลขเลข 0 นำหน้าที่ Excel ตัดหาย (12 หลัก) ถูกเติมคืน
    await affairs.call("importStudents", { rows: [row({ studentId: "40004", number: 4, nationalId: 560100123452 })] });
    await anon.call("studentLogin", { studentId: "40004", nationalId: "0560100123452" });

    // ย้ายออก → ลบแฮชเลขบัตรทันที และเข้าสู่ระบบไม่ได้
    await affairs.call("setStudentStatus", { studentIds: ["40004"], status: "transferred", reason: "ทดสอบ" });
    expect((await adb.doc("studentSecrets/40004").get()).get("nationalIdHash")).toBeUndefined();
    expect((await adb.doc("students/40004").get()).get("hasNationalId")).toBe(false);
    expect((await adb.doc("studentSecrets/40004").get()).get("birthDateHash")).toBeTruthy();
    await expectError(anon.call("studentLogin", { studentId: "40004", nationalId: "0560100123452" }));
    // จบการศึกษา → เข้าดูผลด้วยเลขบัตรได้อีก 1 ปี (ลบเมื่อครบกำหนด ตรวจใน schoolyear.test.js)
    await affairs.call("setStudentStatus", { studentIds: ["40001"], status: "graduated", reason: "ทดสอบ" });
    await anon.call("studentLogin", { studentId: "40001", nationalId: NID });
    // กลับเข้าเรียน → ถามความยินยอมใหม่ ไม่ถือว่านักเรียนถอนความยินยอมเอง
    expect((await adb.doc("students/40001").get()).get("consent.withdrawnAt")).toBeTruthy();
    await affairs.call("setStudentStatus", { studentIds: ["40001"], status: "active", reason: "ย้ายกลับ" });
    expect((await adb.doc("students/40001").get()).data()).toMatchObject({ status: "active", consent: null, faceStatus: "none" });
  }, 120_000);
});

describe("จำกัดจำนวนเครื่อง", () => {
  it("นักเรียนผูกเครื่องแรก และเครื่องที่ 2 ถูกปฏิเสธ (ต้องขอย้ายเครื่อง)", async () => {
    await student.call("registerSession", { deviceId: "dev-aaaa-0001", sessionId: "sess-aaaa-0001", label: "iPhone (Safari)", platform: "ios" });
    expect((await adb.doc("students/10001").get()).get("boundDeviceId")).toBe("dev-aaaa-0001");
    const e = await expectError(
      student.call("registerSession", { deviceId: "dev-bbbb-0002", sessionId: "sess-bbbb-0002", label: "Android" }),
      /ผูกกับเครื่องอื่น/,
    );
    expect(e.details.canRequestTransfer).toBe(true);
  });

  it("ครู (ลิมิต 2 เครื่อง) เครื่องที่ 3 ถูกปฏิเสธพร้อมบอกว่าเข้าระบบอยู่ที่เครื่องใด", async () => {
    await owner.call("registerSession", { deviceId: "tdev-0001-aaaa", sessionId: "tses-0001-aaaa", label: "iPad ครู" });
    await owner.call("registerSession", { deviceId: "tdev-0002-bbbb", sessionId: "tses-0002-bbbb", label: "Android ครู" });
    const e = await expectError(owner.call("registerSession", { deviceId: "tdev-0003-cccc", sessionId: "tses-0003-cccc", label: "PC" }), /ครบ 2 เครื่อง.*iPad ครู/);
    expect(e.details.sessions).toHaveLength(2);
    await owner.call("endSession", { sessionId: "tses-0002-bbbb" });
    await owner.call("registerSession", { deviceId: "tdev-0003-cccc", sessionId: "tses-0003-cccc", label: "PC" });
  });

  it("ผู้ดูแลระบบบังคับออกจากระบบได้ทุก session", async () => {
    expect((await artdb.ref("presence/uid-t-owner").get()).numChildren()).toBe(2);
    await affairs.call("endSession", { uid: "uid-t-owner", all: true, reason: "ทดสอบ" });
    expect((await artdb.ref("presence/uid-t-owner").get()).exists()).toBe(false);
  });
});

describe("เช็กอินรูปแบบ A (QR + ใบหน้า + GPS)", () => {
  it("เช็กอินสำเร็จภายใน 30 วินาที พร้อมข้อความภาษาไทย", async () => {
    const t0 = Date.now();
    const qr = await owner.call("getQrToken", { activityId: "act-in", kind: "in" });
    const res = await student.call("checkIn", checkPayload({ qrToken: qr.url }));
    expect(Date.now() - t0).toBeLessThan(30_000);
    expect(res.message).toMatch(/^เช็กอินสำเร็จ \d{2}:\d{2} น\. ตรงเวลา/);
    const att = await adb.doc("activities/act-in/attendance/10001").get();
    expect(att.get("mode")).toBe("A");
    expect(att.get("distanceM")).toBeLessThanOrEqual(30);
  });

  it("เช็กอินซ้ำถูกปฏิเสธ", async () => {
    const qr = await owner.call("getQrToken", { activityId: "act-in", kind: "in" });
    await expectError(student.call("checkIn", checkPayload({ qrToken: qr.token })), /เช็กอินกิจกรรมนี้ไปแล้ว/);
  });

  it("นอกรัศมีถูกปฏิเสธ: \"อยู่ห่างจากจุดกิจกรรม 86 ม.\"", async () => {
    const anon = await clientFor();
    const { token } = await anon.call("studentLogin", { studentId: "10002", birthDate: "2012-06-01" });
    const s2 = await clientFor(token);
    await s2.call("registerSession", { deviceId: "dev-cccc-0003", sessionId: "sess-cccc-0003", label: "Android" });
    const qr = await owner.call("getQrToken", { activityId: "act-in", kind: "in" });
    const far = northOf(LOC, 86);
    await expectError(
      s2.call("checkIn", checkPayload({ qrToken: qr.token, lat: far.lat, lng: far.lng, descriptor: jitter(FACE_B, 0.01), deviceId: "dev-cccc-0003", sessionId: "sess-cccc-0003" })),
      /อยู่ห่างจากจุดกิจกรรม 86 ม\./,
    );
  });

  it("QR หมดอายุถูกปฏิเสธ", async () => {
    const anon = await clientFor();
    const { token } = await anon.call("studentLogin", { studentId: "10002", birthDate: "2012-06-01" });
    const s2 = await clientFor(token);
    await s2.call("registerSession", { deviceId: "dev-cccc-0003", sessionId: "sess-cccc-0004", label: "Android" });
    const oldSlot = Math.floor((Date.now() - 5 * MIN) / 20_000);
    await expectError(
      s2.call("checkIn", checkPayload({ qrToken: signQr(readSecret(), "act-in", "in", oldSlot), descriptor: jitter(FACE_B, 0.01), deviceId: "dev-cccc-0003", sessionId: "sess-cccc-0004" })),
      /QR หมดอายุ/,
    );
    await expectError(
      s2.call("checkIn", checkPayload({ qrToken: signQr("wrong-secret", "act-in", "in", Math.floor(Date.now() / 20_000)), descriptor: jitter(FACE_B, 0.01), deviceId: "dev-cccc-0003", sessionId: "sess-cccc-0004" })),
      /QR ไม่ถูกต้อง/,
    );
  });

  it("ใช้ใบหน้าคนอื่นถูกปฏิเสธ และบันทึกให้ครูเห็น", async () => {
    const anon = await clientFor();
    const { token } = await anon.call("studentLogin", { studentId: "10002", birthDate: "2012-06-01" });
    const s2 = await clientFor(token);
    await s2.call("registerSession", { deviceId: "dev-cccc-0003", sessionId: "sess-cccc-0005", label: "Android" });
    const qr = await owner.call("getQrToken", { activityId: "act-in", kind: "in" });
    await expectError(
      s2.call("checkIn", checkPayload({ qrToken: qr.token, descriptor: jitter(FACE_A, 0.01), deviceId: "dev-cccc-0003", sessionId: "sess-cccc-0005" })),
      /ใบหน้าไม่ตรงกับข้อมูลที่ลงทะเบียน/,
    );
    const rej = await adb.collection("activities/act-in/rejections").where("code", "==", "face_mismatch").get();
    expect(rej.size).toBe(1);
  });

  it("เช็กเอาต์ได้ชั่วโมง + คะแนน และบันทึก pointsLedger", async () => {
    const qr = await owner.call("getQrToken", { activityId: "act-out", kind: "out" });
    const res = await student.call("checkOut", checkPayload({ activityId: "act-out", qrToken: qr.token }));
    expect(res.message).toMatch(/เช็กเอาต์สำเร็จ .* ได้ 2 ชม\. \+5 คะแนน/);
    const ledger = await adb.doc("pointsLedger/act-out_10001_attendance").get();
    expect(ledger.get("points")).toBe(5);
    expect(ledger.get("exportedBatchId")).toBeNull();
  });
});

describe("รูปแบบ C (ครูสแกนบัตร) และเช็กอินแทน", () => {
  it("ครูสแกน QR บัตรนักเรียนแล้วบันทึกเช็กอิน", async () => {
    const { cards } = await owner.call("getStudentCards", { classId: "m1-1" });
    const card = cards.find((c) => c.studentId === "10002");
    const res = await owner.call("teacherCheckIn", { activityId: "act-in", kind: "in", cardToken: card.token });
    expect(res.student.studentId).toBe("10002");
    expect((await adb.doc("activities/act-in/attendance/10002").get()).get("mode")).toBe("C");
  });
  it("เช็กอินแทนต้องระบุเหตุผล และบันทึก audit log", async () => {
    await expectError(owner.call("teacherCheckIn", { activityId: "act-out", kind: "in", studentId: "10002" }), /ต้องระบุเหตุผล/);
    await owner.call("teacherCheckIn", { activityId: "act-out", kind: "in", studentId: "10002", reason: "โทรศัพท์แบตหมด" });
    const logs = await adb.collection("auditLogs").where("action", "==", "manual_check_in").get();
    expect(logs.size).toBe(1);
    expect(logs.docs[0].get("reason")).toBe("โทรศัพท์แบตหมด");
  });
});

describe("คำนวณจำนวน iPad และจองเครื่อง", () => {
  it("1,200 คน, 100%, 30 นาที, ใบหน้า → 7 + 1 และแจ้งเตือนเมื่อเครื่องไม่พอ", async () => {
    let batch = adb.batch();
    for (let i = 0; i < 1200; i++) {
      batch.set(adb.doc(`students/6${String(i).padStart(4, "0")}`), { studentId: `6${String(i).padStart(4, "0")}`, classId: "m6-1", gradeLevel: 6, number: (i % 40) + 1, status: "active", fullName: `นักเรียน ${i}`, faceStatus: "none" });
      if (i % 400 === 399) {
        await batch.commit();
        batch = adb.batch();
      }
    }
    await batch.commit();
    for (let k = 1; k <= 10; k++) await adb.doc(`kiosks/ipad-${String(k).padStart(2, "0")}`).set({ name: `iPad-${k}`, status: "active", measuredRate: {}, stats: {} });
    const base = {
      name: "วันต้านยาเสพติด",
      type: "วันสำคัญ",
      semesterId: SEM,
      start: new Date(now + 3 * 86_400_000).toISOString(),
      end: new Date(now + 3 * 86_400_000 + 120 * MIN).toISOString(),
      location: LOC,
      radiusM: 40,
      modes: ["D"],
      hours: 2,
      targets: ["m6-1"],
      owner: "t-owner",
      noPhones: true,
      kioskMethod: "face",
      status: "published",
      windows: { openBeforeMin: 0, onTimeMin: 10, lateUntilMin: 30, checkoutBeforeEndMin: 0, checkoutAfterEndMin: 30 },
    };
    const r1 = await affairs.call("upsertActivity", base);
    expect(r1.targetCount).toBe(1200);
    expect(r1.plan.users).toBe(1200);
    expect(r1.plan.base).toBe(7);
    expect(r1.plan.spare).toBe(1);
    expect(r1.plan.total).toBe(8);
    expect(r1.assigned).toHaveLength(8);

    // กิจกรรมเวลาทับกัน: เหลือเครื่องว่าง 2 เครื่อง → แจ้งเตือนพร้อมเวลาที่ต้องใช้
    const r2 = await affairs.call("upsertActivity", { ...base, name: "กิจกรรมทับเวลา" });
    expect(r2.assigned).toHaveLength(2);
    expect(r2.plan.shortage).toBe(true);
    expect(r2.assigned.some((k) => r1.assigned.includes(k))).toBe(false);
    expect(r2.plan.message).toMatch(/iPad ไม่พอ: ต้องใช้ 8 เครื่อง แต่ว่าง 2 เครื่อง .* 94 นาที/);
  }, 120_000);
});

describe("ประมวลผลชั่วโมงสาธารณประโยชน์", () => {
  const past = now - 60 * 86_400_000;
  const HOURS = { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 };
  const get = async (path) => (await adb.doc(path).get()).data();
  const semester = (id, over = {}) =>
    adb.doc(`semesters/${id}`).set({ year: 2568, term: 2, label: `ภาคเรียน ${id}`, startDate: "2025-11-01", endDate: "2026-03-31", requiredHours: HOURS, passPercent: 80, riskMarginHours: 1, status: "active", ...over });
  const attend = (aid, sid, classId, hours, presencePercent = 100) =>
    adb.doc(`activities/${aid}/attendance/${sid}`).set({ studentId: sid, classId, checkInAt: Timestamp.fromMillis(past), checkOutAt: Timestamp.fromMillis(past + 60 * MIN), hoursEarned: hours, presencePercent, pointsEarned: 0, flags: [], onTime: false });

  it("คิดตามสัดส่วน: ผ่าน 4/5 ชม. ได้ 2.4 จาก 3 · 2/5 ชม. ไม่ผ่าน · กิจกรรมที่ไม่ใช้คิดไม่มีผล", async () => {
    const S = "2568-2";
    await semester(S);
    await seedStudent("20001", "m1-2", 2);
    await seedStudent("20002", "m1-2", 3);
    for (const [id, hours] of [["p1", 1], ["p2", 1], ["p3", 1], ["p4", 2], ["p5", 6]]) {
      await seedActivity(id, { start: past, end: past + 60 * MIN, status: "closed", targets: ["m1-2"], hours, semesterId: S });
      await adb.doc(`activities/${id}`).update({ name: `กิจกรรม ${id}`, ...(id === "p5" ? { countsHours: false } : {}) });
    }
    for (const [id, hours] of [["p1", 1], ["p2", 1], ["p4", 2]]) await attend(id, "20001", "m1-2", hours);
    for (const [id, hours] of [["p1", 1], ["p2", 1], ["p5", 6]]) await attend(id, "20002", "m1-2", hours);

    // ระหว่างภาคเป็นผลถึงตอนนี้ ยังไม่ตัดสินไม่ผ่าน
    await affairs.call("processSemester", { semesterId: S });
    expect(await get(`results/${S}_20001`)).toMatchObject({ status: "pass", statusLabel: "ผ่าน ถึงตอนนี้", finalized: false });
    expect(await get(`results/${S}_20002`)).toMatchObject({ status: "at_risk", finalized: false });

    const res = await affairs.call("processSemester", { semesterId: S, finalize: true });
    expect(res.count).toBeGreaterThanOrEqual(2);
    expect(await get(`semesters/${S}`)).toMatchObject({ status: "closed", hoursRule: "share" });
    expect(await get(`results/${S}_20001`)).toMatchObject({ rule: "share", status: "pass", statusLabel: "ผ่าน", earnedHours: 4, baseHours: 5, percent: 80, awardedHours: 2.4, requiredHours: 3, finalized: true });
    const fail = await get(`results/${S}_20002`);
    expect(fail).toMatchObject({ status: "fail", percent: 40, awardedHours: 1.2, shortHours: 2 });
    expect(fail.reasons).toMatchObject([{ code: "F1", text: "ผ่านอบรม 2/5 ชม. (40%) ไม่ถึงเกณฑ์ 80% ต้องซ่อมอีก 2 ชม. กิจกรรมที่ไม่ผ่าน: กิจกรรม p3, กิจกรรม p4" }]);
    const summary = await get(`summaries/sem_${S}`);
    expect(summary.finalized).toBe(true);
    expect(summary.totals).toMatchObject({ pass: 1 });
    expect(summary.totals.fail).toBeGreaterThanOrEqual(1);

    // ปิดแล้วประมวลผลซ้ำ ผลไม่เปลี่ยนสูตร
    await affairs.call("processSemester", { semesterId: S, finalize: true });
    expect(await get(`results/${S}_20001`)).toMatchObject({ rule: "share", awardedHours: 2.4 });
  }, 120_000);

  it("ภาคเรียนที่ปิดก่อนมีสูตรใหม่ ประมวลผลซ้ำแล้วได้ผลตามสูตรเดิม", async () => {
    const S = "2565-1";
    await semester(S, { status: "closed" });
    for (const id of ["old1", "old2", "old3", "old4"]) await seedActivity(id, { start: past, end: past + 60 * MIN, status: "closed", targets: ["m1-2"], hours: 1, semesterId: S });
    for (const id of ["old1", "old2", "old3"]) await attend(id, "20001", "m1-2", 1);
    await affairs.call("processSemester", { semesterId: S, finalize: true });
    // 3 จาก 4 ชม. = 75% ตามสูตรใหม่ไม่ผ่าน แต่สูตรเดิมครบ 3 ชม. = ผ่าน
    expect(await get(`results/${S}_20001`)).toMatchObject({ rule: "sum", status: "pass", earnedHours: 3, awardedHours: 3 });
    expect((await get(`semesters/${S}`)).hoursRule).toBe("sum");
  }, 60_000);

  it("กิจกรรมซ่อมที่ระบุกิจกรรมเดิม: ตรวจตอนสร้าง บันทึกผลรายคนเมื่อปิด และผ่านซ่อมแล้วได้ชั่วโมงเต็ม", async () => {
    const S = "2565-2";
    await semester(S);
    await adb.doc("classes/m2-1").set({ gradeLevel: 2, room: 1, studentCount: 3, advisors: [] });
    for (let i = 1; i <= 3; i++) await seedStudent(`2100${i}`, "m2-1", i);
    const make = (over) =>
      affairs.call("upsertActivity", { name: "กิจกรรม", type: "อบรมคุณธรรม", semesterId: S, start: new Date(past).toISOString(), end: new Date(past + 60 * MIN).toISOString(), location: LOC, radiusM: 30, modes: ["A"], hours: 2, targetSpec: { classes: ["m2-1"] }, owners: ["t-owner"], status: "published", ...over });
    const { id: main } = await make({ name: "อบรมหลัก", hours: 4 });
    const { id: fun } = await make({ name: "กีฬาสี", countsHours: false });
    expect(await get(`activities/${main}`)).toMatchObject({ countsHours: true, remedialFor: null });
    expect(await get(`activities/${fun}`)).toMatchObject({ countsHours: false });

    await attend(main, "21001", "m2-1", 4);
    await attend(main, "21002", "m2-1", 0, 50);
    await affairs.call("setActivityStatus", { id: main, action: "close" });
    await affairs.call("setActivityStatus", { id: fun, action: "close" });
    expect((await get(`activities/${main}/private/outcomes`)).students).toEqual({ 21001: "full", 21002: "short:50", 21003: "absent" });
    expect(await get(`results/${S}_21002`)).toMatchObject({ status: "at_risk", percent: 0, baseHours: 4 });

    // เลือกกิจกรรมที่ซ่อมให้ผิด: ไม่มีจริง คนละภาคเรียน หรือเป็นกิจกรรมซ่อมอยู่แล้ว
    const fix = { name: "ซ่อมอบรมหลัก", isRemedial: true, countsHours: false, hours: 1, targetSpec: { students: ["21002", "21003"] } };
    await expectError(make({ ...fix, remedialFor: "no-such" }), /ไม่พบกิจกรรมที่เลือกซ่อม/);
    await expectError(make({ ...fix, remedialFor: "p1" }), /คนละภาคเรียน/);
    const { id: rem } = await make({ ...fix, remedialFor: main });
    expect(await get(`activities/${rem}`)).toMatchObject({ isRemedial: true, countsHours: true, remedialFor: main });
    await expectError(make({ ...fix, remedialFor: rem }), /เป็นกิจกรรมซ่อมอยู่แล้ว/);

    await attend(rem, "21002", "m2-1", 1);
    await affairs.call("setActivityStatus", { id: rem, action: "close" });
    expect((await get(`activities/${rem}/private/outcomes`)).students).toEqual({ 21002: "repair", 21003: "absent" });
    const r = await get(`results/${S}_21002`);
    expect(r).toMatchObject({ status: "pass_remedial", earnedHours: 4, baseHours: 4, awardedHours: 3 });
    expect(r.activities.find((x) => x.id === main)).toMatchObject({ state: "remedied", earned: 4 });

    // แก้กิจกรรมที่ปิดแล้วให้ไม่ใช้คิดชั่วโมง ผลของทุกคนคำนวณใหม่
    const edit = (countsHours) => make({ id: main, name: "อบรมหลัก", hours: 4, status: "closed", countsHours, reason: "ตั้งค่าผิด" });
    await edit(false);
    expect(await get(`results/${S}_21001`)).toMatchObject({ status: "in_progress", baseHours: 0, awardedHours: 0 });
    await edit(true);
    expect(await get(`results/${S}_21001`)).toMatchObject({ status: "pass", awardedHours: 3 });

    // ล้างผลทั้งกิจกรรมแล้วเริ่มจดผลใหม่
    await affairs.call("purgeActivity", { id: main, what: "attendance", checkedIn: 2, reason: "ทดสอบระบบ" });
    expect((await get(`activities/${main}/private/outcomes`)).students).toEqual({});
  }, 120_000);
});

describe("ส่งออกคะแนนพฤติกรรม", () => {
  it("บันทึก exportedBatchId และไม่ส่งซ้ำ", async () => {
    const r1 = await affairs.call("exportBehaviorScores", { semesterId: SEM });
    expect(r1.batchId).toBeTruthy();
    expect(r1.rows.find((r) => r.studentId === "10001").points).toBe(5);
    expect((await adb.doc("pointsLedger/act-out_10001_attendance").get()).get("exportedBatchId")).toBe(r1.batchId);
    const r2 = await affairs.call("exportBehaviorScores", { semesterId: SEM });
    expect(r2.batchId).toBeNull();
  });
});

describe("iPad ส่วนกลาง (รูปแบบ D)", () => {
  it("ฝ่ายกิจการนักเรียนที่ไม่ใช่ผู้ดูแลระบบ เพิ่ม ออกรหัสใหม่ และยกเลิก iPad ได้เอง หน้าที่อื่นทำไม่ได้", async () => {
    const office = await seedTeacher("t-office", { roles: ["affairs"], name: "งานกิจการ" });
    const boss = await seedTeacher("t-boss", { roles: ["executive"], name: "ผู้บริหาร" });
    const made = await office.call("createKiosk", { name: "iPad-A1", exitPin: "1234" });
    expect(made).toMatchObject({ kioskId: "ipad-a1", pairGen: 0 });
    expect((await adb.doc("kiosks/ipad-a1").get()).data()).toMatchObject({ status: "unpaired", createdBy: "t-office" });
    const next = await office.call("newKioskPairingCode", { kioskId: "ipad-a1" });
    expect(next.code).not.toBe(made.code);
    for (const c of [owner, boss]) {
      await expectError(c.call("createKiosk", { name: "iPad-A2", exitPin: "1234" }), /ไม่มีสิทธิ์/);
      await expectError(c.call("newKioskPairingCode", { kioskId: "ipad-a1" }), /ไม่มีสิทธิ์/);
      await expectError(c.call("revokeKiosk", { kioskId: "ipad-a1", reason: "ทดสอบ" }), /ไม่มีสิทธิ์/);
    }
    // จำนวนสูงสุดยังเป็นของผู้ดูแลระบบ
    await expectError(office.call("saveSettings", { maxKiosks: 100 }), /ไม่มีสิทธิ์/);
    await office.call("revokeKiosk", { kioskId: "ipad-a1", reason: "ทดสอบยกเลิก" });
    expect((await adb.doc("kiosks/ipad-a1").get()).get("status")).toBe("revoked");
    const logs = await adb.collection("auditLogs").where("target", "==", "kiosks/ipad-a1").get();
    expect(logs.docs.map((d) => d.get("action")).sort()).toEqual(["create_kiosk", "new_kiosk_pairing_code", "revoke_kiosk"]);
    expect(logs.docs.every((d) => d.get("actorName") === "งานกิจการ")).toBe(true);
  });

  it("จับคู่เครื่อง เปิดกิจกรรมด้วย PIN สแกนใบหน้า 1:N และกันส่งซ้ำ", async () => {
    const created = await affairs.call("createKiosk", { name: "iPad-K1", exitPin: "1234" });
    const keys = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const jwk = await webcrypto.subtle.exportKey("jwk", keys.publicKey);
    const anon = await clientFor();
    const paired = await anon.call("kioskPair", { code: created.code, publicKeyJwk: jwk, deviceLabel: "iPad" });
    expect(paired.exitPin.hash).toBeTruthy();
    await expectError(anon.call("kioskPair", { code: created.code, publicKeyJwk: jwk }), /ถูกใช้ไปแล้ว/);
    const kiosk = await clientFor(paired.token);

    await expectError(kiosk.call("kioskOpenActivity", { activityId: "act-out", pin: "000000" }), /PIN ไม่ถูกต้อง/);
    const pkg = await kiosk.call("kioskOpenActivity", { activityId: "act-out", pin: "246810", lat: LOC.lat, lng: LOC.lng, accuracy: 5 });
    const s2 = pkg.students.find((s) => s.sid === "10002");
    expect(s2.d).toHaveLength(3);
    expect(pkg.students.find((s) => s.sid === "10003")).toBeUndefined();

    const descriptor = Buffer.from(new Float32Array(jitter(FACE_B, 0.01)).buffer).toString("base64");
    const item = { id: "item-0001-aaaa", activityId: "act-out", studentId: "10002", kind: "out", method: "face", descriptor, cardToken: "", at: Date.now(), offline: false };
    const canon = [item.id, item.activityId, item.studentId, item.kind, item.method, item.descriptor, item.cardToken, item.at, 0].join("|");
    const sig = Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(canon))).toString("base64url");
    const r1 = await kiosk.call("kioskSubmit", { items: [{ ...item, sig }] });
    expect(r1.results[0].ok).toBe(true);
    expect(r1.results[0].message).toMatch(/เช็กเอาต์สำเร็จ/);
    const att = (await adb.doc("activities/act-out/attendance/10002").get()).data();
    expect(att.modeOut).toBe("D");
    expect(att.mode).toBe("M"); // เช็กอินโดยครู แล้วเช็กเอาต์ที่ iPad รวมเป็นรายการเดียว

    const again = await kiosk.call("kioskSubmit", { items: [{ ...item, sig }] });
    expect(again.results[0].ok).toBe(true);
    const forged = await kiosk.call("kioskSubmit", { items: [{ ...item, id: "item-0002-bbbb", sig }] });
    expect(forged.results[0].code).toBe("bad_signature");

    // ล้างผลการเช็กอินแล้ว: รายการออฟไลน์ที่ค้างในเครื่องจากก่อนล้าง ต้องไม่กลับเข้ามา
    const late = { ...item, id: "item-0003-cccc", at: Date.now() - MIN, offline: true };
    const lateSig = Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode([late.id, late.activityId, late.studentId, late.kind, late.method, late.descriptor, late.cardToken, late.at, 1].join("|")))).toString("base64url");
    await adb.doc("activities/act-out").update({ attendanceClearedAt: Timestamp.now() });
    const stale = await kiosk.call("kioskSubmit", { items: [{ ...late, sig: lateSig }] });
    expect(stale.results[0]).toMatchObject({ ok: false, code: "failed-precondition", message: "ผลการเช็กอินช่วงนี้ถูกล้างไปแล้ว" });
    await adb.doc("activities/act-out").update({ attendanceClearedAt: null });

    await affairs.call("revokeKiosk", { kioskId: created.kioskId, reason: "ทดสอบยกเลิก" });
    await expectError(kiosk.call("kioskOpenActivity", { activityId: "act-out", pin: "246810" }), /ถูกยกเลิก/);
  });

  it("ใช้เครื่องเดิมได้ แต่ทุกการจับคู่ต้องใช้รหัสที่ออกใหม่ และเซสชันเดิมหลุดทันที", async () => {
    const pairWith = async (code) => {
      const keys = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      const jwk = await webcrypto.subtle.exportKey("jwk", keys.publicKey);
      return (await clientFor()).call("kioskPair", { code, publicKeyJwk: jwk, deviceLabel: "iPad เครื่องเดิม" });
    };
    const anon = await clientFor();
    const c1 = await affairs.call("createKiosk", { name: "iPad-R1", exitPin: "1234" });
    expect(c1.pairGen).toBe(0);
    // ออกรหัสใหม่ → รหัสเดิมที่ยังไม่ได้ใช้ถูกยกเลิก (ใช้ได้เฉพาะรหัสล่าสุด)
    const c2 = await affairs.call("newKioskPairingCode", { kioskId: c1.kioskId });
    expect(c2.code).not.toBe(c1.code);
    await expectError(pairWith(c1.code), /ถูกแทนที่ด้วยรหัสใหม่/);
    const p1 = await pairWith(c2.code);
    expect(p1.pairGen).toBe(1);
    await expectError(pairWith(c2.code), /ถูกใช้ไปแล้ว/);
    const dev1 = await clientFor(p1.token);
    expect((await dev1.auth.currentUser.getIdTokenResult()).claims.kg).toBe(1);
    await expectError(dev1.call("kioskOpenActivity", { activityId: "act-out", pin: "000000" }), /PIN ไม่ถูกต้อง/);

    // จับคู่เครื่องเดิมอีกครั้งด้วยรหัสใหม่ (เปลี่ยน PIN ออกด้วย) → เซสชันจากรอบก่อนใช้ไม่ได้ทันที
    const c3 = await affairs.call("newKioskPairingCode", { kioskId: c1.kioskId, exitPin: "8642" });
    expect((await adb.doc(`kiosks/${c1.kioskId}`).get()).get("status")).toBe("active"); // เครื่องเดิมทำงานต่อได้จนกว่าจะจับคู่ใหม่
    const p2 = await pairWith(c3.code);
    expect(p2.pairGen).toBe(2);
    expect(p2.exitPin.hash).not.toBe(p1.exitPin.hash);
    await expectError(dev1.call("kioskOpenActivity", { activityId: "act-out", pin: "000000" }), /ถูกจับคู่ใหม่แล้ว/);
    const dev2 = await clientFor(p2.token);
    await expectError(dev2.call("kioskOpenActivity", { activityId: "act-out", pin: "000000" }), /PIN ไม่ถูกต้อง/);

    // ยกเลิกเครื่อง: รหัสที่ค้างอยู่ใช้ไม่ได้ / สร้างชื่อซ้ำไม่ได้แต่ใช้เครื่องเดิมอีกครั้งได้
    const pending = await affairs.call("newKioskPairingCode", { kioskId: c1.kioskId });
    await affairs.call("revokeKiosk", { kioskId: c1.kioskId, reason: "ส่งซ่อม" });
    await expectError(pairWith(pending.code), /ถูกแทนที่ด้วยรหัสใหม่|ถูกใช้ไปแล้ว/);
    await expectError(affairs.call("createKiosk", { name: "iPad-R1", exitPin: "1234" }), /ใช้เครื่องเดิมอีกครั้ง/);
    const again = await affairs.call("newKioskPairingCode", { kioskId: c1.kioskId });
    expect(again.reactivated).toBe(true);
    expect((await adb.doc(`kiosks/${c1.kioskId}`).get()).get("status")).toBe("unpaired");
    const p3 = await pairWith(again.code);
    expect(p3.pairGen).toBe(3);
    const k = (await adb.doc(`kiosks/${c1.kioskId}`).get()).data();
    expect(k).toMatchObject({ status: "active", pairGen: 3, deviceLabel: "iPad เครื่องเดิม" });
    expect(k.pairing).toBeUndefined();
    const dev3 = await clientFor(p3.token);
    await expectError(dev3.call("kioskOpenActivity", { activityId: "act-out", pin: "000000" }), /PIN ไม่ถูกต้อง/);
    expect((await adb.collection("kioskPairings").where("kioskId", "==", c1.kioskId).get()).size).toBe(0);
    // รหัสหมดอายุ
    const old = await affairs.call("newKioskPairingCode", { kioskId: c1.kioskId });
    await adb.doc(`kioskPairings/${old.code}`).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    await expectError(pairWith(old.code), /หมดอายุ/);
    await expectError(anon.call("kioskPair", { code: old.code, publicKeyJwk: {} }), /กุญแจของเครื่องไม่ถูกต้อง/);
  }, 120_000);
});

describe("ความยินยอมและข้อมูลใบหน้า (PDPA)", () => {
  it("ถอนความยินยอมแล้วลบข้อมูลใบหน้าทันที", async () => {
    await student.call("withdrawConsent", {});
    expect((await adb.doc("faceProfiles/10001").get()).exists).toBe(false);
    const s = (await adb.doc("students/10001").get()).data();
    expect(s.faceStatus).toBe("none");
    expect(s.consent.withdrawnAt).toBeTruthy();
  });
  it("นักเรียนขอย้ายเครื่อง ครูที่ปรึกษาอนุมัติแล้วผูกเครื่องใหม่", async () => {
    await student.call("requestDeviceTransfer", { deviceId: "dev-new-9999", label: "Android ใหม่" });
    expect((await artdb.ref("presence/stu_10001").get()).exists()).toBe(true);
    await owner.call("reviewDeviceTransfer", { studentId: "10001", approve: true });
    expect((await adb.doc("students/10001").get()).get("boundDeviceId")).toBe("dev-new-9999");
    expect((await artdb.ref("presence/stu_10001").get()).exists()).toBe(false);
    const u = await aauth.getUser("stu_10001");
    expect(u.uid).toBe("stu_10001");
  });
});

describe("บัญชีครูและครูที่ปรึกษา", () => {
  it("นำเข้าครูจาก Excel: เพิ่มใหม่ อัปเดตครูเดิม (ช่องว่างคงค่าเดิม) และแจ้งแถวที่ผิด", async () => {
    // ครูที่เคยเข้าสู่ระบบด้วย Google แล้ว (มีบัญชี Auth) → ผูกบัญชีและตั้งสิทธิ์ทันที
    await aauth.createUser({ uid: "uid-google-somsri", email: "somsri@demo-cwk.test", emailVerified: true });
    const r = await affairs.call("importTeachers", {
      rows: [
        { row: 2, name: "นางสาวสมศรี ใจดี", email: "Somsri@demo-cwk.test", roles: "ครูกิจกรรม", homeroomClasses: "ม.1/2", phone: "081-111-2222", department: "คณิตศาสตร์" },
        { row: 3, name: "ครูผู้รับผิดชอบ", email: "t-owner@demo-cwk.test", phone: "0899999999", position: "ครูชำนาญการ" },
        { row: 4, name: "ครูอีเมลผิด", email: "not-an-email" },
        { row: 5, name: "ครูบทบาทผิด", email: "x@demo-cwk.test", roles: "นักการภารโรง" },
        { row: 6, name: "ซ้ำ", email: "somsri@demo-cwk.test" },
      ],
    });
    expect(r.created).toBe(1);
    expect(r.updated).toBe(1);
    expect(r.errors.map((e) => e.row)).toEqual([4, 5, 6]);
    expect(r.errors[1].message).toMatch(/ไม่รู้จักบทบาท/);

    const idx = (await adb.doc("emailIndex/somsri@demo-cwk.test").get()).data();
    const somsri = (await adb.doc(`teachers/${idx.teacherId}`).get()).data();
    expect(somsri).toMatchObject({ roles: ["homeroom", "activity_owner"], homeroomClasses: ["m1-2"], phone: "0811112222", department: "คณิตศาสตร์", active: true });
    expect(somsri.authUids).toContain("uid-google-somsri");
    expect((await aauth.getUser("uid-google-somsri")).customClaims).toMatchObject({ tid: idx.teacherId, hc: ["m1-2"] });

    const ownerDoc = (await adb.doc("teachers/t-owner").get()).data();
    expect(ownerDoc).toMatchObject({ roles: ["activity_owner", "homeroom"], homeroomClasses: ["m1-1"], phone: "0899999999", position: "ครูชำนาญการ" });
    expect((await adb.doc("classes/m1-2").get()).get("advisors")).toEqual([{ id: idx.teacherId, name: "นางสาวสมศรี ใจดี" }]);
  });

  it("ครูที่ไม่ใช่ผู้ดูแลระบบนำเข้าหรือกำหนดครูที่ปรึกษาไม่ได้", async () => {
    await expectError(owner.call("importTeachers", { rows: [{ name: "ก", email: "k@demo-cwk.test" }] }), /ไม่มีสิทธิ์/);
    await expectError(owner.call("setClassAdvisors", { classId: "m1-2", teacherIds: ["t-owner"] }), /ไม่มีสิทธิ์/);
  });

  it("กำหนดครูที่ปรึกษารายห้อง: ย้ายห้องและอัปเดตสิทธิ์ทั้งสองฝั่ง", async () => {
    const somsriId = (await adb.doc("emailIndex/somsri@demo-cwk.test").get()).get("teacherId");
    await affairs.call("setClassAdvisors", { classId: "m1-2", teacherIds: ["t-owner"] });
    expect((await adb.doc("teachers/t-owner").get()).get("homeroomClasses")).toEqual(["m1-1", "m1-2"]);
    expect((await adb.doc(`teachers/${somsriId}`).get()).get("homeroomClasses")).toEqual([]);
    expect((await aauth.getUser("uid-t-owner")).customClaims.hc).toEqual(["m1-1", "m1-2"]);
    expect((await aauth.getUser("uid-google-somsri")).customClaims.hc).toEqual([]);
    const cls = (await adb.doc("classes/m1-2").get()).data();
    expect(cls.homeroomTeachers).toEqual(["t-owner"]);
    expect(cls.advisors).toEqual([{ id: "t-owner", name: "ครูผู้รับผิดชอบ" }]);
    await expectError(affairs.call("setClassAdvisors", { classId: "m1-2", teacherIds: ["no-such-teacher"] }), /ไม่พบครู/);
  });

  it("แก้ไขบัญชีครูพร้อมเบอร์โทร/กลุ่มสาระ และปิดบัญชีแล้วรายชื่อครูที่ปรึกษาของห้องอัปเดต", async () => {
    await affairs.call("upsertTeacher", {
      id: "t-owner", name: "ครูผู้รับผิดชอบ", email: "t-owner@demo-cwk.test", roles: ["activity_owner", "homeroom"],
      homeroomClasses: ["m1-1", "m1-2"], phone: "089 999 9999", department: "สังคมศึกษาฯ", active: true,
    });
    expect((await adb.doc("teachers/t-owner").get()).data()).toMatchObject({ phone: "0899999999", department: "สังคมศึกษาฯ" });
    await expectError(
      affairs.call("upsertTeacher", { id: "t-owner", name: "ครูผู้รับผิดชอบ", email: "t-owner@demo-cwk.test", roles: ["homeroom"], phone: "โทรหาได้" }),
      /เบอร์โทรศัพท์ไม่ถูกต้อง/,
    );
    const somsriId = (await adb.doc("emailIndex/somsri@demo-cwk.test").get()).get("teacherId");
    await affairs.call("upsertTeacher", { id: somsriId, name: "นางสาวสมศรี ใจดี", email: "somsri@demo-cwk.test", roles: ["homeroom"], homeroomClasses: ["m1-2"], active: false });
    expect((await adb.doc("classes/m1-2").get()).get("advisors")).toEqual([{ id: "t-owner", name: "ครูผู้รับผิดชอบ" }]);
  });

  it("ห้องไม่หาย: เลขไทยนำเข้าได้ ห้องที่พิมพ์ผิดแก้ด้วยการนำเข้าซ้ำแล้วห้องว่างหายไป และเพิ่มห้องใหม่ด้วยการกำหนดครูที่ปรึกษา", async () => {
    const row = (over) => ({ row: 2, studentId: "๗๐๐๐๑", gradeLevel: "ม.๕", room: "๙", number: "๑", prefix: "ด.ญ.", firstName: "เลขไทย", lastName: "ทดสอบ", birthDate: "๐๒/๑๑/๒๕๕๒", ...over });
    const imp = await affairs.call("importStudents", { rows: [row()] });
    expect(imp).toMatchObject({ created: 1, moved: 0, errors: [] });
    expect((await adb.doc("students/70001").get()).data()).toMatchObject({ classId: "m5-9", gradeLevel: 5, room: 9, number: 1 });
    expect((await adb.doc("classes/m5-9").get()).get("studentCount")).toBe(1);
    // นักเรียนพิมพ์รหัสด้วยแป้นเลขไทยบนมือถือได้
    const anon = await clientFor();
    await anon.call("studentLogin", { studentId: "๗๐๐๐๑", birthDate: "02/11/2552" });

    // เดิมห้อง "1/3" ถูกอ่านเป็นห้อง 13 → นักเรียนไปอยู่ห้องที่ไม่มีจริง
    await affairs.call("importStudents", { rows: [row({ studentId: "70002", room: 13, number: 2, firstName: "ห้องผิด" })] });
    expect((await adb.doc("classes/m5-13").get()).get("studentCount")).toBe(1);
    // นักเรียนเข้าระบบตอนอยู่ห้องผิด: token ไม่ฝังห้อง (ห้องมาจากบัญชี จึงเปลี่ยนตามได้)
    const { token } = await (await clientFor()).call("studentLogin", { studentId: "70002", birthDate: "02/11/2552" });
    expect(JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).claims).toBeUndefined();
    const stuNew = await clientFor(token);
    expect((await stuNew.auth.currentUser.getIdTokenResult()).claims).toMatchObject({ classId: "m5-13", grade: 5 });
    // เซสชันแบบเดิม (ก่อนรุ่นนี้) ที่ฝังห้องไว้ใน token
    const stuOld = await clientFor(await aauth.createCustomToken("stu_70002", { roles: ["student"], sid: "70002", classId: "m5-13", grade: 5 }));
    // นำเข้าไฟล์ที่แก้แล้ว → ย้ายกลับห้องที่ถูก และห้องที่ผิดถูกลบออกจากรายการ
    const fix = await affairs.call("importStudents", { rows: [row({ studentId: "70002", number: 2, firstName: "ห้องผิด" })] });
    expect(fix).toMatchObject({ updated: 1, moved: 1, errors: [] });
    expect((await aauth.getUser("stu_70002")).customClaims).toMatchObject({ classId: "m5-9", grade: 5 });
    // นักเรียนที่กำลังใช้งาน: รีเฟรช token ได้ห้องใหม่ทันที ไม่ต้องออกจากระบบ
    expect((await stuNew.auth.currentUser.getIdTokenResult(true)).claims).toMatchObject({ classId: "m5-9", grade: 5 });
    // เซสชันแบบเดิมรีเฟรชแล้วยังเป็นห้องเดิม → แอปขอ token ใหม่จากเซิร์ฟเวอร์
    expect((await stuOld.auth.currentUser.getIdTokenResult(true)).claims.classId).toBe("m5-13");
    const renewed = await clientFor((await stuOld.call("renewStudentToken", {})).token);
    expect((await renewed.auth.currentUser.getIdTokenResult()).claims).toMatchObject({ sid: "70002", classId: "m5-9", grade: 5 });
    await expectError(affairs.call("renewStudentToken", {}), /สิทธิ์/);
    await expectError((await clientFor()).call("renewStudentToken", {}));
    expect((await adb.doc("classes/m5-13").get()).exists).toBe(false);
    expect((await adb.doc("classes/m5-9").get()).get("studentCount")).toBe(2);

    // เพิ่มห้องที่ยังไม่มีนักเรียน (ม.5/8) ด้วยการกำหนดครูที่ปรึกษา → ห้องแสดงในระบบ
    await affairs.call("setClassAdvisors", { classId: "m5-8", teacherIds: ["t-owner"] });
    expect((await adb.doc("classes/m5-8").get()).data()).toMatchObject({ label: "ม.5/8", advisors: [{ id: "t-owner", name: "ครูผู้รับผิดชอบ" }] });
    expect((await aauth.getUser("uid-t-owner")).customClaims.hc).toEqual(["m1-1", "m1-2", "m5-8"]);
    // เอาครูออกจากห้องที่ไม่มีนักเรียน → ห้องว่างหายไป · ห้องที่มีนักเรียนยังอยู่แม้ไม่มีครูที่ปรึกษา
    await affairs.call("setClassAdvisors", { classId: "m5-8", teacherIds: [] });
    expect((await adb.doc("classes/m5-8").get()).exists).toBe(false);
    await affairs.call("setClassAdvisors", { classId: "m5-9", teacherIds: ["t-owner"] });
    await affairs.call("setClassAdvisors", { classId: "m5-9", teacherIds: [] });
    expect((await adb.doc("classes/m5-9").get()).data()).toMatchObject({ studentCount: 2, advisors: [] });
    expect((await adb.doc("teachers/t-owner").get()).get("homeroomClasses")).toEqual(["m1-1", "m1-2"]);
  }, 120_000);
});

describe("รีเซ็ตรหัสผ่านครูที่ปรึกษา", () => {
  const mail = (id) => `${id}@demo-cwk.test`;
  const login = async (id, password) => {
    const c = await clientFor();
    await signInWithEmailAndPassword(c.auth, mail(id), password);
    return c;
  };
  const allMail = async () => (await (await fetch("http://127.0.0.1:9099/emulator/v1/projects/demo-cwk-activity/oobCodes")).json()).oobCodes ?? [];
  const before = new Set(); // อีเมลจากการรันครั้งก่อนยังค้างอยู่ในระบบจำลอง
  beforeAll(async () => (await allMail()).forEach((x) => before.add(x.oobCode)));
  /** อีเมลตั้งรหัสผ่านที่ส่งถึงครูคนนี้ในรอบนี้ */
  const mailed = async (id) => (await allMail()).filter((x) => !before.has(x.oobCode) && x.requestType === "PASSWORD_RESET" && x.email === mail(id));

  it("เปลี่ยนรหัสของครูที่เลือก ส่งอีเมล คืนรหัสชั่วคราวครั้งเดียว และครูต้องตั้งรหัสใหม่", async () => {
    await seedTeacher("t-pw1", { roles: ["homeroom"], homeroomClasses: ["m2-1"], name: "ครูหนึ่ง" });
    await aauth.updateUser("uid-t-pw1", { password: "old-password-1" });
    await artdb.ref("presence/uid-t-pw1/s1").set({ deviceId: "d1", online: true });
    // ครูที่นำเข้าจาก Excel แต่ยังไม่เคยเข้าระบบ: ยังไม่มีบัญชี Auth
    await adb.doc("teachers/t-pw2").set({ name: "ครูสอง", email: mail("t-pw2"), roles: ["homeroom"], homeroomClasses: ["m2-2"], active: true, authUids: [], maxDevices: null });
    await adb.doc(`emailIndex/${mail("t-pw2")}`).set({ type: "teacher", teacherId: "t-pw2" });
    await adb.doc("teachers/t-pw3").set({ name: "ครูปิดบัญชี", email: mail("t-pw3"), roles: ["homeroom"], homeroomClasses: [], active: false, authUids: [], maxDevices: null });

    const { rows } = await affairs.call("resetTeacherPasswords", { teacherIds: ["t-pw1", "t-pw2", "t-pw3", "t-pw1"], email: true, tempPassword: true });
    expect(rows).toHaveLength(3);
    const [one, two, off] = rows;
    expect(one).toMatchObject({ id: "t-pw1", ok: true, name: "ครูหนึ่ง", email: mail("t-pw1"), homeroomClasses: ["m2-1"], mail: "sent" });
    expect(two).toMatchObject({ id: "t-pw2", ok: true, mail: "sent" });
    expect(one.password).toMatch(/^[a-z]{5}-\d{5}$/);
    expect(two.password).not.toBe(one.password);
    expect(off).toMatchObject({ ok: false, error: "บัญชีนี้ปิดการใช้งานอยู่" });
    expect(off.password).toBeUndefined();
    expect(await mailed("t-pw1")).toHaveLength(1);
    expect(await mailed("t-pw2")).toHaveLength(1);
    expect(await mailed("t-pw3")).toHaveLength(0);

    // รหัสเดิมใช้ไม่ได้ และเครื่องที่เปิดค้างถูกออกจากระบบ
    await expect(login("t-pw1", "old-password-1")).rejects.toMatchObject({ code: expect.stringMatching(/wrong-password|invalid-credential/) });
    expect((await artdb.ref("presence/uid-t-pw1").get()).exists()).toBe(false);

    // รหัสชั่วคราวไม่ถูกเก็บไว้ในฐานข้อมูลหรือประวัติการใช้งาน
    const audit = (await adb.collection("auditLogs").where("action", "==", "reset_teacher_passwords").get()).docs.map((x) => x.data());
    expect(audit.at(-1).after).toEqual({ teacherIds: ["t-pw1", "t-pw2"], tempPassword: true, emailed: 2, failed: 1 });
    const saved = JSON.stringify([audit, (await adb.collection("teachers").get()).docs.map((x) => x.data())]);
    expect(saved).not.toContain(one.password);
    expect(saved).not.toContain(two.password);

    // เข้าด้วยรหัสชั่วคราว → ระบบให้ตั้งรหัสใหม่ จนกว่าจะตั้ง
    const c = await login("t-pw1", one.password);
    expect(await c.call("resolveLogin")).toMatchObject({ type: "teacher", newPassword: true });
    expect(await c.call("resolveLogin")).toMatchObject({ newPassword: true });
    await updatePassword(c.auth.currentUser, "my-own-password");
    expect(await c.call("resolveLogin")).toMatchObject({ newPassword: false });
    expect((await adb.doc("teachers/t-pw1").get()).get("passwordReset")).toMatchObject({ temp: false, by: expect.any(String) });
    expect(await (await login("t-pw1", "my-own-password")).call("resolveLogin")).toMatchObject({ newPassword: false });

    // ครูที่ไม่เคยมีบัญชี: เข้าได้และมีสิทธิ์ครบ · ตั้งรหัสจากลิงก์ในอีเมลแล้วไม่ถูกถามซ้ำ
    const [link] = await mailed("t-pw2");
    const fresh = await clientFor();
    await confirmPasswordReset(fresh.auth, link.oobCode, "from-email-link");
    const c2 = await login("t-pw2", "from-email-link");
    expect((await c2.auth.currentUser.getIdTokenResult()).claims).toMatchObject({ tid: "t-pw2", hc: ["m2-2"], roles: ["homeroom"] });
    expect(await c2.call("resolveLogin")).toMatchObject({ type: "teacher", newPassword: false });
  });

  it("ส่งอีเมลอย่างเดียว: รหัสเดิมยังใช้ได้จนกว่าครูจะตั้งใหม่ และไม่มีรหัสชั่วคราว", async () => {
    await seedTeacher("t-pw4", { roles: ["homeroom"], homeroomClasses: ["m2-3"], name: "ครูสี่" });
    await aauth.updateUser("uid-t-pw4", { password: "still-works" });
    const { rows } = await affairs.call("resetTeacherPasswords", { teacherIds: ["t-pw4"], email: true });
    expect(rows).toEqual([{ id: "t-pw4", ok: true, name: "ครูสี่", email: mail("t-pw4"), homeroomClasses: ["m2-3"], mail: "sent" }]);
    expect(await (await login("t-pw4", "still-works")).call("resolveLogin")).toMatchObject({ newPassword: false });
    expect(await mailed("t-pw4")).toHaveLength(1);
  });

  it("เฉพาะผู้ดูแลระบบ รีเซ็ตของตนเองที่นี่ไม่ได้ และต้องเลือกวิธี", async () => {
    await expectError(owner.call("resetTeacherPasswords", { teacherIds: ["t-pw4"], email: true }), /ไม่มีสิทธิ์/);
    await expectError((await clientFor()).call("resetTeacherPasswords", { teacherIds: ["t-pw4"], email: true }));
    const self = (await affairs.auth.currentUser.getIdTokenResult()).claims.tid;
    await expectError(affairs.call("resetTeacherPasswords", { teacherIds: ["t-pw4", self], tempPassword: true }), /ของตนเอง/);
    await expectError(affairs.call("resetTeacherPasswords", { teacherIds: ["t-pw4"] }), /เลือกอย่างน้อย 1 วิธี/);
    await login("t-pw4", "still-works"); // คำขอที่ถูกปฏิเสธไม่เปลี่ยนรหัสของใคร
  });
});

describe("อีเมลของผู้ใช้: เพิ่ม แก้ไข และยืนยัน", () => {
  const OOB = "http://127.0.0.1:9099/emulator/v1/projects/demo-cwk-activity/oobCodes";
  const claimsOf = async (uid) => (await aauth.getUser(uid)).customClaims ?? {};
  const userOf = (email) => aauth.getUserByEmail(email).catch(() => null);
  const idxOf = async (email) => (await adb.doc(`emailIndex/${email}`).get()).data() ?? null;
  const login = async (email, password) => {
    const c = await clientFor();
    await signInWithEmailAndPassword(c.auth, email, password);
    return c;
  };
  /** ทำแบบเดียวกับแอป: ใช้ token ที่ได้สั่งส่งอีเมลยืนยัน แล้วคืนรหัสในลิงก์ */
  const sendMail = async ({ token, email }) => {
    const c = await clientFor(token);
    await sendEmailVerification(c.auth.currentUser);
    const code = (await (await fetch(OOB)).json()).oobCodes.filter((x) => x.requestType === "VERIFY_EMAIL" && x.email === email).at(-1).oobCode;
    return { c, click: () => applyActionCode(c.auth, code) };
  };
  const studentClient = async (id) => {
    const { token } = await (await clientFor()).call("studentLogin", { studentId: id, birthDate: "2012-05-20" });
    return clientFor(token);
  };
  /** ย้อนเวลาส่งล่าสุด ให้ส่งใหม่ได้โดยไม่ต้องรอ */
  const skipWait = (path) => adb.doc(path).update({ "emailPending.sentAt": 0 });

  it("นักเรียนเพิ่มและเปลี่ยนอีเมล มีผลเมื่อกดลิงก์ยืนยันแล้วเท่านั้น", async () => {
    await seedStudent("71001", "m2-5", 1);
    await seedStudent("71002", "m2-5", 2);
    const me = await studentClient("71001");
    const other = await studentClient("71002");
    expect(await me.call("confirmEmail")).toEqual({ status: "none" });
    await expectError(me.call("startEmailVerification", {}), /กรอกอีเมล/);
    await expectError(me.call("startEmailVerification", { email: "ไม่ใช่อีเมล" }), /อีเมลไม่ถูกต้อง/);

    const sent = await me.call("startEmailVerification", { email: "Kid.One@mail.test" });
    expect(sent).toMatchObject({ status: "pending", email: "kid.one@mail.test", token: expect.any(String) });
    const { c, click } = await sendMail(sent);
    // บัญชีชั่วคราวไม่มีสิทธิ์ใด ๆ และอีเมลยังไม่มีผล
    expect(c.auth.currentUser.uid).toBe("verify_s_71001");
    expect(await claimsOf("verify_s_71001")).toEqual({});
    await expectError(c.call("getStudentCards", {}));
    expect(await me.call("confirmEmail")).toEqual({ status: "pending", email: "kid.one@mail.test" });
    expect((await adb.doc("students/71001").get()).get("personalEmail")).toBeNull();
    expect(await idxOf("kid.one@mail.test")).toBeNull();
    await expectError(me.call("startEmailVerification", { email: "kid.one@mail.test" }), /รออีก \d+ วินาที/);

    await click();
    expect(await me.call("confirmEmail")).toEqual({ status: "verified", email: "kid.one@mail.test" });
    const saved = (await adb.doc("students/71001").get()).data();
    expect(saved).toMatchObject({ personalEmail: "kid.one@mail.test", verifiedEmails: ["kid.one@mail.test"] });
    expect(saved.emailPending).toBeUndefined();
    expect(await idxOf("kid.one@mail.test")).toEqual({ type: "student", studentId: "71001" });
    expect(await userOf("kid.one@mail.test")).toBeNull(); // ลบบัญชีชั่วคราวแล้ว
    expect(await me.call("startEmailVerification", { email: "kid.one@mail.test" })).toEqual({ status: "verified", email: "kid.one@mail.test" });

    // คนอื่นใช้อีเมลเดียวกันไม่ได้
    await expectError(other.call("startEmailVerification", { email: "kid.one@mail.test" }), /ถูกใช้กับบัญชีอื่น/);

    // เปลี่ยนอีเมล: อีเมลเดิมใช้ได้จนกว่าจะยืนยันอีเมลใหม่ แล้วคืนให้คนอื่นใช้ได้
    const next = await sendMail(await me.call("startEmailVerification", { email: "kid.new@mail.test" }));
    expect((await adb.doc("students/71001").get()).get("personalEmail")).toBe("kid.one@mail.test");
    await next.click();
    await me.call("confirmEmail");
    expect((await adb.doc("students/71001").get()).get("personalEmail")).toBe("kid.new@mail.test");
    expect(await idxOf("kid.one@mail.test")).toBeNull();
    expect(await other.call("startEmailVerification", { email: "kid.one@mail.test" })).toMatchObject({ status: "pending" });
  });

  it("เลิกรอ ลิงก์ของคำขอเก่าใช้ไม่ได้ จำกัดจำนวนครั้ง และยืนยันอีเมลโรงเรียนได้", async () => {
    await seedStudent("71003", "m2-5", 3);
    await adb.doc("students/71003").update({ schoolEmail: "71003@school.test" });
    await adb.doc("emailIndex/71003@school.test").set({ type: "student", studentId: "71003" });
    const me = await studentClient("71003");
    const old = await sendMail(await me.call("startEmailVerification", { email: "typo@mail.test" }));
    expect(await me.call("confirmEmail", { cancel: true })).toMatchObject({ status: "none" });
    await expect(old.click()).rejects.toThrow();
    expect(await userOf("typo@mail.test")).toBeNull();

    // ไม่ระบุอีเมล = ยืนยันอีเมลที่มีอยู่
    const school = await me.call("startEmailVerification", {});
    expect(school).toMatchObject({ status: "pending", email: "71003@school.test" });
    await (await sendMail(school)).click();
    expect(await me.call("confirmEmail")).toMatchObject({ status: "verified" });
    expect((await adb.doc("students/71003").get()).data()).toMatchObject({ personalEmail: null, verifiedEmails: ["71003@school.test"] });
    // เพิ่มอีเมลส่วนตัวแล้ว อีเมลโรงเรียนยังถือว่ายืนยันแล้ว
    await (await sendMail(await me.call("startEmailVerification", { email: "extra@mail.test" }))).click();
    await me.call("confirmEmail");
    expect((await adb.doc("students/71003").get()).data()).toMatchObject({ personalEmail: "extra@mail.test", verifiedEmails: ["71003@school.test", "extra@mail.test"] });

    await adb.doc("students/71003").update({ emailSends: { since: Date.now(), count: 10 } });
    await expectError(me.call("startEmailVerification", { email: "more@mail.test" }), /ไม่เกิน 10 ครั้ง/);
    // บัญชีชั่วคราวหมดอายุและถูกลบไปแล้ว
    await adb.doc("students/71003").update({ emailPending: { address: "gone@mail.test", sentAt: 1 } });
    expect(await me.call("confirmEmail")).toMatchObject({ status: "expired" });
    expect((await adb.doc("students/71003").get()).get("emailPending")).toBeUndefined();
  });

  it("ครูยืนยันอีเมลที่ใช้เข้าสู่ระบบ แล้วเปลี่ยนเป็นอีเมลใหม่โดยใช้รหัสผ่านเดิม", async () => {
    await affairs.call("upsertTeacher", { name: "ครูอีเมล", email: "old@mail.test", roles: ["homeroom"], homeroomClasses: ["m2-6"], password: "same-password-1" });
    const { teacherId } = await idxOf("old@mail.test");
    const doc = async () => (await adb.doc(`teachers/${teacherId}`).get()).data();
    const t = await login("old@mail.test", "same-password-1");
    await t.call("resolveLogin");
    await t.auth.currentUser.getIdToken(true);
    expect((await doc()).verifiedEmails).toBeUndefined();

    // ยืนยันอีเมลปัจจุบัน ไม่ต้องเข้าสู่ระบบใหม่
    await (await sendMail(await t.call("startEmailVerification", {}))).click();
    expect(await t.call("confirmEmail")).toEqual({ status: "verified", email: "old@mail.test" });
    expect(await doc()).toMatchObject({ email: "old@mail.test", verifiedEmails: ["old@mail.test"] });

    // เปลี่ยนอีเมล
    const change = await sendMail(await t.call("startEmailVerification", { email: "new@mail.test" }));
    expect((await doc()).email).toBe("old@mail.test");
    await login("old@mail.test", "same-password-1");
    await change.click();
    const r = await t.call("confirmEmail");
    expect(r).toMatchObject({ status: "verified", email: "new@mail.test", token: expect.any(String) });
    expect(await doc()).toMatchObject({ email: "new@mail.test", verifiedEmails: ["new@mail.test"], previousEmails: ["old@mail.test"], homeroomClasses: ["m2-6"] });
    expect(await idxOf("old@mail.test")).toBeNull();
    expect(await idxOf("new@mail.test")).toEqual({ type: "teacher", teacherId });
    // เครื่องนี้ใช้ต่อได้ด้วย token ใหม่ · เข้าใหม่ด้วยอีเมลใหม่และรหัสเดิม
    const same = await clientFor(r.token);
    expect((await same.auth.currentUser.getIdTokenResult()).claims).toMatchObject({ tid: teacherId, hc: ["m2-6"], email: "new@mail.test" });
    expect(await same.call("resolveLogin")).toMatchObject({ type: "teacher" });
    expect(await (await login("new@mail.test", "same-password-1")).call("resolveLogin")).toMatchObject({ type: "teacher" });
    await expect(login("old@mail.test", "same-password-1")).rejects.toThrow();

    // นำเข้าไฟล์ Excel เดิมที่ยังเป็นอีเมลเก่า: ไม่สร้างครูซ้ำและไม่ย้อนอีเมล · อีเมลเก่าแต่คนละชื่อ = ครูคนใหม่
    const again = await affairs.call("importTeachers", { rows: [{ row: 2, name: "ครู อีเมล", email: "old@mail.test", roles: "", homeroomClasses: "" }] });
    expect(again).toMatchObject({ created: 0, updated: 1, errors: [] });
    expect((await doc()).email).toBe("new@mail.test");
    const taken = await affairs.call("importTeachers", { rows: [{ row: 2, name: "ครูคนใหม่", email: "old@mail.test", roles: "ครูผู้รับผิดชอบกิจกรรม", homeroomClasses: "" }] });
    expect(taken).toMatchObject({ created: 1, updated: 0, errors: [] });
    expect((await doc()).name).toBe("ครู อีเมล");
  });

  it("สมัครบัญชีด้วยอีเมลของครูที่ยังไม่เคยเข้าระบบ ไม่ได้สิทธิ์ครู จนกว่าจะพิสูจน์ว่าเป็นเจ้าของอีเมล", async () => {
    await affairs.call("importTeachers", { rows: [{ row: 2, name: "ครูยังไม่เข้า", email: "fresh@mail.test", roles: "ผู้ดูแลระบบ", homeroomClasses: "" }] });
    const intruder = await clientFor();
    await createUserWithEmailAndPassword(intruder.auth, "fresh@mail.test", "intruder-pass");
    const uid = intruder.auth.currentUser.uid;
    await expectError(intruder.call("resolveLogin"), /ยืนยันว่าเป็นเจ้าของอีเมล/);
    expect(await claimsOf(uid)).toEqual({});
    // ผู้ดูแลระบบบันทึกครูคนนี้อีกครั้ง หรือส่งอีเมลตั้งรหัส ก็ยังไม่ให้สิทธิ์บัญชีนั้น
    await affairs.call("importTeachers", { rows: [{ row: 2, name: "ครูยังไม่เข้า", email: "fresh@mail.test", roles: "", homeroomClasses: "" }] });
    const { teacherId } = await idxOf("fresh@mail.test");
    await affairs.call("resetTeacherPasswords", { teacherIds: [teacherId], email: true });
    expect(await claimsOf(uid)).toEqual({});
    expect((await adb.doc(`teachers/${teacherId}`).get()).get("authUids")).toEqual([]);
    // เจ้าของตัวจริงตั้งรหัสใหม่จากอีเมล: รหัสของผู้บุกรุกใช้ไม่ได้ และครูได้สิทธิ์
    const { oobCode } = (await (await fetch(OOB)).json()).oobCodes.filter((x) => x.requestType === "PASSWORD_RESET" && x.email === "fresh@mail.test").at(-1);
    await confirmPasswordReset(intruder.auth, oobCode, "real-owner-pass");
    await expect(login("fresh@mail.test", "intruder-pass")).rejects.toThrow();
    expect(await (await login("fresh@mail.test", "real-owner-pass")).call("resolveLogin")).toMatchObject({ type: "teacher", roles: ["admin"] });
    expect((await adb.doc(`teachers/${teacherId}`).get()).get("verifiedEmails")).toEqual(["fresh@mail.test"]);
  });

  it("บัญชีชั่วคราวที่รอยืนยันไม่ได้สิทธิ์ครู แม้ผู้ดูแลระบบจะเพิ่มครูด้วยอีเมลนั้นภายหลัง", async () => {
    await seedStudent("71004", "m2-5", 4);
    const me = await studentClient("71004");
    const { c } = await sendMail(await me.call("startEmailVerification", { email: "later@mail.test" }));
    await adb.doc("teachers/t-later").set({ name: "ครูมาทีหลัง", email: "later@mail.test", roles: ["admin"], homeroomClasses: [], active: true, authUids: [], maxDevices: null });
    await adb.doc("emailIndex/later@mail.test").set({ type: "teacher", teacherId: "t-later" });
    await expectError(c.call("resolveLogin"), /เข้าสู่ระบบอีกครั้ง/);
    expect(await userOf("later@mail.test")).toBeNull();

    await adb.doc("emailIndex/later@mail.test").delete();
    await skipWait("students/71004");
    await sendMail(await me.call("startEmailVerification", { email: "later@mail.test" }));
    await affairs.call("upsertTeacher", { name: "ครูมาทีหลังสอง", email: "later@mail.test", roles: ["activity_owner"], homeroomClasses: [], password: "admin-given-1" });
    expect((await userOf("later@mail.test")).uid).not.toMatch(/^verify_/);
    expect(await me.call("confirmEmail")).toMatchObject({ status: "expired" });
    expect((await adb.doc("students/71004").get()).get("personalEmail")).toBeNull();
  });
});

describe("กลุ่มเป้าหมายและครูผู้รับผิดชอบหลายคน", () => {
  const base = (over = {}) => ({
    name: "กิจกรรมกลุ่มเป้าหมาย",
    type: "อบรมคุณธรรม",
    semesterId: SEM,
    start: new Date(now + 5 * 86_400_000).toISOString(),
    end: new Date(now + 5 * 86_400_000 + 60 * MIN).toISOString(),
    location: LOC,
    radiusM: 30,
    modes: ["A"],
    hours: 1,
    ...over,
  });

  it("ยังไม่มีห้องในระบบ: เลือกทั้งระดับชั้นบันทึกฉบับร่างได้ เผยแพร่ไม่ได้ และเติมห้องอัตโนมัติเมื่อนำเข้านักเรียน", async () => {
    const r = await affairs.call("upsertActivity", base({ name: "ปฐมนิเทศ ม.3", targetSpec: { grades: [3] }, owners: ["t-owner"], status: "draft" }));
    let a = (await adb.doc(`activities/${r.id}`).get()).data();
    expect(a).toMatchObject({ targets: [], targetStudents: [], targetCount: 0, targetGrades: [3], targetLabel: "ม.3 ทั้งระดับ" });
    await expectError(
      affairs.call("upsertActivity", base({ id: r.id, name: "ปฐมนิเทศ ม.3", targetSpec: { grades: [3] }, owners: ["t-owner"], status: "published" })),
      /ยังไม่มีนักเรียนในระบบ/,
    );
    await expectError(affairs.call("setActivityStatus", { id: r.id, action: "publish" }), /ยังไม่มีนักเรียนกลุ่มเป้าหมาย/);
    await expectError(affairs.call("upsertActivity", base({ targetSpec: {}, owners: ["t-owner"] })), /กรุณาเลือกกลุ่มเป้าหมาย/);

    const imp = await affairs.call("importStudents", {
      rows: [
        { row: 2, studentId: "30001", gradeLevel: 3, room: 1, number: 1, firstName: "สมชาย", lastName: "ทดสอบ", birthDate: "01/02/2554" },
        { row: 3, studentId: "30002", gradeLevel: 3, room: 2, number: 1, firstName: "สมหญิง", lastName: "ทดสอบ", birthDate: "02/03/2554" },
      ],
    });
    expect(imp.created).toBe(2);
    expect(imp.activitiesSynced).toBeGreaterThanOrEqual(1);
    a = (await adb.doc(`activities/${r.id}`).get()).data();
    expect(a.targets).toEqual(["m3-1", "m3-2"]);
    expect(a.targetCount).toBe(2);
    await affairs.call("setActivityStatus", { id: r.id, action: "publish" });
    expect((await adb.doc(`activities/${r.id}`).get()).get("status")).toBe("published");
  }, 120_000);

  it("กลุ่มนักเรียนตั้งล่วงหน้า + ครูผู้รับผิดชอบหลายคน และแก้กลุ่มแล้วกิจกรรมอัปเดตตาม", async () => {
    const co = await seedTeacher("t-co", { roles: ["activity_owner"], name: "ครูร่วม" });
    const other = await seedTeacher("t-other", { roles: ["activity_owner"], name: "ครูอื่น" });
    await expectError(owner.call("saveStudentGroup", { name: "ทุกคน", spec: { all: true } }), /ไม่มีสิทธิ์/);
    await expectError(affairs.call("saveStudentGroup", { name: "นักกีฬา", spec: { students: ["10003", "99999"] } }), /ไม่พบรหัสนักเรียนในระบบ: 99999/);
    await expectError(affairs.call("saveStudentGroup", { name: "ว่าง", spec: {} }), /กรุณาเลือกสมาชิกของกลุ่ม/);
    const g = await affairs.call("saveStudentGroup", { name: "นักกีฬา", description: "ทีมฟุตบอล", spec: { students: ["10003"] } });
    expect(g.studentCount).toBe(1);
    await expectError(affairs.call("saveStudentGroup", { name: "นักกีฬา", spec: { all: true } }), /มีกลุ่มชื่อ/);

    const p = await affairs.call("previewTargets", { spec: { classes: ["m1-1"], groups: [g.id] } });
    expect(p).toMatchObject({ targetCount: 3, classCount: 1, individualCount: 1, label: "ม.1/1 · กลุ่ม: นักกีฬา" });

    await expectError(affairs.call("upsertActivity", base({ targetSpec: { classes: ["m1-1"] }, owners: ["t-owner", "t-home-x"] })), /ไม่พบครูผู้รับผิดชอบ/);
    const r = await affairs.call("upsertActivity", base({ name: "ซ้อมกีฬาสี", targetSpec: { classes: ["m1-1"], groups: [g.id] }, owners: ["t-owner", "t-co"], status: "published" }));
    let a = (await adb.doc(`activities/${r.id}`).get()).data();
    expect(a).toMatchObject({
      targets: ["m1-1"],
      targetStudents: ["10003"],
      targetCount: 3,
      owner: "t-owner",
      owners: ["t-owner", "t-co"],
      ownerNames: ["ครูผู้รับผิดชอบ", "ครูร่วม"],
      ownerName: "ครูผู้รับผิดชอบ, ครูร่วม",
      targetLabel: "ม.1/1 · กลุ่ม: นักกีฬา",
    });

    // แก้สมาชิกกลุ่ม → กิจกรรมที่ยังไม่ปิดได้สมาชิกล่าสุด
    const g2 = await affairs.call("saveStudentGroup", { id: g.id, name: "นักกีฬา", spec: { classes: ["m1-2"] } });
    expect(g2.resynced).toBe(1);
    a = (await adb.doc(`activities/${r.id}`).get()).data();
    expect(a.targets).toEqual(["m1-1", "m1-2"]);
    expect(a.targetStudents).toEqual([]);
    await expectError(affairs.call("deleteStudentGroup", { id: g.id }), /ยังใช้ในกิจกรรมที่ยังไม่ปิด: ซ้อมกีฬาสี/);

    // ครูผู้รับผิดชอบร่วมจัดการกิจกรรมได้ ครูที่ไม่เกี่ยวข้องไม่ได้
    await expectError(other.call("setActivityStatus", { id: r.id, action: "close" }), /เฉพาะครูผู้รับผิดชอบ/);
    await co.call("setActivityStatus", { id: r.id, action: "close" });
    expect((await adb.doc(`activities/${r.id}`).get()).get("status")).toBe("closed");
    await affairs.call("deleteStudentGroup", { id: g.id });
    expect((await adb.doc(`studentGroups/${g.id}`).get()).exists).toBe(false);
  }, 120_000);
});

describe("แก้ไข เปิดอีกครั้ง และคัดลอกกิจกรรมที่ปิดแล้ว", () => {
  const DAY = 86_400_000;
  const iso = (ms) => new Date(ms).toISOString();
  const get = async (path) => (await adb.doc(path).get()).data();
  // ข้อมูลที่ฟอร์มส่งกลับมาทั้งชุด (เหมือนกดแก้ไขแล้วบันทึก)
  const form = async (id, over = {}) => {
    const a = await get(`activities/${id}`);
    return {
      id, name: a.name, type: a.type, description: a.description, semesterId: a.semesterId, start: iso(a.start.toMillis()), end: iso(a.end.toMillis()),
      location: a.location, radiusM: a.radiusM, modes: a.modes, hours: a.hours, points: a.points, targetSpec: a.targetSpec ?? { classes: a.targets, students: a.targetStudents },
      owners: a.owners ?? [a.owner], windows: a.windows, status: a.status, ...over,
    };
  };
  const past = now - 3 * DAY;
  let S;

  beforeAll(async () => {
    S = "2567-1";
    await adb.doc(`semesters/${S}`).set({ year: 2567, term: 1, label: "ภาคเรียนที่ 1/2567", startDate: "2024-05-01", endDate: "2024-10-31", requiredHours: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 }, passPercent: 80, riskMarginHours: 1, status: "active" });
    await adb.doc("classes/m4-1").set({ gradeLevel: 4, room: 1, studentCount: 4, advisors: [] });
    for (let i = 1; i <= 4; i++) await seedStudent(`4000${i}`, "m4-1", i);
    await seedActivity("ed1", { start: past, end: past + 60 * MIN, targets: ["m4-1"], hours: 2, semesterId: S });
    // 40001 อยู่ครบ · 40002 ไม่เช็กเอาต์ · 40003 อยู่ไม่ครบเกณฑ์ · 40004 ไม่มา
    const put = (sid, out, hours, points) =>
      adb.doc(`activities/ed1/attendance/${sid}`).set({ studentId: sid, studentName: sid, classId: "m4-1", number: 1, semesterId: S, checkInAt: Timestamp.fromMillis(past), checkOutAt: out ? Timestamp.fromMillis(past + 60 * MIN) : null, onTime: true, late: false, hoursEarned: hours, pointsEarned: points, flags: [] });
    await put("40001", true, 2, 5);
    await put("40002", false, 0, 0);
    await put("40003", true, 0, 5);
    const ledger = (sid, over = {}) => adb.doc(`pointsLedger/ed1_${sid}_attendance`).set({ studentId: sid, classId: "m4-1", semesterId: S, activityId: "ed1", activityName: "กิจกรรม ed1", points: 5, source: "attendance", reason: "เข้าร่วมกิจกรรม", createdAt: Timestamp.now(), createdBy: "self", exportedBatchId: null, ...over });
    await ledger("40001");
    await ledger("40003", { exportedBatchId: "batch-1" });
    await affairs.call("setActivityStatus", { id: "ed1", action: "close" });
  }, 60_000);

  it("แก้ชั่วโมงและคะแนนของกิจกรรมที่ปิดแล้ว ผลของนักเรียนปรับตาม โดยกิจกรรมยังปิดอยู่", async () => {
    expect((await get(`results/${S}_40001`)).earnedHours).toBe(2);
    await expectError(affairs.call("upsertActivity", await form("ed1", { hours: 3 })), /ระบุเหตุผล/);
    await expectError(owner.call("upsertActivity", await form("ed1", { hours: 3, reason: "แก้ชั่วโมง" })), /ไม่มีสิทธิ์/);
    await expectError(affairs.call("upsertActivity", await form("ed1", { status: "draft", reason: "แก้ชั่วโมง" })), /ฉบับร่างไม่ได้/);
    const r = await affairs.call("upsertActivity", await form("ed1", { name: "อบรมคุณธรรม ม.4", hours: 3, points: 8, reason: "กรอกชั่วโมงผิด" }));
    expect(r.recordsUpdated).toEqual({ hours: 1, points: 2 });
    expect(await get("activities/ed1")).toMatchObject({ status: "closed", name: "อบรมคุณธรรม ม.4", hours: 3, points: 8, targets: ["m4-1"] });
    expect(await get("activities/ed1/attendance/40001")).toMatchObject({ hoursEarned: 3, pointsEarned: 8 });
    expect(await get("activities/ed1/attendance/40002")).toMatchObject({ hoursEarned: 0, flags: ["no_checkout"] });
    expect(await get("activities/ed1/attendance/40003")).toMatchObject({ hoursEarned: 0, pointsEarned: 8 });
    // ยังไม่ส่งออก: แก้รายการเดิม · ส่งออกแล้ว: รายการเดิมคงอยู่ เพิ่มเฉพาะส่วนต่างให้ส่งรอบหน้า
    expect(await get("pointsLedger/ed1_40001_attendance")).toMatchObject({ points: 8, activityName: "อบรมคุณธรรม ม.4" });
    expect(await get("pointsLedger/ed1_40003_attendance")).toMatchObject({ points: 5, exportedBatchId: "batch-1" });
    const fix = await adb.collection("pointsLedger").where("studentId", "==", "40003").where("source", "==", "correction").get();
    expect(fix.docs.map((d) => [d.get("points"), d.get("exportedBatchId")])).toEqual([[3, null]]);
    expect(await get(`results/${S}_40001`)).toMatchObject({ earnedHours: 3, points: 8, status: "pass" });
    expect((await get(`results/${S}_40003`)).points).toBe(8);
    const logs = await adb.collection("auditLogs").where("target", "==", "activities/ed1").where("action", "==", "update_activity").get();
    expect(logs.docs.map((d) => [d.get("reason"), d.get("before.hours"), d.get("after.hours")])).toEqual([["กรอกชั่วโมงผิด", 2, 3]]);
  }, 60_000);

  it("เปิดอีกครั้งหลังเลยเวลา: ครูบันทึกย้อนหลังได้ชั่วโมงครบ แล้วปิดใหม่", async () => {
    await expectError(owner.call("setActivityStatus", { id: "ed1", action: "reopen", reason: "ลืมเช็กเอาต์", keepOpenDays: 1 }), /เฉพาะฝ่ายกิจการนักเรียน/);
    await expectError(affairs.call("setActivityStatus", { id: "ed1", action: "reopen", keepOpenDays: 1 }), /ระบุเหตุผล/);
    await expectError(affairs.call("setActivityStatus", { id: "ed1", action: "reopen", reason: "ลืมเช็กเอาต์" }), /เลยเวลาเช็กเอาต์.*เปลี่ยนวันเวลา/);
    const r = await affairs.call("setActivityStatus", { id: "ed1", action: "reopen", reason: "ลืมเช็กเอาต์", keepOpenDays: 1 });
    expect(r.reopenUntil).toBeGreaterThan(Date.now() + DAY - 1);
    const a = await get("activities/ed1");
    expect(a).toMatchObject({ status: "published", reopenedBy: "t-affairs" });
    expect(a.closedAt).toBeUndefined();
    expect(a.reopenUntil.toMillis()).toBe(r.reopenUntil);
    expect((await get("activities/ed1/attendance/40002")).flags).toEqual([]);
    // ครูผู้รับผิดชอบบันทึกแทนได้ เวลาที่บันทึกคือเวลาของกิจกรรม
    await owner.call("teacherCheckIn", { activityId: "ed1", kind: "out", studentId: "40002", reason: "มือถือแบตหมด" });
    expect(await get("activities/ed1/attendance/40002")).toMatchObject({ hoursEarned: 3, presencePercent: 100, flags: ["manual", "backdated"] });
    await owner.call("teacherCheckIn", { activityId: "ed1", kind: "in", studentId: "40004", reason: "ลงชื่อในกระดาษ" });
    await owner.call("teacherCheckIn", { activityId: "ed1", kind: "out", studentId: "40004", reason: "ลงชื่อในกระดาษ" });
    const d4 = await get("activities/ed1/attendance/40004");
    expect(d4).toMatchObject({ onTime: true, hoursEarned: 3 });
    expect([d4.checkInAt.toMillis(), d4.checkOutAt.toMillis()]).toEqual([past, past + 60 * MIN]);
    // ลบเช็กเอาต์ของคนที่ส่งออกคะแนนไปแล้ว หักคืนครั้งเดียว แล้วบันทึกใหม่ได้คะแนนครบ
    await owner.call("editAttendance", { activityId: "ed1", studentId: "40003", action: "clear_out", reason: "บันทึกผิด" });
    await owner.call("editAttendance", { activityId: "ed1", studentId: "40003", action: "clear_out", reason: "บันทึกผิด" });
    expect((await get(`results/${S}_40003`)).points).toBe(0);
    await owner.call("teacherCheckIn", { activityId: "ed1", kind: "out", studentId: "40003", reason: "ตรวจแล้วอยู่ครบ" });
    const earned = await get("activities/ed1/attendance/40003");
    expect(earned.hoursEarned).toBe(3);
    await owner.call("setActivityStatus", { id: "ed1", action: "close" });
    expect(await get("activities/ed1")).toMatchObject({ status: "closed", reopenUntil: null, actual: { checkedIn: 4, checkedOut: 4, completed: 4 } });
    expect(await get(`results/${S}_40003`)).toMatchObject({ earnedHours: 3, points: earned.pointsEarned });
  }, 60_000);

  it("แก้แล้วเปิดอีกครั้งเป็นวันใหม่ และคงรายชื่อเดิมเมื่อแก้โดยไม่เปิด", async () => {
    await adb.doc("activities/ed1").update({ "windows.extendOutMin": 60, targetGroupNames: { gone: "กลุ่มที่ลบแล้ว" }, targetSpec: { all: false, grades: [], classes: ["m4-1"], students: [], groups: ["gone"] }, owners: ["t-left"], ownerNames: ["ครูย้าย"], owner: "t-left" });
    // กลุ่มถูกลบและครูย้ายไปแล้ว แต่ยังแก้ข้อมูลย้อนหลังได้
    await affairs.call("upsertActivity", await form("ed1", { description: "เพิ่มรายละเอียด", reason: "เพิ่มรายละเอียด" }));
    expect(await get("activities/ed1")).toMatchObject({ status: "closed", description: "เพิ่มรายละเอียด", targets: ["m4-1"], ownerNames: ["ครูย้าย"] });
    const next = { status: "published", targetSpec: { classes: ["m4-1"] }, owners: ["t-owner"], reason: "จัดรอบเก็บตก" };
    await expectError(affairs.call("upsertActivity", await form("ed1", { ...next, owners: ["t-left"] })), /ไม่พบครูผู้รับผิดชอบ ครูย้าย/);
    await expectError(affairs.call("upsertActivity", await form("ed1", next)), /เลยเวลาเช็กเอาต์/);
    const start = now + 2 * DAY;
    await affairs.call("upsertActivity", await form("ed1", { ...next, start: iso(start), end: iso(start + 60 * MIN) }));
    const a = await get("activities/ed1");
    expect(a).toMatchObject({ status: "published", reopenUntil: null, owners: ["t-owner"], windows: { extendOutMin: 0 } });
    expect(a.windowEnd.toMillis()).toBe(start + 90 * MIN);
    expect((await get("activities/ed1/attendance/40001")).hoursEarned).toBe(3); // คนที่เข้าร่วมแล้วยังนับอยู่
    const logs = await adb.collection("auditLogs").where("target", "==", "activities/ed1").where("action", "==", "activity_reopen").get();
    expect(logs.size).toBe(2);
  }, 60_000);

  it("ย้ายภาคเรียนของกิจกรรมที่ปิดแล้ว ชั่วโมงย้ายตามไปด้วย", async () => {
    await affairs.call("setActivityStatus", { id: "ed1", action: "close" });
    await affairs.call("upsertActivity", await form("ed1", { semesterId: SEM, reason: "เลือกภาคเรียนผิด" }));
    expect((await get(`results/${S}_40001`)).earnedHours).toBe(0);
    expect(await get(`results/${SEM}_40001`)).toMatchObject({ earnedHours: 3, points: 8 });
    expect((await get("activities/ed1/attendance/40001")).semesterId).toBe(SEM);
  }, 60_000);

  it("ยกเลิกแล้วเปิดอีกครั้ง และคัดลอกเป็นกิจกรรมใหม่ที่ไม่มีข้อมูลเดิมติดมา", async () => {
    await expectError(affairs.call("setActivityStatus", { id: "ed1", action: "cancel", reason: "ฝนตก" }), /ยังไม่ปิด/);
    const start = now + 3 * DAY;
    const copy = await form("ed1", { id: undefined, start: iso(start), end: iso(start + 60 * MIN), status: "draft", copiedFrom: "ed1" });
    const r = await affairs.call("upsertActivity", copy);
    expect(r.id).not.toBe("ed1");
    const a = await get(`activities/${r.id}`);
    expect(a).toMatchObject({ status: "draft", copiedFrom: "ed1", photos: [], hours: 3, points: 8, targets: ["m4-1"] });
    expect(a.actual).toBeUndefined();
    expect((await adb.collection(`activities/${r.id}/attendance`).get()).size).toBe(0);
    expect((await get(`activities/${r.id}/private/secrets`)).kioskPin).toMatch(/^\d{6}$/);

    await affairs.call("setActivityStatus", { id: r.id, action: "publish" });
    await affairs.call("setActivityStatus", { id: r.id, action: "cancel", reason: "ฝนตก" });
    expect(await get(`activities/${r.id}`)).toMatchObject({ status: "cancelled", cancelReason: "ฝนตก" });
    expect(await affairs.call("setActivityStatus", { id: r.id, action: "reopen", reason: "ฝนหยุดแล้ว" })).toEqual({ ok: true, reopenUntil: null });
    const b = await get(`activities/${r.id}`);
    expect(b.status).toBe("published");
    expect(b.cancelReason).toBeUndefined();
  }, 60_000);
});

describe("ลบกิจกรรม และล้างผลการเช็กอินทั้งกิจกรรม", () => {
  const S = "2566-1";
  const DAY = 86_400_000;
  const past = now - 5 * DAY;
  const get = async (path) => (await adb.doc(path).get()).data();
  const ledgerOf = async (id) => (await adb.collection("pointsLedger").where("activityId", "==", id).get()).docs.map((d) => d.data());
  const file = (path) => getStorage().bucket().file(path);
  const put = async (id, sid, { exported = null, onTime = true, daysAgo = 5 } = {}) => {
    const out = now - daysAgo * DAY + 60 * MIN;
    await adb.doc(`activities/${id}/attendance/${sid}`).set({ studentId: sid, studentName: sid, classId: "m5-1", number: 1, semesterId: S, checkInAt: Timestamp.fromMillis(out - 60 * MIN), checkOutAt: Timestamp.fromMillis(out), mode: "D", modeOut: "D", onTime, late: !onTime, hoursEarned: 2, pointsEarned: 5, flags: [] });
    await adb.doc(`pointsLedger/${id}_${sid}_attendance`).set({ studentId: sid, classId: "m5-1", semesterId: S, activityId: id, activityName: `กิจกรรม ${id}`, points: 5, source: "attendance", reason: "เข้าร่วมกิจกรรม", createdAt: Timestamp.now(), createdBy: "self", exportedBatchId: exported });
  };

  beforeAll(async () => {
    await adb.doc(`semesters/${S}`).set({ year: 2566, term: 1, label: "ภาคเรียนที่ 1/2566", startDate: "2023-05-01", endDate: "2023-10-31", requiredHours: { 5: 3 }, passPercent: 80, riskMarginHours: 1, status: "active" });
    await adb.doc("classes/m5-1").set({ gradeLevel: 5, room: 1, studentCount: 3, advisors: [] });
    for (let i = 1; i <= 3; i++) await seedStudent(`5000${i}`, "m5-1", i);
    const opts = { start: past, end: past + 60 * MIN, targets: ["m5-1"], semesterId: S };
    for (const id of ["real", "dup"]) await seedActivity(id, opts);
    await adb.doc("activities/dup").update({ name: "กิจกรรม real" }); // ลงซ้ำ: ชื่อและวันเดียวกัน
    await put("real", "50001");
    await put("dup", "50001", { daysAgo: 4 });
    await put("dup", "50002", { exported: "batch-9", daysAgo: 4 });
    await adb.doc("students/50001").update({ onTimeStreak: 2 });
    await file("activities/dup/photos/a.jpg").save("x");
    await file("leaves/50003/note.jpg").save("x");
    await file("leaves/50001/other.jpg").save("x");
    await adb.doc("activities/dup").update({ photos: ["activities/dup/photos/a.jpg"] });
    const req = { studentId: "50003", classId: "m5-1", activityId: "dup", activityName: "กิจกรรม real", semesterId: S, createdAt: Timestamp.now() };
    await adb.doc("leaves/lv-dup").set({ ...req, status: "approved", attachmentPath: "leaves/50003/note.jpg" });
    await adb.doc("leaves/lv-real").set({ ...req, activityId: "real", status: "pending", attachmentPath: null });
    // หลักฐานอ้างไฟล์ของคนอื่น: ลบคำร้องได้ แต่ห้ามลบไฟล์นั้น
    await adb.doc("appeals/ap-dup").set({ ...req, status: "pending", evidencePath: "leaves/50001/other.jpg" });
    for (const id of ["real", "dup"]) await affairs.call("setActivityStatus", { id, action: "close" });
  }, 60_000);

  it("ดูก่อนลบ: บอกจำนวนข้อมูลและกิจกรรมที่ลงซ้ำ โดยยังไม่ลบอะไร และลบได้เฉพาะฝ่ายกิจการฯ/ผู้ดูแลระบบ", async () => {
    for (const what of ["activity", "attendance"]) await expectError(owner.call("purgeActivity", { id: "dup", what, preview: true }), /ไม่มีสิทธิ์/);
    await expectError(student.call("purgeActivity", { id: "dup", what: "activity", checkedIn: 2, reason: "ทดสอบ" }), /./);
    const r = await affairs.call("purgeActivity", { id: "dup", what: "activity", preview: true });
    expect(r).toEqual({ checkedIn: 2, scored: 2, exported: 1, leaves: 1, appeals: 1, photos: 1, twins: [{ start: past, status: "closed", checkedIn: 1 }] });
    await expectError(affairs.call("purgeActivity", { id: "dup", what: "activity", checkedIn: 2 }), /เหตุผล/);
    await expectError(affairs.call("purgeActivity", { id: "dup", what: "activity", checkedIn: 1, reason: "ลงกิจกรรมซ้ำ" }), /ตอนนี้มีคนเช็กอิน 2 คน/);
    await expectError(affairs.call("purgeActivity", { id: "dup", what: "all", checkedIn: 2, reason: "ลงกิจกรรมซ้ำ" }), /คำสั่ง/);
    expect((await get("activities/dup")).status).toBe("closed");
    expect((await get(`results/${S}_50001`))).toMatchObject({ earnedHours: 4, points: 10 });
  }, 60_000);

  it("ลบกิจกรรมที่ลงซ้ำ: ข้อมูลที่ผูกอยู่หายครบ ผลของนักเรียนคำนวณใหม่ กิจกรรมจริงไม่ถูกแตะ", async () => {
    await affairs.call("purgeActivity", { id: "dup", what: "activity", checkedIn: 2, reason: "ลงกิจกรรมซ้ำ" });
    expect(await get("activities/dup")).toBeUndefined();
    for (const sub of ["attendance", "private", "rejections"]) expect((await adb.collection(`activities/dup/${sub}`).get()).size).toBe(0);
    expect(await get("leaves/lv-dup")).toBeUndefined();
    expect(await get("appeals/ap-dup")).toBeUndefined();
    const exists = async (p) => (await file(p).exists())[0];
    expect([await exists("activities/dup/photos/a.jpg"), await exists("leaves/50003/note.jpg"), await exists("leaves/50001/other.jpg")]).toEqual([false, false, true]);
    // ยังไม่ส่งออก: หายไปเลย · ส่งออกแล้ว: เหลือรายการเดิมคู่กับรายการหักคืนที่รอส่งรอบหน้า
    const left = await ledgerOf("dup");
    expect(left.map((l) => [l.studentId, l.points, l.source, l.exportedBatchId]).sort((x, y) => x[1] - y[1])).toEqual([["50002", -5, "reversal", null], ["50002", 5, "attendance", "batch-9"]]);
    expect(await get(`results/${S}_50001`)).toMatchObject({ earnedHours: 2, points: 5 });
    expect(await get(`results/${S}_50002`)).toMatchObject({ earnedHours: 0, points: 0 });
    expect((await get("students/50001")).onTimeStreak).toBe(1);
    // กิจกรรมจริงอยู่ครบ และหน้าสรุปไม่นับรายการที่ลบ
    expect(await get("activities/real/attendance/50001")).toMatchObject({ hoursEarned: 2 });
    expect(await ledgerOf("real")).toHaveLength(1);
    expect(await get("leaves/lv-real")).toBeDefined();
    expect((await get(`summaries/sem_${S}`)).activities.map((x) => x.id)).toEqual(["real"]);
    const log = (await adb.collection("auditLogs").where("action", "==", "delete_activity").get()).docs.map((d) => d.data());
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ target: "activities/dup", reason: "ลงกิจกรรมซ้ำ", before: { name: "กิจกรรม real", status: "closed", checkedIn: 2, exported: 1 } });
    await expectError(affairs.call("purgeActivity", { id: "dup", what: "activity", checkedIn: 0, reason: "ลงกิจกรรมซ้ำ" }), /ไม่พบกิจกรรม/);
  }, 60_000);

  it("ล้างผลการเช็กอิน: กิจกรรมยังอยู่ สถิติเป็นศูนย์ แล้วบันทึกใหม่ได้คะแนนครบ", async () => {
    await put("real", "50002");
    await affairs.call("editAttendance", { activityId: "real", studentId: "50002", action: "clear_in", reason: "บันทึกผิดคน" });
    expect((await get("activities/real")).actual).toMatchObject({ checkedIn: 1, perClass: { "m5-1": { e: 3, a: 1 } } }); // ลบรายคนหลังปิด สถิติปรับตาม
    await affairs.call("purgeActivity", { id: "real", what: "attendance", checkedIn: 1, reason: "ทดสอบระบบ" });
    const a = await get("activities/real");
    expect(a).toMatchObject({ status: "closed", actual: { checkedIn: 0, completed: 0 } });
    expect(Math.abs(a.attendanceClearedAt.toMillis() - Date.now())).toBeLessThan(MIN);
    expect((await adb.collection("activities/real/attendance").get()).size).toBe(0);
    expect(await ledgerOf("real")).toEqual([]);
    expect(await get("leaves/lv-real")).toBeDefined();
    expect((await get("activities/real/private/secrets")).kioskPin).toBe("246810");
    expect(await get(`results/${S}_50001`)).toMatchObject({ earnedHours: 0, points: 0 });
    expect((await get("students/50001")).onTimeStreak).toBe(0);
    await affairs.call("setActivityStatus", { id: "real", action: "reopen", reason: "เช็กอินจริง", keepOpenDays: 1 });
    for (const kind of ["in", "out"]) await affairs.call("teacherCheckIn", { activityId: "real", kind, studentId: "50001", reason: "ลงชื่อในกระดาษ" });
    expect(await get("activities/real/attendance/50001")).toMatchObject({ hoursEarned: 2 });
    expect((await ledgerOf("real")).map((l) => l.source)).toContain("attendance");
  }, 60_000);

  it("ลบไม่เสร็จแล้วสั่งลบซ้ำ ทำต่อจนครบ และลบฉบับร่างได้", async () => {
    // จำลองการหยุดกลางทาง: ลบการเข้าร่วมไปแล้ว แต่คะแนนยังค้าง
    await adb.recursiveDelete(adb.collection("activities/real/attendance"));
    await adb.doc("activities/real").update({ status: "cancelled" });
    await affairs.call("purgeActivity", { id: "real", what: "activity", checkedIn: 0, reason: "ทดสอบระบบ" });
    expect(await get("activities/real")).toBeUndefined();
    expect(await ledgerOf("real")).toEqual([]);
    expect(await get(`results/${S}_50001`)).toMatchObject({ earnedHours: 0, points: 0 });
    await seedActivity("draft1", { start: now + DAY, end: now + DAY + 60 * MIN, status: "draft", targets: ["m5-1"], semesterId: S });
    await affairs.call("purgeActivity", { id: "draft1", what: "activity", checkedIn: 0, reason: "ทดสอบระบบ" });
    expect(await get("activities/draft1")).toBeUndefined();
  }, 60_000);
});

describe("เกียรติบัตรและหนังสือขออนุญาตผู้ปกครอง", () => {
  const template = (o = {}) => ({
    name: "แบบมาตรฐาน",
    orientation: "landscape",
    background: { kind: "builtin", key: "gold", fit: "stretch" },
    thaiDigits: true,
    blocks: [{ id: "name", kind: "text", text: "{ชื่อ}", x: 100, y: 200, w: 600, size: 46, bold: true, fit: true, color: "#5b2a86", align: "center", visible: true }],
    ...o,
  });
  const image = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64")}`;
  const useImage = { background: { kind: "image", key: "", fit: "stretch" } };
  const defaults = async () => (await adb.collection("certificateTemplates").where("isDefault", "==", true).get()).docs.map((d) => d.id);

  it("บันทึกแบบ เปลี่ยนภาพฟอร์ม และมีแบบหลักแบบเดียวเสมอ", async () => {
    await expectError(owner.call("saveCertificateTemplate", { template: template() }), /ไม่มีสิทธิ์/);
    const a = await affairs.call("saveCertificateTemplate", { template: template() });
    expect(a.isDefault).toBe(true); // แบบแรกเป็นแบบหลักเอง
    await expectError(affairs.call("saveCertificateTemplate", { template: template() }), /มีแบบชื่อ/);
    await expectError(affairs.call("saveCertificateTemplate", { template: template({ name: "ภาพ", ...useImage }) }), /กรุณาเลือกไฟล์ภาพฟอร์ม/);

    const b = await affairs.call("saveCertificateTemplate", { template: template({ name: "ภาพ", ...useImage }), image, isDefault: true });
    expect(await defaults()).toEqual([b.id]);
    expect((await adb.doc(`certificateImages/${b.id}`).get()).get("data")).toBe(image);
    // แก้ข้อความโดยไม่ส่งภาพซ้ำ ภาพเดิมยังอยู่
    await affairs.call("saveCertificateTemplate", { id: b.id, template: template({ name: "ภาพ 2", ...useImage }) });
    expect((await adb.doc(`certificateImages/${b.id}`).get()).exists).toBe(true);
    expect((await adb.doc(`certificateTemplates/${b.id}`).get()).data()).toMatchObject({ name: "ภาพ 2", isDefault: true, createdBy: "t-affairs" });
    // เปลี่ยนกลับเป็นฟอร์มสำเร็จรูป ภาพเดิมถูกลบ
    await affairs.call("saveCertificateTemplate", { id: b.id, template: template({ name: "ภาพ 2" }) });
    expect((await adb.doc(`certificateImages/${b.id}`).get()).exists).toBe(false);

    await expectError(owner.call("deleteCertificateTemplate", { id: b.id }), /ไม่มีสิทธิ์/);
    await affairs.call("deleteCertificateTemplate", { id: b.id });
    expect(await defaults()).toEqual([a.id]);
    await expectError(affairs.call("saveCertificateTemplate", { id: b.id, template: template({ name: "หาย" }) }), /ไม่พบแบบเกียรติบัตร/);
    const logs = await adb.collection("auditLogs").where("action", "in", ["create_certificate", "update_certificate", "delete_certificate"]).get();
    expect(logs.size).toBe(5);
    expect(JSON.stringify(logs.docs.map((d) => d.data()))).not.toContain("base64");
  }, 120_000);

  it("บันทึกข้อความในหนังสือขออนุญาตผู้ปกครอง", async () => {
    const letter = { department: "งานกิจการนักเรียน", phone: "", docNo: "", date: "", subject: "ขออนุญาต", opening: "ด้วย", closing: "จึงเรียนมา", signerName: "", signerPosition: "ผู้อำนวยการ", thaiDigits: true };
    await expectError(owner.call("saveConsentLetter", { letter }), /ไม่มีสิทธิ์/);
    await expectError(affairs.call("saveConsentLetter", { letter: { ...letter, opening: "" } }), /ย่อหน้าเปิด/);
    await affairs.call("saveConsentLetter", { letter });
    expect((await adb.doc("settings/consentLetter").get()).data()).toMatchObject({ ...letter, garuda: "" });
    // ตราครุฑ: บันทึกครั้งเดียว แก้ข้อความภายหลังแล้วภาพยังอยู่ และไม่ลง Audit log
    await expectError(affairs.call("saveConsentLetter", { letter, garuda: "data:image/svg+xml;base64,PHN2Zz4=" }), /ตราครุฑต้องเป็นไฟล์/);
    await affairs.call("saveConsentLetter", { letter, garuda: image });
    await affairs.call("saveConsentLetter", { letter: { ...letter, subject: "เรื่องใหม่" } });
    expect((await adb.doc("settings/consentLetter").get()).data()).toMatchObject({ subject: "เรื่องใหม่", garuda: image });
    // ลายเซ็น: เก็บแยกจากข้อความที่นักเรียนอ่านได้ · แก้ข้อความแล้วภาพยังอยู่ · เอาออกได้ · ต้องมีชื่อผู้ลงนาม
    const signRef = adb.doc("signatures/consentLetter");
    const signed = { ...letter, signerName: "นายทดสอบ ผู้ลงนาม" };
    await expectError(affairs.call("saveConsentLetter", { letter, signature: image }), /ชื่อผู้ลงนาม/);
    await expectError(affairs.call("saveConsentLetter", { letter: signed, signature: "data:image/png;base64,AAAA" }), /ลายเซ็นเสียหาย/);
    expect((await signRef.get()).exists).toBe(false);
    expect(await affairs.call("saveConsentLetter", { letter: signed, signature: image })).toMatchObject({ signature: true });
    expect((await signRef.get()).get("data")).toBe(image);
    expect(JSON.stringify(Object.keys((await adb.doc("settings/consentLetter").get()).data()))).not.toContain('"signature"');
    expect(await affairs.call("saveConsentLetter", { letter: { ...signed, subject: "แก้เรื่อง" } })).toMatchObject({ signature: true });
    await expectError(affairs.call("saveConsentLetter", { letter }), /ชื่อผู้ลงนาม/);
    expect(await affairs.call("saveConsentLetter", { letter, signature: "" })).toMatchObject({ signature: false });
    expect((await signRef.get()).exists).toBe(false);
    const logs = await adb.collection("auditLogs").where("action", "==", "save_consent_letter").get();
    expect(logs.size).toBe(6);
    expect(logs.docs.map((d) => d.get("after.signature")).sort()).toEqual(["changed", "kept", "none", "none", "none", "removed"]);
    expect(JSON.stringify(logs.docs.map((d) => d.data()))).not.toContain("base64");
  }, 60_000);
});

describe("เวอร์ชันของระบบ", () => {
  it("ระบบหลังบ้านบอกเลขเวอร์ชันได้ แม้ยังไม่เข้าสู่ระบบ และตรงกับที่หน้าเว็บต้องใช้", async () => {
    const guest = await clientFor(null);
    const r = await guest.call("serverTime");
    expect(Math.abs(r.now - Date.now())).toBeLessThan(MIN);
    expect(r.version).toBe(releases.find((x) => x.backend).version);
  });
});
