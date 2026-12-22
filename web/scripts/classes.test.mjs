// ทดสอบการอ่านชั้น/ห้องจากไฟล์นำเข้านักเรียน (รันด้วย node --test)
import { test } from "node:test";
import assert from "node:assert/strict";
import { arabicDigits, parseClassCells, parseClassId } from "../src/lib/classes.js";

const ok = (cells, classId) => assert.equal(parseClassCells(cells).classId, classId, JSON.stringify(cells));
const bad = (cells, re) => assert.match(parseClassCells(cells).error ?? "", re, JSON.stringify(cells));

test("ห้อง 1/3 ต้องเป็น ม.1/3 ไม่ใช่ ม.1/13", () => {
  ok({ grade: "ม.1", room: "1/3" }, "m1-3");
  ok({ grade: "ม.1", room: "ม. 1 / 3" }, "m1-3");
  ok({ grade: 1, room: 13 }, "m1-13");
});

test("รูปแบบชั้น/ห้องที่พบบ่อย", () => {
  ok({ grade: 1, room: 3 }, "m1-3");
  ok({ grade: "มัธยมศึกษาปีที่ 1", room: "ห้อง 3" }, "m1-3");
  ok({ grade: "ม.1/3", room: "" }, "m1-3");
  ok({ grade: "ม.1/3", room: 3 }, "m1-3");
  ok({ combined: "ม.1/3" }, "m1-3");
  ok({ grade: "ม.๑", room: "๓" }, "m1-3");
});

test("ข้อมูลขัดกันหรือไม่ครบแจ้งข้อผิดพลาด ไม่เดา", () => {
  bad({ grade: "ม.1/3", room: 4 }, /ไม่ตรงกับ/);
  bad({ grade: "ม.2", room: "1/3" }, /ไม่ตรงกับ/);
  bad({ grade: "13", room: 3 }, /ระดับชั้น/);
  bad({ grade: "ม.1", room: "" }, /ไม่ได้ระบุห้อง/);
  bad({ grade: 1, room: 46082 }, /Excel อาจแปลงเป็นวันที่/);
  bad({ grade: 1, room: 21 }, /ห้อง/);
});

test("ห้องที่พิมพ์เพิ่มเองและเลขไทย", () => {
  assert.equal(parseClassId("ม.1/3"), "m1-3");
  assert.equal(parseClassId("ม. ๑ / ๓"), "m1-3");
  assert.equal(parseClassId("มัธยมศึกษาปีที่ 1/3"), "m1-3");
  assert.equal(parseClassId("ม.7/1"), null);
  assert.equal(parseClassId("3"), null);
  assert.equal(arabicDigits("๑๐๐๐๑"), "10001");
});
