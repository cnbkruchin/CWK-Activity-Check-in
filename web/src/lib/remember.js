// ใช้ผลการอ่านที่เปลี่ยนไม่บ่อยซ้ำ (รายชื่อห้อง ครู ภาคเรียน) หลายหน้าที่เปิดต่อกันจึงไม่ต้องรออ่านใหม่ทุกครั้ง
const all = new Set();

/**
 * ห่อฟังก์ชันที่คืนรายการ: เรียกพร้อมกันหลายที่อ่านครั้งเดียว และใช้ผลเดิมภายใน ttl
 * คืนสำเนาทุกครั้ง หน้าที่แก้หรือเรียงรายการเองจึงไม่กระทบหน้าอื่น · อ่านไม่สำเร็จไม่จำไว้
 */
export function remember(read, ttl = 60_000, now = Date.now) {
  let kept = null;
  const get = async () => {
    if (!kept || now() - kept.at >= ttl) {
      const mine = (kept = { at: now(), list: read() });
      mine.list.catch(() => kept === mine && (kept = null));
    }
    return (await kept.list).map((x) => ({ ...x }));
  };
  get.clear = () => (kept = null);
  all.add(get.clear);
  return get;
}

/** ข้อมูลในระบบอาจเปลี่ยนแล้ว (บันทึกสำเร็จหรือเปลี่ยนบัญชี): อ่านใหม่ครั้งถัดไป */
export const forgetAll = () => all.forEach((clear) => clear());
