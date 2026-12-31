import { describe, expect, it } from "vitest";
import { ahead, chunks, pool } from "../../src/lib/pool";
import { sameContent } from "../../src/lib/same";
import { isWarmUp } from "../../src/lib/warm";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("ทำงานพร้อมกันหลายรายการ", () => {
  it("ไม่เกินจำนวนที่กำหนด และคืนผลตามลำดับเดิม", async () => {
    let running = 0;
    let most = 0;
    const out = await pool([30, 5, 20, 1, 10], 2, async (ms, i) => {
      most = Math.max(most, ++running);
      await wait(ms);
      running--;
      return `${i}:${ms}`;
    });
    expect(out).toEqual(["0:30", "1:5", "2:20", "3:1", "4:10"]);
    expect(most).toBe(2);
    expect(await pool([], 5, async () => 1)).toEqual([]);
  });

  it("แบ่งชุดครบทุกรายการ", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 30)).toEqual([]);
  });

  it("อ่านล่วงหน้าแล้วไม่ได้ใช้ ข้อผิดพลาดไม่ทำให้เซิร์ฟเวอร์หยุด แต่ถ้ารอผลต้องได้ข้อผิดพลาด", async () => {
    ahead(Promise.reject(new Error("ไม่ได้ใช้")));
    const used = ahead(Promise.reject(new Error("ใช้จริง")));
    await wait(5);
    await expect(used).rejects.toThrow("ใช้จริง");
  });
});

describe("เทียบเนื้อหาก่อนเขียนซ้ำ", () => {
  it("ไม่ขึ้นกับลำดับช่องและช่องที่ไม่มีค่า แต่ต่างกันจริงต้องรู้", () => {
    expect(sameContent({ a: 1, b: { c: [1, 2], d: null } }, { b: { d: null, c: [1, 2], e: undefined }, a: 1 })).toBe(true);
    expect(sameContent({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameContent({ a: 0 }, { a: null })).toBe(false);
    expect(sameContent({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameContent({ a: "1" }, { a: 1 })).toBe(false);
  });
});

it("เตรียมเซิร์ฟเวอร์เฉพาะเมื่อส่ง warm: true เท่านั้น", () => {
  const is = (data: unknown) => isWarmUp({ data } as Parameters<typeof isWarmUp>[0]);
  expect([is({ warm: true }), is({ warm: "true" }), is({}), is(null), is(undefined)]).toEqual([true, false, false, false, false]);
});
