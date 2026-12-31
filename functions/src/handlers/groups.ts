import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { db, FieldValue } from "../lib/firebase";
import { requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher } from "../lib/ctx";
import { obj, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { countTargets } from "../lib/kioskAssign";
import { isEmptySpec } from "../lib/targetSpec";
import { expandTargetSpec, readSpec, resyncActivityTargets, unknownStudentsMessage, type GroupDoc } from "../lib/targets";

/**
 * กลุ่มนักเรียนที่ตั้งไว้ล่วงหน้า (ฝ่ายกิจการนักเรียน/ผู้ดูแลระบบ)
 * เช่น "นักเรียนทุกคน", "ม.ต้น", "ม.4/1–4/3", "นักกีฬาโรงเรียน" (รายบุคคล) ใช้เลือกเป็นกลุ่มเป้าหมายตอนสร้างกิจกรรม
 * แก้ไขกลุ่มแล้ว กิจกรรมที่ยังไม่ปิดซึ่งใช้กลุ่มนี้จะได้สมาชิกล่าสุดอัตโนมัติ
 */
export const saveStudentGroup = onCall(callOpts({ timeoutSeconds: 300 }), async (req) => {
  await requireModule("groups");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const id = str(d.id, "รหัสกลุ่ม", { optional: true, pattern: RE.docId });
  const name = str(d.name, "ชื่อกลุ่ม", { max: 80 });
  const description = str(d.description, "คำอธิบาย", { optional: true, max: 300 });
  const spec = readSpec(d.spec, { allowGroups: false });
  if (isEmptySpec(spec)) fail("invalid-argument", "กรุณาเลือกสมาชิกของกลุ่มอย่างน้อย 1 รายการ (ทุกคน ระดับชั้น ห้อง หรือรายบุคคล)");

  const ref = id ? db.doc(`studentGroups/${id}`) : db.collection("studentGroups").doc();
  const [prevSnap, dup] = await Promise.all([ref.get(), db.collection("studentGroups").where("name", "==", name).limit(2).get()]);
  if (id && !prevSnap.exists) fail("not-found", "ไม่พบกลุ่มนักเรียน");
  if (dup.docs.some((x) => x.id !== ref.id)) fail("already-exists", `มีกลุ่มชื่อ "${name}" อยู่แล้ว`);

  const ex = await expandTargetSpec(spec);
  if (ex.unknownStudents.length) fail("invalid-argument", unknownStudentsMessage(ex.unknownStudents));
  const studentCount = await countTargets(ex.targets, ex.targetStudents);
  const doc: Record<string, unknown> = {
    name,
    description,
    spec,
    label: ex.targetLabel,
    classCount: ex.targets.length,
    studentCount,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: t.id,
  };
  if (!prevSnap.exists) {
    doc.createdAt = FieldValue.serverTimestamp();
    doc.createdBy = t.id;
  }
  await ref.set(doc, { merge: true });
  const prev = prevSnap.data() as GroupDoc | undefined;
  const resynced = prev ? await resyncActivityTargets({ groupId: ref.id }) : 0;
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: prev ? "update_student_group" : "create_student_group",
    target: `studentGroups/${ref.id}`,
    before: prev ? { name: prev.name, spec: prev.spec } : undefined,
    after: { name, spec, studentCount },
  });
  return { id: ref.id, studentCount, label: ex.targetLabel, resynced };
});

export const deleteStudentGroup = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const id = str(obj(req.data).id, "รหัสกลุ่ม", { pattern: RE.docId });
  const ref = db.doc(`studentGroups/${id}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "ไม่พบกลุ่มนักเรียน");
  const used = await db.collection("activities").where("targetSpec.groups", "array-contains", id).get();
  const open = used.docs.filter((a) => ["draft", "published"].includes(a.get("status") as string));
  if (open.length) {
    const names = open.slice(0, 3).map((a) => a.get("name") as string).join(", ");
    fail("failed-precondition", `ลบไม่ได้ กลุ่มนี้ยังใช้ในกิจกรรมที่ยังไม่ปิด: ${names}${open.length > 3 ? ` และอีก ${open.length - 3} กิจกรรม` : ""}`);
  }
  await ref.delete();
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: "delete_student_group",
    target: `studentGroups/${id}`,
    before: { name: snap.get("name"), spec: snap.get("spec") },
  });
  return { ok: true };
});

/** ดูตัวอย่างจำนวนนักเรียนของกลุ่มเป้าหมายก่อนบันทึก (ใช้ในฟอร์มกิจกรรม/กลุ่ม) */
export const previewTargets = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  await requireTeacher(ctx, "affairs", "admin");
  const spec = readSpec(obj(req.data).spec, { allowGroups: true });
  if (isEmptySpec(spec)) return { targetCount: 0, classCount: 0, individualCount: 0, label: "-", unknownStudents: [], targets: [] };
  const ex = await expandTargetSpec(spec);
  const targetCount = await countTargets(ex.targets, ex.targetStudents);
  return {
    targetCount,
    classCount: ex.targets.length,
    individualCount: ex.targetStudents.length,
    label: ex.targetLabel,
    targets: ex.targets,
    unknownStudents: ex.unknownStudents.slice(0, 50),
    missingGroups: ex.missingGroups,
  };
});
