// ข้อความและช่องยืนยันก่อนลบกิจกรรม/ล้างผลการเช็กอิน (web/src/lib/activityPurge.js)
import test from "node:test";
import assert from "node:assert/strict";
import { duplicateIds, hasRecords, purgeFields, purgeMessage, purgeReason, typedCount } from "../src/lib/activityPurge.js";

const at = (t) => Date.parse(`2026-12-28T${t}:00+07:00`);
const act = { id: "x", name: "อบรม", start: at("08:30"), end: at("10:30"), status: "published" };
const none = { checkedIn: 0, scored: 0, exported: 0, leaves: 0, appeals: 0, photos: 0, twins: [] };
const full = { checkedIn: 35, scored: 30, exported: 12, leaves: 2, appeals: 1, photos: 4, twins: [{ start: at("08:30"), status: "closed", checkedIn: 120 }] };

test("ลบกิจกรรม: บอกครบว่าอะไรหาย อะไรยังอยู่ และรายการที่ลงซ้ำ", () => {
  const m = purgeMessage("activity", act, full);
  for (const x of ["08:30–10:30 น. · เผยแพร่", "เช็กอิน 35 คน", "ใบลา 2 ใบ", "คำร้อง 1 เรื่อง", "รูปกิจกรรม 4 รูป", "12 คนส่งออก", "08:30 น. · ปิดแล้ว · เช็กอิน 120 คน", "ยกเลิกกิจกรรม", "Excel"]) assert.ok(m.includes(x), x);
  const empty = purgeMessage("activity", { ...act, status: "draft" }, none);
  assert.ok(empty.includes("ยังไม่มีใครเช็กอิน"));
  for (const x of ["ใบลา", "รูป", "ส่งออก", "ชื่อเดียวกัน", "Excel", "ไม่แจ้งนักเรียน"]) assert.ok(!empty.includes(x), x);
});

test("ล้างผลการเช็กอิน: กิจกรรม ใบลา และรูปไม่ถูกนับว่าหาย", () => {
  const m = purgeMessage("attendance", { ...act, status: "closed" }, full);
  assert.ok(m.includes("เช็กอิน 35 คน") && m.includes("ยังอยู่") && m.includes("เปิดอีกครั้ง"));
  assert.ok(!m.includes("• ใบลา") && !m.includes("• รูป") && !m.includes("ชื่อเดียวกัน"));
  assert.deepEqual([hasRecords(none), hasRecords(full), hasRecords({ ...none, scored: 1 })], [false, true, true]);
});

test("ช่องยืนยัน: ต้องพิมพ์จำนวนคนให้ตรงเมื่อมีคนเช็กอินแล้ว รับเลขไทยได้", () => {
  assert.deepEqual(purgeFields(none).map((f) => f.key), ["why", "note"]);
  const count = purgeFields(full).find((f) => f.key === "count");
  assert.deepEqual([count.validate("35"), count.validate("๓๕")], ["", ""]);
  for (const x of ["", "3", "35 คน", "-35", "35.0"]) assert.ok(count.validate(x), x);
  assert.equal(typedCount(" ๑๒๐ "), 120);
  assert.equal(purgeReason({ why: "ทดสอบระบบ", note: "" }), "ทดสอบระบบ");
  assert.equal(purgeReason({ why: "อื่น ๆ", note: "ย".repeat(400) }).length, 300);
});

test("อาจลงซ้ำ: ชื่อเดียวกันในวันเดียวกันเท่านั้น", () => {
  const a = (id, name, start) => ({ id, name, start });
  const list = [a("1", "อบรม", at("08:30")), a("2", " อบรม ", at("13:00")), a("3", "อบรม", at("08:30") + 86_400_000), a("4", "กีฬา", at("08:30"))];
  assert.deepEqual([...duplicateIds(list)].sort(), ["1", "2"]);
  assert.equal(duplicateIds([]).size, 0);
});
