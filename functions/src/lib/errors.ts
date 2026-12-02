import { HttpsError, type FunctionsErrorCode } from "firebase-functions/v2/https";

/** โยนข้อผิดพลาดพร้อมข้อความภาษาไทยที่แสดงให้ผู้ใช้เห็นได้ทันที */
export function fail(
  code: FunctionsErrorCode,
  message: string,
  details?: Record<string, unknown>,
): never {
  throw new HttpsError(code, message, details);
}

export const MSG = {
  unauthenticated: "กรุณาเข้าสู่ระบบก่อนใช้งาน",
  forbidden: "คุณไม่มีสิทธิ์ทำรายการนี้",
  notFound: "ไม่พบข้อมูลที่ต้องการ",
  invalid: "ข้อมูลที่ส่งมาไม่ถูกต้อง",
  sessionInvalid: "เซสชันนี้หมดอายุหรือถูกออกจากระบบแล้ว กรุณาเข้าสู่ระบบใหม่",
  studentInactive: "บัญชีนักเรียนนี้ไม่อยู่ในสถานะใช้งาน กรุณาติดต่อครูประจำชั้น",
};
