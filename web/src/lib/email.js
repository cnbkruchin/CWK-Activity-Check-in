import { computed, watch } from "vue";
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, inMemoryPersistence, initializeAuth, sendEmailVerification, signInWithCustomToken } from "firebase/auth";
import { firebaseConfig, useEmulators } from "../firebase";
import { adoptToken, state } from "./state";
import { call, errorText } from "./api";
import { emailInfo } from "./emailStatus";
import { compareVersions } from "./semver";
import { serverVersion } from "./version";
import { toast } from "./toast";

/** ระบบหลังบ้านรองรับการยืนยันอีเมลแล้ว (หน้าเว็บบน GitHub Pages อัปเดตก่อนระบบหลังบ้านได้) */
export const emailReady = computed(() => !!serverVersion.value && compareVersions(serverVersion.value, "1.12.0") >= 0);

export const myKind = computed(() => (state.kind === "student" ? "student" : "teacher"));
export const myDoc = computed(() => (state.kind === "student" ? state.student : state.teacher));
export const myEmail = computed(() => emailInfo(myKind.value, myDoc.value));

const SEND_ERRORS = {
  "auth/too-many-requests": "ส่งอีเมลบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่",
  "auth/quota-exceeded": "ส่งอีเมลครบจำนวนที่ Firebase กำหนดแล้ว กรุณาลองใหม่ภายหลัง",
  "auth/network-request-failed": "เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาลองใหม่",
};

/** Firebase ส่งอีเมลยืนยันได้เฉพาะจากบัญชีของอีเมลนั้น จึงเปิดเซสชันแยกในหน่วยความจำ ไม่กระทบบัญชีที่ใช้อยู่ */
async function sendLink(token) {
  const app = initializeApp(firebaseConfig, `mail-${Date.now()}`);
  try {
    const auth = initializeAuth(app, { persistence: inMemoryPersistence });
    auth.languageCode = "th";
    if (useEmulators) connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    const { user } = await signInWithCustomToken(auth, token);
    try {
      await sendEmailVerification(user, { url: `${location.origin}${import.meta.env.BASE_URL}login?verified=1` });
    } catch (e) {
      // โดเมนนี้ยังไม่อยู่ในรายการที่ Firebase อนุญาต: ส่งแบบไม่มีปุ่มกลับเข้าแอป
      if (!/continue-uri/.test(e?.code ?? "")) throw e;
      await sendEmailVerification(user);
    }
  } catch (e) {
    throw new Error(SEND_ERRORS[e?.code] ?? "ส่งอีเมลไม่สำเร็จ กรุณาตรวจอีเมลแล้วลองใหม่", { cause: e });
  } finally {
    deleteApp(app).catch(() => undefined);
  }
}

async function done(r) {
  if (r.token) await adoptToken(r.token);
  toast(`ยืนยันอีเมล ${r.email} แล้ว`, "ok", 6000);
}

/** ส่งลิงก์ยืนยัน · ไม่ระบุอีเมล = อีเมลที่ใช้อยู่ */
export async function requestEmail(email) {
  const r = await call("startEmailVerification", email ? { email } : {});
  if (r.status === "verified") await done(r);
  else await sendLink(r.token);
  return r.status;
}

let checking = null;
/** ถามเซิร์ฟเวอร์ว่ากดลิงก์แล้วหรือยัง */
export function checkEmail() {
  checking ??= call("confirmEmail", {})
    .then(async (r) => {
      if (r.status === "verified") await done(r);
      if (r.status === "expired") toast("ลิงก์ยืนยันอีเมลใช้ไม่ได้แล้ว กรุณาส่งใหม่", "warn", 6000);
      return r.status;
    })
    .finally(() => (checking = null));
  return checking;
}
export const cancelEmail = () => call("confirmEmail", { cancel: true });

/** ตรวจให้เองเมื่อเปิดแอปและเมื่อกลับมาจากแอปอีเมล (เฉพาะตอนมีอีเมลรอยืนยัน) */
export function watchEmail() {
  const usable = () => state.session.status === "ok" && !!myEmail.value.pending;
  const quiet = () => checkEmail().catch((e) => console.warn("ตรวจการยืนยันอีเมลไม่สำเร็จ", errorText(e)));
  let last = 0;
  let sawDoc = "";
  watch(
    () => [state.session.status === "ok" && !!myDoc.value, state.user?.uid],
    ([ready, uid]) => {
      if (!ready || sawDoc === uid) return;
      sawDoc = uid;
      if (usable()) quiet();
    },
    { immediate: true },
  );
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !usable() || Date.now() - last < 4000) return;
    last = Date.now();
    quiet();
  });
}
