import { reactive, watch } from "vue";
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
} from "firebase/auth";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { onDisconnect, onValue, ref, serverTimestamp as rtdbNow, update } from "firebase/database";
import { auth, db, rtdb } from "../firebase";
import { call, errorText } from "./api";
import { deviceLabel, isIOS, isStandalone, platformName, store, uuid } from "./platform";
import { setServerOffset } from "./time";
import { toast } from "./toast";
import { unregisterPush } from "./push";

export const state = reactive({
  ready: false,
  user: null,
  claims: {},
  roles: [],
  kind: null, // student | teacher | kiosk | unlinked
  student: null,
  teacher: null,
  publicSettings: { schoolName: "โรงเรียนจุนวิทยาคม", schoolShortName: "", schoolAddress: "อำเภอจุน จังหวัดพะเยา", logoUrl: "", themeColor: "#5b2a86" },
  settings: null,
  session: { status: "none", error: null, details: null },
  unlinkedEmail: null,
  loginError: null,
});

const DEVICE_KEY = "cwk.deviceId";
const SESSION_KEY = "cwk.sessionId";

/** รหัสเครื่อง (สร้างครั้งแรกแล้วเก็บไว้ถาวรในเครื่อง) */
export function deviceId() {
  let id = store.get(DEVICE_KEY);
  if (!id) {
    id = uuid();
    store.set(DEVICE_KEY, id);
  }
  return id;
}

export function sessionId() {
  let id = store.get(SESSION_KEY);
  if (!id) {
    id = uuid();
    store.set(SESSION_KEY, id);
  }
  return id;
}

let unsubs = [];
const cleanup = () => {
  unsubs.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore */
    }
  });
  unsubs = [];
};

let readyResolvers = [];
export function whenReady() {
  return state.ready ? Promise.resolve() : new Promise((r) => readyResolvers.push(r));
}
function markReady() {
  state.ready = true;
  readyResolvers.forEach((r) => r());
  readyResolvers = [];
}

export const hasRole = (...roles) => roles.some((r) => state.roles.includes(r));
/** เป็นครูผู้รับผิดชอบกิจกรรมนี้หรือไม่ (รองรับผู้รับผิดชอบหลายคน) */
export const ownsActivity = (a) => !!a && !!state.claims.tid && (a.owner === state.claims.tid || (a.owners ?? []).includes(state.claims.tid));
/** ชื่อครูผู้รับผิดชอบทั้งหมดของกิจกรรม */
export const ownerNamesOf = (a) => (a?.ownerNames?.length ? a.ownerNames.join(", ") : a?.ownerName ?? "");

/** โหลดค่าที่เปิดเผยได้ (ชื่อโรงเรียน โลโก้ สีธีม) */
async function loadPublicSettings() {
  try {
    const snap = await getDoc(doc(db, "settings/public"));
    if (snap.exists()) Object.assign(state.publicSettings, snap.data());
  } catch {
    /* ใช้ค่าเริ่มต้น */
  }
}
watch(
  () => state.publicSettings.themeColor,
  (c) => {
    if (/^#[0-9a-f]{6}$/i.test(c ?? "")) {
      document.documentElement.style.setProperty("--primary", c);
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", c);
    }
  },
  { immediate: true },
);

/** ลงทะเบียน session และ presence (onDisconnect) ของเครื่องนี้ */
export async function registerDeviceSession() {
  if (!state.user || state.kind === "kiosk") return;
  state.session = { status: "checking", error: null, details: null };
  const sid = sessionId();
  try {
    const sent = Date.now();
    await call("registerSession", { deviceId: deviceId(), sessionId: sid, label: deviceLabel(), platform: platformName });
    call("serverTime").then((r) => setServerOffset(r.now, sent)).catch(() => undefined);
    state.session = { status: "ok", error: null, details: null };
    startPresence(state.user.uid, sid);
  } catch (e) {
    state.session = { status: "blocked", error: errorText(e), details: e.details ?? null };
  }
}

function startPresence(uid, sid) {
  const sref = ref(rtdb, `presence/${uid}/${sid}`);
  unsubs.push(
    onValue(ref(rtdb, ".info/connected"), (snap) => {
      if (snap.val() !== true) return;
      onDisconnect(sref)
        .update({ online: false, lastActive: rtdbNow() })
        .then(() => update(sref, { online: true, lastActive: rtdbNow() }))
        .catch(() => undefined);
    }),
  );
  let seen = false;
  unsubs.push(
    onValue(sref, (snap) => {
      if (snap.exists() && snap.child("deviceId").exists()) {
        seen = true;
      } else if (seen) {
        seen = false;
        toast("เครื่องนี้ถูกออกจากระบบ (จากเครื่องอื่นหรือผู้ดูแลระบบ)", "warn", 6000);
        signOut({ remote: true });
      }
    }),
  );
}

let claimRun = 0;
const claimKey = (roles, hc) => JSON.stringify([[...(roles ?? [])].sort(), [...(hc ?? [])].sort()]);

/**
 * ผู้ดูแลระบบเปลี่ยนบทบาท/ห้องที่ปรึกษาของครูที่กำลังใช้งานอยู่ → ขอ token ใหม่จนสิทธิ์ตรงกับข้อมูลครู
 * (เซิร์ฟเวอร์ตั้ง claims หลังบันทึกเอกสารครูเล็กน้อย จึงลองซ้ำ) ครูไม่ต้องออกจากระบบแล้วเข้าใหม่
 */
async function refreshTeacherClaims(user, t) {
  if (t.active === false) return;
  const want = claimKey(t.roles, t.homeroomClasses);
  if (claimKey(state.claims.roles, state.claims.hc) === want) return;
  const run = ++claimRun;
  for (let i = 0; i < 6; i++) {
    if (run !== claimRun || auth.currentUser !== user) return;
    const c = (await user.getIdTokenResult(true).catch(() => null))?.claims;
    if (c && claimKey(c.roles, c.hc) === want) {
      state.claims = c;
      state.roles = c.roles ?? [];
      return;
    }
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
}

async function afterSignIn(user) {
  let tr = await user.getIdTokenResult(true);
  let claims = tr.claims;
  if (!claims.roles && !claims.kiosk) {
    // บัญชี Google/อีเมล: ให้เซิร์ฟเวอร์จับคู่กับครูหรือนักเรียน
    const r = await call("resolveLogin");
    if (r.type === "student") {
      await signInWithCustomToken(auth, r.token);
      return false;
    }
    if (r.type === "unlinked") {
      state.kind = "unlinked";
      state.unlinkedEmail = r.email;
      return true;
    }
    tr = await user.getIdTokenResult(true);
    claims = tr.claims;
  } else if (claims.tid) {
    // ซิงก์บทบาทล่าสุดของครู (กรณีผู้ดูแลระบบเพิ่ม/ถอนบทบาท)
    await call("resolveLogin").catch(() => undefined);
    claims = (await user.getIdTokenResult(true)).claims;
  }
  state.claims = claims;
  state.roles = claims.roles ?? [];
  state.kind = claims.kiosk ? "kiosk" : claims.sid ? "student" : "teacher";

  if (state.kind !== "kiosk") {
    unsubs.push(
      onSnapshot(
        doc(db, "settings/app"),
        (s) => {
          if (s.exists()) state.settings = s.data();
          else call("getAppSettings").then((v) => (state.settings = v)).catch(() => (state.settings = {}));
        },
        () => undefined,
      ),
    );
  }
  if (state.kind === "student") {
    unsubs.push(onSnapshot(doc(db, `students/${claims.sid}`), (s) => (state.student = s.exists() ? { id: s.id, ...s.data() } : null), () => undefined));
  } else if (state.kind === "teacher" && claims.tid) {
    unsubs.push(
      onSnapshot(
        doc(db, `teachers/${claims.tid}`),
        (s) => {
          state.teacher = s.exists() ? { id: s.id, ...s.data() } : null;
          if (state.teacher) refreshTeacherClaims(user, state.teacher);
        },
        () => undefined,
      ),
    );
  }
  if (state.kind !== "kiosk") await registerDeviceSession();
  return true;
}

export function initAuth() {
  loadPublicSettings();
  getRedirectResult(auth).catch((e) => (state.loginError = errorText(e)));
  onAuthStateChanged(auth, async (user) => {
    cleanup();
    state.user = user;
    state.student = null;
    state.teacher = null;
    state.unlinkedEmail = null;
    if (!user) {
      Object.assign(state, { claims: {}, roles: [], kind: null, settings: null });
      state.session = { status: "none", error: null, details: null };
      markReady();
      return;
    }
    try {
      const done = await afterSignIn(user);
      if (!done) return; // เปลี่ยนไปใช้บัญชีนักเรียน รอ onAuthStateChanged รอบถัดไป
      state.loginError = null;
    } catch (e) {
      state.loginError = errorText(e);
      await fbSignOut(auth).catch(() => undefined);
    }
    markReady();
  });
}

// ---------- การเข้าสู่ระบบ ----------
/** proof = { birthDate } หรือ { nationalId } (เลขบัตรประชาชนส่งไปให้ Cloud Function ตรวจกับค่าแฮช ไม่เก็บในเครื่อง) */
export async function loginStudent(studentId, proof) {
  const { token } = await call("studentLogin", { studentId: String(studentId).trim(), ...proof });
  await signInWithCustomToken(auth, token);
}

export async function loginGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  // redirect ใช้ได้ดีเฉพาะเมื่อ authDomain เป็นโดเมนเดียวกับแอป (Firebase Hosting)
  // บน GitHub Pages ใช้ popup เพราะ /__/auth/handler อยู่ที่ <project>.firebaseapp.com
  const sameOriginAuth = auth.config.authDomain === location.host;
  if (isStandalone && isIOS && sameOriginAuth) {
    await signInWithRedirect(auth, provider);
    return;
  }
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    if (e?.code === "auth/popup-blocked" || e?.code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(auth, provider);
    } else if (e?.code !== "auth/popup-closed-by-user" && e?.code !== "auth/cancelled-popup-request") {
      throw e;
    }
  }
}

export async function loginTeacherEmail(email, password) {
  try {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (e) {
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].includes(e?.code)) {
      throw new Error("อีเมลหรือรหัสผ่านไม่ถูกต้อง");
    }
    if (e?.code === "auth/too-many-requests") throw new Error("พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่");
    throw e;
  }
}

export async function resetPassword(email) {
  await sendPasswordResetEmail(auth, email.trim());
}

/** ผูก Gmail ส่วนตัวที่เพิ่งเข้าสู่ระบบ กับรหัสนักเรียน + วันเกิด หรือเลขบัตรประชาชน */
export async function linkGmail(studentId, proof) {
  const r = await call("linkPersonalEmail", { studentId: String(studentId).trim(), ...proof });
  await signInWithCustomToken(auth, r.token);
  return r.message;
}

export async function signOut({ remote = false } = {}) {
  await unregisterPush().catch(() => undefined);
  if (!remote && state.user && state.kind !== "kiosk") {
    await call("endSession", { sessionId: sessionId() }).catch(() => undefined);
  }
  store.remove(SESSION_KEY);
  cleanup();
  await fbSignOut(auth);
}

export async function retrySession() {
  await registerDeviceSession();
}
