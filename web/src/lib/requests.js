// คำขอจัดกิจกรรม: อ่านจากฐานข้อมูล ตรวจเวลาทับกัน และสร้างบันทึกข้อความ
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { collection, doc, documentId, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { sortMine } from "./activityRequest";
import { call, errorText } from "./api";
import { moduleOn } from "./modules";
import { state } from "./state";
import { serverSince } from "./version";

const since116 = serverSince("1.16.0");
/** ระบบหลังบ้านรับคำขอจัดกิจกรรมแล้ว และเปิดโมดูลนี้อยู่ */
export const requestsReady = computed(() => since116.value && moduleOn("requests"));

const list = async (...conds) => (await getDocs(query(collection(db, "activityRequests"), ...conds))).docs.map((d) => ({ id: d.id, ...d.data() }));

/** คำขอที่ฉันส่ง และที่ฉันเป็นครูผู้ร่วมจัด */
export async function myRequests() {
  const tid = state.claims.tid;
  const [own, shared] = await Promise.all([list(where("teacherId", "==", tid)), list(where("coTeachers", "array-contains", tid))]);
  return sortMine([...own, ...shared]);
}
export const pendingRequests = () => list(where("status", "==", "pending"));
export const requestsOf = (semesterId) => list(where("semesterId", "==", semesterId));
export async function loadRequest(id) {
  const snap = await getDoc(doc(db, `activityRequests/${id}`));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}
/** กิจกรรมที่เปิดให้แล้ว: { รหัส: กิจกรรม } */
export async function activitiesByIds(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 30) {
    const snap = await getDocs(query(collection(db, "activities"), where(documentId(), "in", ids.slice(i, i + 30))));
    snap.forEach((d) => (out[d.id] = { id: d.id, ...d.data() }));
  }
  return out;
}

/** ใช้ทั้งตอนครูส่งคำขอและตอนฝ่ายกิจการฯ สร้างกิจกรรม จึงใช้ได้แม้ปิดโมดูลขอจัดกิจกรรม
 * ตรวจจำนวนนักเรียน เวลาทับกัน และ iPad ที่เซิร์ฟเวอร์ทุกครั้งที่ข้อมูลเปลี่ยน (getInput คืน null = ยังกรอกไม่ครบ) */
export function useRequestCheck(getInput, { delay = 600 } = {}) {
  const check = ref(null);
  const checking = ref(false);
  const checkErr = ref("");
  let timer = null;
  let seq = 0;
  async function run() {
    const input = getInput();
    const my = ++seq;
    checkErr.value = "";
    if (!input || !since116.value) {
      check.value = null;
      checking.value = false;
      return;
    }
    checking.value = true;
    try {
      const r = await call("checkActivityRequest", input);
      if (my === seq) check.value = r;
    } catch (e) {
      if (my === seq) [check.value, checkErr.value] = [null, errorText(e)];
    }
    if (my === seq) checking.value = false;
  }
  watch(
    () => JSON.stringify([getInput(), since116.value]),
    () => {
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => clearTimeout(timer));
  return { check, checking, checkErr };
}

/** ดาวน์โหลดบันทึกข้อความขออนุญาตจัดกิจกรรม → true เมื่อมีตราครุฑแล้ว */
export async function downloadMemo(request) {
  const [{ loadConsentLetter }, { loadPaperFont }, { buildRequestMemo }, { papersPdf }] = await Promise.all([import("./paperAssets"), import("./paper"), import("./requestMemo"), import("./reports")]);
  const [{ letter, garuda }, measure] = await Promise.all([loadConsentLetter(), loadPaperFont()]);
  const { schoolName: name, schoolAddress: address } = state.publicSettings;
  await papersPdf(buildRequestMemo({ request, letter, school: { name, address }, date: Date.now() }, { measure, garuda }), `ขออนุญาตจัดกิจกรรม-${request.name.replace(/[\\/:*?"<>|]/g, " ").slice(0, 60)}.pdf`);
  return !!garuda;
}
