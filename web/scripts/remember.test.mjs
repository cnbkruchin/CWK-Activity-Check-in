// การใช้ผลการอ่านซ้ำระหว่างหน้า (web/src/lib/remember.js)
import test from "node:test";
import assert from "node:assert/strict";
import { forgetAll, remember } from "../src/lib/remember.js";

test("เรียกพร้อมกันหรือภายในเวลาที่กำหนด อ่านครั้งเดียว · เกินเวลาแล้วอ่านใหม่", async () => {
  let reads = 0;
  let at = 0;
  const get = remember(async () => [{ id: ++reads }], 60_000, () => at);
  assert.deepEqual(await Promise.all([get(), get()]), [[{ id: 1 }], [{ id: 1 }]]);
  at = 59_999;
  assert.deepEqual(await get(), [{ id: 1 }]);
  at = 60_000;
  assert.deepEqual(await get(), [{ id: 2 }]);
});

test("บันทึกข้อมูลแล้วอ่านใหม่ทันที แม้ยังไม่หมดเวลา", async () => {
  let reads = 0;
  const get = remember(async () => [{ id: ++reads }]);
  await get();
  forgetAll();
  assert.deepEqual(await get(), [{ id: 2 }]);
  get.clear();
  assert.deepEqual(await get(), [{ id: 3 }]);
});

test("หน้าหนึ่งแก้หรือเรียงรายการ ไม่กระทบหน้าอื่น", async () => {
  const get = remember(async () => [{ id: "a", n: 1 }, { id: "b", n: 2 }]);
  const mine = await get();
  mine.reverse();
  mine[0].n = 99;
  assert.deepEqual(await get(), [{ id: "a", n: 1 }, { id: "b", n: 2 }]);
});

test("อ่านไม่สำเร็จไม่จำไว้ ครั้งถัดไปลองใหม่", async () => {
  let fail = true;
  const get = remember(async () => {
    if (fail) throw new Error("เน็ตหลุด");
    return [{ id: 1 }];
  });
  await assert.rejects(get(), /เน็ตหลุด/);
  fail = false;
  assert.deepEqual(await get(), [{ id: 1 }]);
});
