/** บันทึกความดี: นักเรียนที่ทำมากกว่ามาเข้าร่วม ครูผู้รับผิดชอบกิจกรรมเป็นผู้บันทึก (ป้ายกำกับต้องตรงกับ web/src/lib/merits.js) */
export const MERIT_TYPES = {
  lead: "เป็นแกนนำกิจกรรม",
  help: "ช่วยจัดเตรียมหรือเก็บงาน",
  show: "เป็นตัวแทนแสดงหรือแข่งขัน",
  kind: "มีน้ำใจช่วยเหลือผู้อื่น",
} as const;
export type MeritType = keyof typeof MERIT_TYPES;

/** ได้ครั้งละเท่ากันทุกกิจกรรม และจำกัดจำนวนคนต่อกิจกรรม เพื่อไม่ให้ครูแต่ละคนให้มากน้อยต่างกัน */
export const MERIT_POINTS = 3;
export const MERIT_SHARE = 0.2;
export const meritLimit = (came: number): number => Math.max(3, Math.ceil(came * MERIT_SHARE));

/** นักเรียนประเมินกิจกรรมได้ภายในกี่วันหลังเช็กเอาต์ */
export const RATE_DAYS = 7;
