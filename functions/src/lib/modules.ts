import type { CheckMode } from "./activity";
import { fail } from "./errors";
import { getSettings, type AppSettings } from "./settings";

/**
 * โมดูลที่ผู้ดูแลระบบเปิด/ปิดได้ แต่ละโมดูลเป็นอิสระจากกัน (คำอธิบายที่แสดงบนหน้าเว็บอยู่ที่ web/src/lib/moduleList.js)
 * ส่วนที่ไม่อยู่ในรายการนี้เป็นแกนหลัก เปิดเสมอ: บัญชีผู้ใช้ กิจกรรม เช็กอินด้วยบัตร QR ชั่วโมง คะแนน และรายงาน
 *
 * ปิดโมดูล = ไม่รับงานใหม่ของโมดูลนั้น ข้อมูลเดิมอยู่ครบและกลับมาใช้ต่อได้เมื่อเปิด
 * สิ่งที่ทำได้เสมอแม้ปิดอยู่: ถอนความยินยอม ยกเลิก/ลบรายการที่ผิด ตรวจสอบเกียรติบัตร และส่งคิวที่ค้างใน iPad
 */
export const MODULE_LABEL = {
  face: "ยืนยันตัวตนด้วยใบหน้า",
  kiosk: "iPad ส่วนกลาง",
  requests: "ครูขอจัดกิจกรรม",
  leaves: "ใบลาและคำร้อง",
  followUp: "ประเมินและรายงานผลกิจกรรม",
  merit: "บันทึกความดี",
  contest: "การประกวดดีเด่น",
  certificates: "เกียรติบัตร",
  groups: "กลุ่มนักเรียน",
  led: "จอ LED",
  behaviorExport: "ส่งออกคะแนนพฤติกรรม",
  dailyReport: "รายงานประจำวันอัตโนมัติ",
} as const;
export type ModuleId = keyof typeof MODULE_LABEL;
export const MODULE_IDS = Object.keys(MODULE_LABEL) as ModuleId[];

type WithModules = Pick<AppSettings, "modules">;

/** ไม่เคยตั้งค่า = เปิด (โรงเรียนที่อัปเดตจากรุ่นก่อนใช้งานได้เหมือนเดิม) */
export const isOn = (s: WithModules, id: ModuleId): boolean => s.modules?.[id] !== false;
export const moduleOn = async (id: ModuleId): Promise<boolean> => isOn(await getSettings(), id);

export async function requireModule(id: ModuleId): Promise<void> {
  if (!(await moduleOn(id))) fail("failed-precondition", `โรงเรียนปิดใช้งาน “${MODULE_LABEL[id]}” อยู่ ติดต่อผู้ดูแลระบบหากต้องการใช้`, { code: "module_off", module: id });
}

/**
 * รูปแบบเช็กอินที่ใช้ได้จริงตอนนี้ · A/B ต้องใช้ใบหน้า D ต้องใช้ iPad
 * ถ้าโมดูลที่ปิดทำให้ใช้บางรูปแบบไม่ได้ ให้ครูสแกนบัตร QR (C) แทนเสมอ นักเรียนจึงมีทางเช็กอินทุกกิจกรรม
 */
export function usableModes(modes: CheckMode[], s: WithModules): CheckMode[] {
  const out = modes.filter((m) => (m === "A" || m === "B" ? isOn(s, "face") : m === "D" ? isOn(s, "kiosk") : true));
  return out.length === modes.length || out.includes("C") ? out : [...out, "C"];
}
