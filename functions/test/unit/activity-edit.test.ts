import { describe, expect, it } from "vitest";
import { canAutoClose, hoursAfterEdit, planReopen, pointsAfterEdit } from "../../src/lib/activityEdit";

const T = (s: string) => Date.parse(`2026-12-${s}+07:00`);

describe("เปิดกิจกรรมที่ปิดแล้วอีกครั้ง", () => {
  const now = T("28T14:00:00");

  it("ยังไม่เลยเวลา: เปิดต่อตามเวลาเดิม ไม่ต้องกำหนดวันปิด", () => {
    expect(planReopen(T("28T15:00:00"), now, null)).toEqual({ live: true, until: null });
    expect(planReopen(T("28T15:00:00"), now, 3)).toEqual({ live: true, until: null });
  });

  it("เลยเวลาแล้ว: ต้องบอกว่าจะเปิดไว้กี่วัน นับถึงสิ้นวันตามเวลาไทย", () => {
    expect(planReopen(T("27T12:00:00"), now, null)).toBeNull();
    expect(planReopen(T("27T12:00:00"), now, 0)).toEqual({ live: false, until: T("28T23:59:59.999") });
    expect(planReopen(T("27T12:00:00"), now, 3)).toEqual({ live: false, until: T("31T23:59:59.999") });
    // 01:00 น. ของไทยยังเป็นเมื่อวานตามเวลา UTC
    expect(planReopen(T("27T12:00:00"), T("28T01:00:00"), 0)?.until).toBe(T("28T23:59:59.999"));
  });

  it("ระบบไม่ปิดซ้ำก่อนเวลาที่เปิดไว้", () => {
    const end = T("27T12:00:00");
    expect(canAutoClose(end, null, now)).toBe(true);
    expect(canAutoClose(end, T("28T23:59:59"), now)).toBe(false);
    expect(canAutoClose(end, T("28T23:59:59"), T("29T00:10:00"))).toBe(true);
    expect(canAutoClose(T("28T13:45:00"), null, now)).toBe(false); // ยังไม่ครบ 30 นาที
  });
});

describe("แก้ชั่วโมง/คะแนนของกิจกรรมที่มีคนเข้าร่วมแล้ว", () => {
  const rec = (hoursEarned: number, flags: string[] = [], checkedOut = true) => ({ hoursEarned, flags, checkedOut });

  it("คนที่ได้ครบได้ตามชั่วโมงใหม่ คนอื่นคงเดิม", () => {
    expect(hoursAfterEdit(rec(2), 2, 3)).toBe(3);
    expect(hoursAfterEdit(rec(2), 2, 2)).toBeNull();
    expect(hoursAfterEdit(rec(0), 2, 3)).toBeNull(); // อยู่ไม่ครบเกณฑ์
    expect(hoursAfterEdit(rec(1), 2, 3)).toBeNull(); // อนุมัติคำร้องให้บางส่วน
    expect(hoursAfterEdit(rec(2, ["hours_adjusted"]), 2, 3)).toBeNull();
    expect(hoursAfterEdit(rec(0, ["no_checkout"], false), 2, 3)).toBeNull();
    expect(hoursAfterEdit(rec(2, ["fraud_confirmed"]), 2, 3)).toBeNull();
  });

  it("บันทึกซ้ำไม่ปรับซ้ำ", () => {
    expect(hoursAfterEdit(rec(3), 2, 3)).toBeNull();
    expect(pointsAfterEdit(rec(3), 8, 5, 8)).toBe(0);
  });

  it("คะแนนเปลี่ยนเฉพาะคนที่ได้ตามค่าเดิม", () => {
    expect(pointsAfterEdit(rec(2), 5, 5, 8)).toBe(3);
    expect(pointsAfterEdit(rec(0), 5, 5, 0)).toBe(-5);
    expect(pointsAfterEdit(rec(2), 0, 0, 5)).toBe(5);
    expect(pointsAfterEdit(rec(2), 5, 5, 5)).toBe(0);
    expect(pointsAfterEdit(rec(0, ["fraud_confirmed"]), 0, 0, 5)).toBe(0);
  });
});
