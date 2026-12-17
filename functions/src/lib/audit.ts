import { db, FieldValue } from "./firebase";

export interface AuditEntry {
  actorUid: string;
  actorName: string;
  action: string;
  target: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
  meta?: Record<string, unknown>;
}

/** บันทึก Audit log ทุกการแก้ไขโดยครู/ผู้ดูแลระบบ */
export async function writeAudit(e: AuditEntry): Promise<void> {
  await db.collection("auditLogs").add(auditDoc(e));
}

export function auditDoc(e: AuditEntry): Record<string, unknown> {
  return {
    ...e,
    reason: e.reason ?? "",
    before: e.before === undefined ? null : JSON.parse(JSON.stringify(e.before)),
    after: e.after === undefined ? null : JSON.parse(JSON.stringify(e.after)),
    at: FieldValue.serverTimestamp(),
  };
}
