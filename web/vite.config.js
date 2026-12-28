import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { backendVersion } from "./src/lib/semver.js";

// base path: "/" สำหรับ Firebase Hosting หรือโดเมนของตนเอง, "/<ชื่อ repo>/" สำหรับ GitHub Pages แบบ project site
const base = process.env.VITE_BASE_PATH || "/";

// เวอร์ชันของระบบ: รายการบนสุดของ releases.json (ดู scripts/release.mjs)
const releases = JSON.parse(readFileSync(new URL("./src/releases.json", import.meta.url), "utf8"));
const release = { version: releases[0].version, date: releases[0].date, title: releases[0].title, backend: backendVersion(releases) };
function commit() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}
/** /version.json: แอปที่เปิดค้างไว้ใช้ถามว่าเวอร์ชันล่าสุดบนเว็บคืออะไร (ไม่อยู่ในแคชของ Service Worker) */
const versionFile = {
  name: "cwk-version",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: `${JSON.stringify({ ...release, commit: commit() })}\n` });
  },
};

/** ไฟล์ที่นักเรียนและ iPad ส่วนกลางไม่ได้ใช้ทุกวัน */
const STAFF = /\/views\/(teacher|admin)\/|\/views\/LedBoard|node_modules\/(pdfmake|xlsx|leaflet|chart\.js)\//;
const isStaffOnly = (c) => STAFF.test((c.facadeModuleId ?? c.moduleIds?.at(-1) ?? "").replace(/\\/g, "/"));

export default defineConfig({
  base,
  define: { __RELEASE__: JSON.stringify(release) },
  plugins: [
    vue(),
    versionFile,
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.js",
      registerType: "prompt",
      injectRegister: false,
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,webmanifest}"],
        // โมเดลใบหน้าและฟอนต์ PDF แคชแบบ runtime (CacheFirst) หลังเปิดใช้ครั้งแรก
        // assets/staff/** (หน้าครู/ผู้ดูแลระบบ ตัวสร้าง PDF/Excel แผนที่ กราฟ) แคชเมื่อเปิดใช้ นักเรียนจึงไม่ต้องดาวน์โหลด
        globIgnores: ["models/**", "fonts/**", "assets/staff/**"],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
      },
      manifest: {
        name: "CWK Activity Check-in โรงเรียนจุนวิทยาคม",
        short_name: "CWK เช็กอิน",
        description: "ระบบบันทึกการเข้าร่วมกิจกรรมนักเรียน งานกิจการนักเรียน โรงเรียนจุนวิทยาคม จ.พะเยา",
        lang: "th",
        dir: "ltr",
        start_url: base,
        scope: base,
        display: "standalone",
        orientation: "any",
        theme_color: "#5b2a86",
        background_color: "#ffffff",
        categories: ["education"],
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: "es2020",
    chunkSizeWarningLimit: 3000,
    sourcemap: false,
    rolldownOptions: {
      output: {
        // แยกไลบรารีหลักออกจากโค้ดแอป: อัปเดตแอปครั้งถัดไปผู้ใช้ดาวน์โหลดเฉพาะส่วนที่เปลี่ยน
        codeSplitting: {
          groups: [
            { name: "vue", test: /node_modules[\\/](vue|@vue|vue-router)[\\/]/, priority: 2 },
            { name: "firebase", test: /node_modules[\\/](@firebase[\\/](app|auth|firestore|functions|util|logger|component|webchannel-wrapper)|firebase[\\/](app|auth|firestore|functions)|re2js|idb)[\\/]/, priority: 1 },
          ],
        },
        chunkFileNames: (c) => (isStaffOnly(c) ? "assets/staff/[name]-[hash].js" : "assets/[name]-[hash].js"),
      },
    },
  },
  server: { host: "127.0.0.1", port: 5173 },
  preview: { host: "127.0.0.1", port: 4173 },
});
