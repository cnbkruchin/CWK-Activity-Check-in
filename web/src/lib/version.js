import { computed, ref } from "vue";
import { store } from "./platform";
import { compareVersions, parseVersion } from "./semver";

/** เวอร์ชันของหน้าเว็บที่กำลังใช้: { version, date, title, backend } ใส่ให้ตอน build จากรายการบนสุดของ releases.json */
export const RELEASE = __RELEASE__;

const SEEN_KEY = "cwk.version";
// เครื่องที่เคยใช้แอปมาก่อนแต่ยังไม่เคยจดเวอร์ชัน = เพิ่งอัปเดตจากรุ่นที่ยังไม่แสดงเลข · เครื่องใหม่ไม่ต้องแจ้ง
// (อ่านตอนเปิดแอป ก่อนที่ state.js จะสร้างรหัสเครื่อง)
const seen = store.get(SEEN_KEY) ?? (store.get("cwk.deviceId") ? "" : RELEASE.version);

/** เพิ่งเปลี่ยนเป็นเวอร์ชันใหม่: { from } หรือ null เมื่อแจ้งและปิดแล้ว */
export const justUpdated = ref(compareVersions(seen, RELEASE.version) < 0 ? { from: seen } : null);
/** จดว่าแจ้งเวอร์ชันนี้แล้ว จึงแจ้งเพียงครั้งเดียวต่อเครื่อง */
export const rememberVersion = () => store.set(SEEN_KEY, RELEASE.version);
if (!justUpdated.value) rememberVersion();

/** เวอร์ชันของระบบหลังบ้าน: undefined = ยังไม่ได้ตรวจ, null = รุ่นก่อนที่จะบอกเลขได้ */
export const serverVersion = ref(undefined);
/** ระบบหลังบ้านเป็นรุ่นนี้ขึ้นไปแล้ว (หน้าเว็บบน GitHub Pages อัปเดตก่อนระบบหลังบ้านได้) */
export const serverSince = (v) => computed(() => !!serverVersion.value && compareVersions(serverVersion.value, v) >= 0);

/** เวอร์ชันล่าสุดบนเว็บนี้ (เลี่ยงแคช) · null = ตรวจไม่ได้ */
export async function fetchLatest() {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: "no-store" });
    const v = res.ok ? await res.json() : null;
    return parseVersion(v?.version) ? v : null;
  } catch {
    return null;
  }
}
