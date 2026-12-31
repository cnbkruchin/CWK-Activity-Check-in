export const ROLE_LABEL = {
  student: "นักเรียน",
  homeroom: "ครูที่ปรึกษา",
  activity_owner: "ครูผู้รับผิดชอบกิจกรรม",
  affairs: "ฝ่ายกิจการนักเรียน",
  executive: "ผู้บริหาร",
  admin: "ผู้ดูแลระบบ",
  kiosk: "iPad ส่วนกลาง",
};
export const TEACHER_ROLES = ["homeroom", "activity_owner", "affairs", "executive", "admin"];
/** สิ่งที่แต่ละบทบาททำได้ (แสดงในฟอร์มบัญชีครู) */
export const ROLE_DESC = {
  homeroom: "ดูการเข้าร่วมกิจกรรม ชั่วโมง และคะแนนของนักเรียนในห้องที่ปรึกษา อนุมัติใบหน้า ใบลา และการย้ายเครื่อง",
  activity_owner: "ดูแลกิจกรรมที่ตนรับผิดชอบ: เปิดจอ QR สแกนบัตร เช็กอินแทน ติดตามการเข้าร่วมสด",
  affairs: "สร้าง/แก้ไขกิจกรรม ภาคเรียนและเกณฑ์ พิจารณาคำร้อง ปรับชั่วโมง/คะแนน ดูผลทั้งโรงเรียน",
  executive: "ดูแดชบอร์ดและรายงานทั้งโรงเรียน (อ่านอย่างเดียว)",
  admin: "จัดการบัญชีครู นักเรียน iPad การตั้งค่าระบบ และดูประวัติการใช้งานระบบ",
};
/** สถานะรายกิจกรรมในตารางการเข้าร่วม (สัญลักษณ์สั้น + สี) */
export const ACTIVITY_STATE_MARK = {
  attended: { mark: "✓", cls: "ok" },
  remedied: { mark: "ซ", cls: "ok" },
  partial: { mark: "◐", cls: "warn" },
  no_checkout: { mark: "!", cls: "warn" },
  absent: { mark: "✗", cls: "bad" },
  leave: { mark: "ล", cls: "info" },
  fraud: { mark: "⛔", cls: "bad" },
  upcoming: { mark: "·", cls: "" },
};
export const POINT_SOURCE_LABEL = {
  attendance: "เข้าร่วมกิจกรรม",
  ontime_bonus: "โบนัสตรงเวลา",
  streak_bonus: "โบนัสต่อเนื่อง",
  merit: "บันทึกความดี",
  manual: "ครูปรับคะแนน",
  reversal: "หักคืน",
  correction: "ปรับตามคะแนนกิจกรรมที่แก้ไข",
};

export const STATUS_LABEL = {
  pass: "ผ่าน",
  pass_remedial: "ผ่าน (ซ่อม)",
  at_risk: "เสี่ยง",
  fail: "ไม่ผ่าน",
  in_progress: "ยังไม่มีผล",
};
export const STATUS_CLASS = {
  pass: "ok",
  pass_remedial: "ok",
  at_risk: "warn",
  fail: "bad",
  in_progress: "info",
};

export const ACTIVITY_STATE_LABEL = {
  attended: "ผ่าน",
  remedied: "ผ่าน (ซ่อม)",
  partial: "อยู่ไม่ครบตามเกณฑ์",
  no_checkout: "ไม่เช็กเอาต์",
  absent: "ขาด",
  leave: "ลา (อนุมัติ)",
  fraud: "ทุจริต",
  upcoming: "ยังไม่ถึงกำหนด",
};

export const ACTIVITY_STATUS_LABEL = {
  draft: "ฉบับร่าง",
  published: "เผยแพร่",
  closed: "ปิดแล้ว",
  cancelled: "ยกเลิก",
};

export const MODE_LABEL = {
  A: "A: สแกน QR + ใบหน้า + GPS",
  B: "B: พิมพ์รหัส + ใบหน้า + GPS",
  C: "C: ครูสแกนบัตรนักเรียน",
  D: "D: iPad ส่วนกลาง",
  M: "ครูบันทึกแทน",
  R: "คำร้อง (อนุมัติ)",
};
export const MODE_SHORT = { A: "QR", B: "รหัส", C: "บัตร", D: "iPad", M: "ครูบันทึก", R: "คำร้อง" };

export const FACE_STATUS_LABEL = {
  none: "ยังไม่ลงทะเบียน",
  pending: "รออนุมัติ",
  approved: "อนุมัติแล้ว",
  rejected: "ไม่อนุมัติ",
};

export const LEAVE_TYPE_LABEL = { sick: "ลาป่วย", personal: "ลากิจ", official: "ไปราชการ/ตัวแทนโรงเรียน", other: "อื่น ๆ" };
export const APPEAL_TYPE_LABEL = {
  missing_checkin: "เช็กอินแล้วแต่ระบบไม่บันทึก",
  missing_checkout: "เช็กเอาต์แล้วแต่ระบบไม่บันทึก",
  wrong_status: "สถานะ/ชั่วโมงไม่ถูกต้อง",
  other: "อื่น ๆ",
};
export const REQUEST_STATUS_LABEL = { pending: "รอพิจารณา", approved: "อนุมัติ", rejected: "ไม่อนุมัติ" };

export const FLAG_LABEL = {
  shared_device: "เครื่องใช้ร่วมหลายรหัส",
  manual: "ครูบันทึกแทน",
  backdated: "บันทึกย้อนหลัง",
  teacher_scan: "ครูสแกนบัตร",
  no_checkout: "ไม่เช็กเอาต์",
  fraud_confirmed: "ทุจริต (ยืนยันแล้ว)",
  offline_sync: "บันทึกออฟไลน์",
  card_visual_check: "เทียบภาพบัตร",
  face_1to1: "ใบหน้า 1:1",
  appeal: "คำร้อง",
  hours_adjusted: "ปรับชั่วโมง",
  kiosk_far_from_site: "iPad ห่างจุดกิจกรรม",
};

export const ACTIVITY_TYPES = ["อบรมคุณธรรม", "อบรมพัฒนา", "วันสำคัญ", "วันต้านยาเสพติด", "จิตอาสา", "กีฬา/นันทนาการ", "วิชาการ", "อื่น ๆ"];

export const classLabel = (classId) => {
  const m = String(classId ?? "").match(/^m([1-6])-(\d{1,2})$/);
  return m ? `ม.${m[1]}/${m[2]}` : classId ?? "";
};

/** ห้องและเลขที่ของนักเรียน · ผู้ที่จบหรือย้ายออกแล้วใช้ห้องสุดท้าย เช่น "จบ ม.6/2 ปีการศึกษา 2569" */
export function studentClassText(s) {
  if (!s) return "";
  if (!["graduated", "transferred"].includes(s.status)) return `${classLabel(s.classId)} เลขที่ ${s.number}`;
  const last = s.classId || s.classHistory?.[`y${s.leftYear}`]?.classId;
  return [s.status === "graduated" ? "จบ" : "ย้ายออก", last && classLabel(last), s.leftYear && `ปีการศึกษา ${s.leftYear}`].filter(Boolean).join(" ");
}

/** ชั้นแบบเต็มสำหรับเอกสารทางการ: m1-3 → มัธยมศึกษาปีที่ 1/3 */
export const classLabelFull = (classId) => classLabel(classId).replace(/^ม\./, "มัธยมศึกษาปีที่ ");

export const classSort = (a, b) => String(a).localeCompare(String(b), "en", { numeric: true });

/** ผลการประเมินของนักเรียนที่ผ่านเกณฑ์ เรียงตามห้องและเลขที่ (ใช้ออกเกียรติบัตร) */
export const passersOf = (results) => results.filter((r) => r.status === "pass" || r.status === "pass_remedial").sort((a, b) => classSort(a.classId, b.classId) || a.number - b.number);

const FORMAL_PREFIX = { "ด.ช.": "เด็กชาย", "ด.ญ.": "เด็กหญิง", "น.ส.": "นางสาว" };
/** ชื่อเต็มแบบทางการสำหรับเกียรติบัตรและหนังสือราชการ: "ด.ญ.สุดา" → "เด็กหญิงสุดา" */
export const formalName = (name) => String(name ?? "").trim().replace(/^(ด\.\s?ช\.|ด\.\s?ญ\.|น\.\s?ส\.)\s*/, (m) => FORMAL_PREFIX[m.replace(/\s/g, "")]);
