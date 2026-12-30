// ตัวช่วยสำหรับทดสอบ Cloud Functions บน Emulator
import { createHmac, randomBytes, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { getApps as getAdminApps, initializeApp as initAdmin } from "firebase-admin/app";
import { getAuth as adminAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getDatabase } from "firebase-admin/database";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithCustomToken } from "firebase/auth";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

export const PROJECT_ID = "demo-cwk-activity";
export const REGION = "asia-southeast1";
const DB_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? "127.0.0.1:9000";
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const FUNCTIONS_PORT = Number(process.env.FUNCTIONS_EMULATOR_PORT ?? 5001);

if (getAdminApps().length === 0) {
  initAdmin({
    projectId: PROJECT_ID,
    databaseURL: `http://${DB_HOST}?ns=${PROJECT_ID}`,
    storageBucket: `${PROJECT_ID}.appspot.com`,
  });
}
export const adb = getFirestore();
export const aauth = adminAuth();
export const artdb = getDatabase();
export { Timestamp };

/** รันงานตามกำหนดเวลา (Emulator ไม่รันให้เอง) เช่น runScheduled("dailyCleanup") */
export async function runScheduled(name) {
  process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: PROJECT_ID, databaseURL: `http://${DB_HOST}?ns=${PROJECT_ID}`, storageBucket: `${PROJECT_ID}.appspot.com` });
  const handlers = createRequire(import.meta.url)("../../functions/lib/handlers/scheduled.js");
  await handlers[name].run({ scheduleTime: new Date().toISOString() });
}

let n = 0;
/** สร้าง client แยกต่อผู้ใช้ แล้วเข้าสู่ระบบด้วย custom token */
export async function clientFor(token) {
  const app = initializeApp({ projectId: PROJECT_ID, apiKey: "demo-key", appId: "demo-app" }, `c${++n}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${AUTH_HOST}`, { disableWarnings: true });
  const fns = getFunctions(app, REGION);
  connectFunctionsEmulator(fns, "127.0.0.1", FUNCTIONS_PORT);
  if (token) await signInWithCustomToken(auth, token);
  const call = async (name, data) => (await httpsCallable(fns, name, { timeout: 120_000 })(data)).data;
  return { app, auth, call };
}

/** ผู้ใช้ครูพร้อม claims และเอกสาร teachers */
export async function seedTeacher(id, { roles, homeroomClasses = [], name = id }) {
  const uid = `uid-${id}`;
  await aauth.createUser({ uid, email: `${id}@demo-cwk.test`, emailVerified: true, displayName: name }).catch(() => undefined);
  await aauth.setCustomUserClaims(uid, { roles, tid: id, hc: homeroomClasses, admin: roles.includes("admin") });
  await adb.doc(`teachers/${id}`).set({ name, email: `${id}@demo-cwk.test`, roles, homeroomClasses, active: true, authUids: [uid], maxDevices: null });
  await adb.doc(`emailIndex/${id}@demo-cwk.test`).set({ type: "teacher", teacherId: id });
  return clientFor(await aauth.createCustomToken(uid));
}

export function hashBirth(iso) {
  const salt = randomBytes(16);
  const hash = scryptSync(iso, salt, 32, { N: 16384, r: 8, p: 1 });
  return ["s1", salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function seedStudent(studentId, classId, number, { birth = "2012-05-20", face = null } = {}) {
  const grade = Number(classId.slice(1, 2));
  await adb.doc(`students/${studentId}`).set({
    studentId,
    prefix: "ด.ช.",
    firstName: `นักเรียน${studentId}`,
    lastName: "ทดสอบ",
    fullName: `ด.ช.นักเรียน${studentId} ทดสอบ`,
    gradeLevel: grade,
    room: Number(classId.split("-")[1]),
    classId,
    number,
    schoolEmail: null,
    personalEmail: null,
    boundDeviceId: null,
    faceStatus: face ? "approved" : "none",
    consent: face ? { version: "1.0", deviceId: "seed", guardianConfirmed: true, declined: false, withdrawnAt: null } : null,
    status: "active",
    onTimeStreak: 0,
  });
  await adb.doc(`studentSecrets/${studentId}`).set({ birthDateHash: hashBirth(birth) });
  if (face) {
    await adb.doc(`faceProfiles/${studentId}`).set({
      studentId,
      classId,
      status: "approved",
      descriptors: ["front", "left", "right"].map((angle, i) => ({ angle, v: jitter(face, 0.005 * (i + 1)) })),
    });
  }
}

/** descriptor สังเคราะห์ (เวกเตอร์หนึ่งหน่วย 128 มิติ) */
export function faceVector(seed) {
  const v = Array.from({ length: 128 }, (_, i) => Math.sin(seed * 12.9898 + i * 78.233) * 0.5 + Math.cos(seed * i * 0.37));
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return v.map((x) => x / norm);
}

export function jitter(v, amount) {
  return v.map((x, i) => x + (i % 2 === 0 ? amount : -amount));
}

/** เลื่อนพิกัดไปทางทิศเหนือ m เมตร */
export function northOf(loc, m) {
  return { lat: loc.lat + m / 111_195, lng: loc.lng };
}

export function readSecret() {
  const raw = readFileSync(new URL("../../functions/.secret.local", import.meta.url), "utf8");
  return raw.match(/QR_HMAC_SECRET=(.+)/)[1].trim();
}

export function signQr(secret, activityId, kind, slot) {
  const sig = createHmac("sha256", secret).update(`act|${activityId}|${kind}|${slot}`).digest("base64url").slice(0, 27);
  return `A1.${activityId}.${kind}.${slot}.${sig}`;
}

export async function expectError(promise, pattern) {
  try {
    await promise;
  } catch (e) {
    if (pattern && !pattern.test(e.message)) {
      throw new Error(`ข้อความผิดพลาดไม่ตรง: "${e.message}" (คาดว่า ${pattern})`);
    }
    return e;
  }
  throw new Error(`คาดว่าจะเกิดข้อผิดพลาด ${pattern}`);
}

export async function clearAll() {
  for (const host of [process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080"]) {
    await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: "DELETE" });
  }
  await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099"}/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: "DELETE" });
  await artdb.ref("/").remove();
}
