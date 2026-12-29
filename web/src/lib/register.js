// ทะเบียนคุมเกียรติบัตรดีเด่น: การค้นหา ตารางส่งออก และตรวจเลขที่ (ฟังก์ชันล้วน)
import { AWARD_LABEL, awardNote, KINDS } from "./awards.js";
import { codeText } from "./certQr.js";
import { thaiDateShort, thaiDateTime } from "./time.js";

export const STATUS = { valid: "ใช้ได้", revoked: "ยกเลิก" };
const plain = (s) => String(s ?? "").toUpperCase().replace(/[\s-]/g, "");

export function filterRegister(rows, { find = "", kind = "", status = "" } = {}) {
  const q = plain(find);
  return rows
    .filter((r) => (!kind || r.kind === kind) && (!status || r.status === status))
    .filter((r) => !q || [r.certNo, r.code, r.name, awardNote(r), r.approvedByName].some((x) => plain(x).includes(q)))
    .sort((a, b) => a.year - b.year || a.n - b.n);
}
export const countText = (rows) => {
  const off = rows.filter((r) => r.status === "revoked").length;
  return `รวม ${rows.length} ใบ · ใช้ได้ ${rows.length - off} · ยกเลิก ${off} · ${KINDS.map((k) => `${AWARD_LABEL[k]} ${rows.filter((r) => r.kind === k).length}`).join(" · ")}`;
};

/** คอลัมน์ของไฟล์ส่งออก (xlsx = ความกว้างใน Excel, pdf = ความกว้างใน A4 แนวนอน) */
export const COLUMNS = [
  { label: "เลขที่", xlsx: 10, pdf: 38, of: (r) => r.certNo },
  { label: "ผู้รับ", xlsx: 32, pdf: 108, of: (r) => r.name },
  { label: "รายละเอียด", xlsx: 36, pdf: "*", of: (r) => awardNote(r) },
  { label: "รางวัล", xlsx: 34, pdf: 100, of: (r) => r.title },
  { label: "ภาคเรียน", xlsx: 28, pdf: 38, of: (r) => r.semesterLabel.replace("ภาคเรียนที่ ", "").replace(" ปีการศึกษา ", "/") },
  { label: "วันที่มอบ", xlsx: 14, pdf: 46, of: (r) => thaiDateShort(`${r.date}T05:00:00Z`) },
  { label: "ผู้อนุมัติ", xlsx: 28, pdf: 90, of: (r) => r.approvedByName },
  { label: "รหัสตรวจสอบ", xlsx: 18, pdf: 78, of: (r) => codeText(r.code) },
  { label: "สถานะ", xlsx: 40, pdf: 64, of: (r) => (r.status === "revoked" ? `ยกเลิก ${thaiDateShort(r.revokedAt)}${r.revokeReason ? `: ${r.revokeReason}` : ""}` : STATUS.valid) },
];
export const registerSheet = (rows, year) => ({
  name: `ทะเบียน ${year}`,
  widths: [...COLUMNS.map((c) => c.xlsx), 14, 22],
  rows: [[...COLUMNS.map((c) => c.label), "ออกไฟล์ (ครั้ง)", "ออกไฟล์ล่าสุด"], ...rows.map((r) => [...COLUMNS.map((c) => c.of(r)), r.prints ?? 0, r.lastPrintAt ? thaiDateTime(r.lastPrintAt) : ""])],
});
