// สร้างไฟล์ functions/.secret.local (HMAC secret สำหรับ Emulator) ถ้ายังไม่มี
import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const path = new URL("../functions/.secret.local", import.meta.url);
if (!existsSync(path)) {
  writeFileSync(path, `QR_HMAC_SECRET=${randomBytes(48).toString("base64url")}\n`, { mode: 0o600 });
  console.log("สร้าง functions/.secret.local สำหรับ Emulator แล้ว");
}
