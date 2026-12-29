import { applicationDefault, getApp } from "firebase-admin/app";
import { logger } from "firebase-functions/v2";

/**
 * คำสั่งของ Firebase Authentication ที่ Admin SDK ไม่มีให้:
 * สั่งให้ Firebase ส่งอีเมลเอง (SDK สร้างได้แค่ลิงก์) และดูเวลาที่เปลี่ยนรหัสผ่านล่าสุด
 */
export class IdentityError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function identity<T>(method: "sendOobCode" | "lookup", body: Record<string, unknown>, headers: Record<string, string> = {}): Promise<T> {
  const local = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const base = local ? `http://${local}/identitytoolkit.googleapis.com` : "https://identitytoolkit.googleapis.com";
  const token = local ? "owner" : (await applicationDefault().getAccessToken()).access_token;
  const project = getApp().options.projectId ?? process.env.GCLOUD_PROJECT;
  const res = await fetch(`${base}/v1/projects/${project}/accounts:${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  // ข้อความของ Google เป็นรหัส บางครั้งมีคำอธิบายต่อท้าย เช่น "QUOTA_EXCEEDED : Exceeded daily quota…"
  if (!res.ok) throw new IdentityError(String(json.error?.message ?? `HTTP_${res.status}`).split(/[\s:]/)[0]);
  return json;
}

const BAD_CONTINUE_URL = ["UNAUTHORIZED_DOMAIN", "INVALID_CONTINUE_URI", "MISSING_CONTINUE_URI"];

/** ให้ Firebase ส่งอีเมลลิงก์ตั้งรหัสผ่านใหม่ (ภาษาไทย) · continueUrl = หน้าที่กลับมาหลังตั้งรหัสเสร็จ */
export async function sendPasswordResetMail(email: string, continueUrl: string | null): Promise<void> {
  const send = (url: string | null) => identity("sendOobCode", { requestType: "PASSWORD_RESET", email, ...(url ? { continueUrl: url } : {}) }, { "X-Firebase-Locale": "th" });
  try {
    await send(continueUrl);
  } catch (e) {
    // โดเมนของแอปยังไม่อยู่ในรายการที่ Firebase อนุญาต: ส่งแบบไม่มีลิงก์กลับ ดีกว่าไม่ได้ส่ง
    if (!continueUrl || !(e instanceof IdentityError && BAD_CONTINUE_URL.includes(e.code))) throw e;
    logger.warn("ลิงก์กลับเข้าแอปใช้ไม่ได้ ส่งอีเมลโดยไม่มีลิงก์กลับ", { code: e.code });
    await send(null);
  }
}

/** เวลาที่ตั้งรหัสผ่านล่าสุด (ms) */
export async function passwordUpdatedAt(uid: string): Promise<number | null> {
  const r = await identity<{ users?: { passwordUpdatedAt?: number | string }[] }>("lookup", { localId: [uid] });
  return Number(r.users?.[0]?.passwordUpdatedAt) || null;
}

/** ข้อความภาษาไทยเมื่อส่งอีเมลไม่สำเร็จ */
export function mailErrorText(e: unknown): string {
  const code = e instanceof IdentityError ? e.code : "";
  if (/EXCEED|QUOTA|TOO_MANY/.test(code)) return "ส่งอีเมลครบจำนวนที่ Firebase กำหนดแล้ว ลองใหม่ภายหลัง";
  if (/OPERATION_NOT_ALLOWED|PASSWORD_LOGIN_DISABLED/.test(code)) return "ยังไม่ได้เปิดการเข้าสู่ระบบด้วยอีเมล/รหัสผ่านใน Firebase";
  if (/INVALID_EMAIL|EMAIL_NOT_FOUND/.test(code)) return "อีเมลนี้ใช้ไม่ได้";
  return "ส่งอีเมลไม่สำเร็จ";
}
