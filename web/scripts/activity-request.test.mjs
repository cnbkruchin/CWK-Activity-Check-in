// คำขอจัดกิจกรรมของครู: สถานะ การเติมฟอร์ม ทะเบียน และบันทึกข้อความ
import { test } from "node:test";
import assert from "node:assert/strict";
import { activityFormOf, clashWhen, clashWhy, countText, filterRequests, formOfSaved, lastNote, needsText, newOwnersOf, requestSheet, sortMine, statusOf } from "../src/lib/activityRequest.js";
import { buildRequestMemo, departmentText } from "../src/lib/requestMemo.js";
import { DEFAULT_LETTER } from "../src/lib/consentLetter.js";
import { measure } from "./measure.mjs";

const T = (iso) => Date.parse(`${iso}+07:00`);
const request = (o = {}) => ({
  id: "r1", teacherId: "t1", teacherName: "ครูตัวอย่าง หนึ่ง", department: "ภาษาไทย", position: "ครู", coTeachers: ["t2"], coTeacherNames: ["ครูตัวอย่าง สอง"],
  name: "ค่ายรักการอ่าน", objective: "ส่งเสริมนิสัยรักการอ่าน", start: T("2027-01-15T09:00:00"), end: T("2027-01-15T12:30:00"), locationName: "หอประชุม",
  targetSpec: { all: false, grades: [1], classes: [], groups: [], students: [] }, targetLabel: "ม.1 ทั้งระดับ", targetCount: 240, needs: ["qr", "ipad"], needsNote: "เครื่องเสียง",
  files: [{ path: "activityRequests/t1/a.pdf", name: "โครงการ.pdf" }], leadDays: 2, late: true, exceptionReason: "วิทยากรว่างวันเดียว", semesterId: "2569-2", status: "pending", rev: 1,
  history: [{ at: T("2027-01-13T10:00:00"), byName: "ครูตัวอย่าง หนึ่ง", step: "submit", note: "" }], createdAt: T("2027-01-13T10:00:00"), ...o,
});

test("สถานะที่ครูเห็นใช้สถานะจริงของกิจกรรมหลังเปิดระบบแล้ว", () => {
  assert.equal(statusOf(request()).label, "รอพิจารณา");
  const done = request({ status: "approved", activityId: "a1" });
  assert.equal(statusOf(done).label, "เปิดระบบแล้ว"); // ยังโหลดกิจกรรมไม่เสร็จ
  assert.equal(statusOf(done, { status: "published" }).label, "เปิดระบบแล้ว");
  assert.match(statusOf(done, { status: "draft" }).label, /กำลังเตรียม/);
  assert.equal(statusOf(done, { status: "cancelled" }).tone, "bad");
  assert.equal(statusOf(done, { status: "closed" }).label, "จัดกิจกรรมแล้ว");
});

test("เหตุผลของผู้พิจารณาแสดงเฉพาะเมื่อเป็นขั้นล่าสุด", () => {
  const back = { step: "return", note: "ขอเลื่อนวัน" };
  assert.equal(lastNote(request()), "");
  assert.equal(lastNote(request({ history: [back] })), "ขอเลื่อนวัน");
  assert.equal(lastNote(request({ history: [back, { step: "resubmit", note: "" }] })), "");
});

test("คำขอ → ฟอร์มกิจกรรม: เติมสิ่งที่ครูกรอก ส่วนที่เหลือคงค่าเริ่มต้น", () => {
  const defaults = { type: "อบรมคุณธรรม", points: "", radiusM: 30, lat: null, lng: null, modes: ["A", "C"], status: "draft", countsHours: true };
  const r = request();
  const f = activityFormOf(r, defaults);
  assert.deepEqual([f.date, f.startTime, f.endTime, f.hours], ["2027-01-15", "09:00", "12:30", 3.5]);
  assert.deepEqual(f.owners, ["t1", "t2"]);
  assert.deepEqual(f.modes, ["A", "D"]);
  assert.deepEqual([f.description, f.locationName, f.status, f.lat, f.radiusM], [r.objective, "หอประชุม", "published", null, 30]);
  f.spec.grades.push(2);
  assert.deepEqual(r.targetSpec.grades, [1]); // แก้ฟอร์มไม่กระทบคำขอ
  assert.deepEqual(activityFormOf(request({ needs: [] }), defaults).modes, ["A", "C"]);
  assert.equal(activityFormOf(request({ end: r.start + 5 * 60_000 }), defaults).hours, 0.25);
});

test("แก้ไขคำขอเดิม: ค่ากลับมาครบ และแก้แล้วไม่กระทบต้นฉบับ", () => {
  const r = request();
  const f = formOfSaved(r);
  assert.deepEqual([f.date, f.startTime, f.endTime, f.exceptionReason], ["2027-01-15", "09:00", "12:30", "วิทยากรว่างวันเดียว"]);
  f.files.pop();
  f.coTeachers.pop();
  f.needs.pop();
  assert.deepEqual([r.files.length, r.coTeachers.length, r.needs.length], [1, 1, 2]);
});

test("บอกครูที่จะได้หน้าที่เพิ่มเมื่อเปิดระบบให้", () => {
  const teachers = [{ id: "t1", roles: ["homeroom"] }, { id: "t2", roles: ["homeroom", "activity_owner"] }];
  assert.deepEqual(newOwnersOf(request(), teachers).map((t) => t.id), ["t1"]);
});

test("ข้อความเวลาทับกัน", () => {
  const c = { classes: ["m1-1", "m1-2"], students: 3, samePlace: true, start: T("2027-01-15T10:00:00"), end: T("2027-01-15T11:00:00") };
  assert.equal(clashWhy(c), "ม.1/1, ม.1/2 · นักเรียน 3 คน · สถานที่เดียวกัน");
  assert.equal(clashWhy({ ...c, classes: ["m1-1", "m1-2", "m1-3", "m1-4", "m1-5"], students: 0, samePlace: false }), "5 ห้องเดียวกัน");
  assert.equal(clashWhen(c, "2027-01-15"), "10:00–11:00 น.");
  assert.match(clashWhen(c, "2027-01-14"), /15 .*10:00–11:00/);
});

test("เรียงคำขอของฉัน ค้นหา และทะเบียน Excel", () => {
  const list = [request({ id: "old", status: "approved", createdAt: 1 }), request({ id: "p" }), request({ id: "new", status: "rejected", createdAt: 9, name: "กีฬาสี" }), request({ id: "back", status: "returned", createdAt: 2 })];
  assert.deepEqual(sortMine(list).map((r) => r.id), ["back", "p", "new", "old"]);
  assert.deepEqual(filterRequests(list, { find: "กีฬา สี" }).map((r) => r.id), ["new"]);
  assert.equal(filterRequests(list, { find: "ตัวอย่างสอง" }).length, 4);
  assert.deepEqual(filterRequests(list, { status: "approved" }).map((r) => r.id), ["old"]);
  assert.match(countText(list), /^รวม 4 คำขอ · รอพิจารณา 1 · ส่งกลับให้แก้ไข 1 · เปิดระบบแล้ว 1 · ไม่อนุมัติ 1 · ถอนคำขอ 0$/);
  const sheet = requestSheet(list, "2569-2");
  assert.equal(sheet.rows.length, 5);
  assert.ok(sheet.name.length <= 31 && !/[\\/*?:[\]]/.test(sheet.name)); // ข้อกำหนดชื่อชีตของ Excel
  for (const row of sheet.rows) assert.equal(row.length, sheet.widths.length);
  for (const row of sheet.rows) assert.ok(row.every((x) => x !== undefined && x !== null));
});

const texts = (p) => p.items.filter((i) => i.k === "text");
const joined = (p) => texts(p).map((i) => i.t).join("");
const input = (r, letter = {}) => ({ request: r, letter: { ...DEFAULT_LETTER, signerName: "ผู้ลงนาม ตัวอย่าง", signerPosition: "ผู้อำนวยการโรงเรียนตัวอย่าง", thaiDigits: true, ...letter }, school: { name: "โรงเรียนตัวอย่าง", address: "อำเภอตัวอย่าง" }, date: T("2027-01-13T10:00:00") });

test("บันทึกข้อความ: ข้อมูลครบ เลขไทย มีช่องความเห็นและคำสั่ง อยู่ใน 1 หน้าและในขอบกระดาษ", () => {
  const pages = buildRequestMemo(input(request()), { measure, garuda: { src: "g", w: 330, h: 357 } });
  assert.equal(pages.length, 1);
  const all = joined(pages[0]).replace(/\s/g, "");
  for (const t of ["บันทึกข้อความ", "กลุ่มสาระการเรียนรู้ภาษาไทย", "ขออนุญาตจัดกิจกรรม“ค่ายรักการอ่าน”", "เรียนผู้อำนวยการโรงเรียนตัวอย่าง", "เพื่อส่งเสริมนิสัยรักการอ่าน", "๑๕มกราคมพ.ศ.๒๕๗๐เวลา๐๙.๐๐–๑๒.๓๐น.", "จำนวน๒๔๐คน", "ครูตัวอย่างสอง", "เครื่องเสียง", "วิทยากรว่างวันเดียว", "ความเห็นของงานกิจการนักเรียน", "คำสั่ง", "อนุญาต", "ไม่อนุญาตเพราะ"]) assert.ok(all.includes(t), t);
  assert.ok(!/[0-9]/.test(all));
  for (const i of texts(pages[0])) {
    const w = measure(i.t, i.size, i.bold);
    const x = i.align === "center" ? i.x - w / 2 : i.x;
    assert.ok(x >= 84 && x + w <= 540 && i.y < 842 - 40, `${i.t} ${x} ${i.y}`);
  }
});

test("บันทึกข้อความยาวต่อหน้า 2 โดยช่องลงนามอยู่หน้าเดียวกันครบ", () => {
  const long = request({ objective: `เพื่อ${"พัฒนาทักษะการอ่านและการคิดวิเคราะห์ของนักเรียน ".repeat(24)}`, exceptionReason: "ต้องจัดในวันนี้ ".repeat(30) });
  const pages = buildRequestMemo(input(long, { thaiDigits: false }), { measure, garuda: null });
  assert.equal(pages.length, 2);
  const last = joined(pages[1]);
  for (const t of ["ผู้ขออนุญาต", "ความเห็นของงานกิจการนักเรียน", "คำสั่ง"]) assert.ok(last.includes(t) && !joined(pages[0]).includes(t), t);
  assert.equal(pages[1].items.filter((i) => i.k === "rect" && i.h > 100).length, 2);
});

test("ชื่อกลุ่มสาระในบันทึกข้อความ และสิ่งที่ขอ", () => {
  assert.equal(departmentText("ภาษาไทย"), "กลุ่มสาระการเรียนรู้ภาษาไทย");
  assert.equal(departmentText("กลุ่มสาระฯ ศิลปะ"), "กลุ่มสาระฯ ศิลปะ");
  assert.equal(departmentText("งานแนะแนว"), "งานแนะแนว");
  assert.equal(departmentText(""), "");
  assert.equal(needsText(request()), "จอ QR ให้นักเรียนสแกน · iPad ส่วนกลาง · เครื่องเสียง");
});
