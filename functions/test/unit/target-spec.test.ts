import { describe, expect, it } from "vitest";
import {
  describeSpec,
  emptySpec,
  isEmptySpec,
  mergeSpecs,
  normalizeSpec,
  parseTargetSpec,
  resolveClasses,
  sameList,
  specFromLegacy,
  TargetSpecError,
} from "../../src/lib/targetSpec";

const classes = [
  { id: "m1-1", gradeLevel: 1 },
  { id: "m1-2", gradeLevel: 1 },
  { id: "m2-1", gradeLevel: 2 },
  { id: "m4-1", gradeLevel: 4 },
  { id: "m4-2", gradeLevel: 4 },
];

describe("ตรวจกลุ่มเป้าหมาย (TargetSpec)", () => {
  it("รับค่าว่างเป็น spec ว่าง", () => {
    expect(isEmptySpec(parseTargetSpec(undefined))).toBe(true);
    expect(isEmptySpec(parseTargetSpec({}))).toBe(true);
  });
  it("ทำความสะอาด: ตัดห้องที่อยู่ในระดับชั้นที่เลือกทั้งระดับแล้ว และรหัสซ้ำ", () => {
    const s = parseTargetSpec({ grades: [4, "4", 1], classes: ["m4-2", "m2-1", "m2-1"], students: ["10001", 10001, " 10002 "] });
    expect(s).toEqual({ all: false, grades: [1, 4], classes: ["m2-1"], students: ["10001", "10002"], groups: [] });
  });
  it("เลือกทุกคนแล้วไม่เก็บระดับชั้น/ห้อง", () => {
    expect(parseTargetSpec({ all: true, grades: [1], classes: ["m2-1"] })).toEqual({ all: true, grades: [], classes: [], students: [], groups: [] });
  });
  it("ปฏิเสธข้อมูลผิดรูปแบบ", () => {
    expect(() => parseTargetSpec({ grades: [7] })).toThrow(TargetSpecError);
    expect(() => parseTargetSpec({ classes: ["ม.1/1"] })).toThrow("ห้องเป้าหมายไม่ถูกต้อง");
    expect(() => parseTargetSpec({ students: ["12"] })).toThrow("รหัสนักเรียนไม่ถูกต้อง");
    expect(() => parseTargetSpec("m1-1")).toThrow("กลุ่มเป้าหมายไม่ถูกต้อง");
  });
  it("กลุ่มซ้อนกลุ่มไม่ได้ แต่กิจกรรมเลือกกลุ่มได้", () => {
    expect(() => parseTargetSpec({ groups: ["g1"] })).toThrow("กลุ่มนักเรียนไม่สามารถอ้างถึงกลุ่มอื่นได้");
    expect(parseTargetSpec({ groups: ["g1", "g1"] }, { allowGroups: true }).groups).toEqual(["g1"]);
  });
});

describe("แตกกลุ่มเป้าหมายเป็นห้อง", () => {
  it("ทุกคน = ทุกห้องที่มีในระบบ", () => {
    expect(resolveClasses({ ...emptySpec(), all: true }, classes)).toEqual(["m1-1", "m1-2", "m2-1", "m4-1", "m4-2"]);
  });
  it("ทั้งระดับชั้น + รายห้อง (ห้องที่ระบุตรง ๆ นับแม้ยังไม่มีในรายการ)", () => {
    expect(resolveClasses({ ...emptySpec(), grades: [4], classes: ["m1-2", "m6-3"] }, classes)).toEqual(["m1-2", "m4-1", "m4-2", "m6-3"]);
  });
  it("ยังไม่มีห้องในระบบ เลือกทั้งระดับได้แต่ยังไม่มีห้อง", () => {
    expect(resolveClasses({ ...emptySpec(), grades: [1] }, [])).toEqual([]);
  });
  it("รวมกลุ่มกับสิ่งที่เลือกเพิ่ม", () => {
    const merged = mergeSpecs({ ...emptySpec(), grades: [1] }, { ...emptySpec(), classes: ["m1-1", "m2-1"], students: ["10001"] });
    expect(merged).toEqual({ all: false, grades: [1], classes: ["m2-1"], students: ["10001"], groups: [] });
  });
  it("กิจกรรมเดิมแปลงเป็น spec ได้", () => {
    expect(specFromLegacy(["m2-1", "m1-1"], ["10001"])).toEqual({ all: false, grades: [], classes: ["m1-1", "m2-1"], students: ["10001"], groups: [] });
  });
});

describe("ข้อความสรุปกลุ่มเป้าหมาย", () => {
  it("อ่านง่าย", () => {
    expect(describeSpec({ ...emptySpec(), all: true })).toBe("นักเรียนทุกคน");
    expect(describeSpec(normalizeSpec({ all: false, grades: [1], classes: ["m4-2"], students: ["1", "2"].map((x) => `1000${x}`), groups: ["g1"] }), { g1: "นักกีฬา" })).toBe(
      "ม.1 ทั้งระดับ · ม.4/2 · กลุ่ม: นักกีฬา · รายบุคคล 2 คน",
    );
    expect(describeSpec(emptySpec())).toBe("-");
  });
  it("เทียบรายการโดยไม่สนลำดับ", () => {
    expect(sameList(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameList(["a"], ["a", "b"])).toBe(false);
  });
});
