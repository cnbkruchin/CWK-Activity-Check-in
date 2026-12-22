// แปลงข้อมูลชั้น/ห้องที่ผู้ใช้พิมพ์หรือมาจากไฟล์ Excel ให้เป็นรหัสห้อง (m<ชั้น>-<ห้อง>)
// ตรรกะ parseClassId ตรงกับ functions/src/lib/teacherImport.ts

/** เลขไทย ๐–๙ → 0–9 */
export function arabicDigits(v) {
  return String(v ?? "").replace(/[\u0E50-\u0E59]/g, (c) => String(c.charCodeAt(0) - 0x0e50));
}

/** "ม.1/3", "ม1/3", "1/3", "m1-3", "ม.๑/๓", "มัธยมศึกษาปีที่ 1/3" → "m1-3" (หรือ null) */
export function parseClassId(raw) {
  const s = arabicDigits(raw).trim().toLowerCase().replace(/\s+/g, "");
  const m = s.match(/^(?:ม\.?|m|มัธยมศึกษาปีที่|มัธยม)?([1-6])[/-](\d{1,2})$/);
  if (!m) return null;
  const room = Number(m[2]);
  return room >= 1 && room <= 20 ? `m${m[1]}-${room}` : null;
}

/** ชั้นและห้องในเซลล์เดียว เช่น "ม.1/3", "1/3", "ม. 1 / 3" (ต้องไม่มีตัวเลขอื่นติดอยู่ข้างหน้า) */
const FULL = /(?:^|\D)([1-6])\s*[/\\-]\s*(\d{1,2})\s*$/;

/**
 * อ่านชั้น/ห้องของนักเรียน 1 แถวจากไฟล์ Excel
 * - grade: คอลัมน์ "ชั้น" (1, "ม.1", "มัธยมศึกษาปีที่ 1" หรือ "ม.1/3")
 * - room: คอลัมน์ "ห้อง" (3, "ห้อง 3" หรือ "ม.1/3", "1/3")
 * - combined: คอลัมน์ "ชั้น/ห้อง" (ถ้ามี) เช่น "ม.1/3"
 * คืน { gradeLevel, room, classId } หรือ { error } — ไม่เดาค่าเมื่อข้อมูลขัดกัน
 * (เดิมห้อง "1/3" ถูกอ่านเป็นห้อง 13 ทำให้นักเรียนไปอยู่ ม.1/13 โดยไม่มีข้อความเตือน)
 */
export function parseClassCells({ grade = "", room = "", combined = "" } = {}) {
  const g = arabicDigits(grade).trim();
  const r = arabicDigits(room).trim();
  const c = arabicDigits(combined).trim();
  const full = [g, r, c].map((s) => s.match(FULL)).filter(Boolean).map((m) => [Number(m[1]), Number(m[2])]);
  let gl;
  let rm;
  if (full.length) {
    [gl, rm] = full[0];
    if (full.some(([a, b]) => a !== gl || b !== rm)) return { error: `ชั้น/ห้องในแต่ละคอลัมน์ไม่ตรงกัน (${[g, r, c].filter(Boolean).join(" · ")})` };
    const gd = FULL.test(g) ? "" : g.replace(/\D/g, "");
    if (gd && Number(gd) !== gl) return { error: `ชั้น “${g}” ไม่ตรงกับห้อง ม.${gl}/${rm}` };
    const rd = FULL.test(r) ? "" : r.replace(/\D/g, "");
    if (rd && Number(rd) !== rm) return { error: `ห้อง “${r}” ไม่ตรงกับ ม.${gl}/${rm}` };
  } else {
    if (!g && !r && c) return { error: `อ่านชั้น/ห้อง “${c}” ไม่ได้ (ใช้รูปแบบ ม.1/3)` };
    const gd = g.replace(/\D/g, "");
    if (!/^[1-6]$/.test(gd)) return { error: `ระดับชั้น “${g || "ว่าง"}” ไม่ถูกต้อง (ใช้ 1–6 หรือ ม.1)` };
    const rd = r.replace(/\D/g, "");
    if (!rd) return { error: "ไม่ได้ระบุห้อง" };
    gl = Number(gd);
    rm = Number(rd);
    if (rm > 20 && typeof room === "number") {
      return { error: `ห้อง “${room}” ไม่ถูกต้อง — ถ้าพิมพ์ 1/3 ไว้ Excel อาจแปลงเป็นวันที่ ให้ใส่เฉพาะเลขห้อง เช่น 3` };
    }
  }
  if (!(Number.isInteger(rm) && rm >= 1 && rm <= 20)) return { error: `ห้อง “${r || c || rm}” ไม่ถูกต้อง (1–20)` };
  return { gradeLevel: gl, room: rm, classId: `m${gl}-${rm}` };
}
