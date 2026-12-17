// สร้างไอคอน PNG จาก public/icons/icon.svg (รันครั้งเดียวเมื่อเปลี่ยนไอคอน: node scripts/make-icons.mjs)
// ต้องมี Playwright + Chromium ในเครื่อง
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const dir = join(dirname(fileURLToPath(import.meta.url)), "../public/icons");
const svg = readFileSync(join(dir, "icon.svg"), "utf8");

const targets = [
  { name: "icon-192.png", size: 192, pad: 0 },
  { name: "icon-512.png", size: 512, pad: 0 },
  { name: "maskable-512.png", size: 512, pad: 0.12, bg: "#5b2a86" },
  { name: "apple-touch-icon.png", size: 180, pad: 0 },
  { name: "badge-72.png", size: 72, pad: 0 },
  { name: "favicon-32.png", size: 32, pad: 0 },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const t of targets) {
  const inner = Math.round(t.size * (1 - t.pad * 2));
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(
    `<html><body style="margin:0;background:${t.bg ?? "transparent"};display:grid;place-items:center;width:${t.size}px;height:${t.size}px">` +
      `<div style="width:${inner}px;height:${inner}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</div></body></html>`,
  );
  await page.screenshot({ path: join(dir, t.name), omitBackground: !t.bg });
  console.log("สร้าง", t.name);
}
await browser.close();
