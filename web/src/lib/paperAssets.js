// ภาพประกอบเอกสาร: ตราครุฑ โลโก้โรงเรียน ภาพฟอร์มเกียรติบัตร และการย่อภาพก่อนบันทึก
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "../firebase";
import { state } from "./state";
import { loadPaperFont } from "./paper";
import { DEFAULT_LETTER } from "./consentLetter";
import { extractSignature } from "./signature";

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

const hasSigns = (t) => t.blocks.some((b) => b.kind === "sign" && b.visible);
/** ภาพลายเซ็นของแบบ (เฉพาะฝ่ายกิจการฯ และผู้ดูแลระบบ) → null เมื่อไม่มีสิทธิ์อ่าน */
async function loadSigns(template) {
  if (!template.id || !template.blocks.some((b) => b.kind === "sign")) return {};
  try {
    return (await getDoc(doc(db, `certificateSigns/${template.id}`))).get("signs") ?? {};
  } catch (e) {
    if (e?.code === "permission-denied") return null;
    throw e;
  }
}
const decodeAll = async (srcs) => Object.fromEntries((await Promise.all(Object.entries(srcs ?? {}).map(async ([k, src]) => [k, await loadImage(src)]))).filter(([, img]) => img));

/** ทุกอย่างที่ใช้วาดเกียรติบัตรแบบนี้ · signsHidden = แบบมีลายเซ็น แต่ผู้ใช้คนนี้ไม่มีสิทธิ์เห็นภาพ */
export async function certificateAssets(template) {
  const [measure, logo, image, signs] = await Promise.all([
    loadPaperFont(),
    loadLogo(),
    template.id && template.background.kind === "image" ? loadFormImage(template.id) : null,
    loadSigns(template),
  ]);
  return { measure, logo, image, signs: await decodeAll(signs), signsHidden: signs === null && hasSigns(template) };
}

/** ภาพประกอบเกียรติบัตรรางวัล จากข้อมูลที่ได้จาก getAwardCertificate */
export async function awardAssets({ image, signs }) {
  const [measure, logo, form, sign] = await Promise.all([loadPaperFont(), loadLogo(), loadImage(image), decodeAll(signs)]);
  return { measure, logo, image: form, signs: sign };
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

async function loadImage(src) {
  const img = src ? await decode(src).catch(() => null) : null;
  return img && { src, w: img.naturalWidth, h: img.naturalHeight };
}

/** ลายเซ็นผู้ลงนาม (เฉพาะบุคลากร) · อ่านไม่ได้เพราะเซิร์ฟเวอร์ยังเป็นรุ่นก่อน = ถือว่ายังไม่มี */
async function loadSignature() {
  if (state.kind !== "teacher") return null;
  try {
    return await loadImage((await getDoc(doc(db, "signatures/consentLetter"))).get("data"));
  } catch (e) {
    if (e?.code === "permission-denied") return null;
    throw e;
  }
}

/** ข้อความในหนังสือที่บันทึกไว้ (ช่องที่ยังไม่เคยตั้งใช้ค่ามาตรฐาน) ตราครุฑ และลายเซ็นผู้ลงนาม */
export async function loadConsentLetter() {
  const [snap, signature] = await Promise.all([getDoc(doc(db, "settings/consentLetter")), loadSignature()]);
  const saved = snap.exists() ? snap.data() : {};
  const letter = Object.fromEntries(Object.entries(DEFAULT_LETTER).map(([k, v]) => [k, saved[k] ?? v]));
  return { letter, garuda: await loadImage(saved.garuda), signature };
}

/** อ่านภาพถ่าย/สแกนลายเซ็น: ลบพื้นกระดาษให้โปร่งใส ตัดขอบ และย่อให้เล็กพอบันทึก */
export async function readSignature(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("ลายเซ็นต้องเป็นไฟล์ภาพ JPG หรือ PNG");
  const url = URL.createObjectURL(file);
  try {
    const img = await decode(url);
    const { naturalWidth: iw, naturalHeight: ih } = img;
    const k = Math.min(1, 1400 / Math.max(iw, ih));
    const c = document.createElement("canvas");
    [c.width, c.height] = [Math.max(1, Math.round(iw * k)), Math.max(1, Math.round(ih * k))];
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const cut = extractSignature(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    [c.width, c.height] = [cut.w, cut.h];
    ctx.putImageData(new ImageData(cut.data, cut.w, cut.h), 0, 0);
    // กรอบลายเซ็นบนกระดาษ 5 × 1.5 ซม. → 900 พิกเซลคือราว 450 dpi
    for (const max of [900, 700, 500, 360]) {
      const r = Math.min(1, max / Math.max(cut.w, cut.h));
      const out = document.createElement("canvas");
      [out.width, out.height] = [Math.max(1, Math.round(cut.w * r)), Math.max(1, Math.round(cut.h * r))];
      const o = out.getContext("2d");
      o.imageSmoothingQuality = "high";
      o.drawImage(c, 0, 0, out.width, out.height);
      const src = out.toDataURL("image/png");
      if (src.length <= 290_000) return { src, w: out.width, h: out.height };
    }
    throw new Error("ย่อภาพลายเซ็นให้เล็กพอไม่ได้ กรุณาใช้ภาพอื่น");
  } finally {
    URL.revokeObjectURL(url);
  }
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
