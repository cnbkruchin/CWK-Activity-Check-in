/** เรียงชื่อช่องและตัดช่องที่ไม่มีค่า เพื่อเทียบเนื้อหาโดยไม่ขึ้นกับลำดับที่ฐานข้อมูลคืนมา */
const canonical = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(canonical);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => [k, canonical(x)]),
  );
};

/** เนื้อหาเหมือนกันทุกช่อง (ใช้ข้ามการเขียนซ้ำ) */
export const sameContent = (a: unknown, b: unknown): boolean => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
