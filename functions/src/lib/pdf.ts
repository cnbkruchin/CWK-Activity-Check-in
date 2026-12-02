import * as path from "node:path";
import pdfmake from "pdfmake";
import { logger } from "firebase-functions/v2";
import { bucket } from "./firebase";
import type { AppSettings } from "./settings";
import { thaiDate } from "./time";

const FONTS_DIR = path.resolve(__dirname, "../../assets/fonts");

pdfmake.addFonts({
  THSarabunNew: {
    normal: path.join(FONTS_DIR, "THSarabunNew-Regular.ttf"),
    bold: path.join(FONTS_DIR, "THSarabunNew-Bold.ttf"),
    italics: path.join(FONTS_DIR, "THSarabunNew-Italic.ttf"),
    bolditalics: path.join(FONTS_DIR, "THSarabunNew-BoldItalic.ttf"),
  },
});
pdfmake.setLocalAccessPolicy((p) => path.resolve(p).startsWith(FONTS_DIR));
pdfmake.setUrlAccessPolicy(() => false);

/** โหลดโลโก้จาก Storage เป็น data URL (ถ้าไม่มีคืน null) */
export async function loadLogo(settings: AppSettings): Promise<string | null> {
  if (/^data:image\/(png|jpeg);base64,/.test(settings.logoUrl)) return settings.logoUrl;
  if (!settings.logoPath) return null;
  try {
    const file = bucket().file(settings.logoPath);
    const [buf] = await file.download();
    const [meta] = await file.getMetadata();
    const type = String(meta.contentType ?? "image/png");
    if (!/^image\/(png|jpeg)$/.test(type)) return null;
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch (e) {
    logger.warn("โหลดโลโก้ไม่สำเร็จ", { error: String(e) });
    return null;
  }
}

/** หัวกระดาษมาตรฐาน: ชื่อโรงเรียน โลโก้ ชื่อรายงาน และวันที่ออกรายงาน (พ.ศ.) */
export function reportHeader(settings: AppSettings, title: string, subtitle: string | null, logo: string | null) {
  const text = [
    { text: settings.schoolName, style: "school" },
    { text: title, style: "title" },
    ...(subtitle ? [{ text: subtitle, style: "subtitle" }] : []),
    { text: `วันที่ออกรายงาน ${thaiDate(Date.now())}`, style: "issued" },
  ];
  return {
    columns: logo ? [{ image: logo, width: 48, height: 48 }, { stack: text, margin: [10, 0, 0, 0] }] : [{ stack: text }],
    margin: [0, 0, 0, 10],
  };
}

export const baseStyles = {
  school: { fontSize: 20, bold: true },
  title: { fontSize: 18, bold: true },
  subtitle: { fontSize: 15 },
  issued: { fontSize: 13, color: "#555555" },
  th: { bold: true, fillColor: "#eeeeee" },
  h2: { fontSize: 16, bold: true, margin: [0, 8, 0, 4] },
};

export async function renderPdf(doc: Record<string, unknown>): Promise<Buffer> {
  return pdfmake
    .createPdf({
      pageSize: "A4",
      pageMargins: [36, 36, 36, 40],
      defaultStyle: { font: "THSarabunNew", fontSize: 14 },
      styles: baseStyles,
      footer: (current: number, total: number) => ({ text: `หน้า ${current}/${total}`, alignment: "right", margin: [0, 10, 36, 0], fontSize: 12 }),
      ...doc,
    })
    .getBuffer();
}
