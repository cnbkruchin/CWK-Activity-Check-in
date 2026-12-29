import { call } from "./api";
import { serverVersion } from "./version";

let at = 0;
/** ถามเวอร์ชันของระบบหลังบ้านใหม่ (ไม่ถี่กว่า maxAge มิลลิวินาที) · แอปที่เปิดค้างไว้จะได้รู้เมื่ออัปเดตเสร็จ */
export async function recheckBackend({ maxAge = 15_000 } = {}) {
  if (Date.now() - at < maxAge) return;
  at = Date.now();
  await call("serverTime", {}, { timeout: 10_000 }).then((r) => (serverVersion.value = r.version ?? null), () => undefined);
}
