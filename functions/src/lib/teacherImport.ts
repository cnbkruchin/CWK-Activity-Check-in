import type { Role } from "./settings";
import { arabicDigits } from "./validate";

/**
 * แปลงข้อมูลครูจากไฟล์ Excel (ใช้ร่วมกับฟอร์มเพิ่มครู) ไม่มีการเรียกฐานข้อมูล จึงทดสอบแบบ unit ได้
 */

export const MAX_HOMEROOM_CLASSES = 6;
export const MAX_ADVISORS_PER_CLASS = 4;

const ROLE_ALIASES: Record<string, Role> = {
  homeroom: "homeroom",
  ครูที่ปรึกษา: "homeroom",
  ที่ปรึกษา: "homeroom",
  ครูประจำชั้น: "homeroom",
  ประจำชั้น: "homeroom",
  activity_owner: "activity_owner",
  ครูผู้รับผิดชอบกิจกรรม: "activity_owner",
  ผู้รับผิดชอบกิจกรรม: "activity_owner",
  ครูกิจกรรม: "activity_owner",
  affairs: "affairs",
  ฝ่ายกิจการนักเรียน: "affairs",
  กิจการนักเรียน: "affairs",
  executive: "executive",
  ผู้บริหาร: "executive",
  admin: "admin",
  ผู้ดูแลระบบ: "admin",
};

const splitList = (v: unknown): string[] =>
  (Array.isArray(v) ? v.map(String) : String(v ?? "").split(/[,;\n、]+/))
    .map((s) => s.trim())
    .filter(Boolean);

/** "ครูที่ปรึกษา, ผู้บริหาร" หรือ ["homeroom"] → บทบาท */
export function parseRoles(v: unknown): { roles: Role[]; unknown: string[] } {
  const roles: Role[] = [];
  const unknown: string[] = [];
  for (const raw of splitList(v)) {
    const role = ROLE_ALIASES[raw.toLowerCase().replace(/\s+/g, "")] ?? ROLE_ALIASES[raw.replace(/\s+/g, "")];
    if (!role) unknown.push(raw);
    else if (!roles.includes(role)) roles.push(role);
  }
  return { roles, unknown };
}

/** "ม.1/1", "ม1/1", "1/1", "m1-1", "ม.๑/๑", "มัธยมศึกษาปีที่ 1/1" → "m1-1" */
export function parseClassId(raw: string): string | null {
  const s = arabicDigits(raw).trim().toLowerCase().replace(/\s+/g, "");
  const m = s.match(/^(?:ม\.?|m|มัธยมศึกษาปีที่|มัธยม)?([1-6])[/-](\d{1,2})$/);
  if (!m) return null;
  const room = Number(m[2]);
  if (room < 1 || room > 20) return null;
  return `m${m[1]}-${room}`;
}

/** รายการห้องคั่นด้วยจุลภาค/บรรทัดใหม่ (รองรับเว้นวรรคระหว่างห้อง เช่น "ม.1/1 ม.1/2") */
export function parseClassList(v: unknown): { classIds: string[]; invalid: string[] } {
  const parts = Array.isArray(v) ? v.map(String) : arabicDigits(v).split(/[,;\n、]+|(?<=\d)\s+(?=(?:ม\.?|m)?\s*[1-6]\s*[/-])/i);
  const classIds: string[] = [];
  const invalid: string[] = [];
  for (const raw of parts.map((s) => s.trim()).filter(Boolean)) {
    const id = parseClassId(raw);
    if (!id) invalid.push(raw);
    else if (!classIds.includes(id)) classIds.push(id);
  }
  return { classIds, invalid };
}

/** เบอร์โทรศัพท์: เก็บเฉพาะตัวเลข (และ + นำหน้า) ยาว 9–15 หลัก หรือค่าว่าง */
export function normalizePhone(v: unknown): string | null {
  const raw = String(v ?? "").trim();
  if (!raw) return "";
  const digits = raw.replace(/[\s\-().]/g, "");
  if (!/^\+?\d{9,15}$/.test(digits)) return null;
  return digits;
}

export interface TeacherRowInput {
  name?: unknown;
  email?: unknown;
  roles?: unknown;
  homeroomClasses?: unknown;
  phone?: unknown;
  department?: unknown;
  position?: unknown;
}

export interface ParsedTeacherRow {
  name: string;
  email: string;
  /** null = ช่องว่าง (ครูเดิม: คงค่าเดิม · ครูใหม่: ใช้ค่าเริ่มต้น) */
  roles: Role[] | null;
  homeroomClasses: string[] | null;
  phone: string | null;
  department: string | null;
  position: string | null;
}

const text = (v: unknown, label: string, max: number): string | null => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (s.length > max) throw new Error(`${label}ยาวเกิน ${max} ตัวอักษร`);
  return s;
};

/** ตรวจหนึ่งแถว โยน Error ข้อความภาษาไทยเมื่อข้อมูลผิด */
export function parseTeacherRow(r: TeacherRowInput): ParsedTeacherRow {
  const name = text(r.name, "ชื่อ-สกุล", 120);
  if (!name) throw new Error("ไม่มีชื่อ-สกุล");
  const email = String(r.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new Error("อีเมลไม่ถูกต้อง");

  let roles: Role[] | null = null;
  if (splitList(r.roles).length) {
    const p = parseRoles(r.roles);
    if (p.unknown.length) throw new Error(`ไม่รู้จักบทบาท: ${p.unknown.join(", ")}`);
    roles = p.roles;
  }
  let homeroomClasses: string[] | null = null;
  if (splitList(r.homeroomClasses).length) {
    const c = parseClassList(r.homeroomClasses);
    if (c.invalid.length) throw new Error(`ห้องไม่ถูกต้อง: ${c.invalid.join(", ")} (ใช้รูปแบบ ม.1/1)`);
    if (c.classIds.length > MAX_HOMEROOM_CLASSES) throw new Error(`เป็นครูที่ปรึกษาได้ไม่เกิน ${MAX_HOMEROOM_CLASSES} ห้อง`);
    homeroomClasses = c.classIds;
    // ระบุห้องที่ปรึกษา = เป็นครูที่ปรึกษา
    if (roles && !roles.includes("homeroom")) roles = ["homeroom", ...roles];
  }

  const phone = normalizePhone(r.phone);
  if (phone === null) throw new Error("เบอร์โทรศัพท์ไม่ถูกต้อง");
  return {
    name,
    email,
    roles,
    homeroomClasses,
    phone: phone || null,
    department: text(r.department, "กลุ่มสาระ/ฝ่าย", 100),
    position: text(r.position, "ตำแหน่ง", 100),
  };
}

/** บทบาทและห้องที่ปรึกษาหลังรวมกับข้อมูลเดิม (ช่องว่าง = คงค่าเดิม) */
export function mergeTeacherRow(
  row: ParsedTeacherRow,
  prev: { roles?: Role[]; homeroomClasses?: string[] } | null,
): { roles: Role[]; homeroomClasses: string[] } {
  // ระบุบทบาทใหม่โดยไม่มีครูที่ปรึกษา และไม่ได้ระบุห้อง = เลิกเป็นครูที่ปรึกษา
  const dropHomeroom = row.roles !== null && !row.roles.includes("homeroom");
  let homeroomClasses = row.homeroomClasses ?? (dropHomeroom ? [] : prev?.homeroomClasses ?? []);
  let roles: Role[] = row.roles ?? prev?.roles ?? (homeroomClasses.length ? ["homeroom"] : ["activity_owner"]);
  if (homeroomClasses.length && !roles.includes("homeroom")) roles = ["homeroom", ...roles];
  if (!roles.includes("homeroom")) homeroomClasses = [];
  if (!roles.length) roles = ["activity_owner"];
  return { roles, homeroomClasses };
}
