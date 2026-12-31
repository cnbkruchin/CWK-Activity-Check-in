/** ชื่อรายการในประวัติการใช้งานระบบ */
export const AUDIT_LABEL = {
  manual_check_in: "เช็กอินแทน", manual_check_out: "เช็กเอาต์แทน", attendance_clear_in: "ลบการเข้าร่วม", attendance_clear_out: "ลบเช็กเอาต์",
  attendance_mark_fraud: "ยืนยันทุจริต", attendance_unmark_fraud: "ยกเลิกทุจริต", attendance_set_hours: "ปรับชั่วโมง", adjust_points: "ปรับคะแนน",
  create_activity: "สร้างกิจกรรม", update_activity: "แก้ไขกิจกรรม", activity_close: "ปิดกิจกรรม", activity_cancel: "ยกเลิกกิจกรรม", activity_publish: "เผยแพร่กิจกรรม", activity_reopen: "เปิดกิจกรรมใหม่", delete_activity: "ลบกิจกรรม", clear_attendance: "ล้างผลการเช็กอิน",
  activity_request_submit: "ส่งคำขอจัดกิจกรรม", activity_request_edit: "แก้ไขคำขอจัดกิจกรรม", activity_request_resubmit: "แก้คำขอจัดกิจกรรมแล้วส่งใหม่", activity_request_withdraw: "ถอนคำขอจัดกิจกรรม", activity_request_return: "ส่งคำขอจัดกิจกรรมกลับให้แก้ไข", activity_request_reject: "ไม่อนุมัติคำขอจัดกิจกรรม", grant_activity_owner: "เพิ่มหน้าที่ครูผู้รับผิดชอบกิจกรรม",
  extend_activity: "ขยายเวลา", set_kiosk_override: "ปรับจำนวน iPad", regenerate_kiosk_pin: "สร้าง PIN ใหม่",
  approve_face: "อนุมัติใบหน้า", reject_face: "ไม่อนุมัติใบหน้า", consent_given: "ให้ความยินยอม", consent_declined: "ไม่ยินยอม", consent_withdrawn: "ถอนความยินยอม",
  approve_device_transfer: "อนุมัติย้ายเครื่อง", reject_device_transfer: "ไม่อนุมัติย้ายเครื่อง", reset_student_device: "ล้างการผูกเครื่อง", flag_shared_device: "ธงเครื่องใช้ร่วม",
  approve_leave: "อนุมัติใบลา", reject_leave: "ไม่อนุมัติใบลา", record_leave: "บันทึกการลา", approve_appeal: "อนุมัติคำร้อง", reject_appeal: "ไม่อนุมัติคำร้อง",
  process_semester: "ประมวลผล", finalize_semester: "ประมวลผลปลายภาค", create_semester: "สร้างภาคเรียน", update_semester: "แก้ไขภาคเรียน",
  start_school_year: "ขึ้นปีการศึกษาใหม่", undo_school_year: "ย้อนกลับการขึ้นปีการศึกษา", reset_school_year_plan: "ล้างแผนปีการศึกษาใหม่",
  import_students: "นำเข้านักเรียน", set_student_status: "เปลี่ยนสถานะนักเรียน", create_teacher: "เพิ่มครู", update_teacher: "แก้ไขครู",
  save_settings: "ตั้งค่าระบบ", enable_module: "เปิดโมดูล", disable_module: "ปิดโมดูล", force_sign_out: "บังคับออกจากระบบ", create_kiosk: "เพิ่ม iPad", revoke_kiosk: "ยกเลิก iPad",
  create_certificate: "สร้างแบบเกียรติบัตร", update_certificate: "แก้ไขแบบเกียรติบัตร", delete_certificate: "ลบแบบเกียรติบัตร", save_consent_letter: "แก้ไขหนังสือขออนุญาตผู้ปกครอง",
  export_behavior_scores: "ส่งออกคะแนนพฤติกรรม", link_personal_email: "ผูก Gmail", verify_email: "ยืนยันอีเมล", bootstrap_admin: "สร้างผู้ดูแลระบบคนแรก",
  import_teachers: "นำเข้าครู", reset_teacher_passwords: "รีเซ็ตรหัสผ่านครู", set_class_advisors: "กำหนดครูที่ปรึกษา", create_student_group: "สร้างกลุ่มนักเรียน", update_student_group: "แก้ไขกลุ่มนักเรียน", delete_student_group: "ลบกลุ่มนักเรียน",
  save_award_rules: "แก้เกณฑ์ให้คะแนนและรางวัล", approve_award: "อนุมัติรางวัล", revoke_award: "ยกเลิกรางวัล", set_award_certificate: "เปลี่ยนแบบเกียรติบัตรรางวัล",
  award_opinion: "ให้ความเห็นการเสนอชื่อนักเรียน", announce_awards: "ประกาศผลรางวัล", unannounce_awards: "ยกเลิกประกาศผลรางวัล", give_merit: "บันทึกความดี", advisor_present: "บันทึกครูที่ปรึกษาอยู่ร่วมกิจกรรม", advisor_absent: "ยกเลิกการอยู่ร่วมของครูที่ปรึกษา", activity_report: "ส่งรายงานผลการจัดกิจกรรม", remove_merit: "ยกเลิกบันทึกความดี",
  pair_kiosk: "จับคู่ iPad", new_kiosk_pairing_code: "ออกรหัสจับคู่ iPad", reactivate_kiosk: "เปิดใช้ iPad เดิม",
};

/** ชื่อรายการพร้อมสิ่งที่ทำ เช่น ปิดโมดูล จอ LED */
export const auditText = (l) => [AUDIT_LABEL[l.action] ?? l.action, l.after?.module].filter(Boolean).join(" ");
