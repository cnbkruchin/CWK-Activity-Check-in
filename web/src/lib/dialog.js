import { reactive } from "vue";

/** กล่องถามยืนยัน/กรอกข้อความของแอป (แสดงโดย components/DialogHost.vue) ทุกฟังก์ชันคืน Promise */
export const dialogs = reactive([]);
let seq = 0;

const open = (d) => new Promise((resolve) => dialogs.push({ id: ++seq, okText: "ตกลง", ...d, resolve }));

export function closeDialog(d, value) {
  const i = dialogs.findIndex((x) => x.id === d.id);
  if (i >= 0) dialogs.splice(i, 1);
  d.resolve(value);
}

/** ยืนยันก่อนทำ → true/false */
export const confirmBox = (message, { title = "ยืนยันการทำรายการ", okText = "ยืนยัน", cancelText = "ยกเลิก", danger = false } = {}) => open({ kind: "confirm", title, message, okText, cancelText, danger });

/** แจ้งให้ทราบ (มีปุ่มเดียว) */
export const alertBox = (message, { title = "แจ้งให้ทราบ" } = {}) => open({ kind: "alert", title, message });

/**
 * ฟอร์มสั้นในกล่องเดียว → { key: ค่า } หรือ null เมื่อยกเลิก
 * fields: [{ key, label, value, type, inputmode, placeholder, multiline, options: [{ value, label }], hint, validate(v) → ข้อความผิดพลาดหรือค่าว่าง }]
 */
export const askForm = (message, fields, { title = "กรอกข้อมูล", okText = "บันทึก", cancelText = "ยกเลิก", danger = false } = {}) => open({ kind: "form", title, message, fields, okText, cancelText, danger });

/** กรอกข้อความ 1 ช่อง → ข้อความ หรือ null เมื่อยกเลิก */
export async function askText(message, { title, okText = "ตกลง", danger, ...field } = {}) {
  const r = await askForm(message, [{ key: "v", label: "", ...field }], { title, okText, danger });
  return r && r.v;
}

/** ช่องเหตุผล (บันทึกในประวัติการใช้งานระบบ) */
export const reasonField = (min = 3) => ({
  key: "reason",
  label: "เหตุผล",
  multiline: true,
  validate: (v) => (v.length < min ? `กรุณาระบุเหตุผลอย่างน้อย ${min} ตัวอักษร` : ""),
});

/** ถามเหตุผล → ข้อความ หรือ null เมื่อยกเลิก */
export async function askReason(message, { min = 3, title = "ระบุเหตุผล", okText = "ยืนยัน", cancelText, danger } = {}) {
  const r = await askForm(message, [reasonField(min)], { title, okText, cancelText, danger });
  return r && r.reason;
}
