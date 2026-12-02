// Web Push ผ่าน Firebase Cloud Messaging
import { deleteToken, getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { app, useEmulators } from "../firebase";
import { call } from "./api";
import { store } from "./platform";
import { toast } from "./toast";

const KEY = "cwk.fcmToken";

export async function pushSupported() {
  if (useEmulators || !import.meta.env.VITE_FCM_VAPID_KEY) return false;
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return false;
  return isSupported().catch(() => false);
}

/** ขออนุญาตแจ้งเตือนและลงทะเบียน token (iPhone ต้องติดตั้งแอปลงหน้าจอหลักก่อน) */
export async function enablePush() {
  if (!(await pushSupported())) throw new Error("อุปกรณ์/เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน (iPhone ต้องเพิ่มแอปไปยังหน้าจอหลักก่อน)");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("ไม่ได้รับอนุญาตให้แจ้งเตือน");
  const reg = await navigator.serviceWorker.ready;
  const messaging = getMessaging(app);
  const token = await getToken(messaging, { vapidKey: import.meta.env.VITE_FCM_VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) throw new Error("ลงทะเบียนการแจ้งเตือนไม่สำเร็จ");
  await call("registerPushToken", { token });
  store.set(KEY, token);
  onMessage(messaging, (p) => {
    const n = p.notification ?? p.data ?? {};
    toast(`${n.title ?? "แจ้งเตือน"}: ${n.body ?? ""}`, "info", 7000);
  });
  return true;
}

/** ลงทะเบียนอัตโนมัติเมื่อเคยอนุญาตแล้ว */
export async function refreshPush() {
  if (!(await pushSupported())) return;
  if (Notification.permission !== "granted") return;
  try {
    await enablePush();
  } catch {
    /* ignore */
  }
}

export async function unregisterPush() {
  const token = store.get(KEY);
  if (!token) return;
  try {
    await call("unregisterPushToken", { token });
    await deleteToken(getMessaging(app));
  } catch {
    /* ignore */
  }
  store.remove(KEY);
}
