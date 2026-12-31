// อ่านไฟล์รายชื่อนักเรียน (Excel/CSV) ใช้ทั้งหน้านักเรียนและหน้าขึ้นปีการศึกษาใหม่
import { arabicDigits, parseClassCells } from "./classes.js";
import { decodeCsv, detectDateOrder, parseBirthDate } from "./birthdate.js";
import { isBlankNationalId, maskNationalId, normalizeNationalId } from "./nationalId.js";

export const HEADERS = {
  studentId: ["รหัสนักเรียน", "รหัสประจำตัว", "รหัส", "studentid", "student_id"],
  nationalId: ["เลขบัตรประจำตัวประชาชน", "เลขประจำตัวประชาชน", "เลขบัตรประชาชน", "บัตรประชาชน", "เลขบัตร", "citizenid", "nationalid", "idcard", "id_card"],
  prefix: ["คำนำหน้า", "คำนำหน้าชื่อ", "prefix"],
  firstName: ["ชื่อ", "firstname", "first_name"],
  lastName: ["นามสกุล", "สกุล", "lastname", "last_name"],
  gradeLevel: ["ชั้น", "ระดับชั้น", "grade"],
  room: ["ห้อง", "room"],
  classCombined: ["ชั้น/ห้อง", "ชั้นห้อง", "ห้องเรียน", "ชั้นเรียน", "class", "classroom"],
  number: ["เลขที่", "number", "no"],
  birthDate: ["วันเกิด", "วันเดือนปีเกิด", "birthdate", "dob"],
  schoolEmail: ["อีเมลโรงเรียน", "อีเมล", "email", "schoolemail"],
};
const OPTIONAL = ["schoolEmail", "prefix", "nationalId", "gradeLevel", "room", "classCombined"];
/** ไฟล์จัดห้องของนักเรียนที่มีในระบบแล้ว ไม่ต้องมีชื่อและวันเกิด */
const OPTIONAL_ROSTER = [...OPTIONAL, "firstName", "lastName", "birthDate", "number"];

const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, "");
const text = (v) => arabicDigits(v).trim();
const plain = (v) => String(v ?? "").trim();

/**
 * ตาราง (แถวของช่อง) → { rows, dateOrder, skipped }
 * roster: รายชื่อปีการศึกษาใหม่ ชื่อ วันเกิด และเลขที่เว้นว่างได้ (เซิร์ฟเวอร์ตรวจว่าคนใหม่ต้องมีครบ)
 * และข้ามแถวที่ไม่ได้ระบุห้อง (ม.3 ที่ยังไม่ยืนยันเรียนต่อ) นับไว้ใน skipped
 */
export function parseStudentTable(aoa, { roster = false } = {}) {
  const headerIdx = aoa.findIndex((r) => r.some((c) => HEADERS.studentId.map(norm).includes(norm(c))));
  if (headerIdx < 0) throw new Error("ไม่พบหัวตาราง “รหัสนักเรียน” ในไฟล์");
  const head = aoa[headerIdx].map(norm);
  const col = Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, head.findIndex((h) => names.map(norm).includes(h))]));
  const optional = roster ? OPTIONAL_ROSTER : OPTIONAL;
  const missing = Object.entries(col).filter(([k, i]) => i < 0 && !optional.includes(k)).map(([k]) => HEADERS[k][0]);
  // ยอมให้มีคอลัมน์ "ชั้น" เดียวที่ใส่ "ม.1/3" ได้ (ตรวจรายแถว)
  if (col.classCombined < 0 && col.gradeLevel < 0 && col.room < 0) missing.push("ชั้น", "ห้อง");
  if (missing.length) throw new Error(`ไม่พบคอลัมน์: ${missing.join(", ")}`);
  const at = (r, k) => (col[k] >= 0 ? r[col[k]] ?? "" : "");
  const body = aoa.slice(headerIdx + 1);
  const noRoom = (r) => roster && !text(at(r, "gradeLevel")) && !text(at(r, "room")) && !text(at(r, "classCombined"));
  const skipped = body.filter((r) => text(at(r, "studentId")) && noRoom(r)).length;
  const dateOrder = detectDateOrder(body.map((r) => at(r, "birthDate")));
  const rows = body
    .map((r, i) => {
      if (noRoom(r)) return {};
      const cls = parseClassCells({ grade: at(r, "gradeLevel"), room: at(r, "room"), combined: at(r, "classCombined") });
      const birth = at(r, "birthDate");
      const birthRaw = plain(birth);
      const birthIso = parseBirthDate(birth, dateOrder);
      return {
        row: headerIdx + i + 2,
        studentId: text(at(r, "studentId")),
        prefix: plain(at(r, "prefix")),
        firstName: plain(at(r, "firstName")),
        lastName: plain(at(r, "lastName")),
        gradeLevel: cls.error ? "" : String(cls.gradeLevel),
        room: cls.error ? 0 : cls.room,
        classId: cls.classId ?? "",
        classError: cls.error ?? "",
        number: Number(text(at(r, "number"))),
        birthDate: birthIso ?? "",
        birthRaw,
        birthError: birthIso ? "" : birthRaw ? `วันเกิด “${birthRaw}” อ่านไม่ได้ (ใช้ วว/ดด/ปปปป เช่น 15/03/2556)` : roster ? "" : "ไม่มีวันเกิด",
        schoolEmail: plain(at(r, "schoolEmail")),
        nationalId: at(r, "nationalId"),
      };
    })
    .filter((r) => r.studentId)
    .map((r) => {
      // ตรวจเลขบัตรก่อนส่ง (ส่งค่าดิบให้ Cloud Function ตรวจซ้ำและแฮช) — แสดงผลแบบปิดบังเท่านั้น
      if (isBlankNationalId(r.nationalId)) return { ...r, nationalId: "", nidState: "none" };
      const n = normalizeNationalId(r.nationalId);
      return { ...r, nationalId: n ?? String(r.nationalId), nidState: n ? "ok" : "bad", nidMasked: n ? maskNationalId(n) : "" };
    });
  return { rows, dateOrder, skipped };
}

export async function readStudentFile(file, opts) {
  const XLSX = await import("xlsx");
  const bytes = await file.arrayBuffer();
  // CSV: อ่านทุกช่องเป็นข้อความตามที่เห็นในไฟล์ (ไม่ให้ไลบรารีเดาวันที่แบบเดือน/วัน/ปี ของสหรัฐฯ
  // ซึ่งทำให้ 05/03/2556 กลายเป็น 3 พ.ค. หรือห้อง 1/3 กลายเป็นวันที่ และไม่ตัดเลข 0 นำหน้า)
  const isCsv = /\.csv$/i.test(file.name) || /csv|text\/plain/i.test(file.type);
  const wb = isCsv ? XLSX.read(decodeCsv(bytes), { type: "string", raw: true }) : XLSX.read(bytes, { type: "array", cellDates: false });
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
  return parseStudentTable(aoa, opts);
}

/** ฟิลด์ที่ Cloud Function ใช้ (ไม่ส่งค่าที่ใช้แสดงผลบนหน้าเว็บ) */
export const uploadRow = ({ row, studentId, prefix, firstName, lastName, gradeLevel, room, number, birthDate, schoolEmail, nationalId }) => ({ row, studentId, prefix, firstName, lastName, gradeLevel, room, number, birthDate, schoolEmail, nationalId });

export const FILE_HEAD = ["รหัสนักเรียน", "เลขบัตรประจำตัวประชาชน", "คำนำหน้า", "ชื่อ", "นามสกุล", "ชั้น", "ห้อง", "เลขที่", "วันเกิด", "อีเมลโรงเรียน"];
export const FILE_WIDTHS = [14, 20, 10, 16, 16, 6, 6, 6, 14, 28];
