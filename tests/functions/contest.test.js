import { getStorage } from "firebase-admin/storage";
import { beforeAll, describe, expect, it } from "vitest";
import { aauth, adb, artdb, clearAll, clientFor, expectError, seedStudent, seedTeacher, Timestamp } from "./helpers.js";

// คะแนนห้องแบบเรียลไทม์ บันทึกความดี ประเมินกิจกรรม ความเห็นครูที่ปรึกษา ประกาศผล และทะเบียนคุมเกียรติบัตร
const SEM = "2569-2";
const MIN = 60_000;
const now = Date.now();
const CLASS_OF = { 30001: "m1-1", 30002: "m1-1", 30003: "m1-1", 30004: "m1-1", 30005: "m1-1", 30006: "m1-2", 30007: "m1-2" };
let affairs;
let advisor; // ที่ปรึกษา ม.1/1
let owner; // ครูผู้รับผิดชอบกิจกรรม และฝ่ายกิจการฯ อีกคนหนึ่ง
let boss;
const students = {};

const liveNode = async (id) => (await artdb.ref(`roomLive/${SEM}/${id}`).get()).val();
const cells = (n) => n && Object.fromEntries(Object.entries(n.per).map(([c, { e, a, o, c: done }]) => [c, [e, a, o, done]]));
const rooms = async () => (await adb.doc(`awardScores/${SEM}_rooms`).get()).data();
/** รอผลจากงานเบื้องหลัง */
async function until(read, want) {
  let got;
  for (let i = 0; i < 100; i++) {
    got = await read();
    if (JSON.stringify(got) === JSON.stringify(want)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  expect(got).toEqual(want);
}
async function activity(id, more = {}) {
  await adb.doc(`activities/${id}`).set({
    name: `กิจกรรม ${id}`, type: "จิตอาสา", semesterId: SEM, start: Timestamp.fromMillis(now - 20 * MIN), end: Timestamp.fromMillis(now + 40 * MIN), hours: 1, points: null,
    targets: ["m1-1", "m1-2"], targetStudents: [], targetCount: 7, owner: "t-owner", owners: ["t-owner"], ownerName: "ครูผู้จัด", status: "published", windows: {},
    windowStart: Timestamp.fromMillis(now - 50 * MIN), windowEnd: Timestamp.fromMillis(now + 70 * MIN), isRemedial: false, countsHours: true, photos: [], modes: ["A"], assignedKiosks: [], kioskCountOverride: null, ...more,
  });
}
const attend = (id, sid, more = {}) =>
  adb.doc(`activities/${id}/attendance/${sid}`).set({
    studentId: sid, studentName: `ชื่อ ${sid}`, classId: CLASS_OF[sid], number: 1, semesterId: SEM, checkInAt: Timestamp.fromMillis(now - 15 * MIN), checkOutAt: null, onTime: true, late: false, presencePercent: null, hoursEarned: 0, pointsEarned: 0, flags: [], ...more,
  });
const out = { checkOutAt: Timestamp.fromMillis(now), hoursEarned: 1, presencePercent: 100 };

beforeAll(async () => {
  await clearAll();
  await adb.doc(`semesters/${SEM}`).set({ year: 2569, term: 2, label: "ภาคเรียนที่ 2/2569", startDate: "2026-11-01", endDate: "2027-03-31", requiredHours: { 1: 3 }, passPercent: 80, riskMarginHours: 1, status: "active", hoursRule: "share" });
  await adb.doc("settings/awards").set({ minActivities: 1, minScore: 0 });
  for (const [c, n] of [["m1-1", 5], ["m1-2", 2]]) await adb.doc(`classes/${c}`).set({ classId: c, gradeLevel: 1, room: Number(c.slice(3)), studentCount: n, advisors: [] });
  affairs = await seedTeacher("t-affairs", { roles: ["affairs"], name: "ฝ่ายกิจการ" });
  boss = await seedTeacher("t-boss", { roles: ["affairs", "activity_owner"], name: "หัวหน้างาน" });
  advisor = await seedTeacher("t-advisor", { roles: ["homeroom"], homeroomClasses: ["m1-1"], name: "ครูที่ปรึกษา" });
  owner = await seedTeacher("t-owner", { roles: ["activity_owner"], name: "ครูผู้จัด" });
  for (const [i, [sid, classId]] of Object.entries(CLASS_OF).entries()) {
    await seedStudent(sid, classId, i + 1);
    const uid = `stu_${sid}`;
    await aauth.createUser({ uid }).catch(() => undefined);
    await aauth.setCustomUserClaims(uid, { roles: ["student"], sid, classId, grade: 1 });
    students[sid] = await clientFor(await aauth.createCustomToken(uid));
  }
  await activity("live");
}, 120_000);

describe("คะแนนห้องแบบเรียลไทม์", () => {
  it("คนแรกเช็กอิน เปิดยอดสดของทุกห้อง · เช็กเอาต์ ทุจริต และลบการเข้าร่วม ปรับยอดตาม · ไม่มีข้อมูลรายคน", async () => {
    expect(await liveNode("live")).toBeNull();
    await attend("live", "30001");
    await until(async () => cells(await liveNode("live")), { "m1-1": [5, 1, 1, 0], "m1-2": [2, 0, 0, 0] });
    const node = await liveNode("live");
    expect(node).toMatchObject({ name: "กิจกรรม live", inUntil: now + 10 * MIN, outUntil: now + 70 * MIN });
    expect(JSON.stringify(node)).not.toMatch(/3000|ชื่อ/);

    await Promise.all([attend("live", "30002", { onTime: false }), attend("live", "30003"), attend("live", "30004"), attend("live", "30006")]);
    await attend("live", "30001", out);
    await until(async () => cells(await liveNode("live")), { "m1-1": [5, 4, 3, 1], "m1-2": [2, 1, 1, 0] });
    await affairs.call("editAttendance", { activityId: "live", studentId: "30004", action: "mark_fraud", reason: "ทดสอบ" });
    await adb.doc("activities/live/attendance/30003").delete();
    await until(async () => cells(await liveNode("live")), { "m1-1": [5, 2, 1, 1], "m1-2": [2, 1, 1, 0] });
  }, 60_000);

  it("อนุมัติใบลา: จำนวนที่ต้องมาลดลงทันที · ขยายเวลา: เวลาปิดเช็กอินเปลี่ยนตาม", async () => {
    await adb.doc("leaves/l1").set({ studentId: "30005", studentName: "ก", classId: "m1-1", activityId: "live", activityName: "กิจกรรม live", semesterId: SEM, status: "pending", createdAt: Timestamp.now() });
    await advisor.call("reviewLeave", { leaveId: "l1", approve: true });
    expect(cells(await liveNode("live"))["m1-1"]).toEqual([4, 2, 1, 1]);
    await owner.call("extendActivity", { id: "live", inMin: 15, outMin: 0, reason: "ฝนตก" });
    await until(async () => (await liveNode("live")).inUntil, now + 25 * MIN);
  }, 60_000);

  it("ปิดกิจกรรม: ย้ายเข้าคะแนนสรุปแล้วเอายอดสดออก · แก้รายคนหลังปิด คะแนนห้องเปลี่ยนทันที", async () => {
    await affairs.call("setActivityStatus", { id: "live", action: "close" });
    expect(await liveNode("live")).toBeNull();
    const doc = await rooms();
    expect(doc.counted).toEqual(["live"]);
    const room = (d, id = "m1-1") => d.rows.find((r) => r.id === id);
    expect(room(doc)).toMatchObject({ expected: 4, came: 2, done: 1, onTime: 1, gradeRank: 1, prevRank: null });
    await affairs.call("editAttendance", { activityId: "live", studentId: "30004", action: "unmark_fraud", reason: "ทดสอบ" });
    const next = await rooms();
    expect(room(next)).toMatchObject({ came: 3, onTime: 2 });
    expect(room(next).score).toBeGreaterThan(room(doc).score);
    expect(room(next, "m1-2")).toEqual(room(doc, "m1-2"));
  }, 60_000);

  it("เปิดอีกครั้งยอดสดกลับมา · ยกเลิกกิจกรรมยอดสดหายไป", async () => {
    await affairs.call("setActivityStatus", { id: "live", action: "reopen", reason: "บันทึกเพิ่ม", keepOpenDays: 1 });
    await until(async () => cells(await liveNode("live")), { "m1-1": [4, 3, 2, 1], "m1-2": [2, 1, 1, 0] });
    expect((await rooms()).counted).toEqual([]);
    await activity("gone");
    await attend("gone", "30006");
    await until(async () => !!(await liveNode("gone")), true);
    await affairs.call("setActivityStatus", { id: "gone", action: "cancel", reason: "ฝนตกหนัก" });
    await until(() => liveNode("gone"), null);
  }, 60_000);

  it("กิจกรรมที่เลือกนักเรียนเป็นรายคน: นับเฉพาะคนที่เลือก", async () => {
    await activity("pick", { targets: ["m1-2"], targetStudents: ["30001", "30002"] });
    await attend("pick", "30001");
    await attend("pick", "30003"); // ไม่ใช่กลุ่มเป้าหมาย
    await until(async () => cells(await liveNode("pick")), { "m1-1": [2, 1, 1, 0], "m1-2": [2, 0, 0, 0] });
    expect((await liveNode("pick")).per["m1-1"].w).toBe(false);
    await adb.doc("activities/pick").delete();
    await until(() => liveNode("pick"), null);
  }, 60_000);
});

describe("บันทึกความดี", () => {
  const give = (c, studentIds, more = {}) => c.call("giveMerit", { activityId: "live", studentIds, type: "help", ...more });
  const points = async (sid) => (await adb.doc(`results/${SEM}_${sid}`).get()).get("points");
  it("ครูผู้รับผิดชอบบันทึกให้คนที่มา คนละครั้ง ไม่เกินจำนวนที่กำหนด · คะแนนเข้าผลของนักเรียนทันที", async () => {
    await expectError(give(advisor, ["30001"]), /เฉพาะครูผู้รับผิดชอบ/);
    await expectError(give(owner, ["30005"]), /ยังไม่ได้เช็กอิน/);
    await expectError(give(owner, ["30001"], { type: "other" }), /ไม่ถูกต้อง/);
    const before = await points("30001");
    expect(await give(owner, ["30001", "30002"], { note: "ยกเก้าอี้" })).toEqual({ ok: true, given: 2 });
    expect(await points("30001")).toBe(before + 3);
    expect((await adb.doc(`pointsLedger/live_30001_merit`).get()).data()).toMatchObject({ source: "merit", points: 3, reason: "ช่วยจัดเตรียมหรือเก็บงาน: ยกเก้าอี้" });
    await expectError(give(owner, ["30001"]), /ได้รับบันทึกความดีของกิจกรรมนี้แล้ว/);
    await expectError(give(owner, ["30004", "30006"]), /ไม่เกิน 3 คน .* เหลืออีก 1 คน/);
  }, 60_000);

  it("ยกเลิกได้ · ยืนยันทุจริตหรือลบการเข้าร่วม คะแนนความดีหายไปด้วย · ลบเฉพาะเช็กเอาต์ยังอยู่", async () => {
    await expectError(owner.call("removeMerit", { activityId: "live", studentId: "30002", reason: "" }), /เหตุผล/);
    await owner.call("removeMerit", { activityId: "live", studentId: "30002", reason: "บันทึกผิดคน" });
    expect((await adb.doc("activities/live/attendance/30002").get()).get("merit")).toBeNull();
    await expectError(owner.call("removeMerit", { activityId: "live", studentId: "30002", reason: "บันทึกผิดคน" }), /ไม่พบบันทึกความดี/);
    const merit = async () => (await adb.doc("pointsLedger/live_30001_merit").get()).exists;
    await affairs.call("editAttendance", { activityId: "live", studentId: "30001", action: "clear_out", reason: "ทดสอบ" });
    expect(await merit()).toBe(true);
    await affairs.call("editAttendance", { activityId: "live", studentId: "30001", action: "mark_fraud", reason: "ทดสอบ" });
    expect(await merit()).toBe(false);
  }, 60_000);
});

describe("นักเรียนประเมินกิจกรรม", () => {
  it("เฉพาะคนที่เช็กเอาต์แล้ว คนละครั้ง · ไม่เก็บว่าใครเป็นผู้ประเมิน · ครูเห็นผลเมื่อครบ 5 คน", async () => {
    await activity("rated");
    for (const sid of Object.keys(CLASS_OF)) await attend("rated", sid, sid === "30007" ? {} : out);
    await attend("rated", "30006", { ...out, checkOutAt: Timestamp.fromMillis(now - 8 * 86_400_000) });
    const rate = (sid, stars, comment = "") => students[sid].call("rateActivity", { activityId: "rated", stars, comment });
    await expectError(rate("30007", 5), /เช็กเอาต์แล้ว/);
    await expectError(rate("30006", 5), /ภายใน 7 วัน/);
    await expectError(rate("30001", 6), /ไม่เกิน 5/);
    for (const [i, sid] of ["30001", "30002", "30003", "30004"].entries()) await rate(sid, 4 + (i % 2), i === 0 ? "สนุกมาก" : "");
    await expectError(rate("30001", 1), /ประเมินกิจกรรมนี้ไปแล้ว/);
    const read = (c) => c.call("getActivityRatings", { activityId: "rated" });
    expect(await read(owner)).toEqual({ n: 4, min: 5, average: null, stars: [], comments: [] });
    await rate("30005", 3);
    expect(await read(owner)).toMatchObject({ n: 5, average: 4.2, stars: [{ stars: 5, count: 2 }, { stars: 4, count: 2 }, { stars: 3, count: 1 }, { stars: 2, count: 0 }, { stars: 1, count: 0 }], comments: [{ stars: 4, text: "สนุกมาก" }] });
    await expectError(read(advisor), /เฉพาะครูผู้รับผิดชอบ/);
    const saved = await adb.collection("activityRatings").where("activityId", "==", "rated").get();
    for (const d of saved.docs) {
      expect(Object.keys(d.data()).sort()).toEqual(["activityId", "comment", "semesterId", "stars"]);
      expect(d.id).not.toMatch(/3000/);
    }
    await affairs.call("setActivityStatus", { id: "rated", action: "close" });
    const t = (await adb.doc(`awardScores/${SEM}_teachers`).get()).data();
    expect(t.organizer.find((r) => r.id === "t-owner")).toMatchObject({ raters: 5, parts: { rating: 84 } });
  }, 60_000);
});

describe("ครูที่ปรึกษาอยู่ร่วมกิจกรรม และรายงานผลการจัดกิจกรรม", () => {
  const SPOT = { lat: 19.3432, lng: 100.3321 };
  const teachers = async () => (await adb.doc(`awardScores/${SEM}_teachers`).get()).data();
  const people = async (id) => (await adb.doc(`advisorPresence/${id}`).get()).get("people") ?? {};
  it("เช็กอินเองได้ในพื้นที่และในเวลา เฉพาะครูที่ปรึกษาของห้องที่เข้าร่วม · ครูผู้จัดบันทึกให้หรือยกเลิกได้", async () => {
    await activity("duty", { location: { ...SPOT, name: "หอประชุม" }, radiusM: 100, targets: ["m1-1"] });
    await activity("later", { location: { ...SPOT, name: "หอประชุม" }, radiusM: 100, start: Timestamp.fromMillis(now + 300 * MIN), end: Timestamp.fromMillis(now + 360 * MIN) });
    const go = (c, id = "duty", at = { ...SPOT, accuracy: 10 }) => c.call("advisorCheckIn", { activityId: id, ...at });
    const other = await seedTeacher("t-advisor2", { roles: ["homeroom"], homeroomClasses: ["m1-2"], name: "ครูห้องสอง" });
    await expectError(go(owner), /ไม่มีสิทธิ์/);
    await expectError(go(other), /ไม่ได้กำหนดให้ห้องที่คุณเป็นครูที่ปรึกษา/);
    await expectError(go(advisor, "later"), /เช็กอินได้ตั้งแต่/);
    await expectError(go(advisor, "duty", { lat: SPOT.lat + 0.01, lng: SPOT.lng, accuracy: 10 }), /อยู่ห่างจากจุดกิจกรรม/);
    await expectError(go(advisor, "duty", { ...SPOT, accuracy: 5000 }), /GPS คลาดเคลื่อน/);
    await go(advisor);
    await expectError(go(advisor), /เช็กอินกิจกรรมนี้ไปแล้ว/);
    expect((await people("duty"))["t-advisor"]).toMatchObject({ name: "ครูที่ปรึกษา", rooms: ["m1-1"], by: "self", distanceM: 0 });

    const mark = (c, teacherId, present) => c.call("setAdvisorPresence", { activityId: "duty", teacherId, present });
    await expectError(mark(advisor, "t-advisor", false), /เฉพาะครูผู้รับผิดชอบ/);
    await expectError(mark(owner, "t-owner", true), /ให้ตนเองไม่ได้/);
    await expectError(mark(owner, "t-advisor2", true), /ไม่ได้เป็นที่ปรึกษาของห้องที่เข้าร่วม/);
    await mark(owner, "t-advisor", false);
    expect(await people("duty")).toEqual({});
    await mark(owner, "t-advisor", true);
    expect((await people("duty"))["t-advisor"]).toMatchObject({ by: "t-owner", byName: "ครูผู้จัด" });
  }, 60_000);

  it("ส่งรายงานได้หลังกิจกรรมจบ แก้ไขได้ · คะแนนครูทั้งสองกลุ่มคิดจากข้อมูลนี้", async () => {
    const send = (c, more = {}) => c.call("saveActivityReport", { activityId: "duty", result: "นักเรียนร่วมกันทำความสะอาดหอประชุมจนแล้วเสร็จ", problems: "อุปกรณ์ไม่พอ", suggestions: "", ...more });
    await expectError(send(owner), /หลังกิจกรรมจบ/);
    await affairs.call("setActivityStatus", { id: "duty", action: "close" });
    await expectError(send(advisor), /เฉพาะครูผู้รับผิดชอบ/);
    await expectError(send(owner, { result: "ดี" }), /ผลการดำเนินงาน/);
    const org = async () => (await teachers()).organizer.find((r) => r.id === "t-owner");
    const before = await org();
    expect(await send(owner)).toEqual({ ok: true, first: true });
    expect(await send(affairs, { suggestions: "เพิ่มไม้กวาด" })).toEqual({ ok: true, first: false });
    expect((await adb.doc("activityReports/duty").get()).data()).toMatchObject({ createdByName: "ครูผู้จัด", updatedByName: "ฝ่ายกิจการ", suggestions: "เพิ่มไม้กวาด" });
    await affairs.call("refreshAwardScores", { semesterId: SEM });
    expect(await org()).toMatchObject({ reports: before.reports + 1, toReport: before.toReport });
    expect((await teachers()).advisor.find((r) => r.id === "t-advisor")).toMatchObject({ present: 1, duty: 2 }); // rated, duty (live ยังเปิดอยู่)
  }, 60_000);

  it("ภาพในรายงาน A4: ครูทุกคนขอได้ นักเรียนขอไม่ได้ · ข้ามไฟล์ที่ฝังใน PDF ไม่ได้", async () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const file = (n, body, contentType) => getStorage().bucket().file(`activities/duty/photos/${n}`).save(body, { contentType, resumable: false });
    await Promise.all([file("a.jpg", jpg, "image/jpeg"), file("b.webp", jpg, "image/webp"), file("c.jpg", Buffer.alloc(1_300_000), "image/jpeg")]);
    await adb.doc("activities/duty").update({ photos: ["gone.jpg", "a.jpg", "b.webp", "c.jpg"].map((n) => `activities/duty/photos/${n}`) });
    expect(await boss.call("getActivityPhotos", { activityId: "duty" })).toEqual({ images: [`data:image/jpeg;base64,${jpg.toString("base64")}`], total: 4 });
    await expectError(students["30002"].call("getActivityPhotos", { activityId: "duty" }), /ไม่มีสิทธิ์/);
  }, 60_000);

  it("นักเรียนที่ประเมินแล้วได้คะแนนร่วมประเมิน · คนที่ยังไม่ประเมินแต่ยังไม่ครบ 7 วันยังไม่ถูกหัก", async () => {
    const rows = (await adb.doc(`awardScores/${SEM}_m1`).get()).get("rows");
    const of = (id) => rows.find((r) => r.id === id);
    expect(of("30002")).toMatchObject({ rated: 1, toRate: 1, parts: { review: 100 } });
    expect(of("30006")).toMatchObject({ rated: 0, toRate: 1, parts: { review: 0 } }); // เช็กเอาต์เกิน 7 วันแล้ว
    expect(of("30007")).toMatchObject({ toRate: 0, parts: { review: null } }); // ไม่ได้เช็กเอาต์ เสียคะแนนข้ออยู่ร่วมไปแล้ว ไม่หักซ้ำ
  });

  it("ล้างผลการเช็กอิน: การเช็กอินของครูถูกล้างด้วย รายงานยังอยู่ · ลบกิจกรรม: ลบทั้งหมด", async () => {
    await affairs.call("purgeActivity", { id: "duty", what: "attendance", checkedIn: 0, reason: "ทดสอบ" });
    expect([(await adb.doc("advisorPresence/duty").get()).exists, (await adb.doc("activityReports/duty").get()).exists]).toEqual([false, true]);
    for (const id of ["duty", "later"]) await affairs.call("purgeActivity", { id, what: "activity", checkedIn: 0, reason: "ทดสอบ" });
    expect((await adb.doc("activityReports/duty").get()).exists).toBe(false);
  }, 60_000);
});

describe("คะแนนของฉัน ความเห็นครูที่ปรึกษา และการประกาศผล", () => {
  it("นักเรียนเห็นคะแนนของตนเท่านั้น · ครูที่ปรึกษาเห็นของนักเรียนในห้อง · ครูผู้จัดเห็นของตน", async () => {
    const mine = await students["30001"].call("getContest", { semesterId: SEM });
    expect(mine.student.row).toMatchObject({ id: "30001", classId: "m1-1" });
    expect(mine.student.of.class.count).toBe(5);
    expect(JSON.stringify(mine)).not.toMatch(/3000[2-7]/);
    const a = await advisor.call("getContest", { semesterId: SEM });
    expect(a.advisor.row).toMatchObject({ id: "t-advisor", parts: { care: 100 } }); // อนุมัติใบลาในวันเดียวกัน
    expect(Object.keys(a.students)).toEqual(["m1-1"]);
    expect(a.students["m1-1"]).toHaveLength(5);
    expect(a.organizer).toBeNull();
    const o = await owner.call("getContest", { semesterId: SEM });
    expect([o.organizer.row.id, o.advisor, o.students]).toEqual(["t-owner", null, {}]);
  }, 60_000);

  it("ครูที่ปรึกษาไม่เห็นด้วย ต้องบอกเหตุผล และฝ่ายกิจการฯ ต้องระบุเหตุผลถ้าจะอนุมัติ", async () => {
    const say = (c, opinion, note = "", studentId = "30001") => c.call("saveAwardOpinion", { semesterId: SEM, studentId, opinion, note });
    await expectError(say(owner, "support"), /ไม่มีสิทธิ์/);
    await expectError(say(advisor, "support", "", "30006"), /เฉพาะครูที่ปรึกษาของห้องนี้/);
    await expectError(say(advisor, "object"), /เหตุผล/);
    await say(advisor, "object", "มีเรื่องวินัย");
    await say(advisor, "support", "", "30002");
    const approve = (ids, note = "") => affairs.call("approveAwards", { semesterId: SEM, kind: "student", targetIds: ids, date: "2027-03-20", note });
    const top = (await adb.doc(`awardScores/${SEM}_m1`).get()).get("rows").find((r) => r.id === "30001");
    if (top.proposed) await expectError(approve(["30001"]), /ครูที่ปรึกษาไม่เห็นด้วย/);
    await approve(["30001"], "คณะกรรมการพิจารณาแล้ว");
    expect((await adb.doc(`awards/${SEM}_student_30001`).get()).get("note")).toBe("คณะกรรมการพิจารณาแล้ว");
    await expectError(say(advisor, "support"), /อนุมัติรางวัลของนักเรียนคนนี้ไปแล้ว/);
  }, 60_000);

  it("อนุมัติรางวัลให้ตนเองไม่ได้", async () => {
    await activity("boss1", { owner: "t-boss", owners: ["t-boss"], status: "closed" });
    await affairs.call("refreshAwardScores", { semesterId: SEM });
    const approve = (c) => c.call("approveAwards", { semesterId: SEM, kind: "organizer", targetIds: ["t-boss"], date: "2027-03-20", note: "ผลงานเด่น" });
    await expectError(approve(boss), /ให้ตนเองไม่ได้/);
    expect(await approve(affairs)).toMatchObject({ approved: 1 });
  }, 60_000);

  it("ประกาศผล: ทุกคนเห็นเฉพาะชื่อและรางวัล ปรับเองเมื่ออนุมัติหรือยกเลิกเพิ่ม · ยกเลิกประกาศได้", async () => {
    const board = async () => (await adb.doc(`awardBoards/${SEM}`).get()).data();
    await expectError(advisor.call("announceAwards", { semesterId: SEM, on: true }), /ไม่มีสิทธิ์/);
    expect(await affairs.call("announceAwards", { semesterId: SEM, on: true })).toEqual({ ok: true, count: 2 });
    expect((await board()).winners.student).toEqual([{ name: "ด.ช.นักเรียน30001 ทดสอบ", title: "นักเรียนดีเด่นด้านกิจกรรม", classId: "m1-1", rooms: [], advisors: [], department: "", score: expect.any(Number) }]);
    await affairs.call("approveAwards", { semesterId: SEM, kind: "room", targetIds: ["m1-2"], date: "2027-03-20", note: "ผลงานเด่น" });
    expect((await board()).winners.room.map((w) => w.name)).toEqual(["ม.1/2"]);
    expect(await board()).toMatchObject({ announcedByName: "ฝ่ายกิจการ", semesterLabel: "ภาคเรียนที่ 2/2569", count: 3 });
    await affairs.call("announceAwards", { semesterId: SEM, on: false });
    expect(await board()).toBeUndefined();
  }, 60_000);
});

describe("ทะเบียนคุมเกียรติบัตรและการตรวจสอบ", () => {
  const verify = async (code) => (await clientFor()).call("verifyCertificate", { code });
  const register = async () => (await adb.collection("certRegister").orderBy("n").get()).docs.map((d) => d.data());

  it("ทุกใบอยู่ในทะเบียนพร้อมรหัส · ตรวจได้โดยไม่ต้องเข้าสู่ระบบ · รหัสปลอมไม่พบ", async () => {
    const list = await register();
    expect(list.map((r) => [r.certNo, r.kind, r.status, r.prints])).toEqual([["1/2569", "student", "valid", 0], ["2/2569", "organizer", "valid", 0], ["3/2569", "room", "valid", 0]]);
    const c = list[0];
    const typed = `${c.code.slice(0, 4)}-${c.code.slice(4, 8)}-${c.code.slice(8)}`.toLowerCase();
    expect(await verify(typed)).toMatchObject({ found: true, valid: true, certNo: "1/2569", name: "ด.ช.นักเรียน30001 ทดสอบ", title: "นักเรียนดีเด่นด้านกิจกรรม", date: "2027-03-20" });
    expect(await verify(c.code)).not.toHaveProperty("targetId");
    for (const bad of ["1/2569", "AAAABBBBCCCC", "../awards/x", null]) expect(await verify(bad)).toMatchObject({ found: false });
    await students["30001"].call("getAwardCertificate", { awardId: `${SEM}_student_30001` });
    expect((await register())[0].prints).toBe(1);
  }, 60_000);

  it("ออกไฟล์พร้อมกันหลายใบ: ได้รหัสครบทุกใบเฉพาะฝ่ายกิจการฯ", async () => {
    const [a, b] = [`${SEM}_student_30001`, `${SEM}_room_m1-2`];
    expect(Object.keys((await affairs.call("getAwardCertificate", { awardId: a, also: [b] })).codes)).toEqual([a, b]);
    expect(Object.keys((await students["30001"].call("getAwardCertificate", { awardId: a, also: [b] })).codes)).toEqual([a]);
  }, 60_000);

  it("ยกเลิกรางวัล: ใบยังอยู่ในทะเบียน และสแกนแล้วขึ้นว่ายกเลิก · อนุมัติใหม่ได้ใบใหม่ รหัสใหม่", async () => {
    const { code } = (await register())[0];
    await affairs.call("revokeAward", { awardId: `${SEM}_student_30001`, reason: "อนุมัติผิดคน" });
    expect((await register())[0]).toMatchObject({ code, status: "revoked", revokeReason: "อนุมัติผิดคน", revokedByName: "ฝ่ายกิจการ", name: "ด.ช.นักเรียน30001 ทดสอบ" });
    expect(await verify(code)).toMatchObject({ found: true, valid: false, revokedAt: expect.any(Number) });
    await affairs.call("approveAwards", { semesterId: SEM, kind: "student", targetIds: ["30001"], date: "2027-03-21", note: "พิจารณาใหม่" });
    const last = (await register()).at(-1);
    expect(last).toMatchObject({ certNo: "4/2569", status: "valid" });
    expect(last.code).not.toBe(code);
    await affairs.call("setAwardCertificate", { semesterId: SEM, kind: "student", date: "2027-03-31" });
    expect((await verify(last.code)).date).toBe("2027-03-31");
  }, 60_000);

  it("เกียรติบัตรที่ออกก่อนมีทะเบียน เข้าทะเบียนให้ครบรวมใบที่ยกเลิกไปแล้ว ทำซ้ำไม่เกิดรายการซ้ำ", async () => {
    const old = { semesterId: SEM, semesterLabel: "ภาคเรียนที่ 2/2569", kind: "student", title: "นักเรียนดีเด่น", targetId: "30002", name: "รายเดิม", studentId: "30002", classId: "m1-1", rooms: [], advisors: [], date: "2027-01-01", approvedBy: "t-affairs", approvedByName: "ฝ่ายกิจการ" };
    await adb.doc(`awards/${SEM}_student_30002`).set({ ...old, certNo: "90/2569", approvedAt: Timestamp.now() });
    await adb.collection("auditLogs").add({ action: "revoke_award", target: `awards/${SEM}_student_30003`, actorName: "ฝ่ายกิจการ", reason: "ทดสอบเก่า", at: Timestamp.now(), before: { ...old, certNo: "91/2569", approvedAt: { _seconds: 1_800_000_000, _nanoseconds: 0 } } });
    await expectError(advisor.call("syncCertRegister", {}), /ไม่มีสิทธิ์/);
    expect(await affairs.call("syncCertRegister", {})).toEqual({ ok: true, added: 2 });
    expect(await affairs.call("syncCertRegister", {})).toEqual({ ok: true, added: 0 });
    expect((await register()).slice(-2).map((r) => [r.certNo, r.status, r.revokeReason, r.approvedAt?.seconds > 0])).toEqual([["90/2569", "valid", "", true], ["91/2569", "revoked", "ทดสอบเก่า", true]]);
  }, 60_000);
});
