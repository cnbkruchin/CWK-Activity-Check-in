import { reactive, watch } from "vue";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  updatePassword,
} from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db } from "../firebase";
import { call, errorText } from "./api";
import { deviceLabel, isIOS, isStandalone, platformName, store, uuid } from "./platform";
import { setServerOffset } from "./time";
import { serverVersion } from "./version";
import { forgetAll } from "./remember";
import { toast } from "./toast";
import { classLabel } from "./labels";
import { activeRole, defaultGroup, GROUPS, groupsOf } from "./groups";

const MODULES_KEY = "cwk.modules"; // สถานะโมดูลครั้งล่าสุด เมนูจึงถูกต้องตั้งแต่เปิดแอปและตอนไม่มีเน็ต
function savedModules() {
  try {
    return JSON.parse(store.get(MODULES_KEY) || "{}");
  } catch {
    return {};
  }
}

export const state = reactive({
  ready: false,
  user: null,
  claims: {},
  roles: [],
  group: null, // กลุ่มที่กำลังใช้งาน: student | advisor | owner | affairs | executive | admin (ดู lib/groups.js)
  kind: null, // student | teacher | kiosk | unlinked
  student: null,
  teacher: null,
  publicSettings: { schoolName: "โรงเรียนจุนวิทยาคม", schoolShortName: "", schoolAddress: "อำเภอจุน จังหวัดพะเยา", logoUrl: "", themeColor: "#5b2a86", modules: savedModules() },
  settings: null,
  session: { status: "none", error: null, details: null },
  unlinkedEmail: null,
  loginError: null,
  mustSetPassword: false, // ครูเข้าด้วยรหัสผ่านชั่วคราวที่ผู้ดูแลระบบออกให้
});

const DEVICE_KEY = "cwk.deviceId";
const SESSION_KEY = "cwk.sessionId";
const KNOWN_KEY = "cwk.session.ok"; // uid|sessionId ที่เซิร์ฟเวอร์ยืนยันแล้ว
const GROUP_KEY = "cwk.group";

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

/**
 * กำลังทำหน้าที่นี้อยู่หรือไม่ ครูที่มีหลายหน้าที่เห็นข้อมูลตามกลุ่มที่เลือก
 * (สิทธิ์จริงยังตรวจที่ Security Rules และ Cloud Functions)
 */
export const hasRole = (...roles) => roles.includes(activeRole(state.group, state.roles));
/** บัญชีนี้ทำหน้าที่นี้ได้ แม้กำลังใช้กลุ่มอื่นอยู่ (ใช้แสดงลิงก์ข้ามกลุ่ม) */
export const canSwitchTo = (role) => state.roles.includes(role);
/** ห้องที่ปรึกษาของครูที่เข้าสู่ระบบ */
export const myClasses = () => state.teacher?.homeroomClasses ?? state.claims.hc ?? [];

export function setGroup(group) {
  state.group = group;
  if (group) store.set(GROUP_KEY, group);
}
let askedGroup = null;
/** กลุ่มที่ผู้ใช้เลือกในหน้าเข้าสู่ระบบ */
export function chooseGroup(group) {
  askedGroup = group;
  store.set(GROUP_KEY, group);
}
/** เป็นครูผู้รับผิดชอบกิจกรรมนี้หรือไม่ (รองรับผู้รับผิดชอบหลายคน) */
export const ownsActivity = (a) => !!a && !!state.claims.tid && (a.owner === state.claims.tid || (a.owners ?? []).includes(state.claims.tid));
/** ชื่อครูผู้รับผิดชอบทั้งหมดของกิจกรรม */
export const ownerNamesOf = (a) => (a?.ownerNames?.length ? a.ownerNames.join(", ") : a?.ownerName ?? "");

/** ค่าที่เปิดเผยได้ (ชื่อโรงเรียน โลโก้ สีธีม โมดูลที่เปิดใช้) ฟังสด: ผู้ดูแลระบบเปิด/ปิดโมดูลแล้วทุกเครื่องเปลี่ยนตามทันที */
function loadPublicSettings() {
  onSnapshot(
    doc(db, "settings/public"),
    (snap) => {
      if (!snap.exists()) return;
      Object.assign(state.publicSettings, snap.data());
      store.set(MODULES_KEY, JSON.stringify(state.publicSettings.modules ?? {}));
    },
    () => undefined, // ใช้ค่าเริ่มต้น
  );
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

/** เซิร์ฟเวอร์ปฏิเสธจริง (ครบจำนวนเครื่อง บัญชีถูกปิด ฯลฯ) ต่างจากต่อเน็ตไม่ได้หรือเซิร์ฟเวอร์ขัดข้องชั่วคราว */
const isRefusal = (e) =>
  ["functions/permission-denied", "functions/failed-precondition", "functions/resource-exhausted", "functions/not-found"].includes(e?.code) ||
  ["auth/user-disabled", "auth/user-not-found", "auth/user-token-expired", "auth/invalid-user-token"].includes(e?.code);

/**
 * ลงทะเบียน session และ presence (onDisconnect) ของเครื่องนี้
 * quiet: เครื่องนี้เคยผ่านแล้ว ให้ใช้งานต่อได้ระหว่างรอยืนยัน และไม่ปิดกั้นเพียงเพราะเน็ตหลุด
 */
export async function registerDeviceSession({ quiet = false } = {}) {
  if (!state.user || state.kind === "kiosk") return;
  const uid = state.user.uid;
  if (!quiet) state.session = { status: "checking", error: null, details: null };
  const sid = sessionId();
  try {
    const sent = Date.now();
    await call("registerSession", { deviceId: deviceId(), sessionId: sid, label: deviceLabel(), platform: platformName });
    if (state.user?.uid !== uid) return;
    call("serverTime")
      .then((r) => {
        setServerOffset(r.now, sent);
        serverVersion.value = r.version ?? null;
      })
      .catch(() => undefined);
    store.set(KNOWN_KEY, `${uid}|${sid}`);
    state.session = { status: "ok", error: null, details: null };
    startPresence(uid, sid).catch(() => undefined);
  } catch (e) {
    if (state.user?.uid !== uid) return;
    if (quiet && !isRefusal(e)) throw e;
    store.remove(KNOWN_KEY);
    state.session = { status: "blocked", error: errorText(e), details: e.details ?? null };
  }
}

async function startPresence(uid, sid) {
  const [{ onDisconnect, onValue, ref, serverTimestamp, update }, { rtdb }] = await Promise.all([import("firebase/database"), import("./rtdb")]);
  if (state.user?.uid !== uid) return; // ออกจากระบบไปแล้วระหว่างโหลด
  const sref = ref(rtdb, `presence/${uid}/${sid}`);
  unsubs.push(
    onValue(ref(rtdb, ".info/connected"), (snap) => {
      if (snap.val() !== true) return;
      onDisconnect(sref)
        .update({ online: false, lastActive: serverTimestamp() })
        .then(() => update(sref, { online: true, lastActive: serverTimestamp() }))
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
const sorted = (a) => [...(a ?? [])].sort();
const teacherKey = (c) => JSON.stringify([sorted(c.roles), sorted(c.hc)]);
const studentKey = (c) => JSON.stringify([c.roles?.[0], c.classId ?? "", Number(c.grade ?? 0)]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function applyClaims(c) {
  const before = state.claims;
  state.claims = c;
  state.roles = c.roles ?? [];
  // บทบาทเปลี่ยนจนไม่มีสิทธิ์ในกลุ่มเดิม → ย้ายไปกลุ่มที่ยังใช้ได้
  if (!groupsOf(state.roles).includes(state.group)) state.group = defaultGroup(state.roles, store.get(GROUP_KEY));
  return before;
}

/**
 * ผู้ดูแลระบบเปลี่ยนบทบาท/ห้องที่ปรึกษาของครูที่กำลังใช้งานอยู่ → ขอ token ใหม่จนสิทธิ์ตรงกับข้อมูลครู
 * (เซิร์ฟเวอร์ตั้ง claims หลังบันทึกเอกสารครูเล็กน้อย จึงลองซ้ำ) ครูไม่ต้องออกจากระบบแล้วเข้าใหม่
 * ทุกครั้งที่เรียกจะยกเลิกการลองซ้ำรอบก่อน
 */
async function refreshTeacherClaims(uid, t) {
  if (t.active === false) return;
  const want = teacherKey({ roles: t.roles, hc: t.homeroomClasses });
  const run = ++claimRun;
  if (teacherKey(state.claims) === want) return;
  const live = () => run === claimRun && auth.currentUser?.uid === uid;
  for (let i = 0; i < 6 && live(); i++) {
    const c = (await auth.currentUser.getIdTokenResult(true).catch(() => null))?.claims;
    if (!live()) return;
    if (c && teacherKey(c) === want) {
      applyClaims(c);
      return;
    }
    await sleep(1000 * (i + 1));
  }
}

/**
 * ผู้ดูแลระบบย้ายห้อง เลื่อนชั้น หรือให้นักเรียนที่กำลังใช้งานอยู่จบการศึกษา → ขอ token ใหม่จากเซิร์ฟเวอร์ (ตามข้อมูลล่าสุด)
 * หน้ากิจกรรม/คำร้องจึงโหลดของห้องใหม่ทันทีโดยไม่ต้องออกจากระบบ
 * (ใช้ token ใหม่แทนการรีเฟรช เพราะเซสชันที่เข้าระบบก่อนรุ่นนี้ฝังห้องเดิมไว้ในเซสชัน รีเฟรชแล้วห้องไม่เปลี่ยน)
 */
async function refreshStudentClaims(uid, s) {
  const alumni = s.status === "graduated";
  if (!alumni && (!s.classId || (s.status ?? "active") !== "active")) return;
  const want = studentKey({ roles: [alumni ? "alumni" : "student"], classId: alumni ? "" : s.classId, grade: s.gradeLevel });
  const run = ++claimRun;
  if (studentKey(state.claims) === want) return;
  const live = () => run === claimRun && auth.currentUser?.uid === uid;
  for (let i = 0; i < 3 && live(); i++) {
    const r = await call("renewStudentToken", {}).catch(() => null);
    if (!live()) return;
    if (r?.token) {
      const cred = await signInWithCustomToken(auth, r.token).catch(() => null);
      const c = cred ? (await cred.user.getIdTokenResult().catch(() => null))?.claims : null;
      if (!live()) return;
      if (c && studentKey(c) === want) {
        state.user = auth.currentUser;
        const before = applyClaims(c);
        if (alumni) toast("คุณสำเร็จการศึกษาแล้ว ดูผลและดาวน์โหลดเกียรติบัตรได้อีก 1 ปี", "info", 8000);
        else if (before.classId && before.classId !== c.classId) toast(`ห้องเรียนของคุณเปลี่ยนเป็น ${classLabel(c.classId)} แล้ว`, "info", 6000);
        return;
      }
    }
    await sleep(2000 * (i + 1));
  }
}

/** claims จาก token ที่เก็บในเครื่อง (ใช้ตอนเปิดแอปโดยไม่มีอินเทอร์เน็ตและ token หมดอายุแล้ว) */
function storedClaims(user) {
  try {
    const part = user.toJSON().stsTokenManager.accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (c) => c.charCodeAt(0))));
  } catch {
    return {};
  }
}

const isKnown = (user) => store.get(KNOWN_KEY) === `${user.uid}|${sessionId()}`;

/**
 * เปิดแอปซ้ำบนเครื่องที่ยืนยันแล้ว: แสดงหน้าแรกทันทีจาก token ในเครื่อง แล้วยืนยันกับเซิร์ฟเวอร์ตามหลัง
 * เน็ตหลุดไม่ทำให้ออกจากระบบ จะลองใหม่เมื่อเน็ตกลับมา (การเช็กอินตรวจเซสชันที่เซิร์ฟเวอร์ทุกครั้งอยู่แล้ว)
 */
const CONFIRM_AFTER = 2500;
async function confirmLater(user, attempt = 0) {
  const live = () => auth.currentUser?.uid === user.uid;
  try {
    if (state.claims.tid) await syncTeacher();
    const c = (await user.getIdTokenResult(true)).claims;
    if (!live()) return;
    if (!c.roles) throw Object.assign(new Error("บัญชีนี้ไม่มีสิทธิ์ใช้งานแล้ว กรุณาติดต่อผู้ดูแลระบบ"), { code: "functions/permission-denied" });
    applyClaims(c);
    await registerDeviceSession({ quiet: true });
  } catch (e) {
    if (!live()) return;
    if (isRefusal(e)) {
      state.loginError = errorText(e);
      await signOut({ remote: true });
      return;
    }
    await Promise.race([
      new Promise((r) => window.addEventListener("online", r, { once: true })),
      sleep(Math.min(60_000, 5000 * 2 ** attempt)),
    ]);
    if (live()) confirmLater(user, attempt + 1);
  }
}

/** ให้เซิร์ฟเวอร์จับคู่บัญชีและซิงก์บทบาทล่าสุดของครู */
async function syncTeacher() {
  const r = await call("resolveLogin");
  state.mustSetPassword = !!r.newPassword;
  return r;
}

/** เพิ่งกรอกรหัสเข้าสู่ระบบในหน้านี้: token ที่ได้มามีสิทธิ์ล่าสุดอยู่แล้ว ไม่ต้องขอใหม่อีกรอบ */
let freshUntil = 0;
const freshSignIn = () => (freshUntil = Date.now() + 20_000);

async function afterSignIn(user) {
  const known = isKnown(user);
  const force = !known && Date.now() > freshUntil;
  freshUntil = 0;
  let session = null;
  let claims;
  try {
    claims = (await user.getIdTokenResult(force)).claims;
  } catch (e) {
    if (!known || isRefusal(e)) throw e;
    claims = storedClaims(user);
  }
  const instant = known && !!claims.roles;
  if (instant) {
    // ยืนยันกับเซิร์ฟเวอร์ตามหลัง (ดู confirmLater)
  } else if (!claims.roles && !claims.kiosk) {
    // บัญชี Google/อีเมล: ให้เซิร์ฟเวอร์จับคู่กับครูหรือนักเรียน
    const r = await syncTeacher();
    if (r.type === "student") {
      await signInWithCustomToken(auth, r.token);
      return false;
    }
    if (r.type === "unlinked") {
      state.kind = "unlinked";
      state.unlinkedEmail = r.email;
      return true;
    }
    claims = (await user.getIdTokenResult(true)).claims;
  } else if (claims.tid) {
    // ซิงก์บทบาทล่าสุดของครู (กรณีผู้ดูแลระบบเพิ่ม/ถอนบทบาท) ไปพร้อมกับลงทะเบียนเครื่อง
    session = registerDeviceSession();
    session.catch(() => undefined); // ข้อผิดพลาดจัดการตอนรอผลด้านล่าง
    const r = await syncTeacher().catch(() => undefined);
    if (r?.refresh !== false) claims = (await user.getIdTokenResult(true)).claims;
  }
  state.claims = claims;
  state.roles = claims.roles ?? [];
  state.kind = claims.kiosk ? "kiosk" : claims.sid ? "student" : "teacher";
  state.group = defaultGroup(state.roles, store.get(GROUP_KEY));
  if (askedGroup && state.group && askedGroup !== state.group && state.group !== "alumni") {
    toast(`บัญชีนี้ไม่ได้อยู่ในกลุ่ม${GROUPS[askedGroup].label} เปิดหน้าของ${GROUPS[state.group].label}ให้แทน`, "info", 6000);
  }
  askedGroup = null;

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
    unsubs.push(
      onSnapshot(
        doc(db, `students/${claims.sid}`),
        (s) => {
          state.student = s.exists() ? { id: s.id, ...s.data() } : null;
          // ตรวจกับข้อมูลจริงจากเซิร์ฟเวอร์เท่านั้น (ข้อมูลในแคชของเครื่องอาจเป็นห้องเดิม)
          if (state.student && !s.metadata.fromCache) refreshStudentClaims(user.uid, state.student);
        },
        () => undefined,
      ),
    );
  } else if (state.kind === "teacher" && claims.tid) {
    unsubs.push(
      onSnapshot(
        doc(db, `teachers/${claims.tid}`),
        (s) => {
          state.teacher = s.exists() ? { id: s.id, ...s.data() } : null;
          if (state.teacher && !s.metadata.fromCache) refreshTeacherClaims(user.uid, state.teacher);
        },
        () => undefined,
      ),
    );
  }
  if (state.kind === "kiosk") return true;
  if (instant) {
    state.session = { status: "ok", error: null, details: null };
    // การขอ token ใหม่ทำให้ฐานข้อมูลตัดแล้วต่อการเชื่อมต่อใหม่ จึงรอให้หน้าแรกโหลดข้อมูลเสร็จก่อน
    setTimeout(() => auth.currentUser?.uid === user.uid && confirmLater(user), CONFIRM_AFTER);
  } else {
    await (session ?? registerDeviceSession());
  }
  return true;
}

export function initAuth() {
  loadPublicSettings();
  getRedirectResult(auth).catch((e) => (state.loginError = errorText(e)));
  onAuthStateChanged(auth, async (user) => {
    cleanup();
    forgetAll();
    state.user = user;
    state.student = null;
    state.teacher = null;
    state.unlinkedEmail = null;
    state.mustSetPassword = false;
    if (!user) {
      Object.assign(state, { claims: {}, roles: [], group: null, kind: null, settings: null });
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
  freshSignIn();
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
    freshSignIn();
    await signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (e) {
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].includes(e?.code)) {
      throw new Error("อีเมลหรือรหัสผ่านไม่ถูกต้อง");
    }
    if (e?.code === "auth/too-many-requests") throw new Error("พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่");
    throw e;
  }
}

/** ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมล */
export async function mailResetLink(email) {
  await sendPasswordResetEmail(auth, email.trim());
}

/** ครูตั้งรหัสผ่านใหม่ของตนเอง · current ใช้เมื่อ Firebase ขอให้ยืนยันรหัสเดิมอีกครั้ง */
export async function setOwnPassword(password, current) {
  const user = auth.currentUser;
  if (current) await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
  await updatePassword(user, password);
  state.mustSetPassword = false;
  call("resolveLogin").catch(() => undefined); // ให้เซิร์ฟเวอร์บันทึกว่าเลิกใช้รหัสชั่วคราวแล้ว
}

/** ใช้ token ใหม่ของบัญชีเดิมต่อทันที (หลังเปลี่ยนอีเมล Firebase ยกเลิก token เดิมทุกเครื่อง) */
export async function adoptToken(token) {
  const { user } = await signInWithCustomToken(auth, token);
  const { claims } = await user.getIdTokenResult();
  state.user = auth.currentUser;
  applyClaims(claims);
}

/** ผูก Gmail ส่วนตัวที่เพิ่งเข้าสู่ระบบ กับรหัสนักเรียน + วันเกิด หรือเลขบัตรประชาชน */
export async function linkGmail(studentId, proof) {
  const r = await call("linkPersonalEmail", { studentId: String(studentId).trim(), ...proof });
  await signInWithCustomToken(auth, r.token);
  return r.message;
}

export async function signOut({ remote = false } = {}) {
  // โหลดส่วนการแจ้งเตือนเฉพาะเครื่องที่เคยเปิดไว้
  if (store.get("cwk.fcmToken")) await import("./push").then((m) => m.unregisterPush()).catch(() => undefined);
  if (!remote && state.user && state.kind !== "kiosk") {
    await call("endSession", { sessionId: sessionId() }).catch(() => undefined);
  }
  store.remove(SESSION_KEY);
  store.remove(KNOWN_KEY);
  cleanup();
  await fbSignOut(auth);
}

export async function retrySession() {
  await registerDeviceSession();
}
