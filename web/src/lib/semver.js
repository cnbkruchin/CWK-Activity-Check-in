// เลขเวอร์ชันแบบ Semantic Versioning: หลัก.รอง.แก้ไข (https://semver.org)
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** "1.8.0" → [1, 8, 0] · รูปแบบไม่ถูกต้อง = null */
export const parseVersion = (v) => SEMVER.exec(v ?? "")?.slice(1).map(Number) ?? null;

/** น้อยกว่า 0 = a เก่ากว่า b · เลขที่อ่านไม่ได้ถือว่าเก่าที่สุด */
export function compareVersions(a, b) {
  const [x, y] = [parseVersion(a) ?? [-1, 0, 0], parseVersion(b) ?? [-1, 0, 0]];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** เลขถัดไปที่ถูกต้อง: ขึ้นทีละ 1 และตัวที่อยู่ทางขวากลับเป็น 0 */
export function isNextVersion(prev, next) {
  const p = parseVersion(prev);
  if (!p) return false;
  return [`${p[0] + 1}.0.0`, `${p[0]}.${p[1] + 1}.0`, `${p[0]}.${p[1]}.${p[2] + 1}`].includes(next);
}

/** เวอร์ชันล่าสุดที่แก้ระบบหลังบ้าน (Cloud Functions / Security Rules) */
export const backendVersion = (releases) => releases.find((r) => r.backend)?.version ?? null;

/**
 * ระบบหลังบ้านใช้กับหน้าเว็บนี้ได้ไหม
 * server: undefined = ยังไม่ได้ตรวจ, null = รุ่นก่อนที่ระบบจะบอกเลขเวอร์ชันได้
 */
export function backendStatus(server, needed) {
  if (server === undefined) return "unknown";
  const d = compareVersions(server, needed);
  return d < 0 ? "old" : d > 0 ? "newer" : "ok";
}
