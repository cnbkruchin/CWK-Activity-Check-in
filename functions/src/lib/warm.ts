import type { CallableRequest } from "firebase-functions/v2/https";
import { getSettings } from "./settings";

/**
 * เตรียมเซิร์ฟเวอร์ให้พร้อมก่อนผู้ใช้กดจริง
 * ฟังก์ชันที่ไม่มีคนใช้สักพักจะถูกพัก ครั้งแรกจึงต้องรอเปิดเครื่องหลายวินาที
 * แอปเรียกด้วย { warm: true } ตอนเปิดหน้าเช็กอิน (ไม่อ่านหรือเปลี่ยนข้อมูลของใคร มีเพียงต่อฐานข้อมูลและจำค่าตั้งค่าไว้)
 */
export const isWarmUp = (req: CallableRequest): boolean => (req.data as { warm?: unknown } | null)?.warm === true;

export async function warmUp(): Promise<{ ok: true; warm: true }> {
  await getSettings();
  return { ok: true, warm: true };
}
