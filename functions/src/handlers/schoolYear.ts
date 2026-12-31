import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { auth, db, FieldValue, rtdb } from "../lib/firebase";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher, type StudentDoc, type Teacher } from "../lib/ctx";
import { bool, classIdOf, num, obj, oneOf, RE, str, strArr } from "../lib/validate";
import { hashBirthDate, hashSecret, verifyBirthDate, verifySecret } from "../lib/birthdate";
import { missingInfo, parseStudentRows } from "../lib/studentImport";
import { pool } from "../lib/pool";
import { readDocs } from "../lib/read";
import { studentUid } from "../lib/claims";
import { MAX_ADVISORS_PER_CLASS } from "../lib/teacherImport";
import { moveError, nameKey, type Move } from "../lib/schoolYear";
import { resyncActivityTargets } from "../lib/targets";
import { writeAudit } from "../lib/audit";
import { advisorsOf, checkPlan, countPlan, createdBy, loadPlan, movesOf, planRef, planYear, runSteps, seatOf, syncAccounts, writeSteps, type Entrant, type PlanDoc, type Term } from "../lib/yearPlan";
import { deleteFaceData } from "./face";

const MAX_MOVES = 2000;
/** เวลาที่กันไม่ให้กดซ้อน (นานกว่าเวลาทำงานสูงสุดของฟังก์ชัน) */
const LOCK_MS = 10 * 60_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** แก้แผนฉบับร่าง (อ่านและเขียนใน transaction เผื่อผู้ดูแลระบบสองคนแก้พร้อมกัน) */
async function editPlan(from: number, t: Teacher, fn: (p: PlanDoc) => Partial<PlanDoc>): Promise<void> {
  const ref = planRef(from);
  await db.runTransaction(async (tx) => {
    const cur = ((await tx.get(ref)).data() as PlanDoc | undefined) ?? { from, to: from + 1, status: "draft" as const };
    if (cur.status !== "draft") fail("failed-precondition", "แผนนี้เริ่มใช้แล้ว แก้ไขไม่ได้");
    tx.set(ref, { ...cur, ...fn(cur), updatedAt: FieldValue.serverTimestamp(), updatedBy: t.id });
  });
}

/** แผนล่าสุดที่เริ่มใช้ไปแล้ว และยังย้อนกลับได้หรือไม่ */
async function lastApplied(from: number) {
  const snap = await planRef(from - 1).get();
  const p = snap.data() as PlanDoc | undefined;
  if (p?.status !== "applied") return null;
  const why = p.stepsReady ? await undoBlocker(p.to) : "เกิน 30 วันแล้ว";
  return { from: p.from, to: p.to, at: p.appliedAt?.toMillis() ?? null, by: p.appliedByName ?? "", counts: p.counts ?? null, undo: why === null, undoNote: why ?? "" };
}

/** ปีใหม่มีการใช้งานจริงแล้ว ย้อนกลับไม่ได้ */
async function undoBlocker(year: number): Promise<string | null> {
  const ids = (await db.collection("semesters").where("year", ">=", year).get()).docs.map((d) => d.id);
  if (!ids.length) return null;
  const [acts, points] = await Promise.all(["activities", "pointsLedger"].map((c) => db.collection(c).where("semesterId", "in", ids.slice(0, 30)).limit(1).get()));
  if (!acts.empty) return `มีกิจกรรมของปีการศึกษา ${year} แล้ว`;
  return points.empty ? null : `มีคะแนนของปีการศึกษา ${year} แล้ว`;
}

/** แผนฉบับเต็มสำหรับหน้าเว็บ (ใช้ชื่อฟิลด์สั้น เพราะส่งทั้งโรงเรียนในครั้งเดียว) */
async function view() {
  const d = await loadPlan();
  const status = d.plan?.status ?? "draft";
  const [checks, last] = await Promise.all([checkPlan(d), lastApplied(d.from)]);
  const first = d.semesters.get(`${d.to}-1`);
  return {
    from: d.from,
    to: d.to,
    status,
    busy: status !== "draft" && (d.plan?.lockUntil ?? 0) > Date.now(),
    progress: d.plan?.progress ?? null,
    term: d.plan?.term ?? null,
    firstTerm: first ? { label: first.label, startDate: first.startDate, endDate: first.endDate } : null,
    students: d.rows.map(({ s, move, set, n }) => ({ id: s.studentId, p: s.prefix ?? "", f: s.firstName ?? "", l: s.lastName ?? "", c: s.classId, n: s.number, a: move.a, c2: move.c ?? null, n2: n, ...(move.n ? { want: move.n } : {}), ...(set ? { set } : {}), ...(s.status === "suspended" ? { off: true } : {}) })),
    entrants: d.entrants.map((e) => ({ id: e.studentId, p: e.prefix, f: e.firstName, l: e.lastName, c2: e.classId, n2: e.n, back: e.back, same: e.same, nid: !!e.nationalIdHash })),
    advisors: d.advisors,
    advisorsNow: d.advisorsNow,
    advisorsSet: Object.keys(advisorsOf(d.plan)),
    teachers: [...d.teachers].filter(([, t]) => t.active).map(([id, t]) => ({ id, name: t.name })).sort((a, b) => a.name.localeCompare(b.name, "th")),
    counts: countPlan(d),
    checks,
    last,
  };
}

/** รายชื่อปีใหม่จากไฟล์ Excel: คนที่มีในระบบแล้ว = จัดห้อง · คนที่ไม่มี = นักเรียนใหม่ */
async function addRoster(from: number, t: Teacher, input: unknown) {
  if (!Array.isArray(input) || !input.length) fail("invalid-argument", "ไม่พบรายชื่อในไฟล์");
  if (input.length > 300) fail("invalid-argument", "ส่งได้ครั้งละไม่เกิน 300 แถว");
  const { rows, errors } = parseStudentRows(input as Record<string, unknown>[], { full: false });
  const [people, planned] = await Promise.all([db.collection("students").select("fullName", "firstName", "lastName", "classId", "status").get(), planRef(from).collection("entrants").get()]);
  const already = new Map(planned.docs.map((x) => [x.id, x.data() as Entrant]));
  type Known = Pick<StudentDoc, "fullName" | "firstName" | "lastName" | "classId" | "status">;
  const known = new Map(people.docs.map((d) => [d.id, d.data() as Known]));
  const byName = new Map<string, string[]>();
  for (const [id, s] of known) byName.set(nameKey(s.firstName, s.lastName), [...(byName.get(nameKey(s.firstName, s.lastName)) ?? []), id]);
  const inFile = new Set(rows.map((r) => r.studentId));
  const emailOf = new Map((await readDocs([...new Set(rows.flatMap((r) => (r.schoolEmail ? [`emailIndex/${r.schoolEmail}`] : [])))])).map((x) => [x.id, x]));

  const moves: Record<string, Move> = {};
  const entrants: Entrant[] = [];
  const renamed: { row: number; studentId: string; before: string; after: string }[] = [];
  await pool(rows, 6, async (r) => {
    try {
      const c = classIdOf(r.gradeLevel, r.room);
      const s = known.get(r.studentId);
      if (s && r.firstName && nameKey(s.firstName, s.lastName) !== nameKey(r.firstName, r.lastName)) renamed.push({ row: r.row, studentId: r.studentId, before: s.fullName, after: `${r.prefix}${r.firstName} ${r.lastName}`.trim() });
      if (s && (s.status === "active" || s.status === "suspended")) {
        const m = seatOf({ classId: c, number: r.number });
        const wrong = moveError(s.classId, m);
        if (wrong) throw new Error(wrong);
        moves[r.studentId] = m;
        return;
      }
      // อยู่ในแผนแล้ว: ไฟล์รอบหลังจัดห้องใหม่ได้โดยไม่ต้องกรอกวันเกิดซ้ำ
      const had = already.get(r.studentId);
      if (had && !r.birthDate) {
        entrants.push({ ...had, ...(r.firstName && r.lastName ? { prefix: r.prefix, firstName: r.firstName, lastName: r.lastName } : {}), classId: c, number: r.number });
        return;
      }
      const missing = missingInfo(r);
      if (missing) throw new Error(s ? `${missing} (ผู้ที่กลับเข้าเรียนต้องมีชื่อและวันเกิด)` : `ไม่พบรหัสนี้ในระบบ จึงเป็นนักเรียนใหม่ · ${missing}`);
      if (r.schoolEmail) {
        const idx = emailOf.get(r.schoolEmail);
        if (idx?.exists && !(idx.get("type") === "student" && idx.get("studentId") === r.studentId)) throw new Error("อีเมลโรงเรียนนี้ถูกใช้กับบัญชีอื่นแล้ว");
      }
      entrants.push({
        studentId: r.studentId,
        prefix: r.prefix,
        firstName: r.firstName,
        lastName: r.lastName,
        classId: c,
        number: r.number,
        schoolEmail: r.schoolEmail || null,
        birthDateHash: await hashBirthDate(r.birthDate),
        nationalIdHash: r.nationalId ? await hashSecret(r.nationalId) : null,
        back: !!s,
        same: s ? null : await findSame((byName.get(nameKey(r.firstName, r.lastName)) ?? []).filter((id) => !inFile.has(id)), known, r.birthDate, r.nationalId),
      });
    } catch (e) {
      errors.push({ row: r.row, message: (e as Error).message });
    }
  });
  const batch = db.batch();
  for (const e of entrants) batch.set(planRef(from).collection("entrants").doc(e.studentId), e);
  await editPlan(from, t, (p) => ({ moves: JSON.stringify({ ...movesOf(p), ...moves }) }));
  await batch.commit();
  errors.sort((a, b) => a.row - b.row);
  renamed.sort((a, b) => a.row - b.row);
  return { moved: Object.keys(moves).length, entrants: entrants.filter((e) => !e.back).length, back: entrants.filter((e) => e.back).length, same: entrants.filter((e) => e.same).length, renamed, errors };
}

/** นักเรียนเดิมที่ชื่อตรงกันแต่รหัสต่างกัน (มักเกิดจากกรอกรหัสใหม่ให้คนที่เรียนต่อ ม.4) · วันเกิดไม่ตรง = คนละคน */
async function findSame(ids: string[], known: Map<string, Pick<StudentDoc, "fullName" | "classId">>, birthDate: string, nationalId: string | null): Promise<Entrant["same"]> {
  for (const id of ids) {
    const secret = await db.doc(`studentSecrets/${id}`).get();
    const birth = secret.get("birthDateHash") as string | undefined;
    const nid = secret.get("nationalIdHash") as string | undefined;
    const sure = (!!birth && (await verifyBirthDate(birthDate, birth))) || (!!nid && !!nationalId && (await verifySecret(nationalId, nid)));
    if (sure || !birth) return { id, name: known.get(id)!.fullName, classId: known.get(id)!.classId, sure };
  }
  return null;
}

/**
 * แผนขึ้นปีการศึกษาใหม่ (ผู้ดูแลระบบ) ไม่มีผลกับข้อมูลจริงจนกว่าจะเรียก startSchoolYear
 * op: get ดูแผน · moves แก้รายคน · roster นำเข้ารายชื่อปีใหม่ · entrant ยืนยันหรือลบนักเรียนใหม่ · advisors ครูที่ปรึกษา · reset ล้างแผน
 */
export const schoolYearPlan = onCall(callOpts({ timeoutSeconds: 300, memory: "1GiB" }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  const op = oneOf(d.op, ["get", "moves", "roster", "entrant", "advisors", "reset"] as const, "คำสั่ง");
  if (op === "get") return view();
  const { from } = await planYear();
  // แผนที่เปิดค้างไว้ในหน้าจอเป็นของปีก่อน (มีคนเริ่มใช้ไปแล้ว)
  if (num(d.from, "ปีการศึกษา", { int: true }) !== from) fail("failed-precondition", "แผนนี้เปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่");

  if (op === "moves") {
    if (!Array.isArray(d.set) || !d.set.length || d.set.length > MAX_MOVES) fail("invalid-argument", "กรุณาเลือกนักเรียน");
    const set = (d.set as unknown[]).map((x) => {
      const r = obj(x);
      const id = str(r.id, "รหัสนักเรียน", { pattern: RE.studentId });
      if (bool(r.reset)) return { id, move: null };
      const a = oneOf(r.a, ["go", "grad", "out", "wait"] as const, "รายการ");
      const n = num(r.n, "เลขที่", { optional: true, int: true, min: 1, max: 80 });
      return { id, move: (a === "go" ? { a, c: str(r.c, "ห้องใหม่", { pattern: RE.classId }), ...(Number.isNaN(n) ? {} : { n }) } : { a }) as Move };
    });
    for (let i = 0; i < set.length; i += 300) {
      const part = set.slice(i, i + 300);
      const snaps = await db.getAll(...part.map((x) => db.doc(`students/${x.id}`)), { fieldMask: ["classId", "status", "fullName"] });
      snaps.forEach((s, k) => {
        const status = s.get("status");
        if (!s.exists || (status !== "active" && status !== "suspended")) fail("not-found", `ไม่พบนักเรียนรหัส ${part[k].id} ที่กำลังเรียนอยู่`);
        const wrong = part[k].move && moveError(s.get("classId") as string, part[k].move);
        if (wrong) fail("invalid-argument", `${s.get("fullName")}: ${wrong}`);
      });
    }
    await editPlan(from, t, (p) => {
      const moves = movesOf(p);
      for (const { id, move } of set) {
        if (move) moves[id] = move;
        else delete moves[id];
      }
      return { moves: JSON.stringify(moves) };
    });
    return { ok: true };
  }

  if (op === "roster") return addRoster(from, t, d.rows);

  if (op === "entrant") {
    const id = str(d.id, "รหัสนักเรียน", { pattern: RE.studentId });
    const decision = oneOf(d.decision, ["same", "new", "drop"] as const, "คำตอบ");
    const ref = planRef(from).collection("entrants").doc(id);
    const e = (await ref.get()).data() as Entrant | undefined;
    if (!e) fail("not-found", "ไม่พบรายชื่อนี้ในแผน");
    if (decision === "same") {
      if (!e.same) fail("failed-precondition", "ไม่มีนักเรียนเดิมที่ตรงกับรายชื่อนี้");
      const s = (await db.doc(`students/${e.same.id}`).get()).data() as StudentDoc;
      if (s.status === "active" || s.status === "suspended") {
        const m = seatOf(e);
        const wrong = moveError(s.classId, m);
        if (wrong) fail("failed-precondition", wrong);
        await editPlan(from, t, (p) => ({ moves: JSON.stringify({ ...movesOf(p), [s.studentId]: m }) }));
      } else {
        await editPlan(from, t, () => ({}));
        await planRef(from).collection("entrants").doc(s.studentId).set({ ...e, studentId: s.studentId, back: true, same: null });
      }
      await ref.delete();
    } else {
      await editPlan(from, t, () => ({}));
      if (decision === "new") await ref.update({ same: null });
      else await ref.delete();
    }
    return { ok: true };
  }

  if (op === "advisors") {
    const set = Object.entries(obj(d.set)).map(([c, ids]) => [str(c, "ห้อง", { pattern: RE.classId }), strArr(ids, "ครูที่ปรึกษา", { pattern: RE.docId, max: MAX_ADVISORS_PER_CLASS })] as const);
    if (set.length > 120) fail("invalid-argument", "จำนวนห้องมากเกินไป");
    await editPlan(from, t, (p) => ({ advisors: JSON.stringify({ ...advisorsOf(p), ...Object.fromEntries(set) }) }));
    return { ok: true };
  }

  await editPlan(from, t, () => ({ moves: "{}", advisors: "{}" }));
  await db.recursiveDelete(planRef(from).collection("entrants"));
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "reset_school_year_plan", target: `yearPlans/${from}` });
  return { ok: true };
});

/** กันกดซ้อน และเปลี่ยนสถานะของแผน · คืนแผนก่อนเปลี่ยน */
async function lock(from: number, undo: boolean): Promise<PlanDoc> {
  const ref = planRef(from);
  return db.runTransaction(async (tx) => {
    const p = ((await tx.get(ref)).data() as PlanDoc | undefined) ?? { from, to: from + 1, status: "draft" as const };
    const [idle, running] = undo ? (["applied", "undoing"] as const) : (["draft", "applying"] as const);
    if (p.status !== idle && p.status !== running) fail("failed-precondition", undo ? "ไม่มีการขึ้นปีการศึกษาที่ย้อนกลับได้" : "ขึ้นปีการศึกษานี้ไปแล้ว");
    if (p.status === running && (p.lockUntil ?? 0) > Date.now()) fail("failed-precondition", "กำลังดำเนินการอยู่ กรุณารอสักครู่");
    tx.set(ref, { ...p, status: running, lockUntil: Date.now() + LOCK_MS, ...(undo && p.status === idle ? { progress: { done: 0, total: p.progress?.total ?? 0 } } : {}) });
    return p;
  });
}

/**
 * เริ่มใช้แผน (เลื่อนชั้นทั้งโรงเรียน) หรือย้อนกลับ (undo) · หยุดกลางทางแล้วกดซ้ำได้ ระบบทำต่อจากที่ค้าง
 * ผลของปีที่ผ่านไปแล้วคงเดิมทุกอย่าง นักเรียนที่จบเข้าดูผลของตนได้อีก 1 ปี
 */
export const startSchoolYear = onCall(callOpts({ timeoutSeconds: 540, memory: "1GiB" }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  const from = num(d.from, "ปีการศึกษา", { int: true });
  const undo = bool(d.undo);
  const ref = planRef(from);
  const reason = undo ? str(d.reason, "เหตุผล", { min: 3, max: 300 }) : "";
  if (undo) {
    const p = (await ref.get()).data() as PlanDoc | undefined;
    if (p?.status === "applied" && !p.stepsReady) fail("failed-precondition", "เกิน 30 วันแล้ว ย้อนกลับไม่ได้");
    const why = p?.status === "applied" ? await undoBlocker(p.to) : null;
    if (why) fail("failed-precondition", `${why} จึงย้อนกลับไม่ได้`);
  }

  const p = await lock(from, undo);
  try {
    if (!undo && !(p.status === "applying" && p.stepsReady)) {
      const data = await loadPlan();
      const { block } = await checkPlan(data);
      if (data.from !== from) fail("failed-precondition", "แผนนี้เปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่");
      if (block.length) fail("failed-precondition", block.map((x) => x.text).join("\n"));
      await writeSteps(data, readTerm(d.term, data.to, data.semesters.has(`${data.to}-1`)));
    }
  } catch (e) {
    // ยังไม่ได้แก้ข้อมูลจริง กลับไปเป็นฉบับร่าง
    await ref.update({ status: "draft", lockUntil: 0, stepsReady: false });
    throw e;
  }

  try {
    const changes = await runSteps(from, undo ? "undo" : "apply");
    await syncAccounts(changes);
    if (undo) {
      for (const sid of createdBy(changes)) {
        await deleteFaceData(sid);
        await rtdb.ref(`presence/${studentUid(sid)}`).remove();
        await auth.deleteUser(studentUid(sid)).catch(() => undefined);
      }
      await ref.update({ status: "draft", lockUntil: 0, stepsReady: false, progress: FieldValue.delete(), appliedAt: FieldValue.delete(), counts: FieldValue.delete() });
      await db.recursiveDelete(ref.collection("steps"));
    } else {
      await ref.update({ status: "applied", lockUntil: 0, appliedAt: FieldValue.serverTimestamp(), appliedBy: t.id, appliedByName: t.data.name });
    }
    await resyncActivityTargets();
  } catch (e) {
    await ref.update({ lockUntil: 0 }); // กดซ้ำเพื่อทำต่อได้ทันที
    throw e;
  }
  const counts = ((await ref.get()).data() as PlanDoc).counts ?? p.counts ?? null;
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: undo ? "undo_school_year" : "start_school_year", target: `yearPlans/${from}`, reason, after: { from, to: from + 1, ...counts } });
  return { ok: true, from, to: from + 1, counts };
});

function readTerm(v: unknown, year: number, exists: boolean): Term {
  if (exists) return { startDate: "", endDate: "" }; // สร้างภาคเรียนที่ 1 ไว้แล้ว ใช้วันที่เดิม
  const d = obj(v);
  const startDate = str(d.startDate, `วันเปิดภาคเรียนที่ 1/${year}`, { pattern: DATE });
  const endDate = str(d.endDate, `วันปิดภาคเรียนที่ 1/${year}`, { pattern: DATE });
  if (endDate <= startDate) fail("invalid-argument", "วันปิดภาคต้องหลังวันเปิดภาค");
  return { startDate, endDate };
}
