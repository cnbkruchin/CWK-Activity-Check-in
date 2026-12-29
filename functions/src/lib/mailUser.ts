import { auth } from "./firebase";

/**
 * บัญชีชั่วคราวสำหรับยืนยันอีเมล
 * Firebase ส่งอีเมลยืนยันได้เฉพาะ "ในนามบัญชีของอีเมลนั้น" จึงสร้างบัญชีชั่วคราว (ไม่มีสิทธิ์ใด ๆ) ถืออีเมลใหม่ไว้
 * จนกว่าเจ้าของจะกดลิงก์ อีเมลที่ยังไม่ยืนยันจึงไม่ถูกผูกกับบัญชีจริง
 */
const PREFIX = "verify_";
export const verifyUid = (kind: "student" | "teacher", id: string): string => `${PREFIX}${kind[0]}_${id}`;
export const isVerifyUid = (uid: string): boolean => uid.startsWith(PREFIX);
/** ลิงก์ที่ไม่ได้กดภายในกี่วันให้เลิกรอ */
export const VERIFY_DAYS = 3;

const notFound = (e: unknown) => (e as { code?: string }).code === "auth/user-not-found";

export async function userByEmail(email: string) {
  try {
    return await auth.getUserByEmail(email);
  } catch (e) {
    if (notFound(e)) return null;
    throw e;
  }
}

export async function deleteUserIfAny(uid: string): Promise<void> {
  try {
    await auth.deleteUser(uid);
  } catch (e) {
    if (!notFound(e)) throw e;
  }
}

/** บัญชีเข้าสู่ระบบของอีเมลนี้ (บัญชีชั่วคราวที่รอยืนยันไม่นับ และลบทิ้งเพื่อคืนอีเมลให้เจ้าของ) */
export async function loginUserByEmail(email: string) {
  const u = await userByEmail(email);
  if (!u || !isVerifyUid(u.uid)) return u;
  await deleteUserIfAny(u.uid);
  return null;
}
