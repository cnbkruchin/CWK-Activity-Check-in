export const ROLE_LABEL = {
  student: "นักเรียน",
  homeroom: "ครูประจำชั้น",
  activity_owner: "ครูผู้รับผิดชอบกิจกรรม",
  affairs: "ฝ่ายกิจการนักเรียน",
  executive: "ผู้บริหาร",
  admin: "ผู้ดูแลระบบ",
  kiosk: "iPad ส่วนกลาง",
};
export const TEACHER_ROLES = ["homeroom", "activity_owner", "affairs", "executive", "admin"];

export const STATUS_LABEL = {
  pass: "ผ่าน",
  pass_remedial: "ผ่าน (ซ่อม)",
  at_risk: "เสี่ยง",
  fail: "ไม่ผ่าน",
  in_progress: "อยู่ระหว่างสะสมชั่วโมง",
};
export const STATUS_CLASS = {
  pass: "ok",
  pass_remedial: "ok",
  at_risk: "warn",
  fail: "bad",
  in_progress: "info",
};

export const ACTIVITY_STATE_LABEL = {
  attended: "เข้าร่วมครบ",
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

export const classSort = (a, b) => String(a).localeCompare(String(b), "en", { numeric: true });
