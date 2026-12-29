// QR และรหัสตรวจสอบบนเกียรติบัตรดีเด่น (ฟังก์ชันล้วน ใช้ได้ทั้งภาพตัวอย่างและ PDF)
import QRCode from "qrcode";

/** รหัส 12 ตัว แบ่งกลุ่มละ 4 ให้อ่านและพิมพ์ตามได้ง่าย */
export const codeText = (code) => String(code).match(/.{1,4}/g).join("-");
/** รหัสที่ผู้ใช้พิมพ์หรือได้จากลิงก์ → 12 ตัว หรือ null (กติกาเดียวกับ readCode ใน functions/src/lib/certRegister.ts) */
export function readCode(v) {
  const s = String(v ?? "").toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(s) ? s : null;
}

const QUIET = 3; // ขอบขาวรอบ QR (ช่อง)
/** แผ่นพื้นขาว w × h พอยท์ มี QR อยู่ด้านบนกว้างเต็มแผ่น · พื้นขาวทำให้สแกนได้แม้ภาพฟอร์มมีลวดลาย */
export function qrPanel(url, w, h) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: "M" });
  const n = modules.size;
  let d = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!modules.get(y, x)) continue;
      let end = x;
      while (end + 1 < n && modules.get(y, end + 1)) end++;
      d += `M${x} ${y}h${end - x + 1}v1h${x - end - 1}z`;
      x = end;
    }
  }
  const k = w / (n + QUIET * 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="4" fill="#ffffff"/><path transform="translate(${QUIET * k} ${QUIET * k}) scale(${k})" d="${d}" fill="#1f1a24"/></svg>`;
}
