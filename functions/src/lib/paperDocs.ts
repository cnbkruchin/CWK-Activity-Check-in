import { fail } from "./errors";
import { bool, num, obj, oneOf, str } from "./validate";

/** ขนาดกระดาษ A4 (หน่วยพอยท์) ต้องตรงกับ web/src/lib/paper.js */
export const A4 = { landscape: { w: 841.89, h: 595.28 }, portrait: { w: 595.28, h: 841.89 } } as const;
export const BUILTIN_BACKGROUNDS = ["gold", "royal", "wave", "simple", "none"] as const;
export const MAX_TEMPLATES = 30;
/** Firestore รับเอกสารไม่เกิน 1 MiB เว็บย่อภาพให้ก่อนส่ง */
export const MAX_IMAGE_CHARS = 1_000_000;
/** ตราครุฑอยู่ในเอกสารเดียวกับข้อความหนังสือ ซึ่งแอปนักเรียนโหลดด้วย จึงจำกัดให้เล็ก */
export const MAX_EMBLEM_CHARS = 300_000;
/** ลายเซ็นบนเกียรติบัตร 1 แบบ เก็บรวมในเอกสารเดียว */
export const MAX_SIGNS = 3;

export interface CertificateBlock {
  id: string;
  kind: "text" | "logo" | "sign" | "qr";
  text: string;
  x: number;
  y: number;
  w: number;
  size: number;
  bold: boolean;
  fit: boolean;
  color: string;
  align: "left" | "center" | "right";
  visible: boolean;
}

export interface CertificateTemplate {
  name: string;
  orientation: "landscape" | "portrait";
  background: { kind: "builtin" | "image"; key: string; fit: "stretch" | "contain" };
  thaiDigits: boolean;
  blocks: CertificateBlock[];
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
const round = (n: number) => Math.round(n * 100) / 100;

/** ตรวจแบบเกียรติบัตรที่ส่งจากหน้าออกแบบ (ค่าที่อยู่นอกหน้ากระดาษหรือผิดชนิดไม่ถูกบันทึก) */
export function validateCertificateTemplate(v: unknown): CertificateTemplate {
  const t = obj(v);
  const orientation = oneOf(t.orientation, ["landscape", "portrait"] as const, "แนวกระดาษ");
  const { w: pw, h: ph } = A4[orientation];
  const bg = obj(t.background);
  const kind = oneOf(bg.kind, ["builtin", "image"] as const, "ภาพฟอร์ม");
  if (!Array.isArray(t.blocks) || t.blocks.length < 1) fail("invalid-argument", "เกียรติบัตรต้องมีข้อความอย่างน้อย 1 รายการ");
  if (t.blocks.length > 20) fail("invalid-argument", "ใส่ข้อความได้ไม่เกิน 20 รายการ");
  const ids = new Set<string>();
  const blocks = t.blocks.map((raw, i): CertificateBlock => {
    const b = obj(raw);
    const label = `รายการที่ ${i + 1}`;
    const id = str(b.id, `รหัส${label}`, { max: 40, pattern: /^[A-Za-z0-9_-]+$/ });
    if (ids.has(id)) fail("invalid-argument", `${label}มีรหัสซ้ำ`);
    ids.add(id);
    const blockKind = oneOf(b.kind, ["text", "logo", "sign", "qr"] as const, `ชนิดของ${label}`);
    return {
      id,
      kind: blockKind,
      text: blockKind === "text" ? str(b.text, `ข้อความ${label}`, { max: 600 }) : "",
      x: round(num(b.x, `ตำแหน่งแนวนอนของ${label}`, { min: 0, max: pw })),
      y: round(num(b.y, `ตำแหน่งแนวตั้งของ${label}`, { min: 0, max: ph })),
      w: round(num(b.w, `ความกว้างของ${label}`, { min: 10, max: pw })),
      size: round(num(b.size, `ขนาดตัวอักษรของ${label}`, { min: 6, max: 120 })),
      bold: bool(b.bold),
      fit: bool(b.fit),
      color: str(b.color, `สีของ${label}`, { pattern: COLOR }),
      align: oneOf(b.align, ["left", "center", "right"] as const, `การจัดแนวของ${label}`),
      visible: bool(b.visible, true),
    };
  });
  if (blocks.filter((b) => b.kind === "sign").length > MAX_SIGNS) fail("invalid-argument", `ใส่ลายเซ็นได้ไม่เกิน ${MAX_SIGNS} ภาพ`);
  if (blocks.filter((b) => b.kind === "qr").length > 1) fail("invalid-argument", "ใส่ QR ตรวจสอบได้ 1 ตำแหน่ง");
  return {
    name: str(t.name, "ชื่อแบบเกียรติบัตร", { max: 80 }),
    orientation,
    background: {
      kind,
      key: kind === "builtin" ? oneOf(bg.key, BUILTIN_BACKGROUNDS, "ภาพฟอร์มสำเร็จรูป") : "",
      fit: oneOf(bg.fit ?? "stretch", ["stretch", "contain"] as const, "การวางภาพ"),
    },
    thaiDigits: bool(t.thaiDigits, true),
    blocks,
  };
}

/** รับเฉพาะ data URL ของ JPEG/PNG และเนื้อไฟล์ต้องเป็นภาพชนิดนั้นจริง */
function imageData(v: unknown, label: string, max: number): string {
  const s = str(v, label, { max: Number.MAX_SAFE_INTEGER });
  if (s.length > max) fail("invalid-argument", `${label}ใหญ่เกินไป กรุณาใช้ภาพที่เล็กลง`);
  const m = s.match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!m) fail("invalid-argument", `${label}ต้องเป็นไฟล์ JPG หรือ PNG`);
  const head = Buffer.from(m[2].slice(0, 16), "base64");
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = head.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (m[1] === "jpeg" ? !isJpeg : !isPng) fail("invalid-argument", `ไฟล์${label}เสียหายหรือไม่ใช่ไฟล์ภาพ`);
  return s;
}
export const validateFormImage = (v: unknown) => imageData(v, "ภาพฟอร์ม", MAX_IMAGE_CHARS);
export const validateEmblem = (v: unknown) => imageData(v, "ภาพตราครุฑ", MAX_EMBLEM_CHARS);
export const validateSignature = (v: unknown) => imageData(v, "ภาพลายเซ็น", MAX_EMBLEM_CHARS);

/**
 * ภาพลายเซ็นของแบบเกียรติบัตร: ภาพที่ส่งมาใหม่ทับภาพเดิม ภาพของรายการที่ลบไปแล้วไม่เก็บไว้
 * ทุกรายการชนิดลายเซ็นต้องมีภาพ
 */
export function mergeSigns(blocks: CertificateBlock[], incoming: unknown, saved: Record<string, string>): Record<string, string> {
  const next = incoming === undefined || incoming === null ? {} : obj(incoming);
  const out: Record<string, string> = {};
  for (const b of blocks.filter((x) => x.kind === "sign")) {
    out[b.id] = next[b.id] === undefined || next[b.id] === null ? saved[b.id] : validateSignature(next[b.id]);
    if (!out[b.id]) fail("invalid-argument", "กรุณาเลือกไฟล์ภาพลายเซ็น หรือลบรายการลายเซ็นที่ไม่ใช้");
  }
  return out;
}

export interface ConsentLetter {
  department: string;
  phone: string;
  docNo: string;
  date: string;
  subject: string;
  opening: string;
  closing: string;
  signerName: string;
  signerPosition: string;
  thaiDigits: boolean;
}

export function validateConsentLetter(v: unknown): ConsentLetter {
  const d = obj(v);
  const date = str(d.date, "วันที่ในหนังสือ", { optional: true, pattern: /^\d{4}-\d{2}-\d{2}$/ });
  if (date && Number.isNaN(Date.parse(`${date}T00:00:00Z`))) fail("invalid-argument", "วันที่ในหนังสือไม่ถูกต้อง");
  return {
    department: str(d.department, "ส่วนราชการ", { max: 150 }),
    phone: str(d.phone, "โทรศัพท์", { optional: true, max: 60 }),
    docNo: str(d.docNo, "ที่ (เลขที่หนังสือ)", { optional: true, max: 60 }),
    date,
    subject: str(d.subject, "เรื่อง", { max: 200 }),
    opening: str(d.opening, "ย่อหน้าเปิด", { max: 2000 }),
    closing: str(d.closing, "ย่อหน้าปิด", { max: 1000 }),
    signerName: str(d.signerName, "ชื่อผู้ลงนาม", { optional: true, max: 120 }),
    signerPosition: str(d.signerPosition, "ตำแหน่งผู้ลงนาม", { max: 200 }),
    thaiDigits: bool(d.thaiDigits, true),
  };
}
