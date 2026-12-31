import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";

const PROJECT_ID = "demo-cwk-activity";
let env;

const STUDENT = { roles: ["student"], sid: "10001", classId: "m1-1", grade: 1 };
const ALUMNI = { roles: ["alumni"], sid: "10001", classId: "", grade: 6 };
const HOMEROOM = { roles: ["homeroom"], tid: "t-home", hc: ["m1-1"] };
const OWNER = { roles: ["activity_owner"], tid: "t-owner", hc: [] };
const OTHER_OWNER = { roles: ["activity_owner"], tid: "t-owner2", hc: [] };
const AFFAIRS = { roles: ["affairs"], tid: "t-affairs", hc: [] };
const EXEC = { roles: ["executive"], tid: "t-exec", hc: [] };
const ADMIN = { roles: ["admin"], tid: "t-admin", hc: [], admin: true };
const KIOSK = { roles: ["kiosk"], kiosk: "ipad-01" };

const as = (uid, claims) => env.authenticatedContext(uid, claims).firestore();
const anon = () => env.unauthenticatedContext().firestore();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "settings/public"), { schoolName: "โรงเรียนจุนวิทยาคม" });
    await setDoc(doc(db, "settings/app"), { schoolName: "โรงเรียนจุนวิทยาคม" });
    await setDoc(doc(db, "students/10001"), { studentId: "10001", classId: "m1-1", fullName: "ด.ช.ทดสอบ หนึ่ง", status: "active" });
    await setDoc(doc(db, "students/10002"), { studentId: "10002", classId: "m1-2", fullName: "ด.ญ.ทดสอบ สอง", status: "active" });
    await setDoc(doc(db, "studentSecrets/10001"), { birthDateHash: "x" });
    await setDoc(doc(db, "faceProfiles/10001"), { descriptors: [] });
    await setDoc(doc(db, "teachers/t-home"), { name: "ครูที่ปรึกษา", roles: ["homeroom"] });
    const base = { semesterId: "2569-2", owner: "t-owner", targetStudents: [], name: "อบรมคุณธรรม" };
    await setDoc(doc(db, "activities/act1"), { ...base, status: "published", targets: ["m1-1"], start: new Date() });
    await setDoc(doc(db, "activities/draft1"), { ...base, status: "draft", targets: ["m1-1"], start: new Date() });
    await setDoc(doc(db, "activities/other1"), { ...base, status: "published", targets: ["m2-1"], start: new Date() });
    await setDoc(doc(db, "activities/act1/private/secrets"), { kioskPin: "123456" });
    // กิจกรรมที่มีครูผู้รับผิดชอบหลายคน
    await setDoc(doc(db, "activities/co1"), { ...base, owners: ["t-owner", "t-owner2"], status: "published", targets: ["m1-1"], start: new Date() });
    await setDoc(doc(db, "activities/co1/private/secrets"), { kioskPin: "654321" });
    await setDoc(doc(db, "studentGroups/g1"), { name: "นักกีฬา", spec: { all: false, grades: [], classes: [], students: ["10001"], groups: [] } });
    await setDoc(doc(db, "certificateTemplates/c1"), { name: "แบบมาตรฐาน" });
    await setDoc(doc(db, "signatures/consentLetter"), { data: "data:image/png;base64,AAAA" });
    await setDoc(doc(db, "certificateImages/c1"), { data: "data:image/png;base64,AAAA" });
    await setDoc(doc(db, "activities/act1/attendance/10001"), { studentId: "10001", classId: "m1-1" });
    await setDoc(doc(db, "activities/act1/attendance/10002"), { studentId: "10002", classId: "m1-2" });
    await setDoc(doc(db, "results/2569-2_10001"), { studentId: "10001", classId: "m1-1", semesterId: "2569-2" });
    await setDoc(doc(db, "results/2569-2_10002"), { studentId: "10002", classId: "m1-2", semesterId: "2569-2" });
    await setDoc(doc(db, "pointsLedger/p1"), { studentId: "10001", classId: "m1-1", points: 5 });
    await setDoc(doc(db, "leaves/l-other"), { studentId: "10002", classId: "m1-2", status: "pending" });
    await setDoc(doc(db, "leaves/l-mine"), { studentId: "10001", classId: "m1-1", status: "pending" });
    await setDoc(doc(db, "leaves/l-approved"), { studentId: "10001", classId: "m1-1", status: "approved" });
    await setDoc(doc(db, "summaries/sem_2569-2"), { totals: {} });
    for (const id of ["rooms", "teachers", "m1"]) await setDoc(doc(db, `awardScores/2569-2_${id}`), { rows: [] });
    const award = { semesterId: "2569-2", studentId: null, teacherId: null, classId: null };
    await setDoc(doc(db, "awards/2569-2_student_10001"), { ...award, kind: "student", studentId: "10001", classId: "m1-1" });
    await setDoc(doc(db, "awards/2569-2_student_10002"), { ...award, kind: "student", studentId: "10002", classId: "m1-2" });
    await setDoc(doc(db, "awards/2569-2_room_m1-1"), { ...award, kind: "room", classId: "m1-1" });
    await setDoc(doc(db, "awards/2569-2_organizer_t-owner"), { ...award, kind: "organizer", teacherId: "t-owner" });
    await setDoc(doc(db, "certificateSigns/c1"), { signs: { a: "data:image/png;base64,AAAA" } });
    await setDoc(doc(db, "awardOpinions/2569-2_10001"), { studentId: "10001", classId: "m1-1", opinion: "object" });
    await setDoc(doc(db, "awardBoards/2569-2"), { winners: {} });
    await setDoc(doc(db, "certRegister/ABCD0123EFGH"), { certNo: "1/2569", semesterId: "2569-2" });
    await setDoc(doc(db, "activityRatings/r1"), { activityId: "act1", stars: 5, comment: "" });
    await setDoc(doc(db, "ratingSums/act1"), { n: 1, sum: 5 });
    await setDoc(doc(db, "advisorPresence/act1"), { people: {} });
    await setDoc(doc(db, "activityReports/act1"), { result: "x" });
    await setDoc(doc(db, "auditLogs/a1"), { action: "x" });
    await setDoc(doc(db, "kiosks/ipad-01"), { name: "iPad-01", status: "active", stats: {} });
    await setDoc(doc(db, "kiosks/ipad-02"), { name: "iPad-02", status: "active", stats: {} });
    // จับคู่ใหม่มาแล้ว 3 รอบ (token ที่ใช้ได้ต้องมี kg = 3)
    await setDoc(doc(db, "kiosks/ipad-03"), { name: "iPad-03", status: "active", pairGen: 3, stats: {} });
    await setDoc(doc(db, "deviceRequests/10001"), { studentId: "10001", classId: "m1-1", status: "pending" });
  });
});

describe("การตั้งค่าและผู้ไม่เข้าสู่ระบบ", () => {
  it("ผู้ไม่เข้าสู่ระบบอ่าน settings/public ได้ แต่อ่านค่าอื่นไม่ได้", async () => {
    await assertSucceeds(getDoc(doc(anon(), "settings/public")));
    await assertFails(getDoc(doc(anon(), "settings/app")));
    await assertFails(getDoc(doc(anon(), "students/10001")));
    await assertFails(getDoc(doc(anon(), "activities/act1")));
  });
  it("ไม่มีใครเขียน settings ได้โดยตรง (แม้แต่ admin)", async () => {
    await assertFails(setDoc(doc(as("admin", ADMIN), "settings/app"), { schoolName: "x" }));
  });
});

describe("นักเรียน", () => {
  it("อ่านข้อมูลตนเองได้ อ่านของคนอื่นไม่ได้", async () => {
    const db = as("stu_10001", STUDENT);
    await assertSucceeds(getDoc(doc(db, "students/10001")));
    await assertFails(getDoc(doc(db, "students/10002")));
  });
  it("อ่าน/เขียนข้อมูลใบหน้าและแฮชวันเกิดไม่ได้ (ผ่าน Cloud Function เท่านั้น)", async () => {
    const db = as("stu_10001", STUDENT);
    await assertFails(getDoc(doc(db, "faceProfiles/10001")));
    await assertFails(setDoc(doc(db, "faceProfiles/10001"), { descriptors: [] }));
    await assertFails(getDoc(doc(db, "studentSecrets/10001")));
  });
  it("เขียน attendance ตรงไม่ได้", async () => {
    const db = as("stu_10001", STUDENT);
    await assertFails(setDoc(doc(db, "activities/act1/attendance/10001"), { studentId: "10001", checkInAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, "activities/act1/attendance/10001"), { hoursEarned: 3 }));
    await assertFails(setDoc(doc(db, "pointsLedger/hack"), { studentId: "10001", points: 100 }));
    await assertFails(setDoc(doc(db, "results/2569-2_10001"), { status: "pass" }));
  });
  it("อ่านกิจกรรมที่เป็นกลุ่มเป้าหมายและเผยแพร่แล้วเท่านั้น", async () => {
    const db = as("stu_10001", STUDENT);
    await assertSucceeds(getDoc(doc(db, "activities/act1")));
    await assertFails(getDoc(doc(db, "activities/draft1")));
    await assertFails(getDoc(doc(db, "activities/other1")));
    await assertFails(getDoc(doc(db, "activities/act1/private/secrets")));
  });
  it("query กิจกรรมของห้องตนเองได้ query ห้องอื่นไม่ได้", async () => {
    const db = as("stu_10001", STUDENT);
    await assertSucceeds(getDocs(query(collection(db, "activities"), where("targets", "array-contains", "m1-1"), where("status", "in", ["published", "closed"]))));
    await assertFails(getDocs(query(collection(db, "activities"), where("targets", "array-contains", "m2-1"), where("status", "in", ["published", "closed"]))));
    await assertFails(getDocs(collection(db, "activities")));
  });
  it("อ่านการเข้าร่วมของตนเองเท่านั้น (รวม collection group)", async () => {
    const db = as("stu_10001", STUDENT);
    await assertSucceeds(getDoc(doc(db, "activities/act1/attendance/10001")));
    await assertFails(getDoc(doc(db, "activities/act1/attendance/10002")));
    await assertSucceeds(getDocs(query(collectionGroup(db, "attendance"), where("studentId", "==", "10001"))));
    await assertFails(getDocs(query(collectionGroup(db, "attendance"), where("studentId", "==", "10002"))));
  });
  it("อ่านผลและคะแนนของตนเองเท่านั้น", async () => {
    const db = as("stu_10001", STUDENT);
    await assertSucceeds(getDoc(doc(db, "results/2569-2_10001")));
    await assertFails(getDoc(doc(db, "results/2569-2_10002")));
    await assertSucceeds(getDocs(query(collection(db, "pointsLedger"), where("studentId", "==", "10001"))));
    await assertFails(getDoc(doc(db, "summaries/sem_2569-2")));
    await assertSucceeds(getDoc(doc(db, "deviceRequests/10001")));
  });
});

describe("ผู้สำเร็จการศึกษา", () => {
  it("อ่านได้เฉพาะข้อมูลและผลของตนเอง เช็กอินหรือยื่นคำร้องไม่ได้", async () => {
    const db = as("stu_10001", ALUMNI);
    await assertSucceeds(getDoc(doc(db, "students/10001")));
    await assertSucceeds(getDocs(query(collection(db, "results"), where("studentId", "==", "10001"))));
    await assertSucceeds(getDocs(query(collection(db, "pointsLedger"), where("studentId", "==", "10001"))));
    await assertFails(getDoc(doc(db, "students/10002")));
    await assertFails(getDoc(doc(db, "results/2569-2_10002")));
    await assertFails(getDoc(doc(db, "activities/act1")));
    await assertFails(getDoc(doc(db, "teachers/t-home")));
    await assertFails(setDoc(doc(db, "appeals/x1"), { studentId: "10001", studentName: "ด.ช.ทดสอบ หนึ่ง", classId: "", activityId: "act1", activityName: "อบรมคุณธรรม", semesterId: "2569-2", type: "other", detail: "ทดสอบคำร้อง", evidencePath: null, status: "pending", createdAt: serverTimestamp() }));
  });
  it("แผนขึ้นปีการศึกษาใหม่อ่านได้เฉพาะผู้ดูแลระบบ รายชื่อนักเรียนใหม่อ่านไม่ได้ทุกบทบาท · ห้องของปีก่อนอ่านได้เฉพาะครู", async () => {
    await assertSucceeds(getDoc(doc(as("a", ADMIN), "yearPlans/2569")));
    await assertFails(getDoc(doc(as("b", AFFAIRS), "yearPlans/2569")));
    await assertFails(getDoc(doc(as("a", ADMIN), "yearPlans/2569/entrants/11001")));
    await assertFails(getDoc(doc(as("a", ADMIN), "yearPlans/2569/steps/0000")));
    await assertFails(setDoc(doc(as("a", ADMIN), "yearPlans/2569"), { status: "applied" }));
    await assertSucceeds(getDoc(doc(as("h", HOMEROOM), "schoolYears/2569")));
    await assertFails(getDoc(doc(as("stu_10001", STUDENT), "schoolYears/2569")));
  });
});

describe("ใบลา", () => {
  const leave = (over = {}) => ({
    studentId: "10001",
    studentName: "ด.ช.ทดสอบ หนึ่ง",
    classId: "m1-1",
    activityId: "act1",
    activityName: "อบรมคุณธรรม",
    semesterId: "2569-2",
    leaveType: "sick",
    reason: "ป่วยเป็นไข้",
    attachmentPath: null,
    status: "pending",
    createdAt: serverTimestamp(),
    ...over,
  });
  it("นักเรียนยื่นใบลาของตนเองได้", async () => {
    await assertSucceeds(setDoc(doc(as("stu_10001", STUDENT), "leaves/new1"), leave()));
    await assertSucceeds(setDoc(doc(as("stu_10001", STUDENT), "leaves/new2"), leave({ attachmentPath: "leaves/10001/med.jpg" })));
  });
  it("ปลอมสถานะ/ยื่นแทนคนอื่น/กิจกรรมไม่ใช่เป้าหมาย/ฟิลด์เกิน ถูกปฏิเสธ", async () => {
    const db = as("stu_10001", STUDENT);
    await assertFails(setDoc(doc(db, "leaves/x1"), leave({ status: "approved" })));
    await assertFails(setDoc(doc(db, "leaves/x2"), leave({ studentId: "10002" })));
    await assertFails(setDoc(doc(db, "leaves/x3"), leave({ activityId: "other1" })));
    await assertFails(setDoc(doc(db, "leaves/x4"), leave({ extra: true })));
    await assertFails(setDoc(doc(db, "leaves/x5"), leave({ attachmentPath: "leaves/10002/a.jpg" })));
    await assertFails(setDoc(doc(db, "leaves/x6"), leave({ semesterId: "2569-1" })));
  });
  it("นักเรียนลบใบลาที่รออนุมัติได้ แต่แก้ไข/ลบใบลาที่อนุมัติแล้วไม่ได้", async () => {
    const db = as("stu_10001", STUDENT);
    await assertFails(updateDoc(doc(db, "leaves/l-mine"), { status: "approved" }));
    await assertFails(deleteDoc(doc(db, "leaves/l-approved")));
    await assertSucceeds(deleteDoc(doc(db, "leaves/l-mine")));
  });
  it("ปิดโมดูลใบลาและคำร้อง: ยื่นใหม่ไม่ได้ แต่ลบใบที่รออยู่และอ่านของเดิมได้ · เปิดโมดูลอื่นไม่เกี่ยวกัน", async () => {
    const db = as("stu_10001", STUDENT);
    const appeal = { studentId: "10001", studentName: "ด.ช.ทดสอบ หนึ่ง", classId: "m1-1", activityId: "act1", activityName: "อบรมคุณธรรม", semesterId: "2569-2", type: "missing_checkin", detail: "เช็กอินแล้วไม่ขึ้น", evidencePath: null, status: "pending", createdAt: serverTimestamp() };
    const save = (modules) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "settings/public"), { schoolName: "โรงเรียนทดสอบ", ...(modules ? { modules } : {}) }));
    await save(null); // ตั้งค่าไว้ก่อนมีโมดูล
    await assertSucceeds(setDoc(doc(db, "leaves/m1"), leave()));
    await save({ kiosk: false });
    await assertSucceeds(setDoc(doc(db, "appeals/m1"), appeal));
    await save({ leaves: false });
    await assertFails(setDoc(doc(db, "leaves/m2"), leave()));
    await assertFails(setDoc(doc(db, "appeals/m2"), appeal));
    await assertSucceeds(getDoc(doc(db, "leaves/l-approved")));
    await assertSucceeds(deleteDoc(doc(db, "leaves/m1")));
    await save({ leaves: true });
    await assertSucceeds(setDoc(doc(db, "leaves/m2"), leave()));
  });
  it("ครูที่ปรึกษาเห็นเฉพาะใบลาของห้องตนเอง ฝ่ายกิจการฯ เห็นทุกห้อง", async () => {
    await assertSucceeds(getDoc(doc(as("t-home-uid", HOMEROOM), "leaves/l-mine")));
    await assertFails(getDoc(doc(as("t-home-uid", HOMEROOM), "leaves/l-other")));
    await assertSucceeds(getDocs(query(collection(as("t-home-uid", HOMEROOM), "leaves"), where("classId", "==", "m1-1"))));
    await assertSucceeds(getDoc(doc(as("aff", AFFAIRS), "leaves/l-other")));
    await assertFails(updateDoc(doc(as("t-home-uid", HOMEROOM), "leaves/l-mine"), { status: "approved" }));
  });
});

describe("หมายเหตุของครูที่ปรึกษา", () => {
  it("บันทึกหมายเหตุให้นักเรียนในห้องตนเองได้เท่านั้น", async () => {
    const db = as("t-home-uid", HOMEROOM);
    const note = { studentId: "10001", classId: "m1-1", text: "มาสายบ่อย", by: "t-home", byName: "ครูที่ปรึกษา", at: serverTimestamp() };
    await assertSucceeds(setDoc(doc(db, "notes/n1"), note));
    await assertFails(setDoc(doc(db, "notes/n2"), { ...note, studentId: "10002", classId: "m1-2" }));
    await assertFails(setDoc(doc(db, "notes/n3"), { ...note, by: "someone-else" }));
    await assertFails(setDoc(doc(as("stu_10001", STUDENT), "notes/n4"), note));
  });
});

describe("ครูที่ปรึกษา", () => {
  it("อ่านผลของห้องตนเองได้ ห้องอื่นไม่ได้", async () => {
    const db = as("t-home-uid", HOMEROOM);
    await assertSucceeds(getDoc(doc(db, "results/2569-2_10001")));
    await assertFails(getDoc(doc(db, "results/2569-2_10002")));
    await assertSucceeds(getDocs(query(collection(db, "results"), where("semesterId", "==", "2569-2"), where("classId", "==", "m1-1"))));
    await assertFails(getDocs(query(collection(db, "results"), where("semesterId", "==", "2569-2"))));
  });
  it("อ่าน auditLogs ไม่ได้ และเขียนกิจกรรมไม่ได้", async () => {
    const db = as("t-home-uid", HOMEROOM);
    await assertFails(getDoc(doc(db, "auditLogs/a1")));
    await assertFails(setDoc(doc(db, "activities/new"), { name: "x" }));
  });
});

describe("ครูผู้รับผิดชอบกิจกรรม", () => {
  it("อ่าน PIN iPad ของกิจกรรมตนเองได้ ของคนอื่นไม่ได้", async () => {
    await assertSucceeds(getDoc(doc(as("own", OWNER), "activities/act1/private/secrets")));
    await assertFails(getDoc(doc(as("own2", OTHER_OWNER), "activities/act1/private/secrets")));
  });
  it("ครูผู้รับผิดชอบร่วม (owners) อ่าน PIN ได้ทุกคน", async () => {
    await assertSucceeds(getDoc(doc(as("own", OWNER), "activities/co1/private/secrets")));
    await assertSucceeds(getDoc(doc(as("own2", OTHER_OWNER), "activities/co1/private/secrets")));
    await assertFails(getDoc(doc(as("home", { roles: ["homeroom"], tid: "t-home", hc: ["m1-1"] }), "activities/co1/private/secrets")));
  });
  it("กลุ่มนักเรียน: บุคลากรอ่านได้ นักเรียนอ่านไม่ได้ และแก้ไขตรงไม่ได้", async () => {
    await assertSucceeds(getDoc(doc(as("own", OWNER), "studentGroups/g1")));
    await assertFails(getDoc(doc(as("s1", { roles: ["student"], sid: "10001", classId: "m1-1" }), "studentGroups/g1")));
    await assertFails(setDoc(doc(as("own", OWNER), "studentGroups/g2"), { name: "x" }));
  });
  it("แบบเกียรติบัตรและภาพฟอร์ม: บุคลากรอ่านได้ นักเรียนอ่านไม่ได้ และแก้ไขตรงไม่ได้", async () => {
    for (const path of ["certificateTemplates/c1", "certificateImages/c1"]) {
      await assertSucceeds(getDoc(doc(as("own", OWNER), path)));
      await assertFails(getDoc(doc(as("s1", { roles: ["student"], sid: "10001", classId: "m1-1" }), path)));
      await assertFails(setDoc(doc(as("own", OWNER), path), { name: "x" }));
    }
  });
  it("ภาพลายเซ็นผู้ลงนาม: บุคลากรอ่านได้ นักเรียนและผู้ไม่เข้าสู่ระบบอ่านไม่ได้ และแก้ไขตรงไม่ได้แม้เป็นผู้ดูแลระบบ", async () => {
    const path = "signatures/consentLetter";
    await assertSucceeds(getDoc(doc(as("own", OWNER), path)));
    await assertFails(getDoc(doc(as("s1", { roles: ["student"], sid: "10001", classId: "m1-1" }), path)));
    await assertFails(getDoc(doc(anon(), path)));
    await assertFails(setDoc(doc(as("admin", ADMIN), path), { data: "x" }));
  });
  it("อ่านการเข้าร่วมได้ แต่แก้ไขตรงไม่ได้ (ต้องผ่าน Cloud Function พร้อมเหตุผล)", async () => {
    const db = as("own", OWNER);
    await assertSucceeds(getDocs(collection(db, "activities/act1/attendance")));
    await assertFails(updateDoc(doc(db, "activities/act1/attendance/10001"), { hoursEarned: 3 }));
  });
});

describe("คะแนนห้อง รางวัล และลายเซ็นบนเกียรติบัตร", () => {
  const awards = (db, ...w) => getDocs(query(collection(db, "awards"), ...w));
  it("นักเรียนเห็นรางวัลของตนและของห้อง ไม่เห็นของผู้อื่น", async () => {
    const db = as("s1", STUDENT);
    await assertSucceeds(awards(db, where("studentId", "==", "10001")));
    await assertSucceeds(awards(db, where("kind", "==", "room"), where("classId", "==", "m1-1")));
    await assertFails(awards(db, where("classId", "==", "m1-1")));
    await assertFails(awards(db, where("kind", "==", "room"), where("classId", "==", "m1-2")));
    await assertFails(getDoc(doc(db, "awards/2569-2_student_10002")));
    await assertFails(awards(db));
  });
  it("ครูเห็นรางวัลของตนและของห้องที่ปรึกษา · ฝ่ายกิจการฯ และผู้บริหารเห็นทั้งหมด · ไม่มีใครเขียนตรงได้", async () => {
    await assertSucceeds(awards(as("own", OWNER), where("teacherId", "==", "t-owner")));
    await assertFails(awards(as("own2", OTHER_OWNER), where("teacherId", "==", "t-owner")));
    await assertSucceeds(awards(as("home", HOMEROOM), where("classId", "==", "m1-1")));
    await assertFails(awards(as("home", HOMEROOM), where("classId", "==", "m1-2")));
    for (const db of [as("aff", AFFAIRS), as("exec", EXEC)]) await assertSucceeds(awards(db, where("semesterId", "==", "2569-2")));
    for (const db of [as("s1", STUDENT), as("home", HOMEROOM), as("aff", AFFAIRS), as("admin", ADMIN)]) {
      await assertFails(setDoc(doc(db, "awards/2569-2_student_10001"), { studentId: "10001" }));
      await assertFails(deleteDoc(doc(db, "awards/2569-2_student_10001")));
      await assertFails(setDoc(doc(db, "awardScores/2569-2_rooms"), { rows: [] }));
      await assertFails(getDoc(doc(db, "counters/awardCert_2569")));
    }
  });
  it("คะแนนห้องดูได้ทุกคนในโรงเรียน · คะแนนรายคนเฉพาะผู้ดูแลทั้งโรงเรียน", async () => {
    for (const db of [as("s1", STUDENT), as("home", HOMEROOM), as("own", OWNER), as("aff", AFFAIRS), as("exec", EXEC)]) await assertSucceeds(getDoc(doc(db, "awardScores/2569-2_rooms")));
    for (const db of [anon(), as("k", KIOSK)]) await assertFails(getDoc(doc(db, "awardScores/2569-2_rooms")));
    for (const id of ["teachers", "m1"]) {
      for (const db of [as("s1", STUDENT), as("home", HOMEROOM), as("own", OWNER)]) await assertFails(getDoc(doc(db, `awardScores/2569-2_${id}`)));
      for (const db of [as("aff", AFFAIRS), as("exec", EXEC)]) await assertSucceeds(getDoc(doc(db, `awardScores/2569-2_${id}`)));
    }
  });
  it("ความเห็นครูที่ปรึกษา: นักเรียนและครูห้องอื่นอ่านไม่ได้ · ประกาศผล: ทุกคนในโรงเรียนอ่านได้", async () => {
    for (const db of [as("home", HOMEROOM), as("aff", AFFAIRS), as("exec", EXEC)]) await assertSucceeds(getDoc(doc(db, "awardOpinions/2569-2_10001")));
    for (const db of [anon(), as("s1", STUDENT), as("own", OWNER)]) await assertFails(getDoc(doc(db, "awardOpinions/2569-2_10001")));
    for (const db of [as("s1", STUDENT), as("home", HOMEROOM), as("own", OWNER), as("exec", EXEC)]) await assertSucceeds(getDoc(doc(db, "awardBoards/2569-2")));
    for (const db of [anon(), as("k", KIOSK)]) await assertFails(getDoc(doc(db, "awardBoards/2569-2")));
    for (const db of [as("home", HOMEROOM), as("aff", AFFAIRS), as("admin", ADMIN)]) {
      await assertFails(setDoc(doc(db, "awardOpinions/2569-2_10001"), { opinion: "support" }));
      await assertFails(setDoc(doc(db, "awardBoards/2569-2"), { winners: {} }));
    }
  });
  it("ทะเบียนคุมเกียรติบัตร: อ่านได้เฉพาะผู้ดูแลทั้งโรงเรียน แก้หรือลบไม่ได้แม้ผู้ดูแลระบบ", async () => {
    for (const db of [as("aff", AFFAIRS), as("exec", EXEC), as("admin", ADMIN)]) await assertSucceeds(getDocs(query(collection(db, "certRegister"), where("semesterId", "==", "2569-2"))));
    for (const db of [anon(), as("s1", STUDENT), as("home", HOMEROOM), as("own", OWNER)]) await assertFails(getDoc(doc(db, "certRegister/ABCD0123EFGH")));
    for (const db of [as("aff", AFFAIRS), as("admin", ADMIN)]) {
      await assertFails(setDoc(doc(db, "certRegister/ZZZZ0123EFGH"), { certNo: "2/2569" }));
      await assertFails(updateDoc(doc(db, "certRegister/ABCD0123EFGH"), { name: "ปลอม" }));
      await assertFails(deleteDoc(doc(db, "certRegister/ABCD0123EFGH")));
    }
  });
  it("ครูที่ปรึกษาที่อยู่ร่วม และรายงานผลการจัดกิจกรรม: ครูอ่านได้ นักเรียนอ่านไม่ได้ เขียนตรงไม่ได้ทุกบทบาท", async () => {
    for (const path of ["advisorPresence/act1", "activityReports/act1"]) {
      for (const db of [as("home", HOMEROOM), as("own", OWNER), as("exec", EXEC)]) await assertSucceeds(getDoc(doc(db, path)));
      for (const db of [anon(), as("s1", STUDENT), as("k", KIOSK)]) await assertFails(getDoc(doc(db, path)));
      for (const db of [as("home", HOMEROOM), as("own", OWNER), as("admin", ADMIN)]) await assertFails(setDoc(doc(db, path), { people: { "t-home": {} } }));
    }
  });
  it("ผลประเมินกิจกรรมรายใบอ่านจากหน้าเว็บไม่ได้ทุกบทบาท", async () => {
    for (const db of [as("s1", STUDENT), as("own", OWNER), as("aff", AFFAIRS), as("exec", EXEC), as("admin", ADMIN)]) {
      await assertFails(getDoc(doc(db, "activityRatings/r1")));
      await assertFails(getDoc(doc(db, "ratingSums/act1")));
    }
  });
  it("ลายเซ็นบนเกียรติบัตรอ่านได้เฉพาะฝ่ายกิจการฯ และผู้ดูแลระบบ", async () => {
    for (const db of [as("aff", AFFAIRS), as("admin", ADMIN)]) await assertSucceeds(getDoc(doc(db, "certificateSigns/c1")));
    for (const db of [anon(), as("s1", STUDENT), as("home", HOMEROOM), as("own", OWNER), as("exec", EXEC)]) await assertFails(getDoc(doc(db, "certificateSigns/c1")));
    await assertFails(setDoc(doc(as("admin", ADMIN), "certificateSigns/c1"), { signs: {} }));
  });
});

describe("ฝ่ายกิจการฯ ผู้บริหาร และผู้ดูแลระบบ", () => {
  it("ผู้บริหารอ่าน Dashboard ได้แต่เขียนอะไรไม่ได้", async () => {
    const db = as("exec", EXEC);
    await assertSucceeds(getDoc(doc(db, "summaries/sem_2569-2")));
    await assertSucceeds(getDocs(query(collection(db, "results"), where("semesterId", "==", "2569-2"))));
    await assertFails(setDoc(doc(db, "summaries/sem_2569-2"), { totals: {} }));
    await assertFails(updateDoc(doc(db, "activities/act1"), { name: "x" }));
    await assertFails(getDoc(doc(db, "activities/act1/private/secrets")));
  });
  it("ฝ่ายกิจการฯ อ่าน PIN ได้ แต่อ่าน auditLogs ไม่ได้", async () => {
    await assertSucceeds(getDoc(doc(as("aff", AFFAIRS), "activities/act1/private/secrets")));
    await assertFails(getDoc(doc(as("aff", AFFAIRS), "auditLogs/a1")));
  });
  it("ผู้ดูแลระบบอ่าน auditLogs ได้ แต่ข้อมูลลับยังเข้าถึงไม่ได้", async () => {
    const db = as("admin", ADMIN);
    await assertSucceeds(getDoc(doc(db, "auditLogs/a1")));
    await assertFails(setDoc(doc(db, "auditLogs/a2"), { action: "fake" }));
    await assertFails(getDoc(doc(db, "faceProfiles/10001")));
    await assertFails(getDoc(doc(db, "studentSecrets/10001")));
    await assertFails(getDoc(doc(db, "emailIndex/a@b.c")));
  });
});

describe("คำขอจัดกิจกรรมของครู", () => {
  it("ผู้ขอ ครูผู้ร่วมจัด และผู้ดูแลทั้งโรงเรียนอ่านได้ · ครูอื่นและนักเรียนอ่านไม่ได้ · ไม่มีใครเขียนตรงได้", async () => {
    const r = { teacherId: "t-home", coTeachers: ["t-owner"], status: "pending", semesterId: "2569-2", name: "ค่าย" };
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "activityRequests/r1"), r));
    for (const [uid, c] of [["u1", HOMEROOM], ["u2", OWNER], ["u3", AFFAIRS], ["u4", EXEC], ["u5", ADMIN]]) await assertSucceeds(getDoc(doc(as(uid, c), "activityRequests/r1")));
    for (const [uid, c] of [["u6", OTHER_OWNER], ["stu_10001", STUDENT], ["k", KIOSK]]) await assertFails(getDoc(doc(as(uid, c), "activityRequests/r1")));
    await assertFails(getDoc(doc(anon(), "activityRequests/r1")));
    // คำสั่งค้นที่หน้าเว็บใช้
    const list = (db, ...w) => getDocs(query(collection(db, "activityRequests"), ...w));
    await assertSucceeds(list(as("u1", HOMEROOM), where("teacherId", "==", "t-home")));
    await assertSucceeds(list(as("u2", OWNER), where("coTeachers", "array-contains", "t-owner")));
    await assertSucceeds(list(as("u3", AFFAIRS), where("status", "==", "pending")));
    await assertSucceeds(list(as("u4", EXEC), where("semesterId", "==", "2569-2")));
    await assertFails(list(as("u1", HOMEROOM), where("status", "==", "pending")));
    for (const [uid, c] of [["u1", HOMEROOM], ["u3", AFFAIRS], ["u5", ADMIN]]) {
      await assertFails(updateDoc(doc(as(uid, c), "activityRequests/r1"), { status: "approved" }));
      await assertFails(setDoc(doc(as(uid, c), "activityRequests/r2"), r));
    }
  });
});

describe("iPad ส่วนกลาง (kiosk)", () => {
  it("อ่านกิจกรรมได้ อัปเดตเฉพาะสถิติของเครื่องตนเอง", async () => {
    const db = as("kiosk_ipad-01", KIOSK);
    await assertSucceeds(getDoc(doc(db, "activities/act1")));
    await assertSucceeds(updateDoc(doc(db, "kiosks/ipad-01"), { stats: { lastSeen: serverTimestamp(), queue: 3, processed: 10, ratePerMin: 7.5, activityId: "act1", online: true } }));
    await assertFails(updateDoc(doc(db, "kiosks/ipad-01"), { status: "revoked" }));
    await assertFails(updateDoc(doc(db, "kiosks/ipad-01"), { stats: { hacked: true } }));
    await assertFails(updateDoc(doc(db, "kiosks/ipad-02"), { stats: { queue: 1 } }));
  });
  it("token จากการจับคู่ครั้งก่อนใช้ไม่ได้ทันทีหลังจับคู่ใหม่ (แต่ยังอ่านเอกสารเครื่องเพื่อรีเซ็ตตัวเองได้)", async () => {
    const latest = as("kiosk_ipad-03", { roles: ["kiosk"], kiosk: "ipad-03", kg: 3 });
    await assertSucceeds(getDoc(doc(latest, "activities/act1")));
    await assertSucceeds(updateDoc(doc(latest, "kiosks/ipad-03"), { stats: { queue: 1 } }));
    const stale = as("kiosk_ipad-03", { roles: ["kiosk"], kiosk: "ipad-03", kg: 2 });
    await assertFails(getDoc(doc(stale, "activities/act1")));
    await assertFails(updateDoc(doc(stale, "kiosks/ipad-03"), { stats: { queue: 2 } }));
    await assertSucceeds(getDoc(doc(stale, "kiosks/ipad-03")));
  });
  it("อ่านข้อมูลนักเรียนและการเข้าร่วมไม่ได้โดยตรง", async () => {
    const db = as("kiosk_ipad-01", KIOSK);
    await assertFails(getDoc(doc(db, "students/10001")));
    await assertFails(getDoc(doc(db, "activities/act1/attendance/10001")));
    await assertFails(getDoc(doc(db, "activities/act1/private/secrets")));
  });
});
