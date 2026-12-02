import { logger } from "firebase-functions/v2";
import { db, messaging } from "./firebase";
import { APP_URL } from "../config";

export interface PushMessage {
  title: string;
  body: string;
  link?: string;
}

/** URL เต็มของหน้าในแอป (APP_URL อาจมี path เช่น GitHub Pages: https://<user>.github.io/<repo>) */
export function appLink(path = "/"): string | null {
  const base = APP_URL.value().trim().replace(/\/$/, "");
  if (!/^https:\/\//.test(base)) return null;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

function webpush(m: PushMessage) {
  const link = appLink(m.link ?? "/");
  return {
    notification: { title: m.title, body: m.body },
    webpush: {
      notification: {
        icon: appLink("/icons/icon-192.png") ?? undefined,
        badge: appLink("/icons/badge-72.png") ?? undefined,
        lang: "th",
      },
      // FCM ต้องการลิงก์ https แบบเต็ม ถ้าไม่ได้ตั้ง APP_URL ให้ Service Worker จัดการจาก data.link
      fcmOptions: link ? { link } : undefined,
    },
    data: { link: m.link ?? "/" },
  };
}

/** ส่งแจ้งเตือนถึงหัวข้อ เช่น class_m1-1, role_executive */
export async function sendToTopic(topic: string, m: PushMessage): Promise<void> {
  try {
    await messaging().send({ topic, ...webpush(m) });
  } catch (e) {
    logger.warn("ส่งแจ้งเตือนตามหัวข้อไม่สำเร็จ", { topic, error: String(e) });
  }
}

/** ส่งแจ้งเตือนถึงผู้ใช้ทุกเครื่องที่ลงทะเบียน Web Push ไว้ */
export async function sendToUids(uids: string[], m: PushMessage): Promise<void> {
  const unique = [...new Set(uids)].filter(Boolean);
  if (unique.length === 0) return;
  const tokens: string[] = [];
  for (let i = 0; i < unique.length; i += 30) {
    const snap = await db.collection("fcmTokens").where("uid", "in", unique.slice(i, i + 30)).get();
    snap.forEach((d) => tokens.push(d.id));
  }
  if (tokens.length === 0) return;
  try {
    const res = await messaging().sendEachForMulticast({ tokens, ...webpush(m) });
    const stale: string[] = [];
    res.responses.forEach((r, i) => {
      const code = r.error?.code ?? "";
      if (code.includes("registration-token-not-registered") || code.includes("invalid-argument")) {
        stale.push(tokens[i]);
      }
    });
    await Promise.all(stale.map((t) => db.doc(`fcmTokens/${t}`).delete()));
  } catch (e) {
    logger.warn("ส่งแจ้งเตือนรายบุคคลไม่สำเร็จ", { error: String(e) });
  }
}

/** ส่งแจ้งเตือนถึงครูประจำชั้นของห้อง */
export async function sendToHomeroom(classId: string, m: PushMessage): Promise<void> {
  const snap = await db
    .collection("teachers")
    .where("homeroomClasses", "array-contains", classId)
    .where("active", "==", true)
    .get();
  const uids: string[] = [];
  snap.forEach((d) => uids.push(...((d.get("authUids") as string[]) ?? [])));
  await sendToUids(uids, m);
}

export function topicsFor(roles: string[], classId?: string): string[] {
  const t = roles.map((r) => `role_${r}`);
  if (classId) t.push(`class_${classId}`);
  return t;
}
