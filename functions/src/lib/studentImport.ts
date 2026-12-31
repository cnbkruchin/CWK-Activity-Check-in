import { normalizeBirthDate } from "./birthdate";
import { isBlankNationalId, normalizeNationalId } from "./nationalId";
import { arabicDigits, RE } from "./validate";

/** ข้อมูลนักเรียน 1 แถวจากไฟล์ Excel */
export interface StudentRow {
  row: number;
  studentId: string;
  prefix: string;
  firstName: string;
  lastName: string;
  gradeLevel: number;
  room: number;
  /** 0 = ไม่ได้ระบุ (เฉพาะไฟล์รายชื่อปีการศึกษาใหม่ ระบบจัดเลขที่ให้) */
  number: number;
  /** ว่างได้เฉพาะไฟล์จัดห้องของนักเรียนที่มีในระบบแล้ว */
  birthDate: string;
  schoolEmail: string;
  /** เลขบัตรประชาชน (null = ไม่ได้กรอก → คงค่าเดิมไว้) ใช้ในหน่วยความจำเท่านั้น ไม่บันทึกเป็นข้อความ */
  nationalId: string | null;
}
export interface RowError {
  row: number;
  message: string;
}

/** ข้อมูลที่นักเรียนใหม่ต้องมี (null = ครบ) */
export function missingInfo(r: StudentRow): string | null {
  if (!r.firstName || !r.lastName) return "ชื่อหรือนามสกุลไม่ถูกต้อง";
  if (!r.birthDate) return "วันเกิดไม่ถูกต้อง (ใช้รูปแบบ วว/ดด/ปปปป พ.ศ.)";
  return null;
}

/** อ่านและตรวจทุกแถว แถวที่ผิดไม่ทำให้แถวอื่นหยุด · full = ทุกแถวต้องมีชื่อและวันเกิดครบ */
export function parseStudentRows(input: Record<string, unknown>[], opts: { full: boolean }): { rows: StudentRow[]; errors: RowError[] } {
  const rows: StudentRow[] = [];
  const errors: RowError[] = [];
  const seen = new Set<string>();
  const seenNationalIds = new Map<string, string>();
  input.forEach((r, i) => {
    const row = typeof r?.row === "number" ? r.row : i + 2;
    try {
      const studentId = arabicDigits(r.studentId).trim();
      if (!RE.studentId.test(studentId)) throw new Error("รหัสนักเรียนไม่ถูกต้อง");
      if (seen.has(studentId)) throw new Error("รหัสนักเรียนซ้ำในไฟล์");
      seen.add(studentId);
      const gradeLevel = Number(arabicDigits(r.gradeLevel).replace(/[^\d]/g, ""));
      const room = Number(arabicDigits(r.room).trim());
      const rawNumber = arabicDigits(r.number).trim();
      const number = Number(rawNumber);
      if (!(gradeLevel >= 1 && gradeLevel <= 6)) throw new Error("ระดับชั้นต้องเป็น 1–6");
      if (!(Number.isInteger(room) && room >= 1 && room <= 20)) throw new Error("ห้องไม่ถูกต้อง");
      const noNumber = !opts.full && (rawNumber === "" || rawNumber === "0");
      if (!noNumber && !(Number.isInteger(number) && number >= 1 && number <= 80)) throw new Error("เลขที่ไม่ถูกต้อง");
      const firstName = String(r.firstName ?? "").trim();
      const lastName = String(r.lastName ?? "").trim();
      if (firstName.length > 60 || lastName.length > 60) throw new Error("ชื่อหรือนามสกุลไม่ถูกต้อง");
      const birthDate = normalizeBirthDate(r.birthDate) ?? "";
      const schoolEmail = String(r.schoolEmail ?? "").trim().toLowerCase();
      if (schoolEmail && !RE.email.test(schoolEmail)) throw new Error("อีเมลโรงเรียนไม่ถูกต้อง");
      let nationalId: string | null = null;
      if (!isBlankNationalId(r.nationalId)) {
        nationalId = normalizeNationalId(r.nationalId);
        if (!nationalId) throw new Error("เลขบัตรประจำตัวประชาชนไม่ถูกต้อง (ต้องเป็นตัวเลข 13 หลักที่หลักสุดท้ายตรวจสอบถูกต้อง)");
        const dup = seenNationalIds.get(nationalId);
        if (dup) throw new Error(`เลขบัตรประจำตัวประชาชนซ้ำกับรหัสนักเรียน ${dup} ในไฟล์`);
        seenNationalIds.set(nationalId, studentId);
      }
      const out = { row, studentId, prefix: String(r.prefix ?? "").trim().slice(0, 20), firstName, lastName, gradeLevel, room, number, birthDate, schoolEmail, nationalId };
      const missing = opts.full ? missingInfo(out) : null;
      if (missing) throw new Error(missing);
      rows.push(out);
    } catch (e) {
      errors.push({ row, message: (e as Error).message });
    }
  });
  return { rows, errors };
}
