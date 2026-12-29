import { getStorage } from "firebase-admin/storage";
import { beforeAll, describe, expect, it } from "vitest";
import { aauth, adb, clearAll, expectError, seedStudent, seedTeacher, Timestamp } from "./helpers.js";

// คำขอจัดกิจกรรมของครู: ส่ง แก้ ถอน ส่งกลับ ไม่อนุมัติ และฝ่ายกิจการฯ เปิดระบบให้
const SEM = "2569-2";
const DAY = 86_400_000;
const TIDS = { teacher: "t-teacher", helper: "t-helper" };
let teacher; // ครูที่ปรึกษา ยังไม่มีหน้าที่ครูผู้รับผิดชอบกิจกรรม
let helper;
let other;
let affairs;
let boss;

/** วันทำการถัดจากวันนี้อย่างน้อย n วัน เวลา 09:00–12:00 (เวลาไทย) */
function slot(n, from = "09:00", to = "12:00") {
  let t = Date.now() + n * DAY;
  while ([0, 6].includes(new Date(t + 7 * 3_600_000).getUTCDay())) t += DAY;
  const day = new Date(t + 7 * 3_600_000).toISOString().slice(0, 10);
  return { start: `${day}T${from}:00+07:00`, end: `${day}T${to}:00+07:00` };
}
const spec = (over = {}) => ({ all: false, grades: [], classes: ["m1-1"], students: [], groups: [], ...over });
const draft = (over = {}) => ({
  name: "ค่ายอ่านเขียน", objective: "ส่งเสริมนิสัยรักการอ่าน", ...slot(14), locationName: "หอประชุม", targetSpec: spec(), coTeachers: [TIDS.helper], needs: ["qr", "ipad"], needsNote: "", exceptionReason: "", files: [], ...over,
});
const read = async (id) => (await adb.doc(`activityRequests/${id}`).get()).data();
const steps = (r) => r.history.map((h) => h.step);
const rolesOf = async (tid) => (await adb.doc(`teachers/${tid}`).get()).get("roles");
const opening = (r, id, over = {}) => ({
  requestId: id, requestRev: r.rev, directorApproved: true, name: r.name, type: "วิชาการ", semesterId: SEM, start: r.start.toDate().toISOString(), end: r.end.toDate().toISOString(),
  location: { lat: 19.4197, lng: 100.1355, name: r.locationName }, radiusM: 30, modes: ["A", "C"], hours: 3, targetSpec: r.targetSpec, owners: [r.teacherId, ...r.coTeachers], status: "published", ...over,
});

beforeAll(async () => {
  await clearAll();
  await adb.doc(`semesters/${SEM}`).set({ year: 2569, term: 2, label: "ภาคเรียนที่ 2/2569", startDate: "2026-11-01", endDate: "2027-03-31", requiredHours: { 1: 3 }, passPercent: 80, riskMarginHours: 1, status: "active", hoursRule: "share" });
  for (const c of ["m1-1", "m1-2"]) await adb.doc(`classes/${c}`).set({ classId: c, gradeLevel: 1, room: Number(c.slice(3)), studentCount: 2, advisors: [] });
  for (const [sid, c, n] of [["40001", "m1-1", 1], ["40002", "m1-1", 2], ["40003", "m1-2", 1]]) await seedStudent(sid, c, n);
  teacher = await seedTeacher(TIDS.teacher, { roles: ["homeroom"], homeroomClasses: ["m1-1"], name: "ครูผู้ขอ" });
  helper = await seedTeacher(TIDS.helper, { roles: ["homeroom"], homeroomClasses: ["m1-2"], name: "ครูผู้ร่วมจัด" });
  other = await seedTeacher("t-other", { roles: ["activity_owner"], name: "ครูอีกคน" });
  affairs = await seedTeacher("t-affairs", { roles: ["affairs"], name: "ฝ่ายกิจการ" });
  boss = await seedTeacher("t-boss", { roles: ["executive"], name: "ผู้บริหาร" });
}, 120_000);

describe("ส่งคำขอจัดกิจกรรม", () => {
  it("ครูที่ปรึกษาส่งคำขอได้ แก้และถอนได้เฉพาะของตนเอง · ผู้บริหารและฝ่ายกิจการฯ ไม่ได้ส่งทางนี้", async () => {
    const { id } = await teacher.call("saveActivityRequest", draft());
    const r = await read(id);
    expect(r).toMatchObject({ status: "pending", rev: 1, teacherId: TIDS.teacher, teacherName: "ครูผู้ขอ", coTeacherNames: ["ครูผู้ร่วมจัด"], targets: ["m1-1"], targetCount: 2, semesterId: SEM, late: false, activityId: null });
    expect(steps(r)).toEqual(["submit"]);

    // แก้ติดกันสองครั้งเก็บเป็นรายการเดียว แต่รุ่นของคำขอเพิ่มทุกครั้ง
    await teacher.call("saveActivityRequest", draft({ id, name: "ค่ายอ่านเขียน ม.1" }));
    await teacher.call("saveActivityRequest", draft({ id, name: "ค่ายอ่านเขียน ม.1/1" }));
    const edited = await read(id);
    expect(edited).toMatchObject({ name: "ค่ายอ่านเขียน ม.1/1", rev: 3 });
    expect(steps(edited)).toEqual(["submit", "edit"]);

    await expectError(helper.call("saveActivityRequest", draft({ id })), /ไม่พบคำขอ/);
    await expectError(helper.call("withdrawActivityRequest", { id }), /ไม่พบคำขอ/);
    await expectError(boss.call("saveActivityRequest", draft()), /ไม่มีสิทธิ์/);
    await expectError(teacher.call("reviewActivityRequest", { id, rev: 3, decision: "reject", note: "ทดสอบ" }), /ไม่มีสิทธิ์/);

    await teacher.call("withdrawActivityRequest", { id });
    expect((await read(id)).status).toBe("withdrawn");
    await expectError(teacher.call("saveActivityRequest", draft({ id })), /ถอนคำขอแล้ว/);
    await expectError(affairs.call("reviewActivityRequest", { id, rev: 4, decision: "reject", note: "ทดสอบ" }), /ถอนคำขอแล้ว/);
  });

  it("ส่งช้ากว่ากำหนดต้องบอกเหตุผล และเลือกวันที่ผ่านไปแล้วไม่ได้", async () => {
    const soon = slot(1);
    await expectError(teacher.call("saveActivityRequest", draft(soon)), /น้อยกว่า 3 วันทำการ/);
    const check = await teacher.call("checkActivityRequest", { ...soon, targetSpec: spec(), locationName: "หอประชุม" });
    expect(check).toMatchObject({ targetCount: 2, late: true, minLeadDays: 3, clashes: [], ipad: null });
    const { id } = await teacher.call("saveActivityRequest", draft({ ...soon, exceptionReason: "วิทยากรว่างวันนี้" }));
    expect(await read(id)).toMatchObject({ late: true, exceptionReason: "วิทยากรว่างวันนี้" });
    await teacher.call("withdrawActivityRequest", { id });
    await expectError(teacher.call("saveActivityRequest", draft({ start: "2026-01-05T09:00:00+07:00", end: "2026-01-05T12:00:00+07:00", exceptionReason: "ทดสอบ" })), /ผ่านไปแล้ว/);
  });

  it("เตือนเมื่อเวลาทับกับกิจกรรมหรือคำขออื่นที่ใช้นักเรียนหรือสถานที่เดียวกัน", async () => {
    const at = slot(20);
    const ms = (s) => Timestamp.fromMillis(Date.parse(s));
    await adb.doc("activities/health").set({ name: "ตรวจสุขภาพ", status: "published", semesterId: SEM, start: ms(at.start), end: ms(at.end), windowStart: ms(at.start), windowEnd: ms(at.end), location: { name: "โรงพยาบาล" }, targets: ["m1-1"], targetStudents: [], owner: "t-other", modes: ["A"], assignedKiosks: [] });
    const { id } = await other.call("saveActivityRequest", draft({ ...at, name: "ประชุมชุมนุม", targetSpec: spec({ classes: ["m1-2"] }), coTeachers: [] }));

    const check = (over) => teacher.call("checkActivityRequest", { ...at, targetSpec: spec(), locationName: "หอประชุม", ...over });
    expect((await check({ ipad: true })).clashes.map((c) => [c.kind, c.name, c.classes, c.students, c.samePlace])).toEqual([
      ["activity", "ตรวจสุขภาพ", ["m1-1"], 0, false],
      ["request", "ประชุมชุมนุม", [], 0, true],
    ]);
    // นักเรียนรายบุคคลที่อยู่ในห้องของกิจกรรมอื่น และช่วงเวลาที่ต่อกันพอดีไม่ถือว่าทับ
    expect((await check({ targetSpec: spec({ classes: [], students: ["40003"] }), locationName: "สนาม" })).clashes).toMatchObject([{ name: "ประชุมชุมนุม", students: 1, samePlace: false }]);
    const next = slot(20, "12:00", "15:00");
    expect((await check(next)).clashes).toEqual([]);
    // iPad: ยังไม่มีเครื่องในระบบ
    expect((await check({ ipad: true })).ipad).toMatchObject({ free: 0, shortage: true });

    await expectError(teacher.call("saveActivityRequest", draft(at)), /เวลาทับกับ “ตรวจสุขภาพ” \(ม\.1\/1\) และอีก 1 รายการ/);
    const mine = await teacher.call("saveActivityRequest", draft({ ...at, exceptionReason: "ใช้เฉพาะช่วงเช้า" }));
    expect((await check({ id: mine.id })).clashes).toHaveLength(2); // ไม่ทับกับตัวเอง
    for (const [who, x] of [[teacher, mine.id], [other, id]]) await who.call("withdrawActivityRequest", { id: x });
    await adb.doc("activities/health").delete();
  });

  it("ไฟล์แนบต้องอยู่ในโฟลเดอร์ของตนและอัปโหลดครบ · เปลี่ยนไฟล์แล้วไฟล์เดิมถูกลบ", async () => {
    const bucket = getStorage().bucket();
    const up = (n, tid = TIDS.teacher) => ({ path: `requestUploads/${tid}/${n}`, name: n });
    const kept = (n) => ({ path: `activityRequests/${TIDS.teacher}/${n}`, name: n });
    const there = async (f) => (await bucket.file(f.path).exists())[0];
    // ไฟล์ของครูอื่น หรือไฟล์ที่เก็บไว้แล้วแต่ไม่ใช่ของคำขอนี้ ใช้ไม่ได้
    await expectError(teacher.call("saveActivityRequest", draft({ files: [up("a.pdf", "t-other")] })), /ไฟล์แนบไม่ถูกต้อง/);
    await expectError(teacher.call("saveActivityRequest", draft({ files: [kept("a.pdf")] })), /ไฟล์แนบไม่ถูกต้อง/);
    await expectError(teacher.call("saveActivityRequest", draft({ files: [up("missing.pdf")] })), /ไม่สมบูรณ์/);
    await Promise.all(["a.pdf", "b.pdf"].map((n) => bucket.file(up(n).path).save("x", { contentType: "application/pdf" })));
    const { id } = await teacher.call("saveActivityRequest", draft({ files: [up("a.pdf")] }));
    expect((await read(id)).files).toEqual([kept("a.pdf")]);
    expect([await there(up("a.pdf")), await there(kept("a.pdf"))]).toEqual([false, true]);
    await teacher.call("saveActivityRequest", draft({ id, files: [kept("a.pdf"), up("b.pdf")] }));
    expect((await read(id)).files).toEqual([kept("a.pdf"), kept("b.pdf")]);
    await teacher.call("saveActivityRequest", draft({ id, files: [kept("b.pdf")] }));
    expect([await there(kept("a.pdf")), await there(kept("b.pdf"))]).toEqual([false, true]);
    expect((await bucket.file(kept("b.pdf").path).getMetadata())[0].contentType).toBe("application/pdf");
    await teacher.call("withdrawActivityRequest", { id });
  });
});

describe("พิจารณาและเปิดระบบให้", () => {
  it("ส่งกลับ → ครูแก้แล้วส่งใหม่ → เปิดระบบ: ครูทั้งสองคนได้หน้าที่ครูผู้รับผิดชอบกิจกรรม และจัดการกิจกรรมได้", async () => {
    const { id } = await teacher.call("saveActivityRequest", draft());
    await expectError(affairs.call("reviewActivityRequest", { id, rev: 1, decision: "return", note: "" }), /เหตุผล/);
    await affairs.call("reviewActivityRequest", { id, rev: 1, decision: "return", note: "ขอเลื่อนเป็นช่วงบ่าย" });
    expect(await read(id)).toMatchObject({ status: "returned", reviewerName: "ฝ่ายกิจการ" });
    await expectError(affairs.call("upsertActivity", opening(await read(id), id)), /ส่งกลับให้ครูแก้ไขแล้ว/);

    await teacher.call("saveActivityRequest", draft({ id, ...slot(14, "13:00", "15:30") }));
    const r = await read(id);
    expect(r).toMatchObject({ status: "pending", rev: 3 });
    expect(steps(r)).toEqual(["submit", "return", "resubmit"]);

    // ข้อมูลชุดเก่า ไม่ได้ยืนยันผู้อำนวยการ หรือไม่ใช่ฝ่ายกิจการฯ เปิดไม่ได้ และไม่มีกิจกรรมค้าง
    await expectError(affairs.call("upsertActivity", opening(r, id, { requestRev: 1 })), /แก้ไขคำขอนี้หลังจากที่คุณเปิดดู/);
    await expectError(affairs.call("upsertActivity", opening(r, id, { directorApproved: false })), /ผู้อำนวยการอนุญาตแล้ว/);
    await expectError(teacher.call("upsertActivity", opening(r, id)), /ไม่มีสิทธิ์/);
    expect(await affairs.call("upsertActivity", opening(r, id, { dryRun: true, directorApproved: false }))).toMatchObject({ targetCount: 2 });
    expect((await adb.collection("activities").get()).size).toBe(0);
    expect(await rolesOf(TIDS.teacher)).toEqual(["homeroom"]);

    const out = await affairs.call("upsertActivity", opening(r, id));
    const a = (await adb.doc(`activities/${out.id}`).get()).data();
    expect(a).toMatchObject({ status: "published", requestId: id, owners: [TIDS.teacher, TIDS.helper], ownerName: "ครูผู้ขอ, ครูผู้ร่วมจัด" });
    const done = await read(id);
    expect(done).toMatchObject({ status: "approved", activityId: out.id, director: { byName: "ฝ่ายกิจการ" } });
    expect(steps(done).at(-1)).toBe("approve");
    for (const tid of [TIDS.teacher, TIDS.helper]) expect(await rolesOf(tid)).toEqual(["homeroom", "activity_owner"]);
    const uid = (await adb.doc(`teachers/${TIDS.teacher}`).get()).get("authUids")[0];
    expect((await aauth.getUser(uid)).customClaims).toMatchObject({ roles: ["homeroom", "activity_owner"], hc: ["m1-1"] });
    const log = await adb.collection("auditLogs").where("action", "==", "grant_activity_owner").get();
    expect(log.docs.map((d) => d.get("target")).sort()).toEqual([`teachers/${TIDS.helper}`, `teachers/${TIDS.teacher}`]);
    await teacher.call("extendActivity", { id: out.id, kind: "in", minutes: 5 }).catch((e) => expect(e.message).not.toMatch(/สิทธิ์|เฉพาะ/));

    // เปิดซ้ำจากคำขอเดิมไม่ได้
    await expectError(affairs.call("upsertActivity", opening(done, id)), /เปิดระบบให้แล้ว/);

    // ลบกิจกรรม: คำขอกลับมารอพิจารณา แล้วเปิดใหม่หรือไม่อนุมัติได้
    await affairs.call("purgeActivity", { id: out.id, what: "activity", checkedIn: 0, reason: "เปิดผิดวัน" });
    const back = await read(id);
    expect(back).toMatchObject({ status: "pending", activityId: null, director: null });
    expect(back.history.at(-1)).toMatchObject({ step: "activity_deleted", note: "เปิดผิดวัน" });
    await affairs.call("reviewActivityRequest", { id, rev: back.rev, decision: "reject", note: "งดจัดกิจกรรม" });
    expect((await read(id)).status).toBe("rejected");
  }, 60_000);

  it("สองคนเปิดระบบจากคำขอเดียวกันพร้อมกัน ได้กิจกรรมเดียว · ครูที่ไม่อยู่ในคำขอไม่ได้หน้าที่เพิ่ม", async () => {
    const { id } = await other.call("saveActivityRequest", draft({ name: "กิจกรรมคู่", coTeachers: [] }));
    const r = await read(id);
    await seedTeacher("t-new", { roles: ["homeroom"], name: "ครูใหม่" });
    await expectError(affairs.call("upsertActivity", opening(r, id, { owners: ["t-other", "t-new"] })), /ครูใหม่ ยังไม่มีบทบาท/);
    const all = await Promise.allSettled([1, 2].map(() => affairs.call("upsertActivity", opening(r, id))));
    expect(all.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await adb.collection("activities").where("requestId", "==", id).get()).size).toBe(1);
  });
});
