import { ref } from "vue";
import { dialogs } from "./dialog";
import { fetchLatest, RELEASE } from "./version";

export const updateReady = ref(false);
/** เลขเวอร์ชันที่รอติดตั้ง ("" = ยังไม่ทราบ) */
export const nextVersion = ref("");
let doUpdate = null;
let currentRoute = null;
let registration = null;
let applying = false;
let needReload = false; // แท็บอื่นอัปเดต Service Worker ไปแล้ว แท็บนี้ยังรอจังหวะโหลดใหม่

/**
 * โหลดเวอร์ชันใหม่เองได้เมื่อไม่มีงานค้าง: ไม่ใช่หน้าฟอร์ม/กล้อง/จอ QR (meta.busy) ไม่ใช่ iPad ส่วนกลาง
 * ไม่มีกล่องถามเปิดอยู่ และไม่ได้กำลังพิมพ์ ถ้ายังไม่ปลอดภัยจะแสดงปุ่ม "อัปเดตเลย" แล้วรอเปลี่ยนหน้าครั้งถัดไป
 */
function safeToReload() {
  const r = currentRoute?.();
  if (!r || r.meta.busy || r.meta.kiosk || dialogs.length) return false;
  return ![...document.querySelectorAll("input, textarea")].some((el) => el.type !== "checkbox" && el.type !== "radio" && el.type !== "date" && el.value);
}

export function applyUpdate() {
  if (applying) return;
  applying = true;
  if (needReload) return location.reload();
  doUpdate?.(true);
  // เผื่อ Service Worker ไม่ตอบ: เปิดปุ่มให้กดใหม่ได้
  setTimeout(() => (applying = false), 8000);
}
const tryApply = () => updateReady.value && safeToReload() && applyUpdate();

function announce() {
  updateReady.value = true;
  fetchLatest().then((v) => (nextVersion.value = v && v.version !== RELEASE.version ? v.version : ""));
}

/** ตรวจหาเวอร์ชันใหม่เดี๋ยวนี้ (ปกติตรวจเองทุก 30 นาที) */
export async function checkForUpdate() {
  if (updateReady.value) return applyUpdate();
  await registration?.update().catch(() => undefined);
}

/** ลงทะเบียน Service Worker และใช้เวอร์ชันใหม่ทันทีที่ปลอดภัย */
export async function initUpdates(router) {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  currentRoute = () => router.currentRoute.value;
  router.afterEach(() => setTimeout(tryApply, 0));
  const { registerSW } = await import("virtual:pwa-register");
  doUpdate = registerSW({
    immediate: true,
    onNeedRefresh() {
      announce();
      tryApply();
    },
    onNeedReload() {
      if (applying || safeToReload()) return location.reload();
      needReload = true;
      announce();
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      registration = reg;
      const check = () => navigator.onLine && reg.update().catch(() => undefined);
      setInterval(check, 30 * 60_000);
      // แอปที่ติดตั้งบนหน้าจอโฮมมักถูกพักไว้หลายวัน ตรวจเวอร์ชันใหม่ทุกครั้งที่กลับมาเปิด (ห่างกันอย่างน้อย 5 นาที)
      let last = Date.now();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible" || Date.now() - last < 5 * 60_000) return;
        last = Date.now();
        check();
      });
    },
  });
}

/**
 * ไฟล์ของหน้าที่เปิดไม่มีบนเซิร์ฟเวอร์แล้ว (มีการติดตั้งเวอร์ชันใหม่ระหว่างที่เปิดแอปค้างไว้)
 * → ใช้เวอร์ชันใหม่แล้วเปิดหน้านั้นอีกครั้ง · ไม่ทำซ้ำหน้าเดิมภายใน 1 นาที กันการโหลดวน
 */
export async function recoverMissingChunk(path) {
  if (!navigator.onLine) return false;
  const key = `cwk.reload:${path}`;
  try {
    if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 60_000) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return false;
  }
  await registration?.update().catch(() => undefined);
  const waiting = registration?.waiting ?? registration?.installing;
  if (waiting) {
    await new Promise((resolve) => {
      navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true });
      const skip = () => waiting.state === "installed" && waiting.postMessage({ type: "SKIP_WAITING" });
      waiting.addEventListener("statechange", skip);
      skip();
      setTimeout(resolve, 15_000);
    });
  }
  location.assign(path);
  return true;
}
