import { describe, expect, it } from "vitest";
import { isBlankNationalId, isValidThaiId, normalizeNationalId } from "../../src/lib/nationalId";
import { hashSecret, verifySecret } from "../../src/lib/birthdate";

describe("เลขบัตรประจำตัวประชาชน", () => {
  it("ตรวจหลักตรวจสอบหลักที่ 13", () => {
    expect(isValidThaiId("1100800123457")).toBe(true);
    expect(isValidThaiId("5701001234566")).toBe(true);
    expect(isValidThaiId("1100800123458")).toBe(false);
    expect(isValidThaiId("110080012345")).toBe(false);
    expect(isValidThaiId("11008001234570")).toBe(false);
  });
  it("รับรูปแบบที่มีขีด เว้นวรรค และตัวเลขเต็มความกว้าง", () => {
    expect(normalizeNationalId("1-1008-00123-45-7")).toBe("1100800123457");
    expect(normalizeNationalId(" 1 1008 00123 45 7 ")).toBe("1100800123457");
    expect(normalizeNationalId("１１００８００１２３４５７")).toBe("1100800123457");
  });
  it("รับเลขไทย ๐–๙", () => {
    expect(normalizeNationalId("๑-๑๐๐๘-๐๐๑๒๓-๔๕-๗")).toBe("1100800123457");
  });

  it("ตัวเลขจาก Excel และเติมเลข 0 นำหน้าที่หายไป", () => {
    expect(normalizeNationalId(1100800123457)).toBe("1100800123457");
    expect(normalizeNationalId(560100123452)).toBe("0560100123452");
    expect(normalizeNationalId(1.5)).toBeNull();
  });
  it("รองรับรหัส G ของนักเรียนที่ไม่มีเลขประจำตัวประชาชน", () => {
    expect(normalizeNationalId("g123456789012")).toBe("G123456789012");
    expect(normalizeNationalId("G12345")).toBeNull();
  });
  it("ปฏิเสธค่าที่ไม่ถูกต้อง", () => {
    expect(normalizeNationalId("1100800123458")).toBeNull();
    expect(normalizeNationalId("abc")).toBeNull();
    expect(normalizeNationalId(null)).toBeNull();
    expect(normalizeNationalId({})).toBeNull();
  });
  it("แยกช่องว่างออกจากค่าที่กรอกผิด", () => {
    expect(isBlankNationalId("")).toBe(true);
    expect(isBlankNationalId("  ")).toBe(true);
    expect(isBlankNationalId(undefined)).toBe(true);
    expect(isBlankNationalId("123")).toBe(false);
    expect(isBlankNationalId(0)).toBe(false);
  });
  it("เก็บเป็นค่าแฮช (salt ต่างกันทุกครั้ง) และตรวจได้", async () => {
    const h = await hashSecret("1100800123457");
    expect(h).not.toContain("1100800123457");
    expect(h).not.toBe(await hashSecret("1100800123457"));
    expect(await verifySecret("1100800123457", h)).toBe(true);
    expect(await verifySecret("5701001234566", h)).toBe(false);
  });
});
