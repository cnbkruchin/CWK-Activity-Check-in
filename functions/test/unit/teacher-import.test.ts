import { describe, expect, it } from "vitest";
import { mergeTeacherRow, normalizePhone, parseClassId, parseClassList, parseRoles, parseTeacherRow } from "../../src/lib/teacherImport";

describe("อ่านบทบาทจากไฟล์", () => {
  it("รับทั้งชื่อภาษาไทยและรหัสบทบาท", () => {
    expect(parseRoles("ครูที่ปรึกษา, ผู้บริหาร")).toEqual({ roles: ["homeroom", "executive"], unknown: [] });
    expect(parseRoles("ครูประจำชั้น;activity_owner")).toEqual({ roles: ["homeroom", "activity_owner"], unknown: [] });
    expect(parseRoles(["admin", "ฝ่ายกิจการนักเรียน", "admin"])).toEqual({ roles: ["admin", "affairs"], unknown: [] });
  });
  it("แจ้งบทบาทที่ไม่รู้จัก", () => {
    expect(parseRoles("ครูที่ปรึกษา, หัวหน้าห้อง").unknown).toEqual(["หัวหน้าห้อง"]);
  });
});

describe("อ่านห้องที่ปรึกษา", () => {
  it("รองรับหลายรูปแบบ", () => {
    expect(parseClassId("ม.1/1")).toBe("m1-1");
    expect(parseClassId("ม 2/10")).toBe("m2-10");
    expect(parseClassId("3/4")).toBe("m3-4");
    expect(parseClassId("m6-2")).toBe("m6-2");
    expect(parseClassId("ม.๑/๓")).toBe("m1-3");
    expect(parseClassId("ม. 1 / 3")).toBe("m1-3");
    expect(parseClassId("มัธยมศึกษาปีที่ 1/3")).toBe("m1-3");
    expect(parseClassId("ม.7/1")).toBeNull();
    expect(parseClassId("ม.1/0")).toBeNull();
  });
  it("แยกรายการด้วยจุลภาค บรรทัดใหม่ หรือเว้นวรรค", () => {
    expect(parseClassList("ม.1/1, ม.1/2\nม.1/3 ม.1/4")).toEqual({ classIds: ["m1-1", "m1-2", "m1-3", "m1-4"], invalid: [] });
    expect(parseClassList("ม. 2/1")).toEqual({ classIds: ["m2-1"], invalid: [] });
    expect(parseClassList("ม.1/1, ห้องดนตรี").invalid).toEqual(["ห้องดนตรี"]);
  });
});

describe("เบอร์โทรศัพท์", () => {
  it("เก็บเฉพาะตัวเลข", () => {
    expect(normalizePhone("081-234-5678")).toBe("0812345678");
    expect(normalizePhone("+66 81 234 5678")).toBe("+66812345678");
    expect(normalizePhone("")).toBe("");
    expect(normalizePhone("12ab")).toBeNull();
  });
});

describe("ตรวจแถวข้อมูลครู", () => {
  it("แถวครบถ้วน", () => {
    const r = parseTeacherRow({ name: " นางสาวสมศรี ใจดี ", email: "Somsri@School.ac.th", roles: "ครูกิจกรรม", homeroomClasses: "ม.1/1", phone: "081-111-2222", department: "คณิตศาสตร์" });
    expect(r).toEqual({
      name: "นางสาวสมศรี ใจดี",
      email: "somsri@school.ac.th",
      roles: ["homeroom", "activity_owner"],
      homeroomClasses: ["m1-1"],
      phone: "0811112222",
      department: "คณิตศาสตร์",
      position: null,
    });
  });
  it("ช่องว่างเป็น null เพื่อคงค่าเดิม", () => {
    const r = parseTeacherRow({ name: "ครู ก", email: "a@b.co" });
    expect(r.roles).toBeNull();
    expect(r.homeroomClasses).toBeNull();
    expect(r.phone).toBeNull();
  });
  it("ข้อมูลผิดได้ข้อความภาษาไทย", () => {
    expect(() => parseTeacherRow({ name: "", email: "a@b.co" })).toThrow("ไม่มีชื่อ-สกุล");
    expect(() => parseTeacherRow({ name: "ก", email: "abc" })).toThrow("อีเมลไม่ถูกต้อง");
    expect(() => parseTeacherRow({ name: "ก", email: "a@b.co", roles: "นักการ" })).toThrow("ไม่รู้จักบทบาท");
    expect(() => parseTeacherRow({ name: "ก", email: "a@b.co", homeroomClasses: "ม.9/1" })).toThrow("ห้องไม่ถูกต้อง");
    expect(() => parseTeacherRow({ name: "ก", email: "a@b.co", homeroomClasses: "1/1,1/2,1/3,1/4,1/5,1/6,1/7" })).toThrow("ไม่เกิน 6 ห้อง");
    expect(() => parseTeacherRow({ name: "ก", email: "a@b.co", phone: "โทร" })).toThrow("เบอร์โทรศัพท์");
  });
});

describe("รวมกับข้อมูลครูเดิม", () => {
  const base = { name: "ก", email: "a@b.co", phone: null, department: null, position: null };
  it("ครูใหม่ไม่ระบุบทบาท: ได้ครูกิจกรรม หรือครูที่ปรึกษาถ้าระบุห้อง", () => {
    expect(mergeTeacherRow({ ...base, roles: null, homeroomClasses: null }, null)).toEqual({ roles: ["activity_owner"], homeroomClasses: [] });
    expect(mergeTeacherRow({ ...base, roles: null, homeroomClasses: ["m1-1"] }, null)).toEqual({ roles: ["homeroom"], homeroomClasses: ["m1-1"] });
  });
  it("ช่องว่างคงค่าเดิม", () => {
    const prev = { roles: ["homeroom", "executive"] as const, homeroomClasses: ["m2-1"] };
    expect(mergeTeacherRow({ ...base, roles: null, homeroomClasses: null }, { ...prev, roles: [...prev.roles] })).toEqual({ roles: ["homeroom", "executive"], homeroomClasses: ["m2-1"] });
  });
  it("ระบุบทบาทใหม่ที่ไม่มีครูที่ปรึกษา = ล้างห้องที่ปรึกษา", () => {
    expect(mergeTeacherRow({ ...base, roles: ["executive"], homeroomClasses: null }, { roles: ["homeroom"], homeroomClasses: ["m2-1"] })).toEqual({ roles: ["executive"], homeroomClasses: [] });
  });
  it("ระบุห้องใหม่แทนห้องเดิม", () => {
    expect(mergeTeacherRow({ ...base, roles: null, homeroomClasses: ["m3-1"] }, { roles: ["activity_owner"], homeroomClasses: [] })).toEqual({ roles: ["homeroom", "activity_owner"], homeroomClasses: ["m3-1"] });
  });
});
