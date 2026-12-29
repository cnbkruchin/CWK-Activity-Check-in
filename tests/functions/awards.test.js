import { beforeAll, describe, expect, it } from "vitest";
import { aauth, adb, clearAll, clientFor, expectError, seedStudent, seedTeacher, Timestamp } from "./helpers.js";

// คะแนนห้อง ผู้มีผลงานดีเด่น การอนุมัติรางวัล และเกียรติบัตรที่ผู้รับดาวน์โหลดเอง
const SEM = "2569-2";
const DAY = 86_400_000;
const now = Date.now();
const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64")}`;
const DATE = "2027-03-20";

let affairs;
let advisor; // ที่ปรึกษา ม.1/1 และผู้รับผิดชอบกิจกรรม
let other; // ที่ปรึกษา ม.1/2
let director;
const students = {};

const score = async (id) => (await adb.doc(`awardScores/${SEM}_${id}`).get()).data();
const award = async (id) => (await adb.doc(`awards/${SEM}_${id}`).get()).data();
const approve = (client, kind, targetIds, more = {}) => client.call("approveAwards", { semesterId: SEM, kind, targetIds, date: DATE, ...more });

async function activity(id, daysAgo, attendance) {
  const start = now - daysAgo * DAY;
  const end = start + 3_600_000;
  await adb.doc(`activities/${id}`).set({
    name: `กิจกรรม ${id}`, type: "จิตอาสา", semesterId: SEM, start: Timestamp.fromMillis(start), end: Timestamp.fromMillis(end), hours: 1, points: null,
    targets: ["m1-1", "m1-2"], targetStudents: [], targetCount: 4, owner: "t-advisor", owners: ["t-advisor"], ownerName: "ครูที่ปรึกษา", status: "closed", windows: {}, isRemedial: false, countsHours: true, photos: ["x.jpg"], modes: ["A"],
  });
  for (const [sid, came] of Object.entries(attendance)) {
    if (!came) continue;
    await adb.doc(`activities/${id}/attendance/${sid}`).set({
      studentId: sid, classId: sid === "20003" || sid === "20004" ? "m1-2" : "m1-1", semesterId: SEM, checkInAt: Timestamp.fromMillis(start - 60_000), checkOutAt: Timestamp.fromMillis(end), onTime: came !== "late", presencePercent: 100, hoursEarned: 1, flags: [],
    });
  }
}
const loginAs = async (sid, classId) => {
  const uid = `stu_${sid}`;
  await aauth.createUser({ uid }).catch(() => undefined);
  await aauth.setCustomUserClaims(uid, { roles: ["student"], sid, classId, grade: 1 });
  return clientFor(await aauth.createCustomToken(uid));
};

beforeAll(async () => {
  await clearAll();
  await adb.doc(`semesters/${SEM}`).set({ year: 2569, term: 2, label: "ภาคเรียนที่ 2/2569", startDate: "2026-11-01", endDate: "2027-03-31", requiredHours: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 }, passPercent: 80, riskMarginHours: 1, status: "active", hoursRule: "share" });
  // เกณฑ์ที่โรงเรียนตั้งน้ำหนักเอง
  await adb.doc("settings/awards").set({ weights: { student: { full: 25, review: 0, join: 40, onTime: 15, points: 20 } } });
  await adb.doc("classes/m1-1").set({ classId: "m1-1", gradeLevel: 1, room: 1, studentCount: 2, advisors: [{ id: "t-advisor", name: "ครูที่ปรึกษา" }] });
  await adb.doc("classes/m1-2").set({ classId: "m1-2", gradeLevel: 1, room: 2, studentCount: 2, advisors: [] });
  affairs = await seedTeacher("t-affairs", { roles: ["affairs"], name: "ฝ่ายกิจการ" });
  advisor = await seedTeacher("t-advisor", { roles: ["homeroom", "activity_owner"], homeroomClasses: ["m1-1"], name: "ครูที่ปรึกษา" });
  other = await seedTeacher("t-other", { roles: ["homeroom"], homeroomClasses: ["m1-2"], name: "ครูอีกห้อง" });
  director = await seedTeacher("t-exec", { roles: ["executive"], name: "ผู้อำนวยการ" });
  for (const [sid, cid, n] of [["20001", "m1-1", 1], ["20002", "m1-1", 2], ["20003", "m1-2", 1], ["20004", "m1-2", 2]]) {
    await seedStudent(sid, cid, n);
    students[sid] = await loginAs(sid, cid);
  }
  await adb.doc("students/20001").update({ faceStatus: "approved" });
  await adb.doc("students/20002").update({ consent: { version: "1.0", declined: true, withdrawnAt: null } });
  await activity("w1", 21, { 20001: true, 20002: true, 20003: true, 20004: true });
  await activity("w2", 14, { 20001: true, 20002: "late", 20003: true });
  await activity("w3", 7, { 20001: true, 20002: true, 20003: true });
  await adb.collection("pointsLedger").add({ studentId: "20001", classId: "m1-1", semesterId: SEM, points: 15, source: "manual", createdAt: Timestamp.now() });
}, 120_000);

describe("คะแนนห้องและการเสนอชื่อ", () => {
  it("เฉพาะฝ่ายกิจการฯ คิดคะแนนใหม่ แก้เกณฑ์ และอนุมัติได้", async () => {
    for (const c of [advisor, director, students["20001"]]) {
      await expectError(c.call("refreshAwardScores", { semesterId: SEM }), /ไม่มีสิทธิ์/);
      await expectError(c.call("saveAwardRules", { rules: {} }), /ไม่มีสิทธิ์/);
      await expectError(approve(c, "student", ["20001"]), /ไม่มีสิทธิ์/);
      await expectError(c.call("revokeAward", { awardId: `${SEM}_student_20001`, reason: "ทดสอบ" }), /ไม่มีสิทธิ์/);
      await expectError(c.call("setAwardCertificate", { semesterId: SEM, kind: "student", date: DATE }), /ไม่มีสิทธิ์/);
    }
    await expectError(approve(affairs, "student", ["20001"]), /ยังไม่มีคะแนน/);
  });

  it("คิดคะแนนห้อง นักเรียน ครูที่ปรึกษา และผู้จัดกิจกรรมจากข้อมูลจริง", async () => {
    await affairs.call("refreshAwardScores", { semesterId: SEM });
    const rooms = await score("rooms");
    expect(rooms).toMatchObject({ activities: 3, finalized: false, counted: ["w1", "w2", "w3"] });
    expect(rooms.rows[0]).toMatchObject({ expected: 6, came: 6, done: 6, onTime: 5, prevRank: null });
    expect(rooms.rows.map((r) => [r.name, r.score, r.gradeRank, r.proposed])).toEqual([
      ["ม.1/1", 98.33, 1, true], // ตรงเวลา 5 ใน 6
      ["ม.1/2", 56.67, 2, false], // มา 4 ใน 6 · เข้าร่วมดี 1 ใน 3 กิจกรรม
    ]);
    const m1 = (await score("m1")).rows;
    expect(m1.map((r) => [r.id, r.score, r.classRank, r.proposed, r.out])).toEqual([
      ["20001", 100, 1, true, null],
      ["20003", 80, 1, true, null], // ไม่มีคะแนนเชิงบวก
      ["20002", 75, 2, false, "low"],
      ["20004", 26.66, 2, false, "hours"], // 33.33% ของน้ำหนัก 80
    ]);
    expect((await score("m2")).rows).toEqual([]);
    const t = await score("teachers");
    expect(t.advisor[0]).toMatchObject({ id: "t-advisor", parts: { present: null, care: null, room: 98.33, pass: 100, register: 100 }, proposed: true }); // ผู้ไม่ยินยอมไม่นับ
    expect(t.organizer).toHaveLength(1);
    expect(t.organizer[0]).toMatchObject({ id: "t-advisor", acts: 3, parts: { load: 100, report: null, photo: 100, rating: null }, toReport: 0 }); // กิจกรรมก่อนมีระบบรายงานไม่นำมาหัก
  }, 120_000);

  it("แก้เกณฑ์แล้วคิดคะแนนใหม่ทันที · น้ำหนักไม่ครบ 100 บันทึกไม่ได้", async () => {
    const { rules } = await score("rooms");
    await expectError(affairs.call("saveAwardRules", { rules: { ...rules, weights: { ...rules.weights, room: { join: 50, steady: 30, full: 20, onTime: 10 } } }, semesterId: SEM }), /รวมกันได้ 100/);
    await affairs.call("saveAwardRules", { rules: { ...rules, minScore: 70, quota: { ...rules.quota, student: { scope: "grade", count: 2 } } }, semesterId: SEM });
    const m1 = (await score("m1")).rows;
    expect(m1.filter((r) => r.proposed).map((r) => r.id)).toEqual(["20001", "20003"]);
    expect(m1.find((r) => r.id === "20002").out).toBe(null);
    expect((await adb.doc("settings/awards").get()).data()).toMatchObject({ minScore: 70, updatedBy: "t-affairs" });
  }, 120_000);
});

describe("อนุมัติรางวัลและเกียรติบัตร", () => {
  let templateId;

  it("แบบเกียรติบัตรมีลายเซ็นได้ เก็บแยกจากแบบ และแก้ข้อความแล้วภาพยังอยู่", async () => {
    const block = (o) => ({ x: 100, y: 200, w: 400, size: 30, bold: false, fit: false, color: "#5b2a86", align: "center", visible: true, ...o });
    const template = { name: "รางวัล", orientation: "landscape", background: { kind: "builtin", key: "gold", fit: "stretch" }, thaiDigits: true, blocks: [block({ id: "name", kind: "text", text: "{ชื่อ} {รางวัล}" }), block({ id: "sg1", kind: "sign", w: 120 })] };
    await expectError(affairs.call("saveCertificateTemplate", { template }), /ภาพลายเซ็น/);
    ({ id: templateId } = await affairs.call("saveCertificateTemplate", { template, signs: { sg1: PNG } }));
    await affairs.call("saveCertificateTemplate", { id: templateId, template: { ...template, name: "รางวัล 2" } });
    expect((await adb.doc(`certificateSigns/${templateId}`).get()).get("signs")).toEqual({ sg1: PNG });
    expect(JSON.stringify((await adb.doc(`certificateTemplates/${templateId}`).get()).data())).not.toContain("base64");
    const logs = await adb.collection("auditLogs").where("target", "==", `certificateTemplates/${templateId}`).get();
    expect(JSON.stringify(logs.docs.map((d) => d.data()))).not.toContain("base64");
  });

  it("ก่อนอนุมัติดาวน์โหลดไม่ได้ · อนุมัติแล้วเฉพาะเจ้าของได้ · อนุมัติซ้ำไม่ออกเลขใหม่", async () => {
    const id = `${SEM}_student_20001`;
    const get = (c, awardId = id) => c.call("getAwardCertificate", { awardId });
    await expectError(get(students["20001"]), /ไม่พบรางวัลนี้/);
    await expectError(approve(affairs, "student", ["20001"], { templateId: "missing" }), /ไม่พบแบบเกียรติบัตร/);
    await expectError(approve(affairs, "student", ["99999"]), /ไม่พบคะแนนของ 99999/);
    await expectError(approve(affairs, "student", ["20001"], { date: "20/3/2570" }), /วันที่มอบ/);

    expect(await approve(affairs, "student", ["20001", "20003"], { templateId })).toMatchObject({ approved: 2, skipped: 0 });
    expect(await approve(affairs, "student", ["20001"], { templateId })).toMatchObject({ approved: 0, skipped: 1 });
    expect(await award("student_20001")).toMatchObject({ studentId: "20001", teacherId: null, classId: "m1-1", title: "นักเรียนดีเด่นด้านกิจกรรม", score: 100, certNo: "1/2569", proposed: true, approvedBy: "t-affairs", semesterLabel: "ภาคเรียนที่ 2/2569" });

    const got = await get(students["20001"]);
    expect(got).toMatchObject({ award: { id, name: "ด.ช.นักเรียน20001 ทดสอบ", date: DATE }, template: { name: "รางวัล 2" }, image: null, signs: { sg1: PNG } });
    expect(got.template).not.toHaveProperty("createdBy");
    expect(got.award.code).toMatch(/^[0-9A-Z]{12}$/);
    expect(got.codes).toEqual({ [id]: got.award.code });
    for (const c of [advisor, affairs, director]) expect((await get(c)).award.id).toBe(id); // ครูที่ปรึกษาของห้อง ฝ่ายกิจการฯ ผู้บริหาร
    for (const c of [students["20002"], students["20003"], other]) await expectError(get(c), /ไม่พบรางวัลนี้/);
    await expectError((await clientFor()).call("getAwardCertificate", { awardId: id }));
  });

  it("เลือกผู้ที่ระบบไม่ได้เสนอ ต้องระบุเหตุผล", async () => {
    await expectError(approve(affairs, "student", ["20004"]), /ระบุเหตุผล/);
    await approve(affairs, "student", ["20004"], { note: "ตัวแทนโรงเรียนแข่งขันระดับจังหวัด" });
    expect(await award("student_20004")).toMatchObject({ proposed: false, note: "ตัวแทนโรงเรียนแข่งขันระดับจังหวัด", certNo: "3/2569", templateId: "" });
    expect(await students["20004"].call("getAwardCertificate", { awardId: `${SEM}_student_20004` })).toMatchObject({ template: null, signs: {} });
  });

  it("รางวัลห้อง: นักเรียนในห้องดาวน์โหลดได้ ห้องอื่นไม่ได้ · รางวัลครู: เฉพาะเจ้าของ", async () => {
    await approve(affairs, "room", ["m1-1"], { templateId });
    expect(await award("room_m1-1")).toMatchObject({ name: "ม.1/1", classId: "m1-1", studentId: null, advisors: ["ครูที่ปรึกษา"] });
    const room = { awardId: `${SEM}_room_m1-1` };
    expect((await students["20002"].call("getAwardCertificate", room)).award.kind).toBe("room");
    await expectError(students["20003"].call("getAwardCertificate", room), /ไม่พบรางวัลนี้/);
    await approve(affairs, "advisor", ["t-advisor"], { templateId });
    await approve(affairs, "organizer", ["t-advisor"], { templateId });
    const mine = { awardId: `${SEM}_advisor_t-advisor` };
    expect((await advisor.call("getAwardCertificate", mine)).award).toMatchObject({ rooms: ["m1-1"], teacherId: "t-advisor", classId: null });
    await expectError(other.call("getAwardCertificate", mine), /ไม่พบรางวัลนี้/);
    await expectError(students["20001"].call("getAwardCertificate", mine), /ไม่พบรางวัลนี้/);
  });

  it("เปลี่ยนแบบ/วันที่มอบของที่อนุมัติแล้วทั้งประเภท · ลบแบบแล้วใช้แบบมาตรฐานแทน", async () => {
    expect(await affairs.call("setAwardCertificate", { semesterId: SEM, kind: "student", templateId, date: "2027-03-31" })).toMatchObject({ updated: 3 });
    expect(await award("student_20004")).toMatchObject({ templateId, date: "2027-03-31" });
    expect(await award("room_m1-1")).toMatchObject({ date: DATE });
    await affairs.call("deleteCertificateTemplate", { id: templateId });
    expect((await adb.doc(`certificateSigns/${templateId}`).get()).exists).toBe(false);
    expect(await students["20001"].call("getAwardCertificate", { awardId: `${SEM}_student_20001` })).toMatchObject({ template: null, image: null, signs: {} });
  });

  it("ยกเลิกรางวัล: ดาวน์โหลดไม่ได้อีก และอนุมัติใหม่ได้เลขใหม่ ไม่ใช้เลขเดิมซ้ำ", async () => {
    const awardId = `${SEM}_student_20003`;
    await expectError(affairs.call("revokeAward", { awardId, reason: "" }), /เหตุผล/);
    await affairs.call("revokeAward", { awardId, reason: "อนุมัติผิดคน" });
    await expectError(students["20003"].call("getAwardCertificate", { awardId }), /ไม่พบรางวัลนี้/);
    await expectError(affairs.call("revokeAward", { awardId, reason: "อนุมัติผิดคน" }), /ไม่พบรางวัลนี้/);
    await approve(affairs, "student", ["20003"]);
    expect((await award("student_20003")).certNo).toBe("7/2569");
    const logs = await adb.collection("auditLogs").where("action", "in", ["approve_award", "revoke_award", "save_award_rules", "set_award_certificate"]).get();
    expect(logs.docs.map((d) => d.get("action")).sort()).toEqual([...Array(6).fill("approve_award"), "revoke_award", "save_award_rules", "set_award_certificate"]);
    expect(logs.docs.find((d) => d.get("action") === "revoke_award").data()).toMatchObject({ reason: "อนุมัติผิดคน", before: { certNo: "2/2569" } });
  });

  it("ปิดภาคเรียนแล้วคิดคะแนนใหม่: ใช้ผล ณ วันปิด แม้นักเรียนย้ายออกไปแล้ว", async () => {
    await affairs.call("processSemester", { semesterId: SEM, finalize: true });
    await adb.doc("students/20001").update({ status: "transferred" });
    await affairs.call("refreshAwardScores", { semesterId: SEM });
    expect(await score("m1")).toMatchObject({ finalized: true });
    expect((await score("m1")).rows.map((r) => r.id)).toContain("20001");
  }, 120_000);
});
