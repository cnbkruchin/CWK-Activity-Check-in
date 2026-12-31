// เวอร์ชัน 1.19.0: ทำงานพร้อมกันหลายรายการ ไม่เขียนผลเดิมซ้ำ และเตรียมเซิร์ฟเวอร์ล่วงหน้า ต้องได้ผลเหมือนทำทีละรายการ
import { webcrypto } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { adb, clearAll, clientFor, faceVector, jitter, seedStudent, seedTeacher, Timestamp } from "./helpers.js";

const SEM = "2569-2";
const MIN = 60_000;
const LOC = { lat: 19.4197, lng: 100.1355, name: "หอประชุม" };
const FACES = { 10001: faceVector(1), 10002: faceVector(2), 10003: faceVector(3) };
const now = Date.now();
let affairs;
let advisor;

const seedActivity = (id, start, end, over = {}) =>
  adb.doc(`activities/${id}`).set({
    name: `กิจกรรม ${id}`, type: "อบรม", description: "", semesterId: SEM, start: Timestamp.fromMillis(start), end: Timestamp.fromMillis(end), location: LOC, radiusM: 30,
    modes: ["D"], hours: 2, points: null, targets: ["m1-1"], targetGrades: [1], targetStudents: [], targetCount: 3, owner: "t-office", ownerName: "ฝ่ายกิจการ", status: "published",
    windows: { openBeforeMin: 30, onTimeMin: 10, lateUntilMin: 30, checkoutBeforeEndMin: 15, checkoutAfterEndMin: 30, extendInMin: 0, extendOutMin: 0 },
    windowStart: Timestamp.fromMillis(start - 30 * MIN), windowEnd: Timestamp.fromMillis(end + 30 * MIN), isRemedial: false, photos: [], kioskMethod: "face", assignedKiosks: [], ...over,
  });
const attend = (aid, sid, hours) =>
  adb.doc(`activities/${aid}/attendance/${sid}`).set({ studentId: sid, classId: "m1-1", semesterId: SEM, checkInAt: Timestamp.fromMillis(now - 90 * MIN), checkOutAt: Timestamp.fromMillis(now - 60 * MIN), hoursEarned: hours, presencePercent: 100, pointsEarned: 0, flags: [], onTime: true });
const idsOf = async (name) => (await adb.collection(name).get()).docs.map((d) => d.id).sort();

beforeAll(async () => {
  await clearAll();
  await adb.doc("settings/app").set({ maxKiosks: 20 });
  await adb.doc(`semesters/${SEM}`).set({ year: 2569, term: 2, label: "ภาคเรียนที่ 2/2569", startDate: "2026-11-01", endDate: "2027-03-31", requiredHours: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 }, passPercent: 80, riskMarginHours: 1, status: "active" });
  await adb.doc("classes/m1-1").set({ classId: "m1-1", gradeLevel: 1, room: 1, label: "ม.1/1", studentCount: 3 });
  affairs = await seedTeacher("t-office", { roles: ["affairs", "admin"], name: "ฝ่ายกิจการ" });
  advisor = await seedTeacher("t-adv", { roles: ["homeroom"], homeroomClasses: ["m1-1"], name: "ครูที่ปรึกษา" });
  await Promise.all(Object.entries(FACES).map(([id, face], i) => seedStudent(id, "m1-1", i + 1, { face })));
}, 60_000);

describe("เตรียมเซิร์ฟเวอร์ล่วงหน้า", () => {
  it("เรียกได้ก่อนเข้าสู่ระบบ โดยไม่บันทึกหรือเปิดเผยข้อมูลใด", async () => {
    const before = await Promise.all(["sessions", "auditLogs", "loginAttempts", "kioskItems"].map(idsOf));
    const anon = await clientFor();
    for (const name of ["studentLogin", "resolveLogin", "registerSession", "checkIn", "checkOut", "teacherCheckIn", "kioskSubmit"]) {
      expect(await anon.call(name, { warm: true })).toEqual({ ok: true, warm: true });
    }
    expect(await Promise.all(["sessions", "auditLogs", "loginAttempts", "kioskItems"].map(idsOf))).toEqual(before);
  });

  it("ค่าอื่นที่ไม่ใช่ true ไม่ข้ามการตรวจสิทธิ์", async () => {
    const anon = await clientFor();
    for (const warm of ["true", 1, null]) await expect(anon.call("checkIn", { warm, activityId: "a" })).rejects.toThrow(/เข้าสู่ระบบ/);
  });
});

describe("เข้าสู่ระบบของครู", () => {
  it("บอกแอปให้ขอสิทธิ์ใหม่เฉพาะเมื่อสิทธิ์เปลี่ยนจริง", async () => {
    expect(await advisor.call("resolveLogin")).toMatchObject({ type: "teacher", refresh: false });
    await adb.doc("teachers/t-adv").update({ homeroomClasses: ["m1-1", "m1-2"] });
    expect(await advisor.call("resolveLogin")).toMatchObject({ refresh: true });
    expect((await advisor.auth.currentUser.getIdTokenResult(true)).claims.hc).toEqual(["m1-1", "m1-2"]);
    expect(await advisor.call("resolveLogin")).toMatchObject({ refresh: false });
    await adb.doc("teachers/t-adv").update({ roles: ["homeroom", "affairs"] });
    expect(await advisor.call("resolveLogin")).toMatchObject({ refresh: true, roles: ["homeroom", "affairs"] });
  });
});

describe("ประมวลผลซ้ำ", () => {
  it("เขียนเฉพาะผลของคนที่เปลี่ยน และสรุปทั้งห้องถูกต้อง", async () => {
    await seedActivity("done", now - 100 * MIN, now - 60 * MIN, { status: "closed" });
    await Promise.all(["10001", "10002"].map((s) => attend("done", s, 2)));
    const state = async () => Object.fromEntries((await adb.collection("results").where("semesterId", "==", SEM).get()).docs.map((d) => [d.get("studentId"), { at: d.updateTime.toMillis(), earned: d.get("earnedHours"), status: d.get("status") }]));
    const byClass = async () => (await adb.doc(`summaries/sem_${SEM}`).get()).get("byClass");

    await affairs.call("processSemester", { semesterId: SEM });
    const first = await state();
    expect(first).toMatchObject({ 10001: { earned: 2, status: "pass" }, 10002: { earned: 2, status: "pass" }, 10003: { earned: 0 } });
    const room = (await byClass())["m1-1"];

    await affairs.call("processSemester", { semesterId: SEM });
    expect(await state()).toEqual(first); // ไม่มีอะไรเปลี่ยน ไม่เขียนซ้ำ
    expect((await byClass())["m1-1"]).toEqual(room);

    await attend("done", "10003", 2);
    await affairs.call("processSemester", { semesterId: SEM });
    const third = await state();
    expect([third[10001], third[10002]]).toEqual([first[10001], first[10002]]);
    expect(third[10003]).toMatchObject({ earned: 2, status: "pass" });
    expect(third[10003].at).toBeGreaterThan(first[10003].at);
    expect((await byClass())["m1-1"].pass).toBe(3);
  });
});

describe("iPad ส่งหลายคนพร้อมกัน", () => {
  it("คนเดียวกันทำตามลำดับ รหัสซ้ำบันทึกครั้งเดียว และรายการที่ผิดไม่กระทบคนอื่น", async () => {
    // เปิดเช็กอินและเช็กเอาต์พร้อมกัน (กิจกรรมสั้น)
    await seedActivity("live", now - 5 * MIN, now + 5 * MIN);
    await adb.doc("activities/live/private/secrets").set({ kioskPin: "246810" });
    const keys = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const { code } = await affairs.call("createKiosk", { name: "iPad-S1", exitPin: "1234" });
    const paired = await (await clientFor()).call("kioskPair", { code, publicKeyJwk: await webcrypto.subtle.exportKey("jwk", keys.publicKey), deviceLabel: "iPad" });
    const kiosk = await clientFor(paired.token);
    const item = async (id, studentId, kind, over = {}) => {
      const descriptor = Buffer.from(new Float32Array(jitter(FACES[studentId] ?? FACES[10001], 0.01)).buffer).toString("base64");
      const i = { id, activityId: "live", studentId, kind, method: "face", descriptor, cardToken: "", at: Date.now(), offline: false, ...over };
      const text = [i.id, i.activityId, i.studentId, i.kind, i.method, i.descriptor, i.cardToken, i.at, i.offline ? 1 : 0].join("|");
      return { ...i, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(text))).toString("base64url") };
    };
    const one = await item("speed-0001-in", "10001", "in");
    const items = [
      one,
      await item("speed-0002-in", "10002", "in"),
      await item("speed-0001-out", "10001", "out"),
      one, // ส่งซ้ำในชุดเดียวกัน
      await item("speed-0009-in", "99999", "in"), // ไม่มีนักเรียนคนนี้
      { ...(await item("speed-0003-xx", "10003", "in")), kind: "out" }, // แก้ข้อมูลหลังลงลายมือชื่อ
      await item("speed-0003-in", "10003", "in"),
    ];
    const { results } = await kiosk.call("kioskSubmit", { items });
    expect(results.map((r) => [r.id, r.ok, r.code ?? ""])).toEqual([
      ["speed-0001-in", true, ""],
      ["speed-0002-in", true, ""],
      ["speed-0001-out", true, ""],
      ["speed-0001-in", true, ""],
      ["speed-0009-in", false, "not-found"],
      ["speed-0003-xx", false, "bad_signature"],
      ["speed-0003-in", true, ""],
    ]);
    const att = Object.fromEntries((await adb.collection("activities/live/attendance").get()).docs.map((d) => [d.id, [!!d.get("checkInAt"), !!d.get("checkOutAt")]]));
    expect(att).toEqual({ 10001: [true, true], 10002: [true, false], 10003: [true, false] });
    // ส่งทั้งชุดซ้ำ (เน็ตหลุดก่อนได้รับคำตอบ): ได้คำตอบเดิม ไม่บันทึกเพิ่ม
    expect((await kiosk.call("kioskSubmit", { items })).results).toEqual(results);
  });
});

describe("นำเข้านักเรียนหลายคนพร้อมกัน", () => {
  const row = (n, over = {}) => ({ row: n + 1, studentId: String(50000 + n), gradeLevel: 1, room: 5, number: n, prefix: "ด.ญ.", firstName: `คนที่${n}`, lastName: "นำเข้า", birthDate: "15/03/2556", ...over });
  const mail = (n) => `s${n}@speed.test`;
  const owner = async (n) => (await adb.doc(`emailIndex/${mail(n)}`).get()).get("studentId") ?? null;

  it("ครบทุกคน นับห้องถูก และแจ้งเฉพาะแถวที่ผิดตามลำดับแถว", async () => {
    const rows = Array.from({ length: 25 }, (_, i) => row(i + 1, i < 3 ? { schoolEmail: mail(i + 1) } : {}));
    rows[9].schoolEmail = mail(1); // อีเมลซ้ำกับคนที่ 1 ในไฟล์เดียวกัน
    rows[19].birthDate = "31/02/2556";
    const r = await affairs.call("importStudents", { rows });
    expect(r).toMatchObject({ created: 23, updated: 0 });
    expect(r.errors.map((e) => e.row)).toEqual([11, 21]);
    expect((await adb.doc("classes/m1-5").get()).get("studentCount")).toBe(23);
    expect(await owner(1)).toBe("50001");
  });

  it("ย้ายอีเมลจากคนหนึ่งไปให้อีกคนในไฟล์เดียวกันได้ ไม่มีอีเมลหาย", async () => {
    const r = await affairs.call("importStudents", { rows: [row(1, { schoolEmail: mail(9) }), row(2, { schoolEmail: mail(1) }), row(3, { schoolEmail: mail(2) })] });
    expect(r).toMatchObject({ created: 0, updated: 3, errors: [] });
    expect(await Promise.all([1, 2, 3, 9].map(owner))).toEqual(["50002", "50003", null, "50001"]);
    expect(await (await clientFor()).call("studentLogin", { studentId: "50002", birthDate: "2013-03-15" })).toHaveProperty("token");
  });
});
