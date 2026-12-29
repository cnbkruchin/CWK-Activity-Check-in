// การติดตามการลงทะเบียนใบหน้า (web/src/lib/registration.js)
import test from "node:test";
import assert from "node:assert/strict";
import { declinedOf, needsFollow, REG_LABEL, REG_STATES, regByClass, regNote, regSheets, regState, regTally } from "../src/lib/registration.js";

const s = (studentId, classId, more = {}) => ({ studentId, classId, number: 1, fullName: `นักเรียน ${studentId}`, faceStatus: "none", consent: null, boundDeviceId: null, ...more });
const agreed = { version: "1.0", declined: false, withdrawnAt: null };
const LIST = [
  s("1", "m1-1", { faceStatus: "approved", consent: agreed }),
  s("2", "m1-1", { faceStatus: "pending", consent: agreed }),
  s("3", "m1-1", { faceStatus: "rejected", consent: agreed, faceNote: "ภาพมืด" }),
  s("4", "m1-1"),
  s("5", "m1-2", { consent: agreed, boundDeviceId: "d" }),
  s("6", "m1-2", { boundDeviceId: "d" }),
  s("7", "m1-2", { consent: { ...agreed, declined: true } }),
  s("8", "m1-10", { consent: { ...agreed, withdrawnAt: 1 } }),
];

test("นักเรียน 1 คนอยู่สถานะเดียว และทุกยอดรวมกันเท่ากับจำนวนนักเรียน", () => {
  assert.deepEqual(LIST.map(regState), ["approved", "pending", "rejected", "none", "none", "none", "declined", "declined"]);
  const t = regTally(LIST);
  assert.equal(t.total, LIST.length);
  assert.equal(REG_STATES.reduce((n, k) => n + t[k], 0), t.total);
  assert.equal(t.registered, 3); // ส่งใบหน้าแล้ว ไม่ว่าครูจะอนุมัติหรือไม่
  assert.equal(t.registered + t.none + t.declined, t.total);
  assert.equal(t.follow, 4);
  assert.equal(LIST.filter(needsFollow).length, t.follow);
  for (const k of REG_STATES) assert.ok(REG_LABEL[k]);
});

test("ร้อยละไม่นับผู้ที่ไม่ยินยอม และไม่ปัดขึ้นเป็น 100 ทั้งที่ยังไม่ครบ", () => {
  assert.equal(regTally(LIST).registeredPercent, 50); // 3 จาก 6
  assert.equal(regTally([...Array(299).fill(LIST[0]), LIST[3]]).registeredPercent, 99);
  assert.equal(regTally([LIST[6]]).registeredPercent, null);
  assert.equal(regTally([]).total, 0);
});

test("บอกได้ว่าค้างที่ขั้นตอนใด", () => {
  assert.match(regNote(LIST[2]), /ลงทะเบียนใหม่ · เหตุผล: ภาพมืด/);
  assert.equal(regNote(LIST[3]), "ยังไม่ได้เข้าสู่ระบบ");
  assert.equal(regNote(LIST[4]), "ยินยอมแล้ว ยังไม่ได้ถ่ายใบหน้า");
  assert.equal(regNote(LIST[5]), "เข้าสู่ระบบแล้ว ยังไม่ได้ให้ความยินยอม");
  assert.equal(regNote(LIST[7]), "ถอนความยินยอมแล้ว");
});

test("นักเรียนที่ย้ายกลับมาโดยไม่เคยให้ความยินยอม ยังต้องติดตาม · การนับที่เซิร์ฟเวอร์ให้ผลเท่ากับการนับรายคน", () => {
  const back = s("9", "m1-1", { consent: { withdrawnAt: 1 } }); // ระบบบันทึกไว้ตอนย้ายออก นักเรียนไม่ได้ถอนเอง
  assert.equal(regState(back), "none");
  assert.equal(regNote(back), "ยังไม่ได้เข้าสู่ระบบ");
  const none = [...LIST, back].filter((x) => x.faceStatus === "none");
  const agree = none.filter((x) => x.consent?.declined === false);
  assert.equal(declinedOf({ refused: none.filter((x) => x.consent?.declined === true).length, agreed: agree.length, waiting: agree.filter((x) => x.consent.withdrawnAt === null).length }), regTally([...LIST, back]).declined);
  assert.equal(declinedOf({ refused: 2, agreed: 3, waiting: null }), 2); // นับไม่สำเร็จ: ไม่เดาว่าถอน
});

test("แยกตามห้องเรียงตามเลขห้อง และไฟล์ Excel มีแถวรวมตรงกับยอดทั้งโรงเรียน", () => {
  assert.deepEqual(regByClass(LIST, ["m2-1"]).map((c) => [c.id, c.total]), [["m1-1", 4], ["m1-2", 3], ["m1-10", 1], ["m2-1", 0]]);
  const [sum, follow, all] = regSheets(LIST, { "m1-1": "ครู ก" });
  assert.deepEqual(sum.rows.at(-1), ["รวม", "", 8, 3, 50, 3, 1, 1, 1, 2]);
  assert.equal(sum.rows[1][1], "ครู ก");
  assert.equal(follow.rows.length, 1 + 4);
  assert.equal(all.rows.length, 1 + 8);
  for (const sheet of [sum, follow, all]) for (const r of sheet.rows) assert.equal(r.length, sheet.widths.length);
});
