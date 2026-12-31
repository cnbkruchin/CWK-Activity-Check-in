// หน้าขึ้นปีการศึกษาใหม่: สรุปรายห้อง ตัวเลือกห้อง ไฟล์รายชื่อ และการอ่านไฟล์กลับ
import test from "node:test";
import assert from "node:assert/strict";
import { applyMove, countKinds, handOver, moveOf, nextRooms, resultText, roomChoices, ROSTER_HEAD, rosterRows, roomSummary } from "../src/lib/schoolYear.js";
import { FILE_HEAD, parseStudentTable, uploadRow } from "../src/lib/studentFile.js";
import { studentClassText } from "../src/lib/labels.js";

const stu = (id, c, n, a, c2 = null, n2 = null) => ({ id, p: "ด.ช.", f: `ชื่อ${id}`, l: "สกุล", name: `ด.ช.ชื่อ${id} สกุล`, c, n, a, c2, n2 });
const plan = () => ({
  students: [stu("101", "m1-1", 1, "go", "m2-1", 1), stu("102", "m1-1", 2, "go", "m1-1", 5), stu("301", "m3-2", 1, "wait"), stu("302", "m3-2", 2, "go", "m4-1", 3), stu("601", "m6-1", 1, "grad"), stu("602", "m6-1", 2, "out")],
  entrants: [{ id: "900", p: "ด.ญ.", f: "ใหม่", l: "มาก", c2: "m1-1", n2: 1 }],
  advisors: { "m2-1": ["t1"], "m1-1": [], "m4-1": [] },
  advisorsNow: { "m1-1": ["t1"], "m3-1": ["t3"], "m6-1": ["t6"] },
});

test("สรุปผลของแต่ละคนและแต่ละห้อง", () => {
  const p = plan();
  assert.deepEqual(countKinds(p.students), { up: 2, repeat: 1, wait: 1, grad: 1, out: 1 });
  assert.deepEqual(p.students.map(resultText), ["ม.2/1 เลขที่ 1", "ซ้ำชั้น ม.1/1 เลขที่ 5", "รอยืนยัน", "ม.4/1 เลขที่ 3", "จบ ม.6", "ย้ายออก"]);
  assert.deepEqual(roomSummary(p.students, 1), [{ c: "m1-1", n: 2, to: [{ key: "m2-1", n: 1, label: "ม.2/1", kind: "up" }, { key: "m1-1", n: 1, label: "ม.1/1", kind: "repeat" }] }]);
  assert.deepEqual(nextRooms(p), [{ c: "m1-1", n: 2 }, { c: "m2-1", n: 1 }, { c: "m4-1", n: 1 }]);
});

test("แก้บนหน้าจอทันที และคืนค่าเริ่มต้นตามชั้นเดิม", () => {
  const [a, , c, , g] = plan().students;
  assert.equal(resultText(applyMove(a, "m1-3")), "ซ้ำชั้น ม.1/3");
  assert.equal(applyMove({ ...a, a: "out" }, "reset").c2, "m2-1");
  assert.equal(applyMove(c, "reset").a, "wait");
  assert.equal(applyMove(g, "reset").a, "grad");
  assert.deepEqual([moveOf("1", "m2-1"), moveOf("1", "out"), moveOf("1", "reset")], [{ id: "1", a: "go", c: "m2-1" }, { id: "1", a: "out" }, { id: "1", reset: true }]);
});

test("ห้องที่เลือกได้มีห้องถัดไปให้เพิ่ม 1 ห้อง และไม่เกิน 20", () => {
  const p = plan();
  assert.deepEqual(roomChoices(p, 2), ["m2-1", "m2-2"]);
  assert.deepEqual(roomChoices(p, 7), []);
  assert.equal(roomChoices({ ...p, students: [stu("1", "m5-20", 1, "go", "m6-20")] }, 6).length, 20);
});

test("ครู ม.3 และ ม.6 เดิมรับห้องใหม่เฉพาะห้องที่ยังไม่มีครู", () => {
  assert.deepEqual(handOver(plan(), 3, 1), { "m1-1": ["t3"] });
  assert.deepEqual(handOver(plan(), 6, 4), { "m4-1": ["t6"] });
  assert.deepEqual(handOver({ ...plan(), advisors: { "m4-1": ["x"] } }, 6, 4), {});
});

test("ไฟล์ที่ดาวน์โหลดนำเข้ากลับได้: ม.3 ที่ยังไม่กรอกห้องถูกข้าม คนเดิมไม่ต้องมีวันเกิด", () => {
  const all = rosterRows(plan());
  assert.equal(all.length, 5); // ไม่รวมคนที่จบและย้ายออก
  assert.deepEqual(all.map((r) => r[0]), ["900", "102", "101", "302", "301"]);
  const file = parseStudentTable([ROSTER_HEAD, ...all], { roster: true });
  assert.equal(file.skipped, 1);
  assert.deepEqual(file.rows.map((r) => [r.studentId, r.classId, r.number, r.classError, r.birthError]), [["900", "m1-1", 1, "", ""], ["102", "m1-1", 5, "", ""], ["101", "m2-1", 1, "", ""], ["302", "m4-1", 3, "", ""]]);
  assert.deepEqual(rosterRows(plan(), 4).map((r) => r[0]), ["302", "301"]);
  // กรอกห้องให้ ม.3 และเพิ่มคนใหม่ที่ท้ายไฟล์ ไม่ใส่เลขที่
  const rows = [ROSTER_HEAD, ["301", "", "", "", "ม.4/2", "", "", "", "", "", ""], ["901", "นาย", "ใหม่", "จริง", 4, 2, "", "15/03/2554", "", "", ""], ["902", "นาย", "ใหม่", "ผิด", 4, 2, "", "เมื่อวาน", "", "", ""]];
  const next = parseStudentTable(rows, { roster: true }).rows;
  assert.deepEqual(next.map((r) => [r.studentId, r.classId, r.birthDate, !!r.birthError]), [["301", "m4-2", "", false], ["901", "m4-2", "2011-03-15", false], ["902", "m4-2", "", true]]);
});

test("ไฟล์นำเข้านักเรียนปกติยังต้องมีวันเกิดและคอลัมน์ครบ และส่งเฉพาะค่าที่เซิร์ฟเวอร์ใช้", () => {
  const { rows } = parseStudentTable([["ปีการศึกษา 2569"], FILE_HEAD, ["๑๒๓๔๕", "", "ด.ช.", "ก", "ข", 1, 3, 7, "", ""]]);
  assert.equal(rows[0].studentId, "12345");
  assert.equal(rows[0].row, 3);
  assert.equal(rows[0].birthError, "ไม่มีวันเกิด");
  assert.deepEqual(Object.keys(uploadRow(rows[0])).sort(), ["birthDate", "firstName", "gradeLevel", "lastName", "nationalId", "number", "prefix", "room", "row", "schoolEmail", "studentId"]);
  assert.throws(() => parseStudentTable([["รหัสนักเรียน", "ชั้น"], ["1", 1]]), /ไม่พบคอลัมน์: ชื่อ, นามสกุล, เลขที่, วันเกิด/);
  assert.throws(() => parseStudentTable([["ก"]]), /ไม่พบหัวตาราง/);
});

test("ห้องของผู้ที่จบแล้วใช้ห้องของปีสุดท้าย", () => {
  assert.equal(studentClassText({ status: "active", classId: "m2-1", number: 4 }), "ม.2/1 เลขที่ 4");
  assert.equal(studentClassText({ status: "graduated", classId: "", leftYear: 2569, classHistory: { y2569: { classId: "m6-2" } } }), "จบ ม.6/2 ปีการศึกษา 2569");
  assert.equal(studentClassText({ status: "transferred", classId: "m1-1" }), "ย้ายออก ม.1/1");
});
