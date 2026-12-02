import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getDatabase, type Database } from "firebase-admin/database";
import { getStorage } from "firebase-admin/storage";
import { getMessaging } from "firebase-admin/messaging";

if (getApps().length === 0) {
  initializeApp();
}

export const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });

export const auth = getAuth();
let rtdbInstance: Database | undefined;
/** Realtime Database (สร้างเมื่อใช้งานครั้งแรก) */
export const rtdb = {
  ref: (path?: string) => (rtdbInstance ??= getDatabase()).ref(path),
};
export const bucket = () => getStorage().bucket();
export const messaging = () => getMessaging();
export { FieldValue, Timestamp };
