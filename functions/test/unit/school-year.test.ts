import { describe, expect, it } from "vitest";
import { assignNumbers, classInYear, defaultAdvisors, defaultMove, moveError, nameKey } from "../../src/lib/schoolYear";

describe("ขึ้นปีการศึกษาใหม่", () => {
  it("ค่าเริ่มต้น: เลื่อนชั้นห้องเดิม · ม.3 รอยืนยัน · ม.6 จบ", () => {
    expect(defaultMove("m1-3")).toEqual({ a: "go", c: "m2-3" });
    expect(defaultMove("m5-12")).toEqual({ a: "go", c: "m6-12" });
    expect(defaultMove("m3-1")).toEqual({ a: "wait" });
    expect(defaultMove("m6-1")).toEqual({ a: "grad" });
  });

  it("ไปได้เฉพาะชั้นถัดไปหรือชั้นเดิม", () => {
    expect(moveError("m3-1", { a: "go", c: "m4-2", n: 5 })).toBeNull();
    expect(moveError("m2-1", { a: "go", c: "m2-4" })).toBeNull();
    expect(moveError("m1-1", { a: "go", c: "m3-1" })).toMatch(/ม\.1 หรือ ม\.2/);
    expect(moveError("m2-1", { a: "go", c: "m1-1" })).toMatch(/ไม่ได้/);
    expect(moveError("m6-1", { a: "go", c: "m6-2" })).toBeNull();
    expect(moveError("m1-1", { a: "go" })).toMatch(/ห้องใหม่/);
    expect(moveError("m1-1", { a: "go", c: "m2-25" })).toMatch(/ห้องใหม่/);
    expect(moveError("m1-1", { a: "go", c: "m2-1", n: 0 })).toMatch(/เลขที่/);
    expect(moveError("m2-1", { a: "wait" })).toMatch(/ม\.3/);
    expect(moveError("m2-1", { a: "out" })).toBeNull();
  });

  it("เลขที่ไม่ซ้ำ: ที่ระบุมาก่อน ตามด้วยเลขที่เดิม คนย้ายห้องและซ้ำชั้นต่อท้าย", () => {
    const n = assignNumbers([
      { id: "a", classId: "m2-1", old: 1, from: "m1-1" },
      { id: "b", classId: "m2-1", old: 2, from: "m1-1" },
      { id: "c", classId: "m2-1", old: 3, from: "m1-1", want: 1 }, // แก้เลขที่เอง ได้ก่อน
      { id: "d", classId: "m2-1", old: 1, from: "m2-1" }, // ซ้ำชั้น
      { id: "e", classId: "m2-1", old: 9, from: "m1-2" }, // ย้ายมาจากห้องอื่น
      { id: "x", classId: "m2-2", old: 7, from: "m1-2" },
    ]);
    expect(Object.fromEntries(n)).toEqual({ c: 1, b: 2, a: 3, e: 4, d: 5, x: 7 });
    // ระบุเลขที่ซ้ำกันในไฟล์: คนที่สองต่อท้าย
    const dup = assignNumbers([{ id: "p", classId: "m1-1", want: 4 }, { id: "q", classId: "m1-1", want: 4 }]);
    expect([...dup.values()].sort()).toEqual([4, 5]);
  });

  it("ครูที่ปรึกษาตามนักเรียนขึ้นชั้น ม.1 และ ม.4 รอเลือก", () => {
    const now = { "m1-1": ["a", "b"], "m3-1": ["c"], "m5-1": ["d"], "m6-1": ["e"] };
    expect(defaultAdvisors(now, ["m1-1", "m2-1", "m2-9", "m4-1", "m6-1"])).toEqual({ "m1-1": [], "m2-1": ["a", "b"], "m2-9": [], "m4-1": [], "m6-1": ["d"] });
  });

  it("เทียบชื่อโดยไม่สนใจช่องว่าง และหาห้องของปีก่อน", () => {
    expect(nameKey(" สม ชาย", "ใจดี ")).toBe(nameKey("สมชาย", "ใจดี"));
    const h = { y2569: { classId: "m1-1", gradeLevel: 1, room: 1, number: 4 }, y2568: { classId: "m1-2", gradeLevel: 1, room: 2, number: 4, out: true } };
    expect(classInYear({ classHistory: h }, 2569)?.classId).toBe("m1-1");
    expect(classInYear({ classHistory: h }, 2568)).toBeNull();
    expect(classInYear({}, 2569)).toBeNull();
  });
});
