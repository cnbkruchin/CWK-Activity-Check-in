import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { db, FieldValue } from "../lib/firebase";
import { requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher } from "../lib/ctx";
import { bool, obj, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { MAX_TEMPLATES, mergeSigns, validateCertificateTemplate, validateConsentLetter, validateEmblem, validateFormImage, validateSignature } from "../lib/paperDocs";

/**
 * แบบเกียรติบัตร (ฝ่ายกิจการนักเรียน/ผู้ดูแลระบบ)
 * ภาพฟอร์มเก็บแยกที่ certificateImages/{id} รายการแบบจึงโหลดได้เร็วโดยไม่ต้องดึงภาพ
 * ภาพลายเซ็นเก็บที่ certificateSigns/{id} อ่านได้เฉพาะฝ่ายกิจการฯ และผู้ดูแลระบบ (ผู้รับรางวัลได้ผ่าน getAwardCertificate)
 */
export const saveCertificateTemplate = onCall(callOpts(), async (req) => {
  await requireModule("certificates");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const id = str(d.id, "รหัสแบบเกียรติบัตร", { optional: true, pattern: RE.docId });
  const next = validateCertificateTemplate(d.template);
  const image = d.image === undefined || d.image === null ? null : validateFormImage(d.image);
  const makeDefault = bool(d.isDefault);

  const col = db.collection("certificateTemplates");
  const ref = id ? col.doc(id) : col.doc();
  const imageRef = db.doc(`certificateImages/${ref.id}`);
  const signRef = db.doc(`certificateSigns/${ref.id}`);
  const { prev, isDefault, signCount } = await db.runTransaction(async (tx) => {
    const [all, imageSnap, signSnap] = await Promise.all([tx.get(col), tx.get(imageRef), tx.get(signRef)]);
    const cur = all.docs.find((x) => x.id === ref.id);
    if (id && !cur) fail("not-found", "ไม่พบแบบเกียรติบัตรนี้ อาจถูกลบไปแล้ว");
    if (!cur && all.size >= MAX_TEMPLATES) fail("resource-exhausted", `มีแบบเกียรติบัตรครบ ${MAX_TEMPLATES} แบบแล้ว กรุณาลบแบบที่ไม่ใช้ก่อน`);
    if (all.docs.some((x) => x.id !== ref.id && x.get("name") === next.name)) fail("already-exists", `มีแบบชื่อ "${next.name}" อยู่แล้ว`);
    if (next.background.kind === "image" && !image && !imageSnap.exists) fail("invalid-argument", "กรุณาเลือกไฟล์ภาพฟอร์มเกียรติบัตร");
    const signs = mergeSigns(next.blocks, d.signs, (signSnap.get("signs") as Record<string, string> | undefined) ?? {});

    // มีแบบหลักได้แบบเดียวเสมอ: แบบแรก หรือแบบที่ผู้ใช้เลือก
    const others = all.docs.filter((x) => x.id !== ref.id && x.get("isDefault") === true);
    const def = makeDefault || others.length === 0;
    if (def) others.forEach((x) => tx.update(x.ref, { isDefault: false }));
    tx.set(ref, {
      ...next,
      isDefault: def,
      createdAt: cur ? cur.get("createdAt") : FieldValue.serverTimestamp(),
      createdBy: cur ? cur.get("createdBy") : t.id,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: t.id,
    });
    if (next.background.kind === "image") {
      if (image) tx.set(imageRef, { data: image, updatedAt: FieldValue.serverTimestamp() });
    } else if (imageSnap.exists) {
      tx.delete(imageRef);
    }
    const signCount = Object.keys(signs).length;
    if (signCount) tx.set(signRef, { signs, updatedAt: FieldValue.serverTimestamp(), updatedBy: t.id });
    else if (signSnap.exists) tx.delete(signRef);
    return { prev: cur?.data(), isDefault: def, signCount };
  });
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: prev ? "update_certificate" : "create_certificate",
    target: `certificateTemplates/${ref.id}`,
    before: prev ? { name: prev.name, isDefault: prev.isDefault, background: prev.background } : undefined,
    after: { name: next.name, isDefault, background: next.background, imageChanged: !!image && next.background.kind === "image", signatures: signCount, signaturesChanged: Object.keys((d.signs ?? {}) as object).length > 0 },
  });
  return { id: ref.id, isDefault };
});

export const deleteCertificateTemplate = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const id = str(obj(req.data).id, "รหัสแบบเกียรติบัตร", { pattern: RE.docId });
  const col = db.collection("certificateTemplates");
  const name = await db.runTransaction(async (tx) => {
    const all = await tx.get(col);
    const cur = all.docs.find((x) => x.id === id);
    if (!cur) fail("not-found", "ไม่พบแบบเกียรติบัตรนี้ อาจถูกลบไปแล้ว");
    // ลบแบบหลัก → แบบที่เหลือแบบแรกเป็นแบบหลักแทน
    const rest = all.docs.filter((x) => x.id !== id);
    if (cur.get("isDefault") === true && rest.length) tx.update(rest[0].ref, { isDefault: true });
    tx.delete(cur.ref);
    tx.delete(db.doc(`certificateImages/${id}`));
    tx.delete(db.doc(`certificateSigns/${id}`));
    return cur.get("name") as string;
  });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "delete_certificate", target: `certificateTemplates/${id}`, before: { name } });
  return { ok: true };
});

/** ข้อความในหนังสือขออนุญาตผู้ปกครอง (รายการข้อมูลที่เก็บ/สิทธิ์ ใช้จากข้อความความยินยอมในหน้าตั้งค่า) */
export const saveConsentLetter = onCall(callOpts(), async (req) => {
  await requireModule("face");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const next = validateConsentLetter(d.letter);
  const emblem = d.garuda === undefined || d.garuda === null ? null : validateEmblem(d.garuda);
  // ลายเซ็นผู้ลงนาม: ไม่ส่ง = ใช้ภาพเดิม · ค่าว่าง = เอาออก · เก็บแยกในที่ที่นักเรียนอ่านไม่ได้
  const keep = d.signature === undefined || d.signature === null;
  const signature = keep || d.signature === "" ? "" : validateSignature(d.signature);
  const ref = db.doc("settings/consentLetter");
  const signRef = db.doc("signatures/consentLetter");
  const { cur, signed, hadSignature } = await db.runTransaction(async (tx) => {
    const [cur, sign] = await Promise.all([tx.get(ref), tx.get(signRef)]);
    const signed = keep ? sign.exists : !!signature;
    if (signed && !next.signerName) fail("invalid-argument", "กรุณากรอกชื่อผู้ลงนามให้ตรงกับลายเซ็น");
    tx.set(ref, { ...next, garuda: emblem ?? cur.get("garuda") ?? "", updatedAt: FieldValue.serverTimestamp(), updatedBy: t.id });
    if (signature) tx.set(signRef, { data: signature, updatedAt: FieldValue.serverTimestamp(), updatedBy: t.id });
    else if (!keep && sign.exists) tx.delete(signRef);
    return { cur, signed, hadSignature: sign.exists };
  });
  const before = cur.data();
  if (before) delete before.garuda; // ไม่เก็บภาพใน Audit log
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "save_consent_letter", target: ref.path, before, after: { ...next, garudaChanged: !!emblem, signature: signature ? "changed" : !keep && hadSignature ? "removed" : signed ? "kept" : "none" } });
  return { ok: true, signature: signed };
});
