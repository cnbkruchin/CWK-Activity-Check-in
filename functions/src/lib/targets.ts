import { logger } from "firebase-functions/v2";
import { db, FieldValue } from "./firebase";
import { fail } from "./errors";
import { countTargets } from "./kioskAssign";
import {
  classSort,
  describeSpec,
  gradeOf,
  mergeSpecs,
  parseTargetSpec,
  resolveClasses,
  sameList,
  TargetSpecError,
  type TargetSpec,
} from "./targetSpec";

export interface GroupDoc {
  name: string;
  description?: string;
  spec: TargetSpec;
  label?: string;
  studentCount?: number;
  classCount?: number;
}

export interface ExpandedTargets {
  targets: string[];
  targetStudents: string[];
  targetGrades: number[];
  targetLabel: string;
  groupNames: Record<string, string>;
  unknownStudents: string[];
  missingGroups: string[];
}

/** แคชระหว่างประมวลผลหลายกิจกรรมพร้อมกัน */
export interface ExpandCache {
  classes?: { id: string; gradeLevel?: number }[];
  groups: Map<string, GroupDoc | null>;
  students: Map<string, { classId: string; status: string } | null>;
}

export function newExpandCache(): ExpandCache {
  return { groups: new Map(), students: new Map() };
}

/** แปลง spec จากผู้ใช้ ข้อผิดพลาดเป็น HttpsError ภาษาไทย */
export function readSpec(v: unknown, opts: { allowGroups?: boolean } = {}): TargetSpec {
  try {
    return parseTargetSpec(v, opts);
  } catch (e) {
    if (e instanceof TargetSpecError) fail("invalid-argument", e.message);
    throw e;
  }
}

async function classList(cache: ExpandCache) {
  if (!cache.classes) {
    const snap = await db.collection("classes").get();
    cache.classes = snap.docs.map((d) => ({ id: d.id, gradeLevel: d.get("gradeLevel") as number | undefined }));
  }
  return cache.classes;
}

async function loadGroups(ids: string[], cache: ExpandCache) {
  const need = ids.filter((id) => !cache.groups.has(id));
  if (need.length) {
    const snaps = await db.getAll(...need.map((id) => db.doc(`studentGroups/${id}`)));
    snaps.forEach((s) => cache.groups.set(s.id, s.exists ? (s.data() as GroupDoc) : null));
  }
}

async function loadStudents(ids: string[], cache: ExpandCache) {
  const need = ids.filter((id) => !cache.students.has(id));
  for (let i = 0; i < need.length; i += 200) {
    const snaps = await db.getAll(...need.slice(i, i + 200).map((id) => db.doc(`students/${id}`)));
    snaps.forEach((s) =>
      cache.students.set(s.id, s.exists ? { classId: s.get("classId") as string, status: s.get("status") as string } : null),
    );
  }
}

/**
 * แตก TargetSpec เป็นห้อง/รายบุคคลจริง
 * - กลุ่มที่ตั้งไว้ล่วงหน้าถูกรวมเข้ามา (สมาชิกปัจจุบันของกลุ่ม)
 * - ทุกคน/ทั้งระดับชั้น ใช้ห้องที่มีในระบบ ณ ตอนนี้ และจะถูกเติมอัตโนมัติเมื่อนำเข้านักเรียนเพิ่ม
 * - รายบุคคลที่อยู่ในห้องเป้าหมายแล้วถูกตัดออก (ไม่นับซ้ำ)
 */
export async function expandTargetSpec(spec: TargetSpec, cache: ExpandCache = newExpandCache()): Promise<ExpandedTargets> {
  await loadGroups(spec.groups, cache);
  const groupNames: Record<string, string> = {};
  const missingGroups: string[] = [];
  const parts: TargetSpec[] = [{ ...spec, groups: [] }];
  for (const gid of spec.groups) {
    const g = cache.groups.get(gid);
    if (!g) {
      missingGroups.push(gid);
      continue;
    }
    groupNames[gid] = g.name;
    parts.push({ ...g.spec, groups: [] });
  }
  const eff = mergeSpecs(...parts);
  const targets = resolveClasses(eff, await classList(cache));

  await loadStudents(eff.students, cache);
  const unknownStudents: string[] = [];
  const targetStudents: string[] = [];
  const grades = new Set<number>([...eff.grades, ...targets.map(gradeOf)]);
  for (const sid of eff.students) {
    const s = cache.students.get(sid);
    if (!s) {
      unknownStudents.push(sid);
      continue;
    }
    // กลุ่มที่ตั้งไว้ยังมีชื่อคนที่จบหรือย้ายออกไปแล้ว ไม่นำมาเป็นเป้าหมาย
    if (s.status === "graduated" || s.status === "transferred") continue;
    if (targets.includes(s.classId)) continue;
    targetStudents.push(sid);
    if (gradeOf(s.classId)) grades.add(gradeOf(s.classId));
  }
  if (eff.all) for (let g = 1; g <= 6; g++) grades.add(g);
  return {
    targets: targets.sort(classSort),
    targetStudents,
    targetGrades: [...grades].filter(Boolean).sort((a, b) => a - b),
    targetLabel: describeSpec(spec, groupNames),
    groupNames,
    unknownStudents,
    missingGroups,
  };
}

export function unknownStudentsMessage(ids: string[]): string {
  const head = ids.slice(0, 8).join(", ");
  return `ไม่พบรหัสนักเรียนในระบบ: ${head}${ids.length > 8 ? ` และอีก ${ids.length - 8} คน` : ""}`;
}

/**
 * ปรับกลุ่มเป้าหมายของกิจกรรมที่ยังไม่ปิด ให้ตรงกับข้อมูลล่าสุด
 * เรียกหลังนำเข้านักเรียน (มีห้องใหม่) หรือหลังแก้ไขกลุ่มนักเรียน
 */
export async function resyncActivityTargets(filter: { groupId?: string } = {}): Promise<number> {
  const q = filter.groupId
    ? db.collection("activities").where("targetSpec.groups", "array-contains", filter.groupId)
    : db.collection("activities").where("status", "in", ["draft", "published"]);
  const snap = await q.get();
  const cache = newExpandCache();
  const frozen = new Set((await db.collection("semesters").where("frozen", "==", true).get()).docs.map((d) => d.id));
  let changed = 0;
  for (const d of snap.docs) {
    const status = d.get("status") as string;
    if ((status !== "draft" && status !== "published") || frozen.has(d.get("semesterId") as string)) continue;
    const spec = d.get("targetSpec") as TargetSpec | undefined;
    if (!spec) continue;
    try {
      const ex = await expandTargetSpec(spec, cache);
      const sameTargets = sameList(ex.targets, d.get("targets") ?? []) && sameList(ex.targetStudents, d.get("targetStudents") ?? []);
      const count = await countTargets(ex.targets, ex.targetStudents);
      if (sameTargets && count === d.get("targetCount") && ex.targetLabel === d.get("targetLabel")) continue;
      await d.ref.update({
        targets: ex.targets,
        targetStudents: ex.targetStudents,
        targetGrades: ex.targetGrades,
        targetLabel: ex.targetLabel,
        targetCount: count,
        targetsSyncedAt: FieldValue.serverTimestamp(),
      });
      changed++;
    } catch (e) {
      logger.error("ปรับกลุ่มเป้าหมายกิจกรรมไม่สำเร็จ", { id: d.id, error: String(e) });
    }
  }
  return changed;
}
