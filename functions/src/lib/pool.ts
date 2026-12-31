/** ทำงานกับหลายรายการพร้อมกันไม่เกินครั้งละ size รายการ คืนผลตามลำดับเดิม */
export async function pool<T, R>(items: T[], size: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
  return out;
}

/** แบ่งรายการเป็นชุด ชุดละไม่เกิน size รายการ */
export const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * เริ่มอ่านล่วงหน้าพร้อมกับรายการอื่น แล้วค่อย await ภายหลังตามลำดับการตรวจ
 * ถ้าการตรวจก่อนหน้าไม่ผ่าน ผลหรือข้อผิดพลาดของรายการนี้ถูกทิ้งไปเงียบ ๆ
 */
export function ahead<T>(work: Promise<T>): Promise<T> {
  work.catch(() => undefined);
  return work;
}
