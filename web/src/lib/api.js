import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import { forgetAll } from "./remember";

/** คำสั่งที่ไม่เปลี่ยนรายชื่อห้อง ครู หรือภาคเรียน นอกจากนี้ถือว่าข้อมูลอาจเปลี่ยน */
const READ_ONLY = /^(get|preview|check|verify|server|register|resolveLogin|renew|kiosk)/;

const GENERIC = {
  "functions/unavailable": "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่",
  "functions/deadline-exceeded": "เซิร์ฟเวอร์ตอบสนองช้าเกินไป กรุณาลองใหม่",
  "functions/internal": "เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง",
  "functions/unauthenticated": "กรุณาเข้าสู่ระบบใหม่",
};

/** ข้อผิดพลาดจาก Cloud Functions พร้อมข้อความภาษาไทยที่แสดงผู้ใช้ได้ทันที */
export class ApiError extends Error {
  constructor(message, code, details) {
    super(message);
    this.code = code;
    this.details = details ?? null;
  }
}

function thaiMessage(e) {
  const code = e?.code ?? "";
  // Firebase JS SDK ต่อท้ายรหัส HTTP เช่น " [400]" ตัดออกก่อนแสดงผู้ใช้
  const msg = String(e?.message ?? "").replace(/\s*\[\d{3}\]$/, "");
  const isThai = /[\u0E00-\u0E7F]/.test(msg);
  if (isThai) return msg;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "ไม่มีการเชื่อมต่ออินเทอร์เน็ต";
  return GENERIC[code] ?? "ดำเนินการไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
}

/** เรียก Callable Function · timeout นับรวมขั้นตรวจความปลอดภัย (App Check) ที่ SDK ไม่จับเวลาให้ */
export async function call(name, data = {}, { timeout = 120_000 } = {}) {
  let timer;
  const tooLong = new Promise((_, reject) => {
    timer = setTimeout(() => reject({ code: "functions/deadline-exceeded" }), timeout);
  });
  try {
    const res = await Promise.race([httpsCallable(functions, name, { timeout })(data), tooLong]);
    return res.data;
  } catch (e) {
    throw new ApiError(thaiMessage(e), e?.code ?? "unknown", e?.details);
  } finally {
    clearTimeout(timer);
    if (!READ_ONLY.test(name) && !data?.warm) forgetAll(); // รวมกรณีผิดพลาด ข้อมูลบางส่วนอาจบันทึกไปแล้ว
  }
}

export function errorText(e) {
  if (e instanceof ApiError) return e.message;
  return thaiMessage(e);
}
