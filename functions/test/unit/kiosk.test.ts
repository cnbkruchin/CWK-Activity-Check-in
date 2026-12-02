import { describe, expect, it } from "vitest";
import {
  computeKioskCount,
  effectiveRate,
  effectiveSharePercent,
  kiosksForWindow,
  planKiosks,
  requiredMinutes,
} from "../../src/lib/kiosk";

describe("สูตรจำนวน iPad: N = ceil(U / (R × T × 0.8)) + spare", () => {
  it("เกณฑ์ยอมรับงาน: 1,200 คน, 100%, 30 นาที, ใบหน้า → 7 + 1", () => {
    const r = computeKioskCount({
      targetCount: 1200,
      sharePercent: 100,
      ratePerMin: 8,
      checkInMinutes: 30,
      checkOutMinutes: 30,
      spare: 1,
    });
    expect(r.users).toBe(1200);
    expect(r.base).toBe(7);
    expect(r.spare).toBe(1);
    expect(r.total).toBe(8);
  });

  it("ใช้ช่วงที่ต้องการเครื่องมากกว่าระหว่างเช็กอินกับเช็กเอาต์", () => {
    // เช็กอิน 60 นาที, เช็กเอาต์ 45 นาที (ค่าเริ่มต้น) → ช่วงเช็กเอาต์ต้องใช้เครื่องมากกว่า
    const r = computeKioskCount({ targetCount: 1200, sharePercent: 100, ratePerMin: 8, checkInMinutes: 60, checkOutMinutes: 45, spare: 1 });
    expect(r.nCheckIn).toBe(Math.ceil(1200 / (8 * 60 * 0.8))); // 4
    expect(r.nCheckOut).toBe(Math.ceil(1200 / (8 * 45 * 0.8))); // 5
    expect(r.base).toBe(5);
    expect(r.governing).toBe("checkOut");
    expect(r.total).toBe(6);
  });

  it("kioskShare ค่าเริ่มต้น 10% และ QR 12 คน/นาที", () => {
    const r = computeKioskCount({ targetCount: 1200, sharePercent: 10, ratePerMin: 12, checkInMinutes: 60, checkOutMinutes: 45, spare: 1 });
    expect(r.users).toBe(120);
    expect(r.nCheckIn).toBe(1); // 120 / 576
    expect(r.nCheckOut).toBe(1); // 120 / 432
    expect(r.total).toBe(2);
  });

  it("ปิดเครื่องสำรองได้ (spare = 0) และไม่มีผู้ใช้ = 0 เครื่อง", () => {
    expect(computeKioskCount({ targetCount: 1200, sharePercent: 100, ratePerMin: 8, checkInMinutes: 30, checkOutMinutes: 30, spare: 0 }).total).toBe(7);
    expect(computeKioskCount({ targetCount: 0, sharePercent: 100, ratePerMin: 8, checkInMinutes: 30, checkOutMinutes: 30, spare: 1 }).total).toBe(0);
  });

  it("ไม่ปัดขึ้นผิดเพราะทศนิยมลอยตัว เมื่อหารลงตัวพอดี", () => {
    expect(kiosksForWindow(192, 8, 30, 0.8)).toBe(1);
    expect(kiosksForWindow(1152, 8, 30, 0.8)).toBe(6);
  });

  it("เวลาที่ต้องใช้เมื่อเครื่องไม่พอ: T = U / (R × P × 0.8)", () => {
    expect(requiredMinutes(1200, 8, 5, 0.8)).toBe(38); // 37.5 → 38
    expect(requiredMinutes(0, 8, 5)).toBe(0);
    expect(requiredMinutes(100, 8, 0)).toBe(Infinity);
  });

  it("แจ้งเตือนเมื่อเครื่องไม่พอ พร้อมแนะนำแยกรอบหรือเปิด QR", () => {
    const count = computeKioskCount({ targetCount: 1200, sharePercent: 100, ratePerMin: 8, checkInMinutes: 30, checkOutMinutes: 30, spare: 1 });
    const plan = planKiosks({ count, sharePercent: 100, shareSource: "no_phones", method: "face", available: 5 });
    expect(plan.shortage).toBe(true);
    expect(plan.assignedCount).toBe(5);
    expect(plan.requiredMinutesWithAvailable).toBe(38);
    expect(plan.message).toContain("iPad ไม่พอ");
    expect(plan.message).toContain("38 นาที");
    expect(plan.message).toContain("แยกรอบ");
    expect(plan.message).toContain("QR");
  });

  it("ครูปรับจำนวนเองได้ (override)", () => {
    const count = computeKioskCount({ targetCount: 300, sharePercent: 10, ratePerMin: 8, checkInMinutes: 60, checkOutMinutes: 45, spare: 1 });
    const plan = planKiosks({ count, sharePercent: 10, shareSource: "default", method: "face", override: 3, available: 10 });
    expect(plan.desired).toBe(3);
    expect(plan.assignedCount).toBe(3);
    expect(plan.shortage).toBe(false);
  });
});

describe("kioskShare และความเร็วต่อเครื่อง", () => {
  it("กิจกรรมที่ห้ามนำมือถือ = 100%", () => {
    expect(effectiveSharePercent({ noPhones: true, history: [], defaultPercent: 10, historyMin: 5 }).percent).toBe(100);
  });
  it("ประวัติยังไม่ครบ 5 กิจกรรม ใช้ค่าเริ่มต้น 10%", () => {
    const r = effectiveSharePercent({ noPhones: false, history: [20, 30, 40, 50], defaultPercent: 10, historyMin: 5 });
    expect(r).toEqual({ percent: 10, source: "default" });
  });
  it("ประวัติครบ 5 กิจกรรม ใช้ค่าเฉลี่ยจริง", () => {
    const r = effectiveSharePercent({ noPhones: false, history: [20, 30, 40, 50, 10], defaultPercent: 10, historyMin: 5 });
    expect(r).toEqual({ percent: 30, source: "history" });
  });
  it("ความเร็ววัดได้จริงแทนค่าเริ่มต้น", () => {
    expect(effectiveRate([], 8)).toBe(8);
    expect(effectiveRate([6, 7], 8)).toBe(6.5);
  });
});
