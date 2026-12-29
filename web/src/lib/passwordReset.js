import { call, errorText } from "./api";
import { mailResetLink } from "./state";

/** ส่งทีละชุดเล็ก: ถ้าเน็ตหลุดกลางทาง รหัสชั่วคราวของชุดที่เสร็จแล้วยังอยู่ */
const CHUNK = 10;

/**
 * รีเซ็ตรหัสผ่านของครูที่เลือก → [{ id, ok, name, email, homeroomClasses, password?, mail?, error? }]
 * onProgress(rows) ถูกเรียกทุกครั้งที่เสร็จหนึ่งชุด
 */
export async function resetPasswords(teachers, { email, tempPassword }, onProgress = () => {}) {
  const out = [];
  for (let i = 0; i < teachers.length; i += CHUNK) {
    const part = teachers.slice(i, i + CHUNK);
    try {
      const { rows } = await call("resetTeacherPasswords", { teacherIds: part.map((t) => t.id), email, tempPassword }, { timeout: 180_000 });
      // เซิร์ฟเวอร์ส่งอีเมลไม่สำเร็จ: ลองส่งทางเดียวกับปุ่ม "ลืมรหัสผ่าน" อีกครั้ง
      for (const r of rows.filter((x) => x.mail === "failed")) {
        if (await mailResetLink(r.email).then(() => true, () => false)) Object.assign(r, { mail: "sent", ok: true, error: undefined });
      }
      out.push(...rows);
    } catch (e) {
      out.push(...part.map((t) => ({ id: t.id, ok: false, name: t.name, email: t.email, homeroomClasses: t.homeroomClasses ?? [], error: errorText(e) })));
    }
    onProgress([...out]);
  }
  return out;
}

/** ผลการส่งอีเมลที่แสดงในตารางและรายงาน */
export const mailText = (r) => (r.mail === "sent" ? "ส่งแล้ว" : r.error || (r.mail === "failed" ? "ส่งไม่สำเร็จ" : "-"));
