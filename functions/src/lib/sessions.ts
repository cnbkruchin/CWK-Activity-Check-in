import { rtdb } from "./firebase";
import { fail, MSG } from "./errors";
import { ahead } from "./pool";

export interface SessionRec {
  deviceId: string;
  label: string;
  platform: string;
  createdAt: number;
  lastActive: number;
  online: boolean;
}

export function isActiveSession(s: Partial<SessionRec> | null | undefined, now: number, ttlDays: number): boolean {
  if (!s || typeof s.deviceId !== "string") return false;
  const last = typeof s.lastActive === "number" ? s.lastActive : s.createdAt ?? 0;
  return now - last <= ttlDays * 86_400_000;
}

/**
 * ตรวจว่า session ยังใช้งานได้ และเป็นของเครื่องเดียวกัน แล้วอัปเดตเวลาใช้งานล่าสุด
 * คืนงานบันทึกเวลาที่กำลังทำอยู่ ให้ผู้เรียกรอพร้อมกับงานหลัก
 */
export async function assertSession(uid: string, sessionId: unknown, deviceId: unknown): Promise<{ touched: Promise<void> }> {
  if (typeof sessionId !== "string" || typeof deviceId !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(sessionId)) {
    fail("unauthenticated", MSG.sessionInvalid);
  }
  const ref = rtdb.ref(`presence/${uid}/${sessionId}`);
  const snap = await ref.get();
  const s = snap.val() as SessionRec | null;
  if (!s || s.deviceId !== deviceId) fail("unauthenticated", MSG.sessionInvalid);
  return { touched: ahead(ref.update({ lastActive: Date.now() })) };
}

export async function removeAllSessions(uid: string): Promise<void> {
  await rtdb.ref(`presence/${uid}`).remove();
}
