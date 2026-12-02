// คัดลอกไฟล์โมเดลใบหน้า (face-api ~6.8 MB) และฟอนต์ TH Sarabun New ไปไว้ใน public/
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const copy = (from, toDir, filter = () => true) => {
  mkdirSync(toDir, { recursive: true });
  let n = 0;
  for (const f of readdirSync(from).filter(filter)) {
    const src = join(from, f);
    const dst = join(toDir, f);
    if (!existsSync(dst) || statSync(dst).size !== statSync(src).size) {
      copyFileSync(src, dst);
      n++;
    }
  }
  return n;
};

const models = copy(
  join(root, "node_modules/@vladmandic/face-api/model"),
  join(root, "public/models"),
  (f) => /^(tiny_face_detector|face_landmark_68|face_recognition)_model/.test(f),
);
const fonts = copy(join(root, "../functions/assets/fonts"), join(root, "public/fonts"), (f) => /\.(ttf|txt)$/.test(f));
console.log(`assets: models ${models} ไฟล์, fonts ${fonts} ไฟล์ (คัดลอกใหม่)`);
