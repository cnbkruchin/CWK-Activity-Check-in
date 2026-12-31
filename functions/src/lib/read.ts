import type { DocumentSnapshot, Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { db } from "./firebase";
import { chunks, pool } from "./pool";

/** อ่านเอกสารหลายรายการพร้อมกัน คืนตามลำดับเดิม · fields = อ่านเฉพาะช่องที่ใช้ */
export async function readDocs(paths: string[], fields?: string[]): Promise<DocumentSnapshot[]> {
  const parts = await pool(chunks(paths, 200), 8, (part) => {
    const refs = part.map((p) => db.doc(p));
    return fields ? db.getAll(...refs, { fieldMask: fields }) : db.getAll(...refs);
  });
  return parts.flat();
}

/** ค้นหาแบบ "อยู่ในรายการ" (Firestore รับได้ครั้งละ 30 ค่า) โดยค้นทุกชุดพร้อมกัน */
export async function readIn(q: Query, field: string, values: string[]): Promise<QueryDocumentSnapshot[]> {
  const parts = await pool(chunks(values, 30), 8, async (part) => (await q.where(field, "in", part).get()).docs);
  return parts.flat();
}
