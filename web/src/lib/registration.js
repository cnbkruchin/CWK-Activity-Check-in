// การลงทะเบียนใบหน้า: นักเรียนแต่ละคนอยู่ในสถานะเดียว ยอดทุกสถานะรวมกันเท่ากับจำนวนนักเรียน
//   ทั้งหมด = ลงทะเบียนแล้ว (อนุมัติแล้ว + รออนุมัติ + ไม่อนุมัติ) + ยังไม่ลงทะเบียน + ไม่ยินยอม
import { classLabel, classSort } from "./labels.js";

export const REG_STATES = ["approved", "pending", "rejected", "none", "declined"];
export const REG_LABEL = { approved: "อนุมัติแล้ว", pending: "รออนุมัติ", rejected: "ไม่อนุมัติ", none: "ยังไม่ลงทะเบียน", declined: "ไม่ยินยอม (ใช้บัตร QR)" };
export const REG_CLASS = { approved: "ok", pending: "warn", rejected: "bad", none: "", declined: "info" };

export function regState(s) {
  const face = s.faceStatus || "none";
  if (face !== "none") return face;
  // ไม่ยินยอมหรือถอนความยินยอม = ใช้บัตร QR ตามสิทธิ์ ไม่ใช่ผู้ที่ต้องตาม
  return s.consent?.declined || (s.consent?.withdrawnAt && s.consent.version) ? "declined" : "none";
}
/**
 * จำนวนผู้ไม่ยินยอมจากการนับที่เซิร์ฟเวอร์ (ผู้ที่ยังไม่มีใบหน้า)
 * refused = เลือกไม่ยินยอม · agreed = เคยยินยอม · waiting = เคยยินยอมและยังไม่ถอน → ที่เหลือคือถอนความยินยอม
 */
export const declinedOf = ({ refused, agreed, waiting }) => (refused ?? 0) + Math.max(0, (agreed ?? 0) - (waiting ?? agreed ?? 0));

/** สิ่งที่ค้างของนักเรียนคนนี้ (ใช้บอกครูว่าต้องตามเรื่องใด) */
export function regNote(s) {
  switch (regState(s)) {
    case "approved": return "";
    case "pending": return "ส่งใบหน้าแล้ว รอครูที่ปรึกษาตรวจ";
    case "rejected": return `ต้องลงทะเบียนใหม่${s.faceNote ? ` · เหตุผล: ${s.faceNote}` : ""}`;
    case "declined": return s.consent?.withdrawnAt ? "ถอนความยินยอมแล้ว" : "เลือกไม่ยินยอม";
    default:
      if (s.consent?.version) return "ยินยอมแล้ว ยังไม่ได้ถ่ายใบหน้า";
      return s.boundDeviceId ? "เข้าสู่ระบบแล้ว ยังไม่ได้ให้ความยินยอม" : "ยังไม่ได้เข้าสู่ระบบ";
  }
}

/** นักเรียนที่ต้องตามให้ดำเนินการเอง: ยังไม่ลงทะเบียน หรือไม่อนุมัติแล้วยังไม่ส่งใหม่ */
export const needsFollow = (s) => ["none", "rejected"].includes(regState(s));

/** รวมยอดจากจำนวนของแต่ละสถานะ */
export function regTotals(n) {
  const v = Object.fromEntries(REG_STATES.map((k) => [k, n[k] ?? 0]));
  const registered = v.approved + v.pending + v.rejected;
  const total = registered + v.none + v.declined;
  const share = (x, d) => (d > 0 ? Math.floor((x / d) * 100) : null);
  return {
    ...v,
    total,
    registered,
    follow: v.none + v.rejected,
    // ผู้ไม่ยินยอมไม่ต้องลงทะเบียน จึงไม่นำมาหาร
    registeredPercent: share(registered, total - v.declined),
    approvedPercent: share(v.approved, total - v.declined),
  };
}
export function regTally(students) {
  const n = {};
  for (const s of students) n[regState(s)] = (n[regState(s)] ?? 0) + 1;
  return regTotals(n);
}

/** ยอดแยกตามห้อง (ห้องที่ไม่มีนักเรียนก็แสดง) */
export function regByClass(students, classIds = []) {
  const by = new Map(classIds.map((c) => [c, []]));
  for (const s of students) (by.get(s.classId) ?? by.set(s.classId, []).get(s.classId)).push(s);
  return [...by].map(([id, list]) => ({ id, ...regTally(list) })).sort((a, b) => classSort(a.id, b.id));
}

/** ไฟล์ Excel: สรุปรายห้อง รายชื่อที่ต้องติดตาม และรายชื่อทั้งหมด */
export function regSheets(students, advisors = {}) {
  const line = (label, who, t) => [label, who, t.total, t.registered, t.registeredPercent ?? "", t.none, t.approved, t.pending, t.rejected, t.declined];
  const person = (s) => [classLabel(s.classId), s.number, s.studentId, s.fullName, REG_LABEL[regState(s)], regNote(s)];
  const head = ["ห้อง", "เลขที่", "รหัสนักเรียน", "ชื่อ-สกุล", "สถานะ", "รายละเอียด"];
  const widths = [8, 7, 13, 30, 22, 46];
  return [
    {
      name: "สรุปรายห้อง",
      widths: [10, 40, 10, 14, 12, 16, 12, 12, 12, 22],
      rows: [
        ["ห้อง", "ครูที่ปรึกษา", "นักเรียน", "ลงทะเบียนแล้ว", "ร้อยละ", "ยังไม่ลงทะเบียน", "อนุมัติแล้ว", "รออนุมัติ", "ไม่อนุมัติ", "ไม่ยินยอม (ใช้บัตร QR)"],
        ...regByClass(students).map((c) => line(classLabel(c.id), advisors[c.id] ?? "", c)),
        line("รวม", "", regTally(students)),
      ],
    },
    { name: "ต้องติดตาม", widths, rows: [head, ...students.filter(needsFollow).map(person)] },
    { name: "ทั้งหมด", widths, rows: [head, ...students.map(person)] },
  ];
}
