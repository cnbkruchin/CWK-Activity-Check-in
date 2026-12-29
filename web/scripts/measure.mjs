// วัดความกว้างข้อความจากฟอนต์ TH Sarabun New จริง (ใช้ในชุดทดสอบเอกสาร)
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const fontkit = createRequire(import.meta.url)("fontkit");
const font = (f) => fontkit.create(readFileSync(new URL(`../../functions/assets/fonts/THSarabunNew-${f}.ttf`, import.meta.url)));
const [regular, bold] = [font("Regular"), font("Bold")];
const cache = new Map();
export const measure = (t, size, b) => {
  const k = (b ? "1" : "0") + t;
  if (!cache.has(k)) cache.set(k, (b ? bold : regular).layout(t).advanceWidth / 1000);
  return cache.get(k) * size;
};
