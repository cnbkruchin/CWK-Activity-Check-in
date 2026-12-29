import { randomBytes } from "node:crypto";
import type { DocumentReference, Transaction } from "firebase-admin/firestore";
import { db, FieldValue, Timestamp } from "./firebase";
import type { AwardKind } from "./awards";
import { appLink } from "./notify";

/**
 * ทะเบียนคุมเกียรติบัตรดีเด่น certRegister/{รหัสตรวจสอบ}
 * 1 รายการต่อเกียรติบัตร 1 เลขที่ ไม่มีการลบ: ยกเลิกรางวัลแล้วรายการยังอยู่ในสถานะ "ยกเลิก"
 * รหัสตรวจสอบสุ่ม 60 บิต พิมพ์พร้อม QR บนเกียรติบัตร เดาไม่ได้ ต่างจากเลขที่ซึ่งเรียงกัน
 */
export interface CertRecord {
  code: string;
  certNo: string;
  /** ลำดับที่และปี (ใช้เรียงทะเบียน) */
  n: number;
  year: number;
  awardId: string;
  semesterId: string;
  semesterLabel: string;
  kind: AwardKind;
  title: string;
  targetId: string;
  name: string;
  classId: string | null;
  rooms: string[];
  advisors: string[];
  position: string;
  department: string;
  date: string;
  approvedBy: string;
  approvedByName: string;
  approvedAt: unknown;
  status: "valid" | "revoked";
  revokedAt: unknown;
  revokedByName: string;
  revokeReason: string;
  /** จำนวนครั้งที่ออกไฟล์ และครั้งล่าสุด */
  prints: number;
  lastPrintAt: unknown;
}

/** ข้อมูลของรางวัลที่ใช้ลงทะเบียน (AwardDoc ใน handlers/awards.ts) */
export type CertSource = Pick<CertRecord, "certNo" | "semesterId" | "semesterLabel" | "kind" | "title" | "targetId" | "name" | "classId" | "rooms" | "advisors" | "position" | "department" | "date" | "approvedBy" | "approvedByName" | "approvedAt"> & { code?: string };

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // ไม่มี I L O U ที่อ่านสับสนกับเลข
export const newCode = (): string => [...randomBytes(12)].map((b) => ALPHABET[b % 32]).join("");
/** รหัสที่ผู้ใช้พิมพ์เอง: ตัดขีด/ช่องว่าง และอักษรที่มักอ่านผิด → null เมื่อรูปแบบไม่ถูกต้อง */
export function readCode(v: unknown): string | null {
  const s = String(v ?? "").toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(s) ? s : null;
}

export const registerRef = (code: string): DocumentReference => db.doc(`certRegister/${code}`);
/** ลิงก์ที่อยู่ใน QR (null = ยังไม่ได้ตั้ง APP_URL ให้หน้าเว็บใช้ที่อยู่ของตัวเอง) */
export const verifyLink = (code: string): string | null => appLink(`/verify/${code}`);

export function certRecord(awardId: string, a: CertSource, code: string): CertRecord {
  const [n, year] = a.certNo.split("/").map(Number);
  return {
    code, certNo: a.certNo, n: n || 0, year: year || 0, awardId,
    semesterId: a.semesterId, semesterLabel: a.semesterLabel, kind: a.kind, title: a.title, targetId: a.targetId, name: a.name,
    classId: a.classId ?? null, rooms: a.rooms ?? [], advisors: a.advisors ?? [], position: a.position ?? "", department: a.department ?? "",
    date: a.date, approvedBy: a.approvedBy, approvedByName: a.approvedByName, approvedAt: a.approvedAt ?? null,
    status: "valid", revokedAt: null, revokedByName: "", revokeReason: "", prints: 0, lastPrintAt: null,
  };
}

/** ยกเลิกรางวัล: คงรายการในทะเบียนไว้ (รางวัลที่อนุมัติก่อนมีทะเบียนจะถูกบันทึกเป็นรายการที่ยกเลิกแล้ว) */
export function revokeInRegister(tx: Transaction, awardId: string, a: CertSource, by: string, reason: string): void {
  const code = a.code ?? newCode();
  tx.set(registerRef(code), { ...(a.code ? {} : certRecord(awardId, a, code)), status: "revoked", revokedAt: FieldValue.serverTimestamp(), revokedByName: by, revokeReason: reason }, { merge: true });
}

/** ออกรหัสให้รางวัลที่อนุมัติไว้ก่อนมีทะเบียน → รหัส (มีแล้วคืนรหัสเดิม) */
export async function ensureCode(awardId: string): Promise<string | null> {
  const ref = db.doc(`awards/${awardId}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const a = snap.data() as CertSource;
    if (a.code) return a.code;
    const code = newCode();
    tx.create(registerRef(code), certRecord(awardId, a, code));
    tx.update(ref, { code });
    return code;
  });
}

/**
 * นำเกียรติบัตรที่ออกก่อนมีทะเบียนเข้าทะเบียนให้ครบ รวมใบที่ยกเลิกไปแล้ว (จากประวัติการใช้งานระบบ)
 * ทำซ้ำได้ ไม่เกิดรายการซ้ำ → จำนวนที่เพิ่ม
 */
export async function backfillRegister(): Promise<number> {
  let added = 0;
  const awards = await db.collection("awards").select("code").get();
  for (const d of awards.docs) if (!d.get("code") && (await ensureCode(d.id))) added++;

  const flag = db.doc("counters/certRegister");
  if ((await flag.get()).get("revokedDone") === true) return added;
  const [logs, known] = await Promise.all([db.collection("auditLogs").where("action", "==", "revoke_award").get(), db.collection("certRegister").select("certNo").get()]);
  const have = new Set(known.docs.map((d) => d.get("certNo") as string));
  for (const l of logs.docs) {
    const a = l.get("before") as (CertSource & { approvedAt?: { _seconds?: number } }) | null;
    if (!a?.certNo || have.has(a.certNo)) continue;
    have.add(a.certNo);
    const code = newCode();
    const at = a.approvedAt?._seconds; // ประวัติเก็บเวลาเป็นตัวเลข
    await registerRef(code).create({
      ...certRecord((l.get("target") as string).replace(/^awards\//, ""), { ...a, approvedAt: at ? Timestamp.fromMillis(at * 1000) : null }, code),
      status: "revoked",
      revokedAt: l.get("at"),
      revokedByName: l.get("actorName") ?? "",
      revokeReason: l.get("reason") ?? "",
    });
    added++;
  }
  await flag.set({ revokedDone: true, at: FieldValue.serverTimestamp() });
  return added;
}
