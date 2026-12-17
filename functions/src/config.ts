import { setGlobalOptions } from "firebase-functions/v2";
import { defineBoolean, defineSecret, defineString } from "firebase-functions/params";
import type { CallableOptions } from "firebase-functions/v2/https";

/** ภูมิภาคใกล้ประเทศไทยที่สุด (สิงคโปร์) */
export const REGION = "asia-southeast1";

/** HMAC secret สำหรับ QR กิจกรรม/บัตรนักเรียน (เก็บใน Secret Manager) */
export const QR_SECRET = defineSecret("QR_HMAC_SECRET");

/** อีเมลผู้ดูแลระบบคนแรก ใช้สร้างบัญชี admin อัตโนมัติเมื่อยังไม่มีครูในระบบ */
export const BOOTSTRAP_ADMIN_EMAIL = defineString("BOOTSTRAP_ADMIN_EMAIL", {
  default: "",
  description: "อีเมล Google ของผู้ดูแลระบบคนแรก",
});

/** URL ของเว็บแอป (ใช้สร้างลิงก์ใน QR และการแจ้งเตือน) */
export const APP_URL = defineString("APP_URL", {
  default: "",
  description: "เช่น https://<project-id>.web.app",
});

/** บังคับ App Check (ตั้ง false ได้เฉพาะตอนทดสอบใน Emulator ผ่าน .env.local) */
export const ENFORCE_APP_CHECK = defineBoolean("ENFORCE_APP_CHECK", {
  default: true,
  description: "บังคับตรวจ App Check ใน Callable Functions",
});

setGlobalOptions({ region: REGION, maxInstances: 30 });

export function callOpts(extra: Partial<CallableOptions> = {}): CallableOptions {
  return {
    region: REGION,
    enforceAppCheck: ENFORCE_APP_CHECK,
    memory: "256MiB",
    timeoutSeconds: 60,
    ...extra,
  };
}
