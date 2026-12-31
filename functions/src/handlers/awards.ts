import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import type { Timestamp } from "firebase-admin/firestore";
import { callOpts } from "../config";
import { db, FieldValue } from "../lib/firebase";
import { requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { canManageClass, ctxOf, requireStudent, requireTeacher, type StudentDoc } from "../lib/ctx";
import { obj, oneOf, RE, str, strArr } from "../lib/validate";
import { auditDoc, writeAudit } from "../lib/audit";
import { sendToTopic, sendToUids } from "../lib/notify";
import { studentUid } from "../lib/claims";
import { AWARD_KINDS, validateAwardRules, type AdvisorRow, type AwardKind, type AwardRules, type OrganizerRow, type RoomRow, type StudentRow } from "../lib/awards";
import { GRADES, scoreDocId } from "../lib/awardScores";
import { writeBoard } from "../lib/awardBoard";
import { certRecord, ensureCode, newCode, registerRef, revokeInRegister, verifyLink } from "../lib/certRegister";
import { loadSemester } from "../lib/results";
import { rebuildSemesterSummary, recomputeSemester } from "../lib/summaries";

/** อนุมัติได้ครั้งละไม่เกินเท่านี้ (จำกัดการเขียนใน transaction เดียว) */
const MAX_BATCH = 200;
const heavy = { timeoutSeconds: 540, memory: "1GiB" } as const;

type AnyRow = RoomRow | StudentRow | AdvisorRow | OrganizerRow;

export interface AwardDoc {
  semesterId: string;
  semesterLabel: string;
  kind: AwardKind;
  /** ชื่อรางวัล ณ วันที่อนุมัติ */
  title: string;
  targetId: string;
  name: string;
  studentId: string | null;
  teacherId: string | null;
  classId: string | null;
  number: number | null;
  /** ห้องที่ปรึกษา (ครูที่ปรึกษาดีเด่น) */
  rooms: string[];
  /** ครูที่ปรึกษาของห้อง (ห้องเรียนดีเด่น) */
  advisors: string[];
  department: string;
  position: string;
  score: number;
  rank: number | null;
  parts: Record<string, number | null>;
  proposed: boolean;
  note: string;
  /** เลขที่เกียรติบัตร เช่น 12/2569 (ไม่ใช้ซ้ำแม้ยกเลิกรางวัล) */
  certNo: string;
  /** รหัสตรวจสอบบนเกียรติบัตร = รหัสรายการในทะเบียน certRegister (ไม่มี = อนุมัติก่อนเวอร์ชัน 1.14.0) */
  code?: string;
  templateId: string;
  date: string;
  approvedBy: string;
  approvedByName: string;
  approvedAt: unknown;
}

const semesterArg = (d: Record<string, unknown>) => str(d.semesterId, "ภาคเรียน", { pattern: RE.docId });
function dateArg(v: unknown): string {
  const s = str(v, "วันที่มอบ", { pattern: /^\d{4}-\d{2}-\d{2}$/ });
  if (Number.isNaN(Date.parse(`${s}T00:00:00Z`))) fail("invalid-argument", "วันที่มอบไม่ถูกต้อง");
  return s;
}
/** ว่าง = แบบรางวัลมาตรฐานของระบบ */
async function templateArg(v: unknown): Promise<string> {
  const id = str(v, "แบบเกียรติบัตร", { optional: true, pattern: RE.docId });
  if (id && !(await db.doc(`certificateTemplates/${id}`).get()).exists) fail("not-found", "ไม่พบแบบเกียรติบัตรที่เลือก อาจถูกลบไปแล้ว");
  return id;
}

/** แก้เกณฑ์ให้คะแนนและโควตา แล้วคิดคะแนนของภาคเรียนที่เปิดดูอยู่ใหม่ */
export const saveAwardRules = onCall(callOpts(heavy), async (req) => {
  await requireModule("contest");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const rules = validateAwardRules(d.rules);
  const semesterId = str(d.semesterId, "ภาคเรียน", { optional: true, pattern: RE.docId });
  const ref = db.doc("settings/awards");
  const prev = await ref.get();
  await ref.set({ ...rules, updatedAt: FieldValue.serverTimestamp(), updatedBy: t.id });
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "save_award_rules", target: ref.path, before: prev.data(), after: rules });
  if (semesterId) await rebuildSemesterSummary(semesterId);
  return { ok: true };
});

/** คิดคะแนนใหม่ทันที · ภาคเรียนที่ปิดแล้วใช้ผลของนักเรียน ณ วันปิด ไม่ประเมินซ้ำ */
export const refreshAwardScores = onCall(callOpts(heavy), async (req) => {
  await requireModule("contest");
  const ctx = ctxOf(req);
  await requireTeacher(ctx, "affairs", "admin");
  const semesterId = semesterArg(obj(req.data));
  const sem = await loadSemester(semesterId);
  if (sem.status === "active") await recomputeSemester(semesterId);
  else await rebuildSemesterSummary(semesterId);
  return { ok: true };
});

async function scoreRows(semesterId: string, kind: AwardKind): Promise<{ rows: Map<string, AnyRow>; rules: AwardRules | null }> {
  const ids = kind === "student" ? GRADES.map((g) => scoreDocId(semesterId, kind, g)) : [scoreDocId(semesterId, kind)];
  const snaps = await db.getAll(...ids.map((x) => db.doc(`awardScores/${x}`)));
  const field = kind === "advisor" || kind === "organizer" ? kind : "rows";
  const rows = new Map<string, AnyRow>();
  for (const s of snaps) for (const r of (s.get(field) as AnyRow[] | undefined) ?? []) rows.set(r.id, r);
  return { rows, rules: (snaps.find((s) => s.exists)?.get("rules") as AwardRules | undefined) ?? null };
}

/** ข้อมูลผู้รับรางวัลที่พิมพ์ลงเกียรติบัตร เก็บไว้ ณ วันที่อนุมัติ */
async function recipientOf(kind: AwardKind, row: AnyRow): Promise<Partial<AwardDoc>> {
  if (kind === "student") {
    const r = row as StudentRow;
    return { studentId: r.id, classId: r.classId, number: r.number };
  }
  if (kind === "room") {
    const c = await db.doc(`classes/${row.id}`).get();
    return { classId: row.id, advisors: ((c.get("advisors") as { name: string }[] | undefined) ?? []).map((a) => a.name) };
  }
  const t = await db.doc(`teachers/${row.id}`).get();
  return { teacherId: row.id, rooms: (row as AdvisorRow).rooms ?? [], department: t.get("department") ?? "", position: t.get("position") ?? "" };
}

/**
 * อนุมัติรางวัล (ฝ่ายกิจการนักเรียน) → ผู้รับดาวน์โหลดเกียรติบัตรของตนได้ทันที
 * เลือกคนที่ระบบไม่ได้เสนอชื่อได้ แต่ต้องระบุเหตุผล · อนุมัติซ้ำไม่ออกเลขที่ใหม่ · อนุมัติให้ตนเองไม่ได้
 * ทุกใบลงทะเบียนคุมพร้อมรหัสตรวจสอบในขั้นตอนเดียวกัน จึงไม่มีเกียรติบัตรที่อยู่นอกทะเบียน
 */
export const approveAwards = onCall(callOpts({ timeoutSeconds: 120, memory: "512MiB" }), async (req) => {
  await requireModule("contest");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const semesterId = semesterArg(d);
  const kind = oneOf(d.kind, AWARD_KINDS, "ประเภทรางวัล");
  const targetIds = strArr(d.targetIds, "ผู้รับรางวัล", { min: 1, max: MAX_BATCH, pattern: RE.docId });
  const date = dateArg(d.date);
  const note = str(d.note, "เหตุผล", { optional: true, max: 300 });
  const [sem, templateId, { rows, rules }] = await Promise.all([loadSemester(semesterId), templateArg(d.templateId), scoreRows(semesterId, kind)]);
  if (!rules) fail("failed-precondition", "ยังไม่มีคะแนนของภาคเรียนนี้ กรุณากด “คำนวณใหม่” ก่อน");
  const picked = targetIds.map((id) => rows.get(id) ?? fail("not-found", `ไม่พบคะแนนของ ${id} ในภาคเรียนนี้ กรุณากด “คำนวณใหม่” แล้วเลือกอีกครั้ง`));
  if ((kind === "advisor" || kind === "organizer") && targetIds.includes(t.id)) fail("permission-denied", "อนุมัติรางวัลให้ตนเองไม่ได้ กรุณาให้ฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบคนอื่นอนุมัติ");
  if (note.length < 3 && picked.some((r) => !r.proposed)) fail("invalid-argument", "มีรายชื่อที่ระบบไม่ได้เสนอ กรุณาระบุเหตุผลที่เลือก");
  const opinions = kind === "student" ? await db.getAll(...targetIds.map((id) => db.doc(`awardOpinions/${semesterId}_${id}`))) : [];
  const against = opinions.filter((o) => o.get("opinion") === "object");
  const objected = new Set(against.map((o) => o.get("studentId") as string));
  if (against.length && note.length < 3) fail("invalid-argument", `ครูที่ปรึกษาไม่เห็นด้วยกับการเสนอชื่อ ${against[0].get("studentName")} กรุณาระบุเหตุผลที่อนุมัติ`);
  const people = await Promise.all(picked.map((r) => recipientOf(kind, r)));

  const counter = db.doc(`counters/awardCert_${sem.year}`);
  const refs = picked.map((r) => db.doc(`awards/${semesterId}_${kind}_${r.id}`));
  const added = await db.runTransaction(async (tx) => {
    const [cur, ...existing] = await tx.getAll(counter, ...refs);
    let n = (cur.get("n") as number | undefined) ?? 0;
    const out: AwardDoc[] = [];
    picked.forEach((row, i) => {
      if (existing[i].exists) return;
      const award: AwardDoc = {
        semesterId,
        semesterLabel: sem.label,
        kind,
        title: rules.titles[kind],
        targetId: row.id,
        name: row.name,
        studentId: null,
        teacherId: null,
        classId: null,
        number: null,
        rooms: [],
        advisors: [],
        department: "",
        position: "",
        ...people[i],
        score: row.score,
        rank: row.rank,
        parts: row.parts,
        proposed: row.proposed,
        note: row.proposed && !objected.has(row.id) ? "" : note,
        certNo: `${++n}/${sem.year}`,
        code: newCode(),
        templateId,
        date,
        approvedBy: t.id,
        approvedByName: t.data.name,
        approvedAt: FieldValue.serverTimestamp(),
      };
      tx.create(refs[i], award);
      tx.create(registerRef(award.code!), certRecord(refs[i].id, award, award.code!));
      out.push(award);
    });
    if (!out.length) return out;
    tx.set(counter, { n, updatedAt: FieldValue.serverTimestamp() });
    tx.create(
      db.collection("auditLogs").doc(),
      auditDoc({
        actorUid: ctx.uid,
        actorName: t.data.name,
        action: "approve_award",
        target: `awards/${semesterId}_${kind}`,
        reason: note,
        after: { title: rules.titles[kind], date, recipients: out.map((a) => ({ id: a.targetId, name: a.name, score: a.score, certNo: a.certNo, proposed: a.proposed })) },
      }),
    );
    return out;
  });
  if (added.length) await writeBoard(semesterId);
  await notifyRecipients(added);
  return { ok: true, approved: added.length, skipped: picked.length - added.length };
});

async function notifyRecipients(list: AwardDoc[]): Promise<void> {
  if (!list.length) return;
  const { kind, title: award, semesterLabel } = list[0];
  const body = `${semesterLabel} · ดาวน์โหลดเกียรติบัตรได้ในแอป`;
  const title = `ยินดีด้วย ได้รับรางวัล${award}`;
  if (kind === "student") return sendToUids(list.map((a) => studentUid(a.targetId)), { title, body, link: "/s" });
  if (kind === "room") {
    await Promise.all(list.map((a) => sendToTopic(`class_${a.targetId}`, { title: `ยินดีด้วย ${a.name} ได้รับรางวัล${award}`, body, link: "/s" })));
    return;
  }
  const teachers = await db.getAll(...list.map((a) => db.doc(`teachers/${a.targetId}`)));
  await sendToUids(teachers.flatMap((x) => (x.get("authUids") as string[] | undefined) ?? []), { title, body, link: "/t/devices" });
}

/** ยกเลิกรางวัล: ผู้รับดาวน์โหลดเกียรติบัตรไม่ได้อีก และสแกน QR แล้วขึ้นว่ายกเลิก (เลขที่และเหตุผลยังอยู่ในทะเบียน) */
export const revokeAward = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const ref = db.doc(`awards/${str(d.awardId, "รางวัล", { max: 100, pattern: /^[A-Za-z0-9_-]+$/ })}`);
  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  const semesterId = await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (!cur.exists) fail("not-found", "ไม่พบรางวัลนี้ อาจถูกยกเลิกไปแล้ว");
    tx.delete(ref);
    revokeInRegister(tx, ref.id, cur.data() as AwardDoc, t.data.name, reason);
    tx.create(db.collection("auditLogs").doc(), auditDoc({ actorUid: ctx.uid, actorName: t.data.name, action: "revoke_award", target: ref.path, reason, before: cur.data() }));
    return cur.get("semesterId") as string;
  });
  await writeBoard(semesterId);
  return { ok: true };
});

/** เปลี่ยนแบบเกียรติบัตรและวันที่มอบของรางวัลประเภทนี้ที่อนุมัติไปแล้วทั้งภาคเรียน */
export const setAwardCertificate = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const semesterId = semesterArg(d);
  const kind = oneOf(d.kind, AWARD_KINDS, "ประเภทรางวัล");
  const date = dateArg(d.date);
  const templateId = await templateArg(d.templateId);
  const snap = await db.collection("awards").where("semesterId", "==", semesterId).where("kind", "==", kind).get();
  for (let i = 0; i < snap.size; i += 200) {
    const batch = db.batch();
    for (const x of snap.docs.slice(i, i + 200)) {
      batch.update(x.ref, { templateId, date });
      if (x.get("code")) batch.update(registerRef(x.get("code") as string), { date });
    }
    await batch.commit();
  }
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "set_award_certificate", target: `awards/${semesterId}_${kind}`, after: { templateId, date, count: snap.size } });
  return { ok: true, updated: snap.size };
});

/** นับการออกไฟล์ในทะเบียน (ผิดพลาดไม่กระทบการดาวน์โหลด) */
async function countPrints(codes: string[]): Promise<void> {
  const batch = db.batch();
  for (const c of codes) batch.update(registerRef(c), { prints: FieldValue.increment(1), lastPrintAt: FieldValue.serverTimestamp() });
  await batch.commit().catch((e) => logger.warn("นับการออกเกียรติบัตรไม่สำเร็จ", { error: String(e) }));
}

/** ห้องของนักเรียนในภาคเรียนนั้น (เลื่อนชั้นหรือจบไปแล้ว รางวัลของห้องยังเป็นของห้องเดิม) */
async function classThen(semesterId: string, s: { id: string; data: StudentDoc }): Promise<string> {
  return ((await db.doc(`results/${semesterId}_${s.id}`).get()).get("classId") as string | undefined) ?? s.data.classId;
}

/**
 * ข้อมูลสำหรับสร้างเกียรติบัตรของรางวัลที่อนุมัติแล้ว
 * นักเรียนได้เฉพาะรางวัลของตนและของห้อง · ครูได้ของตนและของห้องที่ปรึกษา · แบบ ภาพฟอร์ม และลายเซ็นไม่เปิดให้ผู้อื่นอ่าน
 * also = เลขที่รางวัลอื่นที่ใช้แบบเดียวกันและออกไฟล์พร้อมกัน (ฝ่ายกิจการฯ พิมพ์ทีละหลายใบ) → ได้รหัสตรวจสอบของแต่ละใบกลับไป
 */
export const getAwardCertificate = onCall(callOpts({ memory: "512MiB" }), async (req) => {
  await requireModule("certificates");
  const ctx = ctxOf(req);
  const d = obj(req.data);
  const id = str(d.awardId, "รางวัล", { max: 100, pattern: /^[A-Za-z0-9_-]+$/ });
  const also = strArr(d.also, "รางวัล", { max: MAX_BATCH, pattern: /^[A-Za-z0-9_-]{1,100}$/ });
  const student = ctx.sid ? await requireStudent(ctx, { alumni: true }) : null;
  const teacher = student ? null : await requireTeacher(ctx);
  const snap = await db.doc(`awards/${id}`).get();
  const a = snap.data() as AwardDoc | undefined;
  const mine = student
    ? a?.studentId === student.id || (a?.kind === "room" && a.classId === (await classThen(a.semesterId, student)))
    : !!a && (a.teacherId === teacher!.id || teacher!.roles.includes("executive") || canManageClass(teacher!, a.classId ?? ""));
  if (!a || !mine) fail("not-found", "ไม่พบรางวัลนี้ในบัญชีของคุณ อาจถูกยกเลิกไปแล้ว");

  let template: Record<string, unknown> | null = null;
  let image: string | null = null;
  let signs: Record<string, string> = {};
  if (a.templateId) {
    const [t, img, sign] = await db.getAll(...["certificateTemplates", "certificateImages", "certificateSigns"].map((c) => db.doc(`${c}/${a.templateId}`)));
    // แบบถูกลบไปแล้ว: ใช้แบบรางวัลมาตรฐานแทน
    if (t.exists) {
      const { name, orientation, background, thaiDigits, blocks } = t.data() as Record<string, unknown>;
      template = { name, orientation, background, thaiDigits, blocks };
      image = (img.get("data") as string | undefined) ?? null;
      signs = (sign.get("signs") as Record<string, string> | undefined) ?? {};
    }
  }
  const wide = !!teacher?.roles.some((r) => r === "affairs" || r === "executive" || r === "admin");
  const codes: Record<string, string> = {};
  for (const x of wide ? new Set([id, ...also]) : [id]) {
    const code = await ensureCode(x);
    if (code) codes[x] = code;
  }
  await countPrints(Object.values(codes));
  // ลิงก์ใน QR: {code} แทนด้วยรหัสของแต่ละใบ · null = ให้หน้าเว็บใช้ที่อยู่ของตัวเอง
  return { award: { ...a, id, code: codes[id], approvedAt: (a.approvedAt as Timestamp | null)?.toMillis?.() ?? null }, template, image, signs, codes, verifyUrl: verifyLink("{code}") };
});
