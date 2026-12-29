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
  const found = await Promise.all(chunks(unique, 30).map((u) => db.collection("fcmTokens").where("uid", "in", u).get()));
  for (const snap of found) snap.forEach((d) => tokens.push(d.id));
  for (const part of chunks(tokens, 500)) await sendToTokens(part, m); // FCM รับได้ครั้งละไม่เกิน 500 เครื่อง
}

const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

async function sendToTokens(tokens: string[], m: PushMessage): Promise<void> {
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

/** ส่งแจ้งเตือนถึงครูที่ปรึกษาของห้อง */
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

/** ส่งแจ้งเตือนถึงครูตามรหัสครู (ทุกบัญชีที่ผูกไว้) */
export async function sendToTeachers(teacherIds: string[], m: PushMessage): Promise<void> {
  const ids = [...new Set(teacherIds)].filter(Boolean);
  if (!ids.length) return;
  const snaps = await db.getAll(...ids.map((id) => db.doc(`teachers/${id}`)));
  await sendToUids(snaps.filter((s) => s.get("active") === true).flatMap((s) => (s.get("authUids") as string[] | undefined) ?? []), m);
}

export function topicsFor(roles: string[], classId?: string): string[] {
  const t = roles.map((r) => `role_${r}`);
  if (classId) t.push(`class_${classId}`);
  return t;
}
