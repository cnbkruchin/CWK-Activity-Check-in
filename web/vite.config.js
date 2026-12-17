import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";

// base path: "/" สำหรับ Firebase Hosting หรือโดเมนของตนเอง, "/<ชื่อ repo>/" สำหรับ GitHub Pages แบบ project site
const base = process.env.VITE_BASE_PATH || "/";

export default defineConfig({
  base,
  plugins: [
    vue(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.js",
      registerType: "prompt",
      injectRegister: false,
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,webmanifest}"],
        // โมเดลใบหน้าและฟอนต์ PDF แคชแบบ runtime (CacheFirst) หลังเปิดใช้ครั้งแรก
        globIgnores: ["models/**", "fonts/**"],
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
  },
  server: { host: "127.0.0.1", port: 5173 },
  preview: { host: "127.0.0.1", port: 4173 },
});
