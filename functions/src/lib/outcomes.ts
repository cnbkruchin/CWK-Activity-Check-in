import { logger } from "firebase-functions/v2";
import { db, FieldValue } from "./firebase";
import type { ActivityDoc } from "./activity";
import { studentUid } from "./claims";
import type { EvalActivityRow } from "./evaluation";
import { sendToUids } from "./notify";
import type { ActivityRows } from "./results";
import { fmtNum } from "./time";

/** ผลของนักเรียน 1 คนในกิจกรรม 1 รายการ: kind ใช้เทียบว่าผลเปลี่ยนจากที่เคยแจ้งหรือไม่ */
export interface Outcome {
  kind: string;
  body: string;
}

/**
 * ข้อความแจ้งผลเมื่อปิดกิจกรรม: ผ่าน/ไม่ผ่าน ครบ/ไม่ครบ ต้องซ่อมหรือไม่
 * null = ไม่ต้องแจ้ง (เช่น ไม่ได้มากิจกรรมซ่อมที่ตัวเองไม่ต้องซ่อม)
 */
export function outcomeOf(row: EvalActivityRow, original: EvalActivityRow | undefined, passPercent: number): Outcome | null {
  const present = row.presence == null ? "" : `อยู่ร่วม ${fmtNum(row.presence)}%`;
  const passed = row.state === "attended";

  if (row.remedial) {
    if (row.remedialFor && !original) return null;
    if (passed) {
      if (!original) return { kind: "repair", body: `ผ่านกิจกรรมซ่อม ได้ ${fmtNum(row.earned)} ชม.` };
      return original.state === "remedied" ? { kind: "repair", body: `ผ่านกิจกรรมซ่อม “${original.name}” แล้ว นับ ${fmtNum(original.hours)} ชม.` } : null;
    }
    const stillFails = original && ["absent", "partial", "no_checkout"].includes(original.state);
    if (row.state === "partial") return { kind: `short:${row.presence ?? ""}`, body: `ไม่ผ่านกิจกรรมซ่อม ${present} (เกณฑ์ ${fmtNum(passPercent)}%)`.replace("  ", " ") };
    if (row.state === "no_checkout") return { kind: "no_checkout", body: "ไม่ผ่านกิจกรรมซ่อม เพราะไม่ได้เช็กเอาต์" };
    if (row.state === "absent" && stillFails) return { kind: "absent", body: `ไม่ได้มากิจกรรมซ่อม “${original.name}” ยังต้องซ่อม` };
    return null;
  }

  const redo = row.counts === false ? "กิจกรรมนี้ไม่ใช้คิดชั่วโมงสาธารณประโยชน์ ไม่ต้องซ่อม" : "ต้องซ่อมกิจกรรมนี้";
  const got = row.counts === false ? "" : ` ได้ ${fmtNum(row.earned)} ชม.`;
  switch (row.state) {
    case "attended":
      return row.full === false && row.presence != null && row.presence < 100
        ? { kind: `part:${row.presence}`, body: `ผ่าน แต่เข้าร่วมไม่ครบ (${present})${got}` }
        : { kind: "full", body: `ผ่าน เข้าร่วมครบ${got}` };
    case "remedied":
      return { kind: "repair", body: `ผ่าน (ซ่อม)${got}` };
    case "partial":
      return { kind: `short:${row.presence ?? ""}`, body: `ไม่ผ่าน ${present || "อยู่ไม่ครบ"} (เกณฑ์ ${fmtNum(passPercent)}%) ${redo}` };
    case "no_checkout":
      return { kind: "no_checkout", body: `ไม่ผ่าน เพราะไม่ได้เช็กเอาต์ ${redo}${row.counts === false ? "" : " · ถ้าอยู่จนจบ ให้ยื่นคำร้อง"}` };
    case "absent":
      return { kind: "absent", body: `ไม่ผ่าน เพราะขาดกิจกรรม ${redo}` };
    case "leave":
      return { kind: "leave", body: "ลา (อนุมัติแล้ว) ไม่ต้องซ่อม" };
    case "fraud":
      return { kind: "fraud", body: "ไม่ผ่าน ครูยืนยันว่าทุจริต กรุณาติดต่อฝ่ายกิจการนักเรียน" };
    default:
      return null;
  }
}

/**
 * close   = เพิ่งปิดกิจกรรม: แจ้งทุกคนที่ผลยังไม่เคยแจ้งหรือเปลี่ยนไป
 * refresh = แก้กิจกรรมที่ปิดอยู่: แจ้งเฉพาะคนที่เคยแจ้งแล้วผลเปลี่ยน
 * cleared = ล้างผลการเช็กอินทั้งกิจกรรม: ไม่แจ้ง และเริ่มนับใหม่
 */
export type AnnounceMode = "close" | "refresh" | "cleared";

/** ใครต้องได้รับแจ้งบ้าง และผลที่ต้องจำไว้ (prev = ผลที่แจ้งไปครั้งก่อน, null = ยังไม่เคยแจ้งกิจกรรมนี้) */
export function planAnnouncements(
  now: Map<string, Outcome>,
  prev: Record<string, string> | null,
  mode: AnnounceMode,
  reopened: boolean,
): { send: Map<string, string[]>; store: Record<string, string> | null } {
  const send = new Map<string, string[]>();
  if (mode === "cleared") return { send, store: {} };
  if (mode === "refresh" && !prev) return { send, store: null };
  // กิจกรรมเก่าที่ปิดก่อนมีระบบแจ้งผล แล้วเปิดมาแก้: จดผลไว้เฉย ๆ ไม่แจ้งย้อนหลังทั้งกิจกรรม
  const quiet = mode === "close" && !prev && reopened;
  const store: Record<string, string> = { ...(prev ?? {}) };
  for (const [sid, o] of now) {
    const known = prev?.[sid];
    if (mode === "refresh" && known === undefined) continue;
    store[sid] = o.kind;
    if (!quiet && known !== o.kind) send.set(o.body, [...(send.get(o.body) ?? []), sid]);
  }
  return { send, store };
}

/** แจ้งผลรายคนของกิจกรรม แล้วจดไว้ที่ activities/{id}/private/outcomes เพื่อไม่แจ้งซ้ำ */
export async function announceOutcomes(id: string, a: ActivityDoc, rows: ActivityRows, mode: AnnounceMode, passPercent: number): Promise<void> {
  try {
    const ref = db.doc(`activities/${id}/private/outcomes`);
    const snap = await ref.get();
    const now = new Map<string, Outcome>();
    for (const [sid, r] of rows) {
      const o = outcomeOf(r.row, r.original, passPercent);
      if (o) now.set(sid, o);
    }
    const { send, store } = planAnnouncements(now, snap.exists ? ((snap.get("students") as Record<string, string>) ?? {}) : null, mode, !!a.reopenedAt);
    if (!store) return;
    await ref.set({ students: store, updatedAt: FieldValue.serverTimestamp() });
    await Promise.all([...send].map(([body, sids]) => sendToUids(sids.map(studentUid), { title: `ผลกิจกรรม: ${a.name}`, body, link: "/s" })));
  } catch (e) {
    // แจ้งไม่ได้ต้องไม่ทำให้การปิดกิจกรรมล้มเหลว ผลยังดูได้ในแอป
    logger.warn("แจ้งผลกิจกรรมไม่สำเร็จ", { id, error: String(e) });
  }
}
