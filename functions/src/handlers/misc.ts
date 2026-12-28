import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { callOpts } from "../config";
import { db, FieldValue, messaging } from "../lib/firebase";
import { ctxOf } from "../lib/ctx";
import { obj, str } from "../lib/validate";
import { topicsFor } from "../lib/notify";
import { getSettings } from "../lib/settings";
import { VERSION } from "../version";

/** เวลาเซิร์ฟเวอร์ (ใช้ปรับนาฬิกาฝั่ง client) และเวอร์ชันของระบบหลังบ้าน */
export const serverTime = onCall(callOpts(), () => ({ now: Date.now(), version: VERSION }));

/** ค่าตั้งค่าที่มีผลจริง (รวมค่าเริ่มต้น) ใช้เมื่อผู้ดูแลระบบยังไม่เคยบันทึกหน้าตั้งค่า */
export const getAppSettings = onCall(callOpts(), async (req) => {
  ctxOf(req);
  return getSettings();
});

/** ลงทะเบียน Web Push token และสมัครหัวข้อตามบทบาท/ห้อง */
export const registerPushToken = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const token = str(d.token, "FCM token", { min: 20, max: 4096 });
  const topics = topicsFor(ctx.roles.filter((r) => r !== "kiosk"), ctx.classId);
  const ref = db.doc(`fcmTokens/${token}`);
  const prev = await ref.get();
  const prevTopics = (prev.get("topics") as string[]) ?? [];
  for (const t of prevTopics.filter((x) => !topics.includes(x))) {
    await messaging().unsubscribeFromTopic(token, t).catch((e) => logger.warn("unsubscribe", String(e)));
  }
  for (const t of topics.filter((x) => !prevTopics.includes(x) || prev.get("uid") !== ctx.uid)) {
    await messaging().subscribeToTopic(token, t).catch((e) => logger.warn("subscribe", String(e)));
  }
  await ref.set({ uid: ctx.uid, topics, updatedAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

/** ยกเลิก token (ออกจากระบบ) */
export const unregisterPushToken = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const token = str(obj(req.data).token, "FCM token", { min: 20, max: 4096 });
  const ref = db.doc(`fcmTokens/${token}`);
  const snap = await ref.get();
  if (snap.exists && snap.get("uid") === ctx.uid) {
    for (const t of (snap.get("topics") as string[]) ?? []) {
      await messaging().unsubscribeFromTopic(token, t).catch(() => undefined);
    }
    await ref.delete();
  }
  return { ok: true };
});
