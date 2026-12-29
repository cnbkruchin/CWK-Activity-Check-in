/** ยอดสดของห้องในกิจกรรมที่กำลังจัด (คำนวณล้วน ไม่อ่านฐานข้อมูล) มีเฉพาะจำนวน ไม่มีข้อมูลรายคน */
export interface LiveCell {
  /** ต้องเข้าร่วม (หักผู้ที่ลาและได้รับอนุมัติ) */
  e: number;
  /** เช็กอินแล้ว */
  a: number;
  /** ตรงเวลา */
  o: number;
  /** เช็กเอาต์และได้ชั่วโมงแล้ว */
  c: number;
  /** ทั้งห้องต้องเข้าร่วม (ใช้คิดความสม่ำเสมอ) */
  w: boolean;
}
export interface LiveAttendance {
  studentId: string;
  classId: string;
  checkedIn: boolean;
  onTime: boolean;
  hoursEarned: number;
  flags: string[];
}

/** นับแบบเดียวกับคะแนนหลังปิดกิจกรรม: ลาแล้วมาจริงจนได้ชั่วโมง = มา · ทุจริตที่ครูยืนยัน = ไม่มา */
export function liveCells(input: {
  targets: string[];
  /** นักเรียนที่เลือกเป็นรายคน (เฉพาะที่ยังใช้งานอยู่) แยกตามห้อง */
  picked: Map<string, string[]>;
  /** จำนวนนักเรียนของแต่ละห้อง */
  counts: Record<string, number>;
  /** รหัสนักเรียนที่ลาและได้รับอนุมัติ แยกตามห้อง */
  leaves: Map<string, Set<string>>;
  attendance: LiveAttendance[];
}): Record<string, LiveCell> {
  const out: Record<string, LiveCell> = {};
  const seats = new Map<string, Set<string>>();
  for (const [classId, ids] of input.picked) {
    out[classId] = { e: ids.length, a: 0, o: 0, c: 0, w: false };
    seats.set(classId, new Set(ids));
  }
  for (const classId of input.targets) {
    out[classId] = { e: input.counts[classId] ?? 0, a: 0, o: 0, c: 0, w: true };
    seats.delete(classId);
  }
  const excused = new Map([...input.leaves].map(([c, ids]) => [c, new Set(ids)]));
  for (const r of input.attendance) {
    const cell = out[r.classId];
    if (!cell || !r.checkedIn || (seats.has(r.classId) && !seats.get(r.classId)!.has(r.studentId))) continue;
    if (r.flags.includes("fraud_confirmed")) continue;
    if (r.hoursEarned > 0) excused.get(r.classId)?.delete(r.studentId);
    else if (excused.get(r.classId)?.has(r.studentId)) continue;
    cell.a++;
    if (r.onTime) cell.o++;
    if (r.hoursEarned > 0) cell.c++;
  }
  for (const [classId, ids] of excused) {
    const cell = out[classId];
    const seat = seats.get(classId);
    if (cell) cell.e = Math.max(cell.a, cell.e - [...ids].filter((id) => !seat || seat.has(id)).length);
  }
  return out;
}
