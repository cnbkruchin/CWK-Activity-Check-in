import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { getBytes, ref, uploadBytes } from "firebase/storage";
import { get, ref as dbRef, set, update } from "firebase/database";

const PROJECT_ID = "demo-cwk-activity";
let env;

const STUDENT = { roles: ["student"], sid: "10001", classId: "m1-1" };
const OTHER = { roles: ["student"], sid: "10002", classId: "m1-2" };
const HOMEROOM = { roles: ["homeroom"], tid: "t-home", hc: ["m1-1"] };
const OTHER_HOMEROOM = { roles: ["homeroom"], tid: "t-home2", hc: ["m1-2"] };
const OWNER = { roles: ["activity_owner"], tid: "t-owner" };
const OTHER_OWNER = { roles: ["activity_owner"], tid: "t-owner2" };
const EXEC = { roles: ["executive"], tid: "t-exec" };
const ADMIN = { roles: ["admin"], tid: "t-admin", admin: true };
const KIOSK = { roles: ["kiosk"], kiosk: "ipad-01", kg: 2 };

const img = (size = 1024) => new Uint8Array(size);
const storageAs = (uid, claims) => env.authenticatedContext(uid, claims).storage();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") },
    storage: { rules: readFileSync(new URL("../../storage.rules", import.meta.url), "utf8") },
    database: { rules: readFileSync(new URL("../../database.rules.json", import.meta.url), "utf8") },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "students/10001"), { studentId: "10001", classId: "m1-1", status: "active" });
    await setDoc(doc(db, "activities/act1"), { owner: "t-owner", status: "published", targets: ["m1-1"], targetStudents: [] });
    await setDoc(doc(db, "activities/co1"), { owner: "t-owner", owners: ["t-owner", "t-owner2"], status: "published", targets: ["m1-1"], targetStudents: [] });
    await setDoc(doc(db, "kiosks/ipad-01"), { name: "iPad-01", status: "active", pairGen: 2 });
    await setDoc(doc(db, "kiosks/ipad-09"), { name: "iPad-09", status: "revoked", pairGen: 1 });
    const st = ctx.storage();
    await uploadBytes(ref(st, "faces/10001/thumb.jpg"), img(), { contentType: "image/jpeg" });
    await uploadBytes(ref(st, "reports/daily/2026-12-02.pdf"), img(), { contentType: "application/pdf" });
    await uploadBytes(ref(st, "branding/logo.png"), img(), { contentType: "image/png" });
    const rt = ctx.database();
    await set(dbRef(rt, "presence/stu_10001/sess-aaaa-1111"), { deviceId: "dev-1111-aaaa", label: "iPhone", online: true, lastActive: Date.now(), createdAt: Date.now() });
    await set(dbRef(rt, "presence/stu_10002/sess-bbbb-2222"), { deviceId: "dev-2222-bbbb", label: "Android", online: true, lastActive: Date.now(), createdAt: Date.now() });
  });
});

describe("Storage: ภาพย่อใบหน้า", () => {
  it("นักเรียนเจ้าของ ครูที่ปรึกษาห้องนั้น และ iPad อ่านได้", async () => {
    await assertSucceeds(getBytes(ref(storageAs("stu_10001", STUDENT), "faces/10001/thumb.jpg")));
    await assertSucceeds(getBytes(ref(storageAs("home", HOMEROOM), "faces/10001/thumb.jpg")));
    await assertSucceeds(getBytes(ref(storageAs("kiosk_ipad-01", KIOSK), "faces/10001/thumb.jpg")));
  });
  it("iPad ที่ถูกยกเลิก หรือ token จากการจับคู่ครั้งก่อน อ่านภาพใบหน้าไม่ได้", async () => {
    await assertFails(getBytes(ref(storageAs("kiosk_ipad-01", { roles: ["kiosk"], kiosk: "ipad-01", kg: 1 }), "faces/10001/thumb.jpg")));
    await assertFails(getBytes(ref(storageAs("kiosk_ipad-09", { roles: ["kiosk"], kiosk: "ipad-09", kg: 1 }), "faces/10001/thumb.jpg")));
  });
  it("นักเรียนคนอื่น ครูห้องอื่น ผู้บริหาร อ่านไม่ได้ และไม่มีใครอัปโหลดเองได้", async () => {
    await assertFails(getBytes(ref(storageAs("stu_10002", OTHER), "faces/10001/thumb.jpg")));
    await assertFails(getBytes(ref(storageAs("home2", OTHER_HOMEROOM), "faces/10001/thumb.jpg")));
    await assertFails(getBytes(ref(storageAs("exec", EXEC), "faces/10001/thumb.jpg")));
    await assertFails(uploadBytes(ref(storageAs("stu_10001", STUDENT), "faces/10001/thumb.jpg"), img(), { contentType: "image/jpeg" }));
  });
});

describe("Storage: ไฟล์แนบใบลา", () => {
  it("นักเรียนอัปโหลดรูป/PDF ลงโฟลเดอร์ตนเองได้ (ไม่เกิน 5 MB)", async () => {
    await assertSucceeds(uploadBytes(ref(storageAs("stu_10001", STUDENT), "leaves/10001/med.jpg"), img(), { contentType: "image/jpeg" }));
    await assertSucceeds(uploadBytes(ref(storageAs("stu_10001", STUDENT), "leaves/10001/doc.pdf"), img(), { contentType: "application/pdf" }));
  });
  it("อัปโหลดลงโฟลเดอร์คนอื่น ไฟล์ใหญ่เกิน หรือชนิดไฟล์ไม่อนุญาต ถูกปฏิเสธ", async () => {
    await assertFails(uploadBytes(ref(storageAs("stu_10001", STUDENT), "leaves/10002/med.jpg"), img(), { contentType: "image/jpeg" }));
    await assertFails(uploadBytes(ref(storageAs("stu_10001", STUDENT), "leaves/10001/big.jpg"), img(6 * 1024 * 1024), { contentType: "image/jpeg" }));
    await assertFails(uploadBytes(ref(storageAs("stu_10001", STUDENT), "leaves/10001/x.exe"), img(), { contentType: "application/x-msdownload" }));
  });
});

describe("Storage: เอกสารแนบคำขอจัดกิจกรรม", () => {
  it("ครูอัปโหลดเข้าโฟลเดอร์พักของตนได้ · ไฟล์ที่เก็บแล้วไม่มีใครเขียนทับได้ · ผู้ขอและผู้ดูแลทั้งโรงเรียนเปิดดูได้ ครูอื่นและนักเรียนไม่ได้", async () => {
    const path = "requestUploads/t-home/plan.pdf";
    const pdf = { contentType: "application/pdf" };
    await assertSucceeds(uploadBytes(ref(storageAs("u1", HOMEROOM), path), img(), pdf));
    await assertFails(uploadBytes(ref(storageAs("u2", OWNER), "requestUploads/t-home/x.pdf"), img(), pdf));
    await assertFails(uploadBytes(ref(storageAs("u1", HOMEROOM), "requestUploads/t-home/x.html"), img(), { contentType: "text/html" }));
    await assertFails(uploadBytes(ref(storageAs("u1", HOMEROOM), "requestUploads/t-home/big.pdf"), img(6 * 1024 * 1024), pdf));
    const kept = "activityRequests/t-home/plan.pdf";
    await env.withSecurityRulesDisabled((ctx) => uploadBytes(ref(ctx.storage(), kept), img(), pdf));
    for (const [uid, c] of [["u1", HOMEROOM], ["u3", EXEC], ["u4", ADMIN]]) {
      await assertSucceeds(getBytes(ref(storageAs(uid, c), kept)));
      await assertFails(uploadBytes(ref(storageAs(uid, c), kept), img(2048), pdf));
    }
    for (const [uid, c] of [["u5", OWNER], ["stu_10001", STUDENT]]) await assertFails(getBytes(ref(storageAs(uid, c), kept)));
  });
});

describe("Storage: รูปกิจกรรม รายงาน และโลโก้", () => {
  it("เฉพาะครูผู้รับผิดชอบกิจกรรมนั้นอัปโหลดรูปได้", async () => {
    await assertSucceeds(uploadBytes(ref(storageAs("own", OWNER), "activities/act1/photos/p1.jpg"), img(), { contentType: "image/jpeg" }));
    await assertFails(uploadBytes(ref(storageAs("own2", OTHER_OWNER), "activities/act1/photos/p2.jpg"), img(), { contentType: "image/jpeg" }));
    await assertFails(uploadBytes(ref(storageAs("stu_10001", STUDENT), "activities/act1/photos/p3.jpg"), img(), { contentType: "image/jpeg" }));
    // ครูผู้รับผิดชอบร่วม (อยู่ใน owners) อัปโหลดรูปได้
    await assertSucceeds(uploadBytes(ref(storageAs("own2", OTHER_OWNER), "activities/co1/photos/p4.jpg"), img(), { contentType: "image/jpeg" }));
  });
  it("ผู้บริหารดาวน์โหลดรายงานได้ นักเรียนไม่ได้", async () => {
    await assertSucceeds(getBytes(ref(storageAs("exec", EXEC), "reports/daily/2026-12-02.pdf")));
    await assertFails(getBytes(ref(storageAs("stu_10001", STUDENT), "reports/daily/2026-12-02.pdf")));
  });
  it("โลโก้อ่านได้ทุกคน อัปโหลดได้เฉพาะผู้ดูแลระบบ", async () => {
    await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(), "branding/logo.png")));
    await assertSucceeds(uploadBytes(ref(storageAs("admin", ADMIN), "branding/logo2.png"), img(), { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(storageAs("exec", EXEC), "branding/logo3.png"), img(), { contentType: "image/png" }));
  });
});

describe("Realtime Database: presence", () => {
  const rtAs = (uid, claims) => env.authenticatedContext(uid, claims).database();
  it("ผู้ใช้อ่าน session ของตนเองได้ อ่านของคนอื่นไม่ได้", async () => {
    await assertSucceeds(get(dbRef(rtAs("stu_10001", STUDENT), "presence/stu_10001")));
    await assertFails(get(dbRef(rtAs("stu_10001", STUDENT), "presence/stu_10002")));
  });
  it("อัปเดตสถานะออนไลน์ของ session ที่มีอยู่ได้ แต่สร้าง session เองไม่ได้", async () => {
    const db = rtAs("stu_10001", STUDENT);
    await assertSucceeds(update(dbRef(db, "presence/stu_10001/sess-aaaa-1111"), { online: false, lastActive: Date.now() }));
    await assertFails(set(dbRef(db, "presence/stu_10001/new-session-9999"), { deviceId: "dev-x", online: true }));
    await assertFails(set(dbRef(db, "presence/stu_10001/sess-aaaa-1111/deviceId"), "dev-hacked"));
    await assertFails(update(dbRef(db, "presence/stu_10002/sess-bbbb-2222"), { online: false }));
  });
  it("ผู้ดูแลระบบอ่าน session ทุกคนได้", async () => {
    await assertSucceeds(get(dbRef(rtAs("admin", ADMIN), "presence")));
    await assertFails(get(dbRef(rtAs("home", HOMEROOM), "presence")));
  });
});

describe("Realtime Database: คะแนนห้องสด", () => {
  const rtAs = (uid, claims) => env.authenticatedContext(uid, claims).database();
  it("นักเรียนและครูอ่านได้ ไม่มีใครเขียนได้ · ผู้ที่ไม่ได้เข้าสู่ระบบอ่านไม่ได้", async () => {
    for (const db of [rtAs("stu_10001", STUDENT), rtAs("home", HOMEROOM), rtAs("exec", EXEC)]) await assertSucceeds(get(dbRef(db, "roomLive/2569-2")));
    await assertFails(get(dbRef(env.unauthenticatedContext().database(), "roomLive/2569-2")));
    await assertFails(get(dbRef(rtAs("someone", {}), "roomLive/2569-2")));
    for (const db of [rtAs("stu_10001", STUDENT), rtAs("admin", ADMIN)]) await assertFails(set(dbRef(db, "roomLive/2569-2/a/per/m1-1/a"), 99));
  });
});
