// ภาพประกอบเอกสาร: ตราครุฑ โลโก้โรงเรียน ภาพฟอร์มเกียรติบัตร และการย่อภาพก่อนบันทึก
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "../firebase";
import { state } from "./state";
import { loadPaperFont } from "./paper";
import { DEFAULT_LETTER } from "./consentLetter";

const MAX_CHARS = 950_000; // เซิร์ฟเวอร์รับไม่เกิน 1,000,000 ตัวอักษร
const MAX_PX = 2480; // A4 ด้านยาวที่ประมาณ 212 dpi

async function decode(src) {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
  } catch {
    throw new Error("เปิดไฟล์ภาพไม่ได้ กรุณาใช้ไฟล์ JPG หรือ PNG");
  }
  return img;
}

/** โลโก้โรงเรียนจากหน้าตั้งค่า (null เมื่อยังไม่ได้ตั้ง) */
export async function loadLogo() {
  const src = state.publicSettings.logoUrl;
  if (typeof src !== "string" || !/^data:image\/(png|jpeg);base64,/.test(src)) return null;
  const img = await decode(src).catch(() => null);
  return img && { src, w: img.naturalWidth, h: img.naturalHeight };
}

// ---------------- แบบเกียรติบัตร ----------------

export async function loadTemplates() {
  const snap = await getDocs(collection(db, "certificateTemplates"));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault) || String(a.name).localeCompare(String(b.name), "th"));
}

export async function loadFormImage(templateId) {
  const snap = await getDoc(doc(db, `certificateImages/${templateId}`));
  if (!snap.exists()) throw new Error("ไม่พบภาพฟอร์มของแบบนี้ กรุณาอัปโหลดใหม่ในหน้าออกแบบเกียรติบัตร");
  const src = snap.get("data");
  const img = await decode(src);
  return { src, w: img.naturalWidth, h: img.naturalHeight };
}

/** ทุกอย่างที่ใช้วาดเกียรติบัตรแบบนี้ */
export async function certificateAssets(template) {
  const [measure, logo, image] = await Promise.all([
    loadPaperFont(),
    loadLogo(),
    template.id && template.background.kind === "image" ? loadFormImage(template.id) : null,
  ]);
  return { measure, logo, image };
}

/** อ่านไฟล์ภาพฟอร์มจากเครื่อง ย่อให้พอดีพิมพ์ A4 และไม่เกินขนาดที่บันทึกได้ */
export async function readFormImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("ภาพฟอร์มต้องเป็นไฟล์ JPG หรือ PNG (ไฟล์ PDF/PowerPoint ให้บันทึกเป็นภาพก่อน)");
  const url = URL.createObjectURL(file);
  try {
    const img = await decode(url);
    const { naturalWidth: iw, naturalHeight: ih } = img;
    if (iw < 600 || ih < 400) throw new Error(`ภาพเล็กเกินไป (${iw}×${ih}) พิมพ์แล้วจะไม่คมชัด ควรกว้างอย่างน้อย 1,600 พิกเซล`);
    let scale = Math.min(1, MAX_PX / Math.max(iw, ih));
    const canvas = document.createElement("canvas");
    for (let round = 0; round < 8; round++) {
      canvas.width = Math.round(iw * scale);
      canvas.height = Math.round(ih * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const q of [0.92, 0.86, 0.8, 0.72]) {
        const src = canvas.toDataURL("image/jpeg", q);
        if (src.length <= MAX_CHARS) return { src, w: canvas.width, h: canvas.height, lowRes: Math.max(iw, ih) < 1600 };
      }
      scale *= 0.85;
    }
    throw new Error("ย่อภาพให้เล็กพอไม่ได้ กรุณาใช้ภาพอื่น");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------------- หนังสือขออนุญาตผู้ปกครอง ----------------

/** ข้อความในหนังสือที่บันทึกไว้ (ช่องที่ยังไม่เคยตั้งใช้ค่ามาตรฐาน) และตราครุฑ */
export async function loadConsentLetter() {
  const snap = await getDoc(doc(db, "settings/consentLetter"));
  const saved = snap.exists() ? snap.data() : {};
  const letter = Object.fromEntries(Object.entries(DEFAULT_LETTER).map(([k, v]) => [k, saved[k] ?? v]));
  const img = saved.garuda ? await decode(saved.garuda).catch(() => null) : null;
  return { letter, garuda: img && { src: saved.garuda, w: img.naturalWidth, h: img.naturalHeight } };
}

/** อ่านไฟล์ตราครุฑ: ตัดขอบขาว/โปร่งใสรอบภาพ เพื่อให้พิมพ์ได้สูง 1.5 ซม. พอดี และย่อให้เล็กพอบันทึก */
export async function readEmblem(file) {
  if (!/^image\/(jpeg|png|webp|svg\+xml)$/.test(file.type)) throw new Error("ตราครุฑต้องเป็นไฟล์ภาพ PNG, JPG หรือ SVG");
  const url = URL.createObjectURL(file);
  try {
    const img = await decode(url);
    const { naturalWidth: iw, naturalHeight: ih } = img;
    if (!iw || !ih) throw new Error("เปิดไฟล์ตราครุฑไม่ได้ กรุณาใช้ไฟล์ PNG");
    const vector = file.type === "image/svg+xml";
    if (!vector && ih < 150) throw new Error(`ภาพตราครุฑเล็กเกินไป (${iw}×${ih}) ควรสูงอย่างน้อย 300 พิกเซล`);
    const draw = (sx, sy, sw, sh, h) => {
      const c = document.createElement("canvas");
      c.height = Math.round(h);
      c.width = Math.max(1, Math.round((h * sw) / sh));
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return { c, ctx };
    };
    const { c, ctx } = draw(0, 0, iw, ih, Math.min(vector ? 800 : ih, 800));
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let [x0, y0, x1, y1] = [c.width, c.height, -1, -1];
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (px[i] + px[i + 1] + px[i + 2] < 690) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      }
    }
    if (x1 < 0) throw new Error("ภาพตราครุฑว่างเปล่า");
    const k = ih / c.height;
    const [sw, sh] = [(x1 - x0 + 1) * k, (y1 - y0 + 1) * k];
    for (const h of [600, 480, 360, 260]) {
      const out = draw(x0 * k, y0 * k, sw, sh, vector ? h : Math.min(h, sh)).c;
      const src = out.toDataURL("image/png");
      if (src.length <= 290_000) return { src, w: out.width, h: out.height };
    }
    throw new Error("ภาพตราครุฑมีรายละเอียดมากเกินไป กรุณาใช้ภาพลายเส้นขาวดำ");
  } finally {
    URL.revokeObjectURL(url);
  }
}
