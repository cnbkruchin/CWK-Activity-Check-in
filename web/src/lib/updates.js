import { ref } from "vue";

export const updateReady = ref(false);
let doUpdate = null;

/** ลงทะเบียน Service Worker และแจ้งเมื่อมีเวอร์ชันใหม่ */
export async function initUpdates() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const { registerSW } = await import("virtual:pwa-register");
  doUpdate = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateReady.value = true;
    },
    onRegisteredSW(_url, reg) {
      // ตรวจเวอร์ชันใหม่ทุก 30 นาที
      if (reg) setInterval(() => reg.update().catch(() => undefined), 30 * 60_000);
    },
  });
}

export function applyUpdate() {
  doUpdate?.(true);
}
