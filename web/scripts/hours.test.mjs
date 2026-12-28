// ตัวเลขและข้อความชั่วโมงสาธารณประโยชน์ที่ทุกหน้าใช้ร่วมกัน (web/src/lib/hours.js)
import test from "node:test";
import assert from "node:assert/strict";
import { activityResult, awardedHours, hoursText, needHours, needsRepair, stateOfAttendance, statusLabelsOf, statusText, studentsToRepair, trainingText } from "../src/lib/hours.js";

const row = (state, more = {}) => ({ id: "a", name: "อบรม", hours: 3, earned: state === "attended" ? 3 : 0, state, remedial: false, counts: true, ...more });
const say = (x, o) => Object.values(activityResult(x, o));

test("ผลแบบสัดส่วน: 9/10 ชม.อบรม ของชั้นที่กำหนด 3 ชม. แสดง 2.7/3", () => {
  const r = { rule: "share", status: "pass", statusLabel: "ผ่าน ถึงตอนนี้", requiredHours: 3, awardedHours: 2.7, earnedHours: 9, baseHours: 10, shortHours: 0 };
  assert.deepEqual([hoursText(r), trainingText(r), awardedHours(r), statusText(r), needHours(r)], ["2.7/3", "9/10", 2.7, "ผ่าน ถึงตอนนี้", 0]);
  assert.equal(needHours({ ...r, status: "at_risk", shortHours: 1.5 }), 1.5);
});

test("ผลของภาคเรียนเก่าที่ไม่มีช่องใหม่ ยังแสดงได้ตามเดิม", () => {
  const old = { status: "pass", requiredHours: 3, baseHours: 2, earnedHours: 2 };
  assert.deepEqual([hoursText(old), awardedHours(old), statusText(old), needHours(old)], ["2/2", 2, "ผ่าน", 0]);
  assert.deepEqual([hoursText(null), trainingText(undefined), statusText(null)], ["-", "-", ""]);
});

test("ปิดภาคเรียนแล้วยังไม่มีผล = รอพิจารณา", () => {
  assert.equal(statusLabelsOf({ status: "closed" }).in_progress, "รอพิจารณา");
  assert.equal(statusLabelsOf({ status: "active" }).in_progress, "ยังไม่มีผล");
});

test("ผลรายกิจกรรม: ผ่านหรือไม่ ครบหรือไม่ ต้องซ่อมหรือไม่", () => {
  assert.deepEqual(say(row("attended", { presence: 100, full: true })), ["ผ่าน ครบ", "ok", ""]);
  assert.deepEqual(say(row("attended", { presence: 83, full: false })), ["ผ่าน ไม่ครบ", "ok", "อยู่ร่วม 83%"]);
  assert.deepEqual(say(row("attended", { presence: 95, full: true })), ["ผ่าน ครบ", "ok", ""]);
  assert.deepEqual(say(row("partial", { presence: 50, full: false })), ["ไม่ผ่าน", "bad", "อยู่ร่วม 50% · ต้องซ่อม"]);
  assert.deepEqual(say(row("no_checkout")), ["ไม่ผ่าน", "bad", "ไม่ได้เช็กเอาต์ · ต้องซ่อม"]);
  assert.deepEqual(say(row("absent")), ["ไม่ผ่าน", "bad", "ขาด · ต้องซ่อม"]);
  assert.deepEqual(say(row("absent", { counts: false })), ["ไม่ผ่าน", "bad", "ขาด · ไม่ใช้คิดชั่วโมง"]);
  assert.deepEqual(say(row("remedied")), ["ผ่าน (ซ่อม)", "ok", ""]);
  assert.deepEqual(say(row("leave")), ["ลา", "info", "ไม่ต้องซ่อม"]);
  assert.deepEqual(say(row("absent", { remedial: true })), ["ไม่ได้ซ่อม", "", ""]);
  assert.deepEqual(say(row("upcoming")), ["รอสรุปผล", "", ""]);
  // กิจกรรมของภาคเรียนก่อน ไม่บอกให้ซ่อม
  assert.deepEqual(say({ state: stateOfAttendance(null) }, { old: true }), ["ไม่ผ่าน", "bad", "ขาด"]);
  assert.deepEqual([{ checkInAt: 1 }, { checkInAt: 1, checkOutAt: 2, hoursEarned: 0 }, { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 }].map(stateOfAttendance), ["no_checkout", "partial", "attended"]);
});

test("เลือกคนเข้ากิจกรรมซ่อม: เฉพาะคนที่ยังไม่ผ่านกิจกรรมนั้น ไม่รวมคนลา ทุจริต และคนที่ซ่อมผ่านแล้ว", () => {
  const of = (studentId, ...states) => ({ studentId, activities: states.map((s, i) => row(s, { id: i ? "b" : "a" })) });
  const results = [of("1", "attended", "absent"), of("2", "absent"), of("3", "partial"), of("4", "no_checkout"), of("5", "leave"), of("6", "remedied"), of("7", "fraud"), { studentId: "8" }];
  assert.deepEqual(studentsToRepair(results, "a"), ["2", "3", "4"]);
  assert.deepEqual(studentsToRepair(results, "b"), ["1"]);
  assert.equal(needsRepair(row("absent", { counts: false })), false);
});
