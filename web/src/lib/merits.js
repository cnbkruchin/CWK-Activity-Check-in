// บันทึกความดี (ต้องตรงกับ functions/src/lib/merits.ts)
export const MERIT_TYPES = {
  lead: "เป็นแกนนำกิจกรรม",
  help: "ช่วยจัดเตรียมหรือเก็บงาน",
  show: "เป็นตัวแทนแสดงหรือแข่งขัน",
  kind: "มีน้ำใจช่วยเหลือผู้อื่น",
};
export const MERIT_POINTS = 3;
export const MERIT_SHARE = 0.2;
export const meritLimit = (came) => Math.max(3, Math.ceil(came * MERIT_SHARE));

/** นักเรียนประเมินกิจกรรมได้ภายในกี่วันหลังเช็กเอาต์ */
export const RATE_DAYS = 7;
export const STAR_LABEL = { 1: "ควรปรับปรุง", 2: "พอใช้", 3: "ปานกลาง", 4: "ดี", 5: "ดีมาก" };
