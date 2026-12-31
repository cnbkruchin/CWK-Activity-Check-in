import { beforeAll, describe, expect, it } from "vitest";
import { aauth, adb, clearAll, clientFor, expectError, runScheduled, seedStudent, seedTeacher, Timestamp } from "./helpers.js";

// ขึ้นปีการศึกษาใหม่: แผน นำเข้า ม.1/ม.4 เริ่มใช้ ผู้สำเร็จการศึกษา และย้อนกลับ
const SEM = "2569-2";
const NEXT = "2570-1";
const TERM = { startDate: "2027-05-16", endDate: "2027-10-10" };
const birth = "2010-03-15";
let admin;
let affairs;
const get = async (path) => (await adb.doc(path).get()).data();
const student = (id) => get(`students/${id}`);
const plan = () => admin.call("schoolYearPlan", { op: "get" });
const edit = (op, data = {}) => admin.call("schoolYearPlan", { op, from: 2569, ...data });
const rowOf = (v, id) => v.students.find((s) => s.id === id);
const login = async (studentId, birthDate = birth) => clientFor((await (await clientFor()).call("studentLogin", { studentId, birthDate })).token);
const claimsOf = async (id) => (await aauth.getUser(`stu_${id}`)).customClaims;
const newRow = (studentId, firstName, gradeLevel, room, number, over = {}) => ({ row: number + 1, studentId, prefix: "ด.ช.", firstName, lastName: "ใหม่", gradeLevel, room, number, birthDate: "2557-01-20", ...over });

beforeAll(async () => {
  await clearAll();
  await adb.doc(`semesters/${SEM}`).set({ year: 2569, term: 2, label: "ภาคเรียนที่ 2/2569", startDate: "2026-11-01", endDate: "2027-03-31", requiredHours: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 }, passPercent: 80, riskMarginHours: 1, status: "active", hoursRule: "share" });
  for (const [sid, c, n] of [["10001", "m1-1", 1], ["10002", "m1-1", 2], ["10003", "m1-2", 1], ["20001", "m2-1", 1], ["30001", "m3-1", 1], ["30002", "m3-1", 2], ["30003", "m3-1", 3], ["60001", "m6-1", 1], ["60002", "m6-1", 2]]) await seedStudent(sid, c, n, { birth });
  await adb.doc("students/60002").update({ status: "transferred" }); // ย้ายออกกลางปี
  for (const c of ["m1-1", "m1-2", "m2-1", "m3-1", "m6-1"]) await adb.doc(`classes/${c}`).set({ classId: c, gradeLevel: Number(c[1]), room: Number(c.slice(3)), studentCount: 2, advisors: [] });
  admin = await seedTeacher("t-admin", { roles: ["admin"], name: "ผู้ดูแล" });
  affairs = await seedTeacher("t-affairs", { roles: ["affairs"], name: "ฝ่ายกิจการ" });
  await seedTeacher("t-one", { roles: ["homeroom"], homeroomClasses: ["m1-1"], name: "ครูหนึ่ง" });
  await seedTeacher("t-two", { roles: ["homeroom"], homeroomClasses: ["m2-1"], name: "ครูสอง" });
  await seedTeacher("t-six", { roles: ["homeroom"], homeroomClasses: ["m6-1"], name: "ครูหก" });
  const at = (h) => Timestamp.fromDate(new Date(`2026-12-01T${h}:00+07:00`));
  await adb.doc("activities/act1").set({ name: "อบรมคุณธรรม", type: "อบรมคุณธรรม", semesterId: SEM, start: at("09:00"), end: at("12:00"), windowEnd: at("12:30"), windows: {}, hours: 3, points: 5, targets: ["m1-1", "m2-1", "m3-1", "m6-1"], targetStudents: [], owner: "t-affairs", owners: ["t-affairs"], ownerName: "ฝ่ายกิจการ", status: "published", modes: ["C"], location: { lat: 19.4, lng: 100.1, name: "หอประชุม" } });
  for (const [sid, c] of [["10001", "m1-1"], ["30001", "m3-1"], ["60001", "m6-1"]]) {
    await adb.doc(`activities/act1/attendance/${sid}`).set({ studentId: sid, classId: c, semesterId: SEM, checkInAt: at("08:55"), checkOutAt: at("12:05"), hoursEarned: 3, onTime: true, presencePercent: 100, mode: "C", flags: [] });
    await adb.collection("pointsLedger").add({ studentId: sid, classId: c, semesterId: SEM, activityId: "act1", points: 5, source: "attendance", exportedBatchId: null, createdAt: at("12:05") });
  }
  await adb.doc("notes/n1").set({ studentId: "10001", classId: "m1-1", text: "ตั้งใจดี", by: "t-one", byName: "ครูหนึ่ง", at: at("13:00") });
  // เคยเข้าสู่ระบบแล้วก่อนขึ้นปีใหม่
  await login("60001");
  await login("10001");
}, 120_000);

describe("แผนขึ้นปีการศึกษาใหม่", () => {
  it("เปิดแผน: ค่าเริ่มต้นเลื่อนชั้นห้องเดิม ม.3 รอยืนยัน ม.6 จบ ครูที่ปรึกษาตามขึ้นชั้น และบอกสิ่งที่ต้องทำก่อน", async () => {
    await expectError(affairs.call("schoolYearPlan", { op: "get" }), /ไม่มีสิทธิ์/);
    const v = await plan();
    expect(v).toMatchObject({ from: 2569, to: 2570, status: "draft", firstTerm: null, last: null });
    expect(rowOf(v, "10002")).toMatchObject({ a: "go", c: "m1-1", c2: "m2-1", n2: 2 });
    expect(rowOf(v, "30001").a).toBe("wait");
    expect(rowOf(v, "60001").a).toBe("grad");
    expect(rowOf(v, "60002")).toBeUndefined();
    expect(v.advisors).toMatchObject({ "m2-1": ["t-one"], "m3-1": ["t-two"] });
    expect(v.checks.block.map((x) => x.code).sort()).toEqual(["activities", "semester"]);
    await expectError(admin.call("startSchoolYear", { from: 2569, term: TERM }), /ยังไม่ได้ประมวลผลปลายภาค/);
    expect((await plan()).status).toBe("draft");
  });

  it("แก้รายคน นำเข้ารายชื่อ ม.1 และ ม.4 และเจอนักเรียนเดิมที่กรอกรหัสใหม่", async () => {
    await affairs.call("setActivityStatus", { id: "act1", action: "close" });
    await affairs.call("processSemester", { semesterId: SEM, finalize: true });

    await expectError(edit("moves", { set: [{ id: "10001", a: "go", c: "m3-1" }] }), /ม\.1 หรือ ม\.2/);
    await expectError(edit("moves", { set: [{ id: "99999", a: "grad" }] }), /ไม่พบนักเรียน/);
    await edit("moves", { set: [{ id: "20001", a: "go", c: "m2-1" }] }); // ซ้ำชั้น

    const r = await edit("roster", {
      rows: [
        newRow("30001", "นักเรียน30001", 4, 1, 1, { lastName: "ทดสอบ", birthDate: "" }), // ม.3 เดิม ใช้รหัสเดิม
        newRow("40001", "สมศรี", 4, 1, 2), // มาจากโรงเรียนอื่น
        newRow("40002", "นักเรียน30002", 4, 1, 3, { lastName: "ทดสอบ", birthDate: "15/03/2553" }), // คนเดิมแต่กรอกรหัสใหม่
        newRow("11001", "ใหม่", 1, 1, 1),
        newRow("11002", "ขาดวันเกิด", 1, 1, 2, { birthDate: "" }),
        newRow("10003", "ชื่อไม่ตรง", 2, 1, 9),
      ],
    });
    expect(r).toMatchObject({ moved: 2, entrants: 3, same: 1 });
    expect(r.errors).toEqual([expect.objectContaining({ row: 3, message: expect.stringMatching(/นักเรียนใหม่.*วันเกิด/) })]);
    expect(r.renamed.map((x) => x.studentId)).toEqual(["10003"]);

    let v = await plan();
    expect(v.checks.block.map((x) => x.code)).toEqual(["same"]);
    expect(v.entrants.find((e) => e.id === "40002").same).toMatchObject({ id: "30002", sure: true });
    await edit("entrant", { id: "40002", decision: "same" });
    v = await plan();
    expect(rowOf(v, "30002")).toMatchObject({ a: "go", c2: "m4-1", n2: 3 });
    expect(v.entrants.map((e) => e.id).sort()).toEqual(["11001", "40001"]);
    expect(rowOf(v, "10003")).toMatchObject({ c2: "m2-1", n2: 9 });
    expect(rowOf(v, "20001")).toMatchObject({ c2: "m2-1", n2: 10 }); // เลขที่ 1 เป็นของคนที่เลื่อนขึ้นมา
    expect(v.checks.block).toEqual([]);
    expect(v.checks.warn.map((x) => x.code)).toContain("wait");

    await edit("advisors", { set: { "m1-1": ["t-six"], "m4-1": ["t-affairs"] } });
    expect((await plan()).advisors).toMatchObject({ "m1-1": ["t-six"], "m4-1": ["t-affairs"], "m2-1": ["t-one"] });
    // ข้อมูลจริงยังไม่เปลี่ยน
    expect((await student("10001")).classId).toBe("m1-1");
    expect(await student("11001")).toBeUndefined();
  });
});

describe("เริ่มใช้และย้อนกลับ", () => {
  it("เลื่อนชั้นทั้งโรงเรียน ผลปีก่อนไม่เปลี่ยน", async () => {
    const before = await get(`results/${SEM}_10001`);
    const r = await admin.call("startSchoolYear", { from: 2569, term: TERM });
    expect(r.counts).toEqual({ up: 5, repeat: 1, grad: 1, grad3: 1, out: 0, entrants: 2 });

    expect(await student("10001")).toMatchObject({ classId: "m2-1", gradeLevel: 2, number: 1, classHistory: { y2569: { classId: "m1-1", number: 1 } } });
    expect(await student("20001")).toMatchObject({ classId: "m2-1", number: 10 });
    expect(await student("30001")).toMatchObject({ classId: "m4-1", gradeLevel: 4 });
    expect(await student("30003")).toMatchObject({ status: "graduated", classId: "", leftYear: 2569, gradeLevel: 3 });
    expect(await student("60001")).toMatchObject({ status: "graduated", classId: "" });
    expect(await student("60002")).toMatchObject({ status: "transferred", classId: "", classHistory: { y2569: { out: true } } });
    expect(await student("11001")).toMatchObject({ status: "active", classId: "m1-1", faceStatus: "none", fullName: "ด.ช.ใหม่ ใหม่" });
    expect(await claimsOf("10001")).toMatchObject({ roles: ["student"], classId: "m2-1", grade: 2 });

    expect(await get("teachers/t-one")).toMatchObject({ homeroomClasses: ["m2-1"] });
    expect(await get("teachers/t-two")).toMatchObject({ homeroomClasses: [] }); // นักเรียนคนเดียวของห้องซ้ำชั้น จึงไม่มี ม.3/1
    expect(await get("teachers/t-affairs")).toMatchObject({ homeroomClasses: ["m4-1"], roles: ["homeroom", "affairs"] });
    expect((await adb.collection("classes").get()).docs.map((d) => d.id).sort()).toEqual(["m1-1", "m2-1", "m4-1"]);
    expect(await get("classes/m2-1")).toMatchObject({ studentCount: 4, homeroomTeachers: ["t-one"] });
    expect((await get("notes/n1")).classId).toBe("m2-1");
    expect(await get("schoolYears/2569")).toMatchObject({ classes: { "m1-1": { count: 2, grade: 1, advisors: [{ id: "t-one" }] } } });
    expect(await get(`semesters/${SEM}`)).toMatchObject({ frozen: true, status: "closed" });
    expect(await get(`semesters/${NEXT}`)).toMatchObject({ status: "active", year: 2570, term: 1, ...TERM, requiredHours: { 1: 3 } });

    // ประมวลผลปีก่อนซ้ำ: ใช้ห้องของปีนั้น ผลเหมือนเดิม
    const again = await affairs.call("processSemester", { semesterId: SEM });
    expect(again.count).toBe(8); // ไม่รวมคนที่ย้ายออกกลางปี
    const after = await get(`results/${SEM}_10001`);
    expect({ ...after, computedAt: null }).toEqual({ ...before, computedAt: null });
    expect((await get(`results/${SEM}_60001`)).classId).toBe("m6-1");
    await expectError(admin.call("startSchoolYear", { from: 2569, term: TERM }), /ขึ้นปีการศึกษานี้ไปแล้ว/);
  });

  it("ภาคเรียนของปีก่อน: เปิดกิจกรรมทั้งห้องอีกไม่ได้ และตั้งเป็นภาคเรียนปัจจุบันไม่ได้", async () => {
    await expectError(affairs.call("setActivityStatus", { id: "act1", action: "reopen", reason: "ทดสอบ", keepOpenDays: 1 }), /ขึ้นปีการศึกษาใหม่ไปแล้ว/);
    await expectError(affairs.call("upsertSemester", { year: 2569, term: 2, startDate: "2026-11-01", endDate: "2027-03-31", active: true }), /ขึ้นปีการศึกษาใหม่ไปแล้ว/);
  });

  it("ผู้สำเร็จการศึกษาเข้าดูผลของตนได้ แต่ทำอย่างอื่นไม่ได้ · ครบ 1 ปีเข้าไม่ได้", async () => {
    const c = await login("60001");
    expect(await claimsOf("60001")).toMatchObject({ roles: ["alumni"], classId: "" });
    await c.call("registerSession", { deviceId: "device-60001", sessionId: "session-60001", label: "มือถือ" });
    const rec = await c.call("getStudentRecord", {});
    expect(rec.results).toEqual([expect.objectContaining({ semesterId: SEM, semesterLabel: "ภาคเรียนที่ 2/2569", classId: "m6-1" })]);
    expect(rec.attendance).toEqual([expect.objectContaining({ activityId: "act1", activity: expect.objectContaining({ name: "อบรมคุณธรรม", hours: 3 }) })]);
    expect(rec.points).toHaveLength(1);
    await expectError(c.call("getStudentCards", {}), /ไม่มีสิทธิ์/);
    await expectError(c.call("requestDeviceTransfer", { deviceId: "device-new-1" }), /ไม่มีสิทธิ์/);

    // งานล้างข้อมูลประจำวัน: ยังไม่ครบกำหนดคงเลขบัตรไว้ ครบแล้วลบ (เหลือแฮชวันเกิดไว้ใช้เมื่อกลับเข้าเรียน)
    await adb.doc("students/60001").update({ hasNationalId: true });
    await adb.doc("studentSecrets/60001").set({ nationalIdHash: "s1$ทดสอบ" }, { merge: true });
    await runScheduled("dailyCleanup");
    expect((await get("studentSecrets/60001")).nationalIdHash).toBe("s1$ทดสอบ");
    await adb.doc("students/60001").update({ accessUntil: Timestamp.fromMillis(Date.now() - 1000) });
    await expectError(login("60001"), /ครบกำหนด/);
    await expectError(c.call("getStudentRecord", {}), /ครบกำหนด/);
    await runScheduled("dailyCleanup");
    expect(await student("60001")).toMatchObject({ hasNationalId: false, accessUntil: null });
    const secret = await get("studentSecrets/60001");
    expect(secret.nationalIdHash).toBeUndefined();
    expect(secret.birthDateHash).toBeTruthy();
    await expectError(login("60001"));
    await expectError(login("60002"), /ไม่อยู่ในสถานะใช้งาน/);
  });

  it("ครูที่ปรึกษาเห็นประวัติปีก่อนของนักเรียนที่ตามขึ้นชั้น แต่ไม่เห็นของห้องอื่น", async () => {
    const t = await clientFor(await aauth.createCustomToken("uid-t-one"));
    expect((await t.call("getStudentRecord", { studentId: "10001" })).results[0].classId).toBe("m1-1");
    await expectError(t.call("getStudentRecord", { studentId: "30001" }), /ไม่อยู่ในห้อง/);
  });

  it("ย้อนกลับได้จนกว่าจะมีกิจกรรมของปีใหม่ ข้อมูลกลับเป็นเหมือนเดิม แล้วเริ่มใช้ใหม่ได้", async () => {
    await login("11001", "20/01/2557");
    expect((await plan()).last).toMatchObject({ from: 2569, to: 2570, undo: true, by: "ผู้ดูแล" });
    await adb.doc("activities/new1").set({ name: "ปฐมนิเทศ", semesterId: NEXT, status: "draft", targets: ["m1-1"], targetStudents: [] });
    await expectError(admin.call("startSchoolYear", { from: 2569, undo: true, reason: "ทดสอบ" }), /มีกิจกรรมของปีการศึกษา 2570/);
    await adb.doc("activities/new1").delete();
    await admin.call("startSchoolYear", { from: 2569, undo: true, reason: "เลือกห้องผิด" });

    expect(await student("10001")).toMatchObject({ classId: "m1-1", gradeLevel: 1, number: 1, classHistory: {} });
    const g = await student("60001");
    expect(g).toMatchObject({ status: "active", classId: "m6-1" });
    expect(g.accessUntil).toBeUndefined();
    expect(await student("60002")).toMatchObject({ status: "transferred", classId: "m6-1" });
    expect(await student("11001")).toBeUndefined();
    expect(await get("studentSecrets/11001")).toBeUndefined();
    await expect(aauth.getUser("stu_11001")).rejects.toThrow();
    expect(await get("teachers/t-affairs")).toMatchObject({ homeroomClasses: [], roles: ["affairs"] });
    expect((await adb.collection("classes").get()).docs.map((d) => d.id).sort()).toEqual(["m1-1", "m1-2", "m2-1", "m3-1", "m6-1"]);
    expect(await get(`semesters/${NEXT}`)).toBeUndefined();
    expect((await get(`semesters/${SEM}`)).frozen).toBeUndefined();
    expect(await claimsOf("10001")).toMatchObject({ classId: "m1-1", grade: 1 });
    expect(await claimsOf("60001")).toMatchObject({ roles: ["student"], classId: "m6-1" });

    // แผนที่ทำไว้ยังอยู่ครบ
    const v = await plan();
    expect(v).toMatchObject({ from: 2569, status: "draft", counts: { up: 5, repeat: 1, entrants: 2 } });
    await admin.call("startSchoolYear", { from: 2569, term: TERM });
    expect(await student("11001")).toMatchObject({ classId: "m1-1" });
  });

  it("หยุดกลางทางแล้วทำต่อจากที่ค้าง", async () => {
    await admin.call("startSchoolYear", { from: 2569, undo: true, reason: "ทดสอบทำต่อ" });
    await admin.call("startSchoolYear", { from: 2569, term: TERM });
    // จำลองว่าหยุดหลังย้ายนักเรียนแล้ว แต่ยังไม่ได้เพิ่มนักเรียนใหม่
    const steps = await adb.collection("yearPlans/2569/steps").orderBy("n").get();
    const mid = steps.docs.find((s) => s.get("data").includes("students/11001"));
    await mid.ref.update({ done: false });
    await adb.doc("students/11001").delete();
    await adb.doc("yearPlans/2569").update({ status: "applying", lockUntil: Date.now() + 60_000 });
    await expectError(admin.call("startSchoolYear", { from: 2569, term: TERM }), /กำลังดำเนินการอยู่/);
    expect(await plan()).toMatchObject({ from: 2569, status: "applying", busy: true });
    await adb.doc("yearPlans/2569").update({ lockUntil: 0 });
    await admin.call("startSchoolYear", { from: 2569, term: TERM });
    expect(await student("11001")).toMatchObject({ classId: "m1-1" });
    expect(await student("10001")).toMatchObject({ classId: "m2-1", classHistory: { y2569: { classId: "m1-1" } } });
  });

  it("คนที่จบไปแล้วกลับเข้าเรียนด้วยการนำเข้าไฟล์ ต้องยืนยันก่อน", async () => {
    const rows = [{ row: 2, studentId: "30003", prefix: "น.ส.", firstName: "นักเรียน30003", lastName: "ทดสอบ", gradeLevel: 4, room: 1, number: 20, birthDate: "15/03/2553" }];
    const no = await admin.call("importStudents", { rows });
    expect(no.errors[0].message).toMatch(/จบการศึกษาไปแล้ว/);
    await expectError(admin.call("setStudentStatus", { studentIds: ["30003"], status: "active", reason: "กลับมา" }), /นำเข้าด้วยไฟล์/);
    const yes = await admin.call("importStudents", { rows, reactivate: true });
    expect(yes).toMatchObject({ returned: 1, errors: [] });
    const s = await student("30003");
    expect(s).toMatchObject({ status: "active", classId: "m4-1", classHistory: { y2569: { classId: "m3-1" } } });
    expect(s.accessUntil).toBeUndefined();
  });
});
