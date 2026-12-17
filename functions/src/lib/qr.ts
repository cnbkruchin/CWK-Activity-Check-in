import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * โทเค็น QR ลงลายมือชื่อด้วย HMAC-SHA256
 *  - QR กิจกรรม (หมุนทุก rotationSec):  A1.<activityId>.<in|out>.<slot>.<sig>
 *  - QR บัตรนักเรียน (คงที่):            C1.<studentId>.<sig>
 * secret เก็บใน Secret Manager (QR_HMAC_SECRET)
 */

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function sign(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url").slice(0, 27);
}

function safeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function currentSlot(nowMs: number, rotationSec: number): number {
  return Math.floor(nowMs / (rotationSec * 1000));
}

export function signActivityToken(
  secret: string,
  activityId: string,
  kind: "in" | "out",
  slot: number,
): string {
  return `A1.${activityId}.${kind}.${slot}.${sign(secret, `act|${activityId}|${kind}|${slot}`)}`;
}

export type QrVerify =
  | { ok: true; activityId: string; kind: "in" | "out"; slot: number; ageMs: number }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" | "future" };

/** ดึงโทเค็นออกจากข้อความ QR (รองรับทั้งโทเค็นตรง และ URL .../q/<token>) */
export function extractToken(raw: string): string {
  const s = String(raw ?? "").trim();
  const m = s.match(/(?:\/q\/|[?&]t=)([A-Za-z0-9._-]+)/);
  return m ? m[1] : s;
}

export function verifyActivityToken(
  secret: string,
  raw: string,
  nowMs: number,
  rotationSec: number,
  graceSec: number,
): QrVerify {
  const token = extractToken(raw);
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== "A1") return { ok: false, reason: "malformed" };
  const [, activityId, kind, slotStr, sig] = parts;
  if (!ID_RE.test(activityId) || (kind !== "in" && kind !== "out") || !/^\d{1,12}$/.test(slotStr)) {
    return { ok: false, reason: "malformed" };
  }
  const slot = Number(slotStr);
  if (!safeEq(sig, sign(secret, `act|${activityId}|${kind}|${slot}`))) {
    return { ok: false, reason: "bad_signature" };
  }
  const slotStart = slot * rotationSec * 1000;
  const ageMs = nowMs - slotStart;
  if (ageMs < -5000) return { ok: false, reason: "future" };
  if (ageMs > (rotationSec + graceSec) * 1000) return { ok: false, reason: "expired" };
  return { ok: true, activityId, kind, slot, ageMs };
}

export function signCardToken(secret: string, studentId: string): string {
  return `C1.${studentId}.${sign(secret, `card|${studentId}`)}`;
}

export function verifyCardToken(
  secret: string,
  raw: string,
): { ok: true; studentId: string } | { ok: false } {
  const token = extractToken(raw);
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "C1" || !ID_RE.test(parts[1])) return { ok: false };
  if (!safeEq(parts[2], sign(secret, `card|${parts[1]}`))) return { ok: false };
  return { ok: true, studentId: parts[1] };
}

export const QR_REASON_TH: Record<string, string> = {
  malformed: "QR ไม่ใช่ของระบบเช็กอินกิจกรรม",
  bad_signature: "QR ไม่ถูกต้องหรือถูกแก้ไข",
  expired: "QR หมดอายุแล้ว กรุณาสแกน QR ล่าสุดบนจอ",
  future: "เวลาของ QR ไม่ถูกต้อง",
};
