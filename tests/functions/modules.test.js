import { beforeAll, describe, expect, it } from "vitest";
import { aauth, adb, artdb, clearAll, clientFor, expectError, faceVector, jitter, seedStudent, seedTeacher, Timestamp } from "./helpers.js";

// เปิด/ปิดโมดูลในหน้าผู้ดูแลระบบ: ปิดแล้วไม่รับงานใหม่ แต่ข้อมูลเดิมอยู่ครบ และนักเรียนยังเช็กอินได้ทุกกิจกรรม
const SEM = "2569-2";
const MIN = 60_000;
const now = Date.now();
const LOC = { lat: 19.4197, lng: 100.1355, name: "หอประชุม" };
const FACE = faceVector(1);
let admin;
let affairs;
let owner; // ครูผู้รับผิดชอบกิจกรรม และที่ปรึกษา ม.1/1
let student;

const modules = async (doc = "public") => (await adb.doc(`settings/${doc}`).get()).get("modules");
const set = (id, on) => admin.call("manageModules", { id, on });
const refused = async (id, promise) => {
  const e = await expectError(promise, /โรงเรียนปิดใช้งาน/);
  expect(e.details).toEqual({ code: "module_off", module: id });
};
const payload = (qrToken) => ({ activityId: "act", mode: "A", qrToken, ...LOC, accuracy: 5, descriptor: jitter(FACE, 0.01), liveness: { passed: true, challenge: "blink" }, deviceId: "dev-aaaa-0001", sessionId: "sess-aaaa-0001" });
async function until(read, ok) {
  for (let i = 0; i < 100; i++) {
    const got = await read();
    if (ok(got)) return got;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("รอผลจากงานเบื้องหลังนานเกินไป");
}

beforeAll(async () => {
  await clearAll();
  await adb.doc(`semesters/${SEM}`).set({ year: 2569, term: 2, label: "ภาคเรียนที่ 2/2569", startDate: "2026-11-01", endDate: "2027-03-31", requiredHours: { 1: 3 }, passPercent: 80, riskMarginHours: 1, status: "active", hoursRule: "share" });
  await adb.doc("classes/m1-1").set({ classId: "m1-1", gradeLevel: 1, room: 1, label: "ม.1/1", studentCount: 2, advisors: [] });
  admin = await seedTeacher("t-admin", { roles: ["admin"], name: "ผู้ดูแลระบบ" });
  affairs = await seedTeacher("t-affairs", { roles: ["affairs"], name: "ฝ่ายกิจการ" });
  owner = await seedTeacher("t-owner", { roles: ["activity_owner", "homeroom"], homeroomClasses: ["m1-1"], name: "ครูผู้จัด" });
  await seedStudent("10001", "m1-1", 1, { face: FACE });
  await seedStudent("10002", "m1-1", 2);
  await aauth.createUser({ uid: "stu_10001" }).catch(() => undefined);
  await aauth.setCustomUserClaims("stu_10001", { roles: ["student"], sid: "10001", classId: "m1-1", grade: 1 });
  student = await clientFor(await aauth.createCustomToken("stu_10001"));
  await student.call("registerSession", { deviceId: "dev-aaaa-0001", sessionId: "sess-aaaa-0001", label: "มือถือ" });
  // กิจกรรมที่กำลังจัด: เช็กอินด้วยมือถือและ iPad ไม่ได้เปิดการสแกนบัตรไว้
  await adb.doc("activities/act").set({
    name: "กิจกรรมวันนี้", type: "จิตอาสา", description: "", semesterId: SEM, start: Timestamp.fromMillis(now - 5 * MIN), end: Timestamp.fromMillis(now + 60 * MIN), location: LOC, radiusM: 30, modes: ["A", "D"], hours: 1, points: null,
    targets: ["m1-1"], targetGrades: [1], targetStudents: [], targetCount: 2, owner: "t-owner", owners: ["t-owner"], ownerName: "ครูผู้จัด", status: "published", windows: {},
    windowStart: Timestamp.fromMillis(now - 35 * MIN), windowEnd: Timestamp.fromMillis(now + 90 * MIN), isRemedial: false, countsHours: true, photos: [], assignedKiosks: [], kioskMethod: "face", kioskCountOverride: null, kioskCountAuto: 0, kioskShare: null, kioskSpare: null, noPhones: false,
  });
}, 120_000);

describe("เปิด/ปิดโมดูล", () => {
  it("เฉพาะผู้ดูแลระบบ · เริ่มต้นเปิดทุกโมดูล พร้อมบอกงานที่ใช้อยู่", async () => {
    await expectError(affairs.call("manageModules", {}), /ไม่มีสิทธิ์/);
    await expectError(student.call("manageModules", { id: "led", on: false }), /ไม่มีสิทธิ์|เฉพาะ/);
    const r = await admin.call("manageModules", {});
    expect(Object.values(r.modules)).toEqual(Array(12).fill(true));
    expect(r.usage).toMatchObject({ faceActivities: 1, kioskActivities: 1, faceApproved: 1, facePending: 0, requests: 0, leaves: 0 });
    await expectError(set("accounts", false), /โมดูล/);
  });

  it("ปิดแล้วทุกคนเห็นทันที เก็บประวัติ และบันทึกหน้าตั้งค่าแล้วสถานะไม่หาย", async () => {
    expect((await set("led", false)).modules).toMatchObject({ led: false, face: true });
    expect(await modules()).toEqual({ led: false });
    // ยังไม่เคยบันทึกหน้าตั้งค่า: ค่าเริ่มต้นอื่นถูกเก็บครบไปด้วย
    expect((await adb.doc("settings/app").get()).data()).toMatchObject({ passPercent: 80, modules: { led: false } });

    await set("led", false); // กดซ้ำ ไม่บันทึกประวัติเพิ่ม
    const logs = await adb.collection("auditLogs").where("target", "==", "modules/led").get();
    expect(logs.docs.map((d) => [d.get("action"), d.get("after")])).toEqual([["disable_module", { module: "จอ LED" }]]);

    const settings = (await adb.doc("settings/app").get()).data();
    await admin.call("saveSettings", { settings: { ...settings, passPercent: 75, modules: { face: false } } });
    expect([await modules("app"), await modules("public")]).toEqual([{ led: false }, { led: false }]);
    expect((await adb.doc("settings/app").get()).get("passPercent")).toBe(75);
    await set("led", true);
    expect(await modules()).toEqual({ led: true });
  });

  it("โมดูลที่ปิดไม่รับงานใหม่ทุกช่องทาง", async () => {
    const calls = {
      kiosk: [["createKiosk", affairs], ["newKioskPairingCode", affairs], ["kioskPair", await clientFor()], ["setKioskOverride", owner]],
      requests: [["saveActivityRequest", owner], ["reviewActivityRequest", affairs]],
      leaves: [["reviewLeave", owner], ["recordLeave", owner], ["reviewAppeal", affairs]],
      followUp: [["rateActivity", student], ["advisorCheckIn", owner], ["setAdvisorPresence", owner], ["saveActivityReport", owner]],
      merit: [["giveMerit", owner]],
      contest: [["getContest", student], ["saveAwardOpinion", owner], ["announceAwards", affairs], ["saveAwardRules", affairs], ["refreshAwardScores", affairs], ["approveAwards", affairs]],
      certificates: [["saveCertificateTemplate", affairs], ["getAwardCertificate", student]],
      groups: [["saveStudentGroup", affairs]],
      behaviorExport: [["exportBehaviorScores", admin]],
    };
    for (const id of Object.keys(calls)) await set(id, false);
    await Promise.all(Object.entries(calls).flatMap(([id, list]) => list.map(([fn, who]) => refused(id, who.call(fn, {})))));
    for (const id of Object.keys(calls)) await set(id, true);
    // เปิดแล้วรับงานตามปกติ
    const k = await affairs.call("createKiosk", { name: "iPad-1", exitPin: "1234" });
    await set("kiosk", false);
    await affairs.call("revokeKiosk", { kioskId: k.kioskId, reason: "เลิกใช้เครื่องนี้" }); // ยกเลิกเครื่องได้แม้ปิดอยู่
    await set("kiosk", true);
  }, 120_000);
});

describe("ปิดการยืนยันตัวตนด้วยใบหน้า", () => {
  it("กิจกรรมที่ตั้งให้ใช้มือถือ ครูสแกนบัตรแทนได้ทันที และนักเรียนถอนความยินยอมได้", async () => {
    const qr = await owner.call("getQrToken", { activityId: "act", kind: "in" });
    const { cards } = await owner.call("getStudentCards", { classId: "m1-1" });
    const card = (sid) => owner.call("teacherCheckIn", { activityId: "act", kind: "in", cardToken: cards.find((c) => c.studentId === sid).token });
    await expectError(card("10002"), /ไม่ได้เปิดใช้การสแกนบัตร/);

    await set("face", false);
    expect((await student.call("getCheckInContext", { activityId: "act" })).modes).toEqual(["D", "C"]);
    await expectError(owner.call("getQrToken", { activityId: "act", kind: "in" }), /ปิดการเช็กอินด้วยใบหน้า/);
    const e = await expectError(student.call("checkIn", payload(qr.token)), /แสดงบัตร QR ให้ครูสแกน/);
    expect(e.details).toEqual({ code: "use_card" });
    expect((await card("10002")).student.studentId).toBe("10002");
    await refused("face", student.call("submitConsent", {}));
    await refused("face", student.call("enrollFace", {}));
    await refused("face", owner.call("reviewFace", {}));
    await refused("face", affairs.call("saveConsentLetter", {}));

    // เปิดอีกครั้ง: ใบหน้าที่ลงทะเบียนไว้ใช้ต่อได้ ไม่ต้องลงใหม่
    await set("face", true);
    const again = await owner.call("getQrToken", { activityId: "act", kind: "in" });
    expect((await student.call("checkIn", payload(again.token))).message).toMatch(/สำเร็จ/);

    await set("face", false);
    await student.call("withdrawConsent", {});
    expect((await adb.doc("faceProfiles/10001").get()).exists).toBe(false);
    await set("face", true);
  });
});

describe("การประกวดและการประเมิน", () => {
  const scores = async () => (await adb.doc(`awardScores/${SEM}_rooms`).get()).exists;
  const live = async () => (await artdb.ref(`roomLive/${SEM}/act`).get()).val();

  it("ปิดการประกวด: ยอดสดหยุดและไม่คิดคะแนน · เปิดอีกครั้งคิดให้ทันที", async () => {
    await until(live, (v) => v?.per?.["m1-1"]);
    await set("contest", false);
    expect(await live()).toBeNull();
    await adb.doc(`awardScores/${SEM}_rooms`).delete();
    // มีคนเช็กเอาต์และประมวลผลภาคเรียนระหว่างปิด
    await adb.doc("activities/act/attendance/10002").update({ checkOutAt: Timestamp.now(), hoursEarned: 1, presencePercent: 100 });
    await affairs.call("processSemester", { semesterId: SEM });
    expect((await adb.doc(`summaries/sem_${SEM}`).get()).exists).toBe(true); // ผลภาคเรียนยังคิดตามปกติ
    expect([await scores(), await live()]).toEqual([false, null]);

    expect((await set("contest", true)).ready).toBe(true);
    expect(await scores()).toBe(true);
    expect((await live()).per["m1-1"]).toMatchObject({ e: 2, a: 2, o: 2, c: 1 });
  }, 120_000);

  it("จำช่วงที่ปิดการประเมินไว้ คะแนนจึงไม่หักกิจกรรมในช่วงนั้น", async () => {
    const track = async () => (await adb.doc("counters/contest").get()).data();
    const { since, gaps: old = [] } = await track();
    await set("followUp", false);
    const { pausedAt } = await track();
    expect(pausedAt).toBeGreaterThan(since);
    await set("followUp", true);
    const t = await track();
    expect(t.pausedAt).toBeUndefined();
    expect(t.gaps).toHaveLength(old.length + 1);
    expect(t.gaps.at(-1).from).toBe(pausedAt);
    expect(t.gaps.at(-1).to).toBeGreaterThan(pausedAt);
    expect(t.since).toBe(since);
  });
});
