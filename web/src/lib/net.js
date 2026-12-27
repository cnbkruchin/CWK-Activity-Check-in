import { ref } from "vue";

/** เครื่องนี้ต่ออินเทอร์เน็ตอยู่หรือไม่ (ใช้แสดงแถบแจ้งเตือน) */
export const online = ref(typeof navigator === "undefined" || navigator.onLine !== false);
if (typeof window !== "undefined") {
  window.addEventListener("online", () => (online.value = true));
  window.addEventListener("offline", () => (online.value = false));
}
