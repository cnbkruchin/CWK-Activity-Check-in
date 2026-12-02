import { reactive } from "vue";

export const toasts = reactive([]);
let seq = 0;

/** แสดงข้อความแจ้งเตือนสั้น ๆ (type: ok | bad | info | warn) */
export function toast(message, type = "info", ms = 4000) {
  const id = ++seq;
  toasts.push({ id, message, type });
  setTimeout(() => {
    const i = toasts.findIndex((t) => t.id === id);
    if (i >= 0) toasts.splice(i, 1);
  }, ms);
}

/** กล่องยืนยัน/ถามเหตุผล (ใช้ dialog ของเบราว์เซอร์เพื่อให้ทำงานได้ทุกอุปกรณ์) */
export function askReason(message, { min = 3 } = {}) {
  const v = window.prompt(`${message}\n(ต้องระบุเหตุผล)`);
  if (v === null) return null;
  const t = v.trim();
  if (t.length < min) {
    toast(`กรุณาระบุเหตุผลอย่างน้อย ${min} ตัวอักษร`, "warn");
    return null;
  }
  return t;
}

export function confirmBox(message) {
  return window.confirm(message);
}
