// ตัวช่วยของหน้าขึ้นปีการศึกษาใหม่ (คำนวณบนหน้าเว็บให้เห็นผลทันที แผนจริงและการตรวจอยู่ที่ functions/src/lib/yearPlan.ts)
import { classLabel, classSort } from "./labels.js";

export const gradeOf = (c) => Number(String(c ?? "").match(/^m([1-6])-/)?.[1] ?? 0);
export const roomOf = (c) => Number(String(c ?? "").match(/-(\d+)$/)?.[1] ?? 0);

/** ผลของแต่ละคนในแผน */
export const KINDS = {
  up: { label: "เลื่อนชั้น", cls: "ok" },
  repeat: { label: "เรียนซ้ำชั้น", cls: "warn" },
  wait: { label: "รอยืนยันเรียนต่อ ม.4", cls: "info" },
  grad: { label: "จบ ม.6", cls: "dark" },
  grad3: { label: "จบ ม.3 ไม่เรียนต่อที่นี่", cls: "dark" },
  out: { label: "ย้ายออก", cls: "bad" },
};
export function kindOf(s) {
  if (s.a === "go") return gradeOf(s.c2) > gradeOf(s.c) ? "up" : "repeat";
  if (s.a === "grad") return gradeOf(s.c) === 6 ? "grad" : "grad3";
  return s.a;
}

/** ค่าเริ่มต้นของทุกคน (ตรงกับ defaultMove ในเซิร์ฟเวอร์) */
export function defaultMove(c) {
  const g = gradeOf(c);
  if (g === 6) return { a: "grad" };
  return g === 3 ? { a: "wait" } : { a: "go", c: `m${g + 1}-${roomOf(c)}` };
}

export const countKinds = (students) => students.reduce((m, s) => ((m[kindOf(s)] = (m[kindOf(s)] ?? 0) + 1), m), {});

/** ห้องที่เลือกได้ของชั้นนี้ในปีใหม่: ห้องที่มีอยู่ ห้องในแผน และห้องถัดไปอีก 1 ห้อง */
export function roomChoices(plan, grade) {
  if (grade < 1 || grade > 6) return [];
  const used = [...plan.students.flatMap((s) => [s.c, s.c2]), ...plan.entrants.map((e) => e.c2), ...Object.keys(plan.advisors)].filter((c) => gradeOf(c) === grade).map(roomOf);
  const max = Math.min(20, Math.max(0, ...used) + 1);
  return Array.from({ length: max }, (_, i) => `m${grade}-${i + 1}`);
}

/** สรุปรายห้องของชั้นนี้ (ห้องปัจจุบัน): ไปห้องไหนกี่คน และคนที่ต่างจากค่าเริ่มต้น */
export function roomSummary(students, grade) {
  const rooms = new Map();
  for (const s of students) if (gradeOf(s.c) === grade) rooms.set(s.c, [...(rooms.get(s.c) ?? []), s]);
  return [...rooms].sort(([a], [b]) => classSort(a, b)).map(([c, list]) => {
    const to = new Map();
    for (const s of list) {
      const key = s.a === "go" ? s.c2 : s.a;
      to.set(key, (to.get(key) ?? 0) + 1);
    }
    return { c, n: list.length, to: [...to].sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, n, label: key.startsWith("m") ? classLabel(key) : targetLabel(key, grade), kind: kindOf({ c, a: key.startsWith("m") ? "go" : key, c2: key }) })) };
  });
}
const targetLabel = (a, grade) => (a === "wait" ? "รอยืนยัน" : a === "out" ? "ย้ายออก" : `จบ ม.${grade}`);

/** ผลของ 1 คนเป็นข้อความ */
export function resultText(s) {
  if (s.a !== "go") return targetLabel(s.a, gradeOf(s.c));
  return `${gradeOf(s.c2) === gradeOf(s.c) ? "ซ้ำชั้น " : ""}${classLabel(s.c2)}${s.n2 ? ` เลขที่ ${s.n2}` : ""}`;
}

/** ปรับรายการบนหน้าจอทันทีหลังบันทึก (เลขที่ใหม่รอจากเซิร์ฟเวอร์) */
export function applyMove(s, target) {
  const reset = target === "reset";
  const m = reset ? defaultMove(s.c) : target.startsWith("m") ? { a: "go", c: target } : { a: target };
  return { ...s, a: m.a, c2: m.c ?? null, n2: null, want: undefined, set: !reset };
}
/** รายการที่ส่งให้เซิร์ฟเวอร์ */
export const moveOf = (id, target) => (target === "reset" ? { id, reset: true } : target.startsWith("m") ? { id, a: "go", c: target } : { id, a: target });

/** จำนวนนักเรียนของแต่ละห้องในปีใหม่ */
export function nextRooms(plan) {
  const m = new Map();
  for (const c of [...plan.students.filter((s) => s.a === "go").map((s) => s.c2), ...plan.entrants.map((e) => e.c2)]) m.set(c, (m.get(c) ?? 0) + 1);
  for (const [c, list] of Object.entries(plan.advisors)) if (list.length && !m.has(c)) m.set(c, 0);
  return [...m].sort(([a], [b]) => classSort(a, b)).map(([c, n]) => ({ c, n }));
}

/** ครูที่ปรึกษาชั้น from ของปีนี้ → ห้องเดียวกันของชั้น to ในปีใหม่ (เฉพาะห้องที่ยังไม่มีครู) */
export function handOver(plan, from, to) {
  const out = {};
  for (const { c } of nextRooms(plan)) {
    const now = gradeOf(c) === to && !(plan.advisors[c]?.length) ? plan.advisorsNow[`m${from}-${roomOf(c)}`] : null;
    if (now?.length) out[c] = now;
  }
  return out;
}

/** รายชื่อปีใหม่สำหรับแก้ในไฟล์ Excel แล้วนำเข้ากลับ · ม.3 ที่รอยืนยันเว้นช่องห้องไว้ให้กรอก */
export function rosterRows(plan, only = null) {
  const list = plan.students
    .filter((s) => (s.a === "go" || s.a === "wait") && (!only || gradeOf(s.c2) === only || (only === 4 && s.a === "wait")))
    .map((s) => ({ ...s, key: s.c2 ?? "m9-9" }))
    .concat(plan.entrants.filter((e) => !only || gradeOf(e.c2) === only).map((e) => ({ ...e, key: e.c2, c: "" })));
  list.sort((a, b) => classSort(a.key, b.key) || (a.n2 ?? 0) - (b.n2 ?? 0) || classSort(a.c, b.c) || (a.n ?? 0) - (b.n ?? 0));
  return list.map((s) => [s.id, s.p, s.f, s.l, s.c2 ? gradeOf(s.c2) : "", s.c2 ? roomOf(s.c2) : "", s.n2 ?? "", "", "", "", s.c ? classLabel(s.c) : "นักเรียนใหม่"]);
}
export const ROSTER_HEAD = ["รหัสนักเรียน", "คำนำหน้า", "ชื่อ", "นามสกุล", "ชั้น", "ห้อง", "เลขที่", "วันเกิด", "เลขบัตรประจำตัวประชาชน", "อีเมลโรงเรียน", "ห้องเดิม"];
export const ROSTER_WIDTHS = [14, 10, 18, 18, 6, 6, 6, 14, 24, 26, 14];
