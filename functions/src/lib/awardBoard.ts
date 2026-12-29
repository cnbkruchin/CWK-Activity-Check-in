import { db, FieldValue } from "./firebase";
import { AWARD_KINDS, type AwardKind } from "./awards";

/** ผู้ได้รับรางวัลที่ประกาศให้ทุกคนที่เข้าสู่ระบบเห็น (ไม่มีรหัสนักเรียน คะแนนรายข้อ หรือเหตุผล) */
export interface Winner {
  name: string;
  title: string;
  classId: string | null;
  rooms: string[];
  advisors: string[];
  department: string;
  score: number;
}

/** สร้างประกาศผลใหม่จากรางวัลที่อนุมัติแล้ว · ไม่ส่ง extra = ปรับเฉพาะภาคเรียนที่ประกาศไปแล้ว */
export async function writeBoard(semesterId: string, extra?: Record<string, unknown>): Promise<number> {
  const ref = db.doc(`awardBoards/${semesterId}`);
  if (!extra && !(await ref.get()).exists) return 0;
  const snap = await db.collection("awards").where("semesterId", "==", semesterId).get();
  const winners = Object.fromEntries(AWARD_KINDS.map((k) => [k, [] as Winner[]])) as Record<AwardKind, Winner[]>;
  const rows = snap.docs.map((d) => d.data()).sort((a, b) => String(a.classId ?? a.rooms?.[0] ?? "").localeCompare(String(b.classId ?? b.rooms?.[0] ?? ""), "en", { numeric: true }) || (b.score as number) - (a.score as number));
  for (const a of rows) {
    winners[a.kind as AwardKind].push({ name: a.name, title: a.title, classId: a.classId ?? null, rooms: a.rooms ?? [], advisors: a.advisors ?? [], department: a.department ?? "", score: a.score });
  }
  await ref.set({ ...extra, semesterId, winners, count: snap.size, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return snap.size;
}
