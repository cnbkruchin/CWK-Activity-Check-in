/**
 * กลุ่มเป้าหมายของกิจกรรม / กลุ่มนักเรียนที่ตั้งไว้ล่วงหน้า (ฟังก์ชันล้วน ไม่แตะฐานข้อมูล)
 *
 * TargetSpec บอก "ใครต้องเข้า" แบบผสมได้:
 *   all      ทุกคนในโรงเรียน
 *   grades   ทั้งระดับชั้น (รวมห้องที่เพิ่มภายหลัง)
 *   classes  รายห้อง
 *   students รายบุคคล (รหัสนักเรียน)
 *   groups   กลุ่มนักเรียนที่ตั้งไว้ล่วงหน้า (เฉพาะกิจกรรม กลุ่มซ้อนกลุ่มไม่ได้)
 *
 * เมื่อบันทึก ระบบแตกเป็น targets (รหัสห้อง) + targetStudents (รายบุคคลที่ไม่อยู่ในห้องเป้าหมาย)
 * ซึ่งเป็นฟิลด์ที่ส่วนอื่นของระบบ (เช็กอิน ผลประเมิน Rules) ใช้อยู่แล้ว
 */

export interface TargetSpec {
  all: boolean;
  grades: number[];
  classes: string[];
  students: string[];
  groups: string[];
}

export const MAX_SPEC_STUDENTS = 2000;
export const MAX_SPEC_CLASSES = 80;
export const MAX_SPEC_GROUPS = 20;

const CLASS_RE = /^m([1-6])-(\d{1,2})$/;
const STUDENT_RE = /^[0-9A-Za-z]{3,15}$/;
const DOC_RE = /^[A-Za-z0-9_-]{1,64}$/;

export class TargetSpecError extends Error {}

export function emptySpec(): TargetSpec {
  return { all: false, grades: [], classes: [], students: [], groups: [] };
}

export function gradeOf(classId: string): number {
  const m = classId.match(CLASS_RE);
  return m ? Number(m[1]) : 0;
}

export function classSort(a: string, b: string): number {
  const ma = a.match(CLASS_RE);
  const mb = b.match(CLASS_RE);
  if (!ma || !mb) return a.localeCompare(b);
  return Number(ma[1]) - Number(mb[1]) || Number(ma[2]) - Number(mb[2]);
}

export function classLabelOf(classId: string): string {
  const m = classId.match(CLASS_RE);
  return m ? `ม.${m[1]}/${m[2]}` : classId;
}

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

function arr(v: unknown, label: string, max: number): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new TargetSpecError(`${label}ไม่ถูกต้อง`);
  if (v.length > max) throw new TargetSpecError(`${label}มีจำนวนมากเกินไป (สูงสุด ${max})`);
  return v;
}

/** ตรวจและทำความสะอาด TargetSpec จากผู้ใช้ */
export function parseTargetSpec(v: unknown, opts: { allowGroups?: boolean } = {}): TargetSpec {
  if (v === undefined || v === null) return emptySpec();
  if (typeof v !== "object" || Array.isArray(v)) throw new TargetSpecError("กลุ่มเป้าหมายไม่ถูกต้อง");
  const d = v as Record<string, unknown>;
  const grades = arr(d.grades, "ระดับชั้น", 6).map((g) => {
    const n = typeof g === "string" ? Number(g) : g;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 6) throw new TargetSpecError("ระดับชั้นไม่ถูกต้อง");
    return n;
  });
  const classes = arr(d.classes, "ห้องเป้าหมาย", MAX_SPEC_CLASSES).map((c) => {
    if (typeof c !== "string" || !CLASS_RE.test(c)) throw new TargetSpecError("ห้องเป้าหมายไม่ถูกต้อง");
    return c;
  });
  const students = arr(d.students, "นักเรียนรายบุคคล", MAX_SPEC_STUDENTS).map((s) => {
    const id = typeof s === "number" ? String(s) : s;
    if (typeof id !== "string" || !STUDENT_RE.test(id.trim())) throw new TargetSpecError(`รหัสนักเรียนไม่ถูกต้อง: ${String(s).slice(0, 20)}`);
    return id.trim();
  });
  const groups = arr(d.groups, "กลุ่มนักเรียน", MAX_SPEC_GROUPS).map((g) => {
    if (typeof g !== "string" || !DOC_RE.test(g)) throw new TargetSpecError("กลุ่มนักเรียนไม่ถูกต้อง");
    return g;
  });
  if (groups.length && !opts.allowGroups) throw new TargetSpecError("กลุ่มนักเรียนไม่สามารถอ้างถึงกลุ่มอื่นได้");
  return normalizeSpec({ all: d.all === true, grades, classes, students, groups });
}

/** ตัดรายการซ้ำซ้อน: เลือกทุกคนแล้วไม่ต้องเก็บระดับชั้น/ห้อง, เลือกทั้งระดับแล้วไม่ต้องเก็บห้องในระดับนั้น */
export function normalizeSpec(s: TargetSpec): TargetSpec {
  const all = !!s.all;
  const grades = all ? [] : uniq(s.grades).sort((a, b) => a - b);
  const classes = all ? [] : uniq(s.classes).filter((c) => !grades.includes(gradeOf(c))).sort(classSort);
  return { all, grades, classes, students: uniq(s.students), groups: uniq(s.groups) };
}

export function isEmptySpec(s: TargetSpec): boolean {
  return !s.all && !s.grades.length && !s.classes.length && !s.students.length && !s.groups.length;
}

/** สร้าง spec จากฟิลด์เดิม (กิจกรรมที่สร้างก่อนมีระบบกลุ่ม) */
export function specFromLegacy(targets: string[] = [], students: string[] = []): TargetSpec {
  return normalizeSpec({ all: false, grades: [], classes: targets, students, groups: [] });
}

/** รวมหลาย spec (เช่น กลุ่มที่เลือก + ห้องที่เลือกเพิ่ม) */
export function mergeSpecs(...specs: TargetSpec[]): TargetSpec {
  return normalizeSpec({
    all: specs.some((s) => s.all),
    grades: specs.flatMap((s) => s.grades),
    classes: specs.flatMap((s) => s.classes),
    students: specs.flatMap((s) => s.students),
    groups: specs.flatMap((s) => s.groups),
  });
}

/** ห้องเป้าหมายจริงจากรายการห้องที่มีในระบบ (ห้องที่ระบุตรง ๆ นับเสมอ แม้ยังไม่มีในรายการ) */
export function resolveClasses(spec: TargetSpec, classes: { id: string; gradeLevel?: number }[]): string[] {
  const out = new Set<string>(spec.classes);
  for (const c of classes) {
    const g = Number(c.gradeLevel) || gradeOf(c.id);
    if (spec.all || spec.grades.includes(g)) out.add(c.id);
  }
  return [...out].sort(classSort);
}

/** ข้อความสรุปกลุ่มเป้าหมายสำหรับแสดงผล เช่น "ม.1 ทั้งระดับ, ม.4/2, กลุ่ม: นักกีฬา, รายบุคคล 5 คน" */
export function describeSpec(spec: TargetSpec, groupNames: Record<string, string> = {}): string {
  const parts: string[] = [];
  if (spec.all) parts.push("นักเรียนทุกคน");
  if (spec.grades.length === 6) parts.push("ทุกระดับชั้น");
  else if (spec.grades.length) parts.push(spec.grades.map((g) => `ม.${g} ทั้งระดับ`).join(", "));
  if (spec.classes.length) parts.push(spec.classes.map(classLabelOf).join(", "));
  if (spec.groups.length) parts.push(`กลุ่ม: ${spec.groups.map((g) => groupNames[g] ?? g).join(", ")}`);
  if (spec.students.length) parts.push(`รายบุคคล ${spec.students.length} คน`);
  return parts.join(" · ") || "-";
}

/** spec เท่ากันหรือไม่ (ใช้ตัดสินว่าต้องอัปเดตกิจกรรมหรือไม่) */
export function sameList(a: (string | number)[] = [], b: (string | number)[] = []): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].map(String).sort();
  const sb = [...b].map(String).sort();
  return sa.every((x, i) => x === sb[i]);
}
