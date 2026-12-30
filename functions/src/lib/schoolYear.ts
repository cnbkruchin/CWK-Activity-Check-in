import { classIdOf, classLabel, RE } from "./validate";

/**
 * กติกาการขึ้นปีการศึกษาใหม่ (ไม่เรียกฐานข้อมูล จึงทดสอบแบบ unit ได้)
 * - ม.1 2 4 5 เลื่อนชั้น ห้องเดิม เลขที่เดิม
 * - ม.3 รอยืนยันว่าเรียนต่อ ม.4 (นำเข้าไฟล์รายชื่อ ม.4 หรือเลือกเอง) ที่เหลือถือว่าจบ ม.3
 * - ม.6 จบการศึกษา
 * แผนเก็บเฉพาะรายการที่ต่างจากค่าเริ่มต้นนี้
 */
export type MoveAction = "go" | "grad" | "out" | "wait";
/** go = อยู่ห้อง c เลขที่ n ในปีใหม่ (เลื่อนชั้น ซ้ำชั้น หรือเรียนต่อ ม.4) · grad = จบการศึกษา · out = ย้ายออก · wait = ม.3 ที่ยังไม่ยืนยัน */
export interface Move {
  a: MoveAction;
  c?: string;
  n?: number;
}

/** ห้องและเลขที่ของนักเรียนในปีการศึกษาหนึ่ง · out = ย้ายออกก่อนจบปี */
export interface YearClass {
  classId: string;
  gradeLevel: number;
  room: number;
  number: number;
  out?: boolean;
}
export type ClassHistory = Record<string, YearClass>;

/** คีย์ของปีใน classHistory (ชื่อฟิลด์ Firestore ที่ขึ้นต้นด้วยตัวเลขต้องใส่เครื่องหมายคร่อม จึงเติม y) */
export const yearKey = (year: number): string => `y${year}`;
export const gradeOfClass = (classId: string): number => Number(classId.match(/^m([1-6])-/)?.[1] ?? 0);
export const roomOfClass = (classId: string): number => Number(classId.split("-")[1] ?? 0);

/** สิ่งที่จะเกิดกับนักเรียนถ้าไม่มีใครแก้แผน */
export function defaultMove(classId: string): Move {
  const g = gradeOfClass(classId);
  if (g === 6) return { a: "grad" };
  if (g === 3 || !g) return { a: "wait" };
  return { a: "go", c: classIdOf(g + 1, roomOfClass(classId)) };
}

/** ข้อความผิดพลาดของรายการที่แก้ (null = ใช้ได้) · ไปได้เฉพาะชั้นถัดไปหรือชั้นเดิม */
export function moveError(from: string, m: Move): string | null {
  if (m.a !== "go") return m.a === "wait" && gradeOfClass(from) !== 3 ? "รอยืนยันเรียนต่อใช้ได้เฉพาะนักเรียน ม.3" : null;
  if (!m.c || !RE.classId.test(m.c) || roomOfClass(m.c) < 1 || roomOfClass(m.c) > 20) return "ห้องใหม่ไม่ถูกต้อง";
  const g = gradeOfClass(from);
  const to = gradeOfClass(m.c);
  if (to !== g && to !== g + 1) return `อยู่ ${classLabel(from)} ไปห้อง ${classLabel(m.c)} ไม่ได้ (เลือกได้เฉพาะ ม.${g}${g < 6 ? ` หรือ ม.${g + 1}` : ""})`;
  if (m.n !== undefined && !(Number.isInteger(m.n) && m.n >= 1 && m.n <= 80)) return "เลขที่ต้องเป็น 1–80";
  return null;
}

export interface Seat {
  id: string;
  /** ห้องปีใหม่ */
  classId: string;
  /** เลขที่ที่ระบุมา (ไฟล์หรือแก้เอง) */
  want?: number;
  /** เลขที่เดิมและห้องเดิม ใช้เมื่อไม่ได้ระบุ */
  old?: number;
  from?: string;
}

/**
 * จัดเลขที่ในห้องใหม่ไม่ให้ซ้ำกัน: เลขที่ที่ระบุมาก่อน แล้วเลขที่เดิมของคนที่เลื่อนขึ้นมาทั้งห้อง
 * คนที่เลขที่ชนกันหรือย้ายมาจากห้องอื่นต่อท้ายห้อง ตามลำดับห้องเดิมและเลขที่เดิม
 */
export function assignNumbers(seats: Seat[]): Map<string, number> {
  const out = new Map<string, number>();
  const rooms = new Map<string, Seat[]>();
  for (const s of seats) rooms.set(s.classId, [...(rooms.get(s.classId) ?? []), s]);
  for (const [cid, list] of rooms) {
    const used = new Set<number>();
    const take = (s: Seat, n: number | undefined) => {
      if (!n || used.has(n)) return false;
      used.add(n);
      out.set(s.id, n);
      return true;
    };
    const order = (a: Seat, b: Seat) => (a.from ?? "").localeCompare(b.from ?? "", "en", { numeric: true }) || (a.old ?? 0) - (b.old ?? 0) || a.id.localeCompare(b.id, "en", { numeric: true });
    const sorted = [...list].sort(order);
    const moved = (s: Seat) => !!s.from && gradeOfClass(s.from) === gradeOfClass(cid) - 1 && roomOfClass(s.from) === roomOfClass(cid);
    let rest = sorted.filter((s) => !take(s, s.want));
    rest = rest.filter((s) => s.want !== undefined || !moved(s) || !take(s, s.old));
    let next = Math.max(0, ...used);
    for (const s of rest) {
      used.add(++next);
      out.set(s.id, next);
    }
  }
  return out;
}

/** ห้องของครูที่ปรึกษาในปีใหม่: ตามนักเรียนขึ้นชั้น · ม.1 และ ม.4 ให้ผู้ดูแลระบบเลือก */
export function defaultAdvisors(now: Record<string, string[]>, targets: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const c of targets) {
    const g = gradeOfClass(c);
    out[c] = g === 1 || g === 4 ? [] : [...(now[classIdOf(g - 1, roomOfClass(c))] ?? [])];
  }
  return out;
}

/** ชื่อสำหรับเทียบว่าเป็นคนเดียวกัน (ไม่สนใจคำนำหน้า ช่องว่าง และตัวพิมพ์) */
export const nameKey = (first: unknown, last: unknown): string => `${String(first ?? "")}|${String(last ?? "")}`.replace(/\s+/g, "").toLowerCase();

/** ห้องของนักเรียนในปีการศึกษาหนึ่ง (คนที่ย้ายออกก่อนจบปีไม่นับ) */
export function classInYear(s: { classHistory?: ClassHistory }, year: number): YearClass | null {
  const h = s.classHistory?.[yearKey(year)];
  return h && !h.out ? h : null;
}
