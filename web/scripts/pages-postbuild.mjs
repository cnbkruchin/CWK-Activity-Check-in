// เตรียมไฟล์สำหรับ GitHub Pages หลัง build
// GitHub Pages ไม่มี rewrite แบบ SPA จึงคัดลอก index.html เป็น 404.html
// เมื่อเปิดลิงก์ตรง เช่น /<repo>/q/<token> หรือ /<repo>/s แอปจะโหลดแล้วให้ router แสดงหน้าที่ถูกต้อง
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../dist");
if (!existsSync(join(dist, "index.html"))) {
  console.error("ไม่พบ dist/index.html กรุณา build ก่อน");
  process.exit(1);
}
copyFileSync(join(dist, "index.html"), join(dist, "404.html"));
writeFileSync(join(dist, ".nojekyll"), "");
console.log("GitHub Pages: สร้าง 404.html และ .nojekyll แล้ว");
