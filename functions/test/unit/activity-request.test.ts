import { describe, expect, it, vi } from "vitest";
import { clashText, leadOf, requirePending, samePlace, sharedStudents } from "../../src/lib/activityRequest";

vi.mock("../../src/lib/firebase", () => ({ db: {}, FieldValue: {}, Timestamp: { now: () => 0 } }));

const at = (d: string, t = "09:00") => Date.parse(`${d}T${t}:00+07:00`);

describe("คำขอจัดกิจกรรม", () => {
  it("นับวันทำการล่วงหน้า ไม่นับวันที่ส่งและเสาร์-อาทิตย์", () => {
    // จันทร์ 4 ม.ค. 2570 → พฤหัสบดี = 3 วันทำการ
    expect(leadOf(at("2027-01-04", "15:00"), at("2027-01-07"), 3)).toEqual({ leadDays: 3, late: false });
    expect(leadOf(at("2027-01-04", "15:00"), at("2027-01-06"), 3)).toEqual({ leadDays: 2, late: true });
    // ศุกร์ → จันทร์ถัดไป = 1 วันทำการ
    expect(leadOf(at("2027-01-08"), at("2027-01-11"), 3)).toEqual({ leadDays: 1, late: true });
    expect(leadOf(at("2027-01-08"), at("2027-01-08", "13:00"), 0)).toEqual({ leadDays: 0, late: false });
    expect(leadOf(at("2027-01-08"), at("2027-01-05"), 1)).toEqual({ leadDays: 0, late: true });
  });

  it("สถานที่เดียวกันแม้เว้นวรรคต่างกัน และไม่ถือว่าช่องว่างเปล่าเป็นที่เดียวกัน", () => {
    expect(samePlace("หอประชุม  ใหญ่", " หอประชุมใหญ่")).toBe(true);
    expect(samePlace("Lab 1", "lab1")).toBe(true);
    expect(samePlace("หอประชุม", "สนาม")).toBe(false);
    expect(samePlace("", " ")).toBe(false);
  });

  it("หานักเรียนที่ซ้ำกันทั้งแบบห้องและรายบุคคล", () => {
    const classOf = new Map([["1", "m1-1"], ["2", "m2-1"], ["3", "m3-1"]]);
    const a = { place: "", classes: ["m1-2", "m1-1"], students: ["2", "3"] };
    expect(sharedStudents(a, { place: "", classes: ["m1-1", "m2-1"], students: ["3"] }, classOf)).toEqual({ classes: ["m1-1"], students: ["2", "3"] });
    expect(sharedStudents(a, { place: "", classes: [], students: ["1"] }, classOf)).toEqual({ classes: [], students: ["1"] });
    expect(sharedStudents(a, { place: "", classes: ["m4-1"], students: ["9"] }, classOf)).toEqual({ classes: [], students: [] });
  });

  it("ข้อความบอกว่าทับกับอะไร", () => {
    const c = { kind: "activity" as const, id: "x", name: "ตรวจสุขภาพ", start: 0, end: 1, status: "published" };
    expect(clashText({ ...c, classes: ["m1-1", "m1-2"], students: 0, samePlace: true })).toBe("“ตรวจสุขภาพ” (ม.1/1, ม.1/2 · สถานที่เดียวกัน)");
    expect(clashText({ ...c, classes: ["m1-1", "m1-2", "m1-3", "m1-4", "m1-5"], students: 3, samePlace: false })).toBe("“ตรวจสุขภาพ” (5 ห้อง · นักเรียน 3 คน)");
  });

  it("พิจารณาได้เฉพาะคำขอที่รออยู่ และเป็นข้อมูลชุดล่าสุด", () => {
    const r = { status: "pending", rev: 2 } as never;
    expect(requirePending(r, 2)).toBe(r);
    expect(() => requirePending(r, 1)).toThrow(/แก้ไขคำขอนี้หลังจากที่คุณเปิดดู/);
    expect(() => requirePending({ status: "withdrawn", rev: 2 } as never, 2)).toThrow(/ถอนคำขอแล้ว/);
    expect(() => requirePending(undefined, 1)).toThrow(/ไม่พบคำขอ/);
  });
});
