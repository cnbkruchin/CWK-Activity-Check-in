import { describe, expect, it } from "vitest";
import { MAX_EMBLEM_CHARS, MAX_IMAGE_CHARS, mergeSigns, validateCertificateTemplate, validateConsentLetter, validateEmblem, validateFormImage } from "../../src/lib/paperDocs";

const block = (o = {}) => ({ id: "name", kind: "text", text: "{ชื่อ}", x: 100, y: 200, w: 600, size: 46, bold: true, fit: true, color: "#5b2a86", align: "center", visible: true, ...o });
const template = (o = {}) => ({ name: "แบบมาตรฐาน", orientation: "landscape", background: { kind: "builtin", key: "gold", fit: "stretch" }, thaiDigits: true, blocks: [block()], ...o });
const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64")}`;
const JPG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]).toString("base64")}`;

describe("แบบเกียรติบัตร", () => {
  it("รับแบบที่ถูกต้องและตัดฟิลด์แปลกปลอม", () => {
    const t = validateCertificateTemplate(template({ evil: 1, blocks: [block({ html: "<script>" }), block({ id: "logo", kind: "logo", text: "x" })] }));
    expect(t).not.toHaveProperty("evil");
    expect(t.blocks[0]).not.toHaveProperty("html");
    expect(t.blocks[1]).toMatchObject({ kind: "logo", text: "" });
  });
  it("ปฏิเสธค่าที่ผิด", () => {
    expect(() => validateCertificateTemplate(template({ blocks: [] }))).toThrow(/อย่างน้อย 1 รายการ/);
    expect(() => validateCertificateTemplate(template({ blocks: Array.from({ length: 21 }, (_, i) => block({ id: `b${i}` })) }))).toThrow(/ไม่เกิน 20/);
    expect(() => validateCertificateTemplate(template({ blocks: [block(), block()] }))).toThrow(/รหัสซ้ำ/);
    expect(() => validateCertificateTemplate(template({ orientation: "portrait", blocks: [block({ x: 700 })] }))).toThrow(/ตำแหน่งแนวนอน/);
    expect(() => validateCertificateTemplate(template({ blocks: [block({ color: "red;}" })] }))).toThrow(/สีของ/);
    expect(() => validateCertificateTemplate(template({ background: { kind: "builtin", key: "other", fit: "stretch" } }))).toThrow(/ภาพฟอร์มสำเร็จรูป/);
    expect(() => validateCertificateTemplate(template({ name: " " }))).toThrow(/ชื่อแบบเกียรติบัตร/);
  });
});

describe("ลายเซ็นบนเกียรติบัตร", () => {
  const blocks = validateCertificateTemplate(template({ blocks: [block(), block({ id: "s1", kind: "sign" }), block({ id: "s2", kind: "sign" })] })).blocks;
  it("ภาพใหม่ทับภาพเดิม · ไม่ส่งมา = ใช้ภาพเดิม · รายการที่ลบแล้วไม่เก็บภาพไว้", () => {
    expect(mergeSigns(blocks, { s1: PNG, name: PNG }, { s1: "old", s2: JPG, gone: JPG })).toEqual({ s1: PNG, s2: JPG });
    expect(mergeSigns([blocks[0]], undefined, { s1: PNG })).toEqual({});
  });
  it("ทุกรายการต้องมีภาพ และเป็น JPG/PNG จริง · ไม่เกิน 3 ภาพ", () => {
    expect(() => mergeSigns(blocks, { s1: PNG }, {})).toThrow(/ภาพลายเซ็น/);
    expect(() => mergeSigns(blocks, { s1: "data:image/svg+xml;base64,PHN2Zz4=" }, { s2: PNG })).toThrow(/JPG หรือ PNG/);
    expect(() => validateCertificateTemplate(template({ blocks: [1, 2, 3, 4].map((n) => block({ id: `s${n}`, kind: "sign" })) }))).toThrow(/ไม่เกิน 3 ภาพ/);
  });
});

describe("QR ตรวจสอบบนเกียรติบัตร", () => {
  it("กำหนดตำแหน่งได้ 1 ที่ และไม่เก็บข้อความ", () => {
    const qr = (id: string) => block({ id, kind: "qr", text: "x", w: 62 });
    expect(validateCertificateTemplate(template({ blocks: [block(), qr("qr")] })).blocks[1]).toMatchObject({ kind: "qr", text: "", w: 62 });
    expect(() => validateCertificateTemplate(template({ blocks: [block(), qr("q1"), qr("q2")] }))).toThrow(/QR ตรวจสอบได้ 1 ตำแหน่ง/);
  });
});

describe("ภาพฟอร์มเกียรติบัตร", () => {
  it("รับ JPG/PNG จริงเท่านั้น", () => {
    expect(validateFormImage(PNG)).toBe(PNG);
    expect(validateFormImage(JPG)).toBe(JPG);
    expect(() => validateFormImage(PNG.replace("image/png", "image/jpeg"))).toThrow(/ไม่ใช่ไฟล์ภาพ/);
    expect(() => validateFormImage("data:image/svg+xml;base64,PHN2Zz4=")).toThrow(/JPG หรือ PNG/);
    expect(() => validateFormImage("https://example.com/a.png")).toThrow(/JPG หรือ PNG/);
  });
  it("จำกัดขนาดให้พอดีเอกสาร Firestore", () => {
    expect(() => validateFormImage(PNG + "A".repeat(MAX_IMAGE_CHARS))).toThrow(/ใหญ่เกินไป/);
    expect(() => validateEmblem(PNG + "A".repeat(MAX_EMBLEM_CHARS))).toThrow(/ตราครุฑใหญ่เกินไป/);
  });
});

describe("หนังสือขออนุญาตผู้ปกครอง", () => {
  const letter = { department: "งานกิจการนักเรียน", subject: "ขออนุญาต", opening: "ด้วย", closing: "จึงเรียนมา", signerPosition: "ผู้อำนวยการ", thaiDigits: true };
  it("ช่องที่ไม่บังคับเว้นว่างได้ และวันที่ต้องถูกต้อง", () => {
    expect(validateConsentLetter(letter)).toMatchObject({ phone: "", docNo: "", date: "", signerName: "" });
    expect(validateConsentLetter({ ...letter, date: "2026-12-28" }).date).toBe("2026-12-28");
    expect(() => validateConsentLetter({ ...letter, date: "28/12/2569" })).toThrow();
    expect(() => validateConsentLetter({ ...letter, subject: "" })).toThrow(/เรื่อง/);
  });
});
