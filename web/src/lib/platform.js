// ตรวจระบบปฏิบัติการ เบราว์เซอร์ในแอป LINE และสถานะการติดตั้ง PWA
const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";

export const isIOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/i.test(ua);
export const isLineApp = /\bLine\//i.test(ua);
export const isFacebookApp = /FBAN|FBAV|FB_IAB/i.test(ua);
export const isInAppBrowser = isLineApp || isFacebookApp || /Instagram|MicroMessenger/i.test(ua);
export const isStandalone =
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true);

export function deviceLabel() {
  let os = "คอมพิวเตอร์";
  if (/iPad/.test(ua) || (isIOS && !/iPhone/.test(ua))) os = "iPad";
  else if (/iPhone/.test(ua)) os = "iPhone";
  else if (isAndroid) {
    const m = ua.match(/Android [\d.]+; ([^;)]+)/);
    os = m && !/^K$/.test(m[1].trim()) ? `Android (${m[1].trim()})` : "Android";
  } else if (/Windows/.test(ua)) os = "Windows";
  else if (/Mac OS X/.test(ua)) os = "Mac";
  else if (/CrOS/.test(ua)) os = "Chromebook";
  else if (/Linux/.test(ua)) os = "Linux";
  let br = "เบราว์เซอร์";
  if (isLineApp) br = "LINE";
  else if (/EdgA?\//.test(ua)) br = "Edge";
  else if (/SamsungBrowser/.test(ua)) br = "Samsung Internet";
  else if (/CriOS|Chrome\//.test(ua)) br = "Chrome";
  else if (/FxiOS|Firefox\//.test(ua)) br = "Firefox";
  else if (/Safari\//.test(ua)) br = "Safari";
  return `${os} · ${br}${isStandalone ? " (แอป)" : ""}`;
}

export const platformName = isIOS ? "ios" : isAndroid ? "android" : "desktop";

// เก็บ event สำหรับปุ่ม "ติดตั้งแอป" บน Android/Chrome
let deferredPrompt = null;
const listeners = new Set();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    listeners.forEach((fn) => fn(true));
  });
}
export const canPromptInstall = () => !!deferredPrompt;
export function onInstallAvailable(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export async function promptInstall() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  return outcome === "accepted";
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** ใช้ localStorage อย่างปลอดภัย (บางเบราว์เซอร์/โหมดส่วนตัวอาจใช้ไม่ได้) */
export const store = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ไม่สามารถบันทึกได้ */
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ไม่สามารถลบได้ */
    }
  },
};
