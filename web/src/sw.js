// Service Worker: precache แอป, แคชโมเดลใบหน้า/ฟอนต์/แผนที่ และรับ Web Push (FCM)
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst, StaleWhileRevalidate } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { initializeApp } from "firebase/app";
import { getMessaging, onBackgroundMessage } from "firebase/messaging/sw";

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// ที่อยู่ฐานของแอป (เช่น "/" บน Firebase Hosting หรือ "/<repo>/" บน GitHub Pages)
const SCOPE = new URL(self.registration.scope).pathname;
const at = (path) => `${SCOPE}${path}`;

registerRoute(new NavigationRoute(createHandlerBoundToURL(at("index.html")), { denylist: [/^\/__\//, /^\/api\//] }));

const DAY = 24 * 60 * 60;

// โมเดลใบหน้า (~6.8 MB) โหลดครั้งแรกแล้วเก็บไว้ใช้ออฟไลน์
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith(at("models/")),
  new CacheFirst({
    cacheName: "face-models-v1",
    plugins: [new CacheableResponsePlugin({ statuses: [200] }), new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 180 * DAY })],
  }),
);

// ฟอนต์ TH Sarabun New สำหรับสร้าง PDF
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith(at("fonts/")),
  new CacheFirst({
    cacheName: "pdf-fonts-v1",
    plugins: [new CacheableResponsePlugin({ statuses: [200] }), new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 365 * DAY })],
  }),
);

// หน้าครู/ผู้ดูแลระบบ ตัวสร้าง PDF/Excel แผนที่ กราฟ: เก็บเมื่อเปิดใช้ครั้งแรก (ชื่อไฟล์มี hash จึงไม่มีวันเก่า)
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith(at("assets/staff/")),
  new CacheFirst({
    cacheName: "staff-pages-v1",
    // ต้องเป็นไฟล์ JS/CSS จริง: โฮสต์ตอบ index.html (200) แทนไฟล์ที่ถูกลบไปแล้วหลังติดตั้งเวอร์ชันใหม่
    plugins: [
      { cacheWillUpdate: async ({ response }) => (response.status === 200 && !/text\/html/.test(response.headers.get("content-type") ?? "") ? response : null) },
      new ExpirationPlugin({ maxEntries: 120, maxAgeSeconds: 60 * DAY }),
    ],
  }),
);

// แผนที่ OpenStreetMap
registerRoute(
  ({ url }) => url.hostname.endsWith("tile.openstreetmap.org"),
  new StaleWhileRevalidate({
    cacheName: "osm-tiles",
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] }), new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 14 * DAY })],
  }),
);

// เปิดแอปครั้งแรก: ดูแลหน้าที่เปิดอยู่ทันที ไฟล์ที่โหลดในรอบนี้ (เช่น โมเดลใบหน้าตอนลงทะเบียน) จึงถูกเก็บไว้ใช้ครั้งต่อไป
// (การอัปเดตเวอร์ชันยังรอผู้ใช้หรือจังหวะที่ปลอดภัยเหมือนเดิม ดู lib/updates.js)
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

// ---------- Web Push ----------
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

if (import.meta.env.VITE_USE_EMULATORS !== "true" && firebaseConfig.apiKey) {
  try {
    const messaging = getMessaging(initializeApp(firebaseConfig));
    onBackgroundMessage(messaging, (payload) => {
      // ข้อความที่มี notification จะถูกแสดงโดย FCM อัตโนมัติ
      if (payload.notification) return;
      const data = payload.data ?? {};
      self.registration.showNotification(data.title ?? "CWK เช็กอิน", {
        body: data.body ?? "",
        icon: at("icons/icon-192.png"),
        badge: at("icons/badge-72.png"),
        lang: "th",
        data: { link: data.link ?? "" },
      });
    });
  } catch (e) {
    console.warn("ตั้งค่า Web Push ไม่สำเร็จ", e);
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = event.notification.data?.link ?? event.notification.data?.FCM_MSG?.data?.link ?? "";
  // ลิงก์จากเซิร์ฟเวอร์เป็นเส้นทางในแอป เช่น "/s" → แปลงให้อยู่ใต้ที่อยู่ฐานของแอป
  const link = /^https?:/.test(raw) ? raw : new URL(String(raw).replace(/^\//, ""), self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) {
          c.navigate(link);
          return c.focus();
        }
      }
      return self.clients.openWindow(link);
    }),
  );
});
