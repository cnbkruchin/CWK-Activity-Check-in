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
