// ทดสอบตัวอ่านวันเกิดของหน้านำเข้านักเรียน: node --test web/scripts/birthdate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { decodeCsv, detectDateOrder, parseBirthDate, thaiDate } from "../src/lib/birthdate.js";

const serial = (y, m, d) => Date.UTC(y, m - 1, d) / 86_400_000 + 25569;

test("วัน/เดือน/ปี แบบไทย ทั้ง พ.ศ. และ ค.ศ. รวมวันที่ไม่เกิน 12", () => {
  for (const v of ["05/03/2556", "5/3/2556", "05-03-2556", "05.03.2556", "05/03/2013", "5/3/13", "05/03/56", "๐๕/๐๓/๒๕๕๖"]) {
    assert.equal(parseBirthDate(v), "2013-03-05", v);
  }
  assert.equal(parseBirthDate("15/03/2556"), "2013-03-15");
  assert.equal(parseBirthDate("15/3/56"), "2013-03-15");
});

test("ปี-เดือน-วัน ชื่อเดือน และวันที่ที่มีเวลาต่อท้าย", () => {
  for (const v of [
    "2013-03-05", "2556-03-05", "2013/3/5",
    "5 มี.ค. 2556", "05 มีนาคม 2556", "5มี.ค.2556", "5-มี.ค.-56", "5-Mar-13", "05 Mar 2013", "March 5, 2013",
    "05/03/2556 0:00", "2013-03-05 00:00:00", "2013-03-05T00:00:00.000Z",
  ]) {
    assert.equal(parseBirthDate(v), "2013-03-05", v);
  }
});

test("เลขวันที่ของ Excel ทั้งปี ค.ศ. และปี พ.ศ.", () => {
  assert.equal(parseBirthDate(serial(2013, 3, 5)), "2013-03-05");
  assert.equal(parseBirthDate(String(serial(2013, 3, 5))), "2013-03-05");
  // Excel ที่ไม่ได้ตั้งปฏิทินไทยเก็บ 05/03/2556 เป็นปี ค.ศ. 2556
  assert.equal(parseBirthDate(serial(2556, 3, 5)), "2013-03-05");
});

test("ค่าที่ผิดไม่ถูกเดา", () => {
  for (const v of ["", "abc", "31/02/2556", "15/13/2556", "01/01/2600", "5 ABC 2556", 12, null, undefined]) {
    assert.equal(parseBirthDate(v), null, String(v));
  }
});

test("เดือน/วัน/ปี ใช้เฉพาะเมื่อทั้งคอลัมน์ยืนยันได้", () => {
  assert.equal(detectDateOrder(["3/15/2013", "4/2/2013"]), "mdy");
  assert.equal(parseBirthDate("3/15/2013", "mdy"), "2013-03-15");
  assert.equal(parseBirthDate("4/2/2013", "mdy"), "2013-04-02");
  assert.equal(detectDateOrder(["15/3/2556", "4/2/2556"]), "dmy");
  assert.equal(detectDateOrder(["4/2/2556", "5/3/2556"]), "dmy");
  assert.equal(detectDateOrder(["15/3/2556", "3/15/2556"]), "dmy");
  assert.equal(detectDateOrder([41338, "", "2013-03-05"]), "dmy");
  assert.equal(thaiDate("2013-03-05"), "05/03/2556");
});

test("CSV จาก Excel: อ่านเป็นข้อความตามไฟล์ (UTF-8 และ Windows-874)", () => {
  const csv = "\uFEFFรหัสนักเรียน,ห้อง,วันเกิด\n00123,1/3,05/03/2556\n10002,3,5/3/13\n";
  const read = (text) => XLSX.utils.sheet_to_json(XLSX.read(text, { type: "string", raw: true }).Sheets.Sheet1, { header: 1, raw: true, defval: "" });
  const aoa = read(decodeCsv(new TextEncoder().encode(csv)));
  assert.deepEqual(aoa[0], ["รหัสนักเรียน", "ห้อง", "วันเกิด"]);
  assert.deepEqual(aoa[1], ["00123", "1/3", "05/03/2556"]);
  assert.equal(parseBirthDate(aoa[1][2]), "2013-03-05");
  assert.equal(parseBirthDate(aoa[2][2]), "2013-03-05");
  // "รหัส" ใน Windows-874 (CSV ภาษาไทยที่ Excel บันทึกแบบเดิม)
  assert.equal(decodeCsv(Uint8Array.from([0xc3, 0xcb, 0xd1, 0xca])), "รหัส");
});
