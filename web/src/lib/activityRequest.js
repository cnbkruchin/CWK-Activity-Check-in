// คำขอจัดกิจกรรมของครู: ข้อความ สถานะ และการแปลงข้อมูล (ฟังก์ชันล้วน ทดสอบได้ใน web/scripts)
import { classLabel } from "./labels.js";
import { dateKey, hm, splitBangkok, thaiDateShort, thaiDateTime, toMs } from "./time.js";

export const REQUEST_STATUS = {
  pending: { label: "รอพิจารณา", tone: "warn" },
  returned: { label: "ส่งกลับให้แก้ไข", tone: "bad" },
  approved: { label: "เปิดระบบแล้ว", tone: "ok" },
  rejected: { label: "ไม่อนุมัติ", tone: "bad" },
  withdrawn: { label: "ถอนคำขอ", tone: "" },
};
export const STEP_LABEL = {
  submit: "ส่งคำขอ", edit: "แก้ไขคำขอ", resubmit: "แก้แล้วส่งใหม่", return: "ส่งกลับให้แก้ไข", reject: "ไม่อนุมัติ",
  withdraw: "ถอนคำขอ", approve: "อนุมัติและเปิดระบบ", activity_deleted: "กิจกรรมถูกลบ กลับมารอพิจารณา",
};
export const STEP_TONE = { return: "warn", reject: "bad", activity_deleted: "warn", withdraw: "off" };
export const NEEDS = { qr: "จอ QR ให้นักเรียนสแกน", cards: "ครูสแกนบัตรนักเรียน", ipad: "iPad ส่วนกลาง" };
/** สิ่งที่ครูขอ → รูปแบบการเช็กอินของกิจกรรม */
const MODE_OF = { qr: "A", cards: "C", ipad: "D" };
export const MAX_FILES = 3;
export const MAX_FILE_MB = 5;

export const isOpen = (r) => r.status === "pending" || r.status === "returned";
export const needsText = (r) => [...(r.needs ?? []).map((n) => NEEDS[n]), r.needsNote].filter(Boolean).join(" · ");
export const timeText = (r) => `${hm(r.start)}–${hm(r.end)} น.`;

/** สถานะที่ครูเห็น: คำขอที่อนุมัติแล้วใช้สถานะจริงของกิจกรรม (activity = undefined ยังโหลดไม่เสร็จ) */
export function statusOf(r, activity) {
  if (r.status !== "approved" || !activity) return REQUEST_STATUS[r.status];
  if (activity.status === "draft") return { label: "อนุมัติแล้ว กำลังเตรียมกิจกรรม", tone: "info" };
  if (activity.status === "cancelled") return { label: "กิจกรรมถูกยกเลิก", tone: "bad" };
  if (activity.status === "closed") return { label: "จัดกิจกรรมแล้ว", tone: "ok" };
  return REQUEST_STATUS.approved;
}

/** เหตุผลล่าสุดที่ผู้พิจารณาบอกไว้ (เฉพาะคำขอที่ยังมีผลอยู่) */
export function lastNote(r) {
  const h = (r.history ?? []).at(-1);
  return h && ["return", "reject", "activity_deleted"].includes(h.step) ? h.note : "";
}

/** ค่าในฟอร์มขอจัดกิจกรรม จากคำขอเดิม */
export function formOfSaved(r) {
  const s = splitBangkok(r.start);
  return {
    name: r.name, objective: r.objective, date: s.date, startTime: s.time, endTime: splitBangkok(r.end).time, locationName: r.locationName,
    spec: structuredClone(r.targetSpec), coTeachers: [...(r.coTeachers ?? [])], needs: [...(r.needs ?? [])], needsNote: r.needsNote ?? "", exceptionReason: r.exceptionReason ?? "",
    files: (r.files ?? []).map((f) => ({ ...f })),
  };
}

/** คำขอ → ค่าในฟอร์มกิจกรรม: เติมสิ่งที่ครูกรอก ที่เหลือใช้ค่าเริ่มต้นให้ฝ่ายกิจการฯ กำหนด */
export function activityFormOf(r, defaults) {
  const s = splitBangkok(r.start);
  const hours = Math.round(((toMs(r.end) - toMs(r.start)) / 3_600_000) * 4) / 4;
  const modes = (r.needs ?? []).map((n) => MODE_OF[n]).filter(Boolean);
  return {
    ...defaults,
    name: r.name,
    description: r.objective,
    date: s.date,
    startTime: s.time,
    endTime: splitBangkok(r.end).time,
    hours: Math.min(24, Math.max(0.25, hours)),
    owners: [r.teacherId, ...(r.coTeachers ?? [])],
    locationName: r.locationName,
    spec: structuredClone(r.targetSpec),
    modes: modes.length ? modes : defaults.modes,
    status: "published",
  };
}

/** ใครหรืออะไรที่ซ้ำกันในกิจกรรมที่เวลาทับกัน */
export const clashWhy = (c) =>
  [
    c.classes.length > 4 ? `${c.classes.length} ห้องเดียวกัน` : c.classes.map(classLabel).join(", "),
    c.students ? `นักเรียน ${c.students} คน` : "",
    c.samePlace ? "สถานที่เดียวกัน" : "",
  ].filter(Boolean).join(" · ");
export const clashWhen = (c, day) => `${dateKey(c.start) === day ? "" : `${thaiDateShort(c.start)} `}${hm(c.start)}–${hm(c.end)} น.`;

/** ชื่อครูที่จะได้หน้าที่ครูผู้รับผิดชอบกิจกรรมเพิ่มเมื่อเปิดระบบให้ */
export const newOwnersOf = (r, teachers) =>
  [r.teacherId, ...(r.coTeachers ?? [])].map((id) => teachers.find((t) => t.id === id)).filter((t) => t && !t.roles?.some((x) => ["activity_owner", "affairs", "admin"].includes(x)));

const byNewest = (a, b) => (toMs(b.createdAt) ?? 0) - (toMs(a.createdAt) ?? 0);
/** คำขอของฉัน: ที่ต้องแก้มาก่อน ตามด้วยที่รอพิจารณา แล้วใหม่สุดก่อน */
export const sortMine = (list) => [...list].sort((a, b) => ({ returned: 0, pending: 1 }[a.status] ?? 2) - ({ returned: 0, pending: 1 }[b.status] ?? 2) || byNewest(a, b));

export function filterRequests(rows, { find = "", status = "" } = {}) {
  const q = find.toLowerCase().replace(/\s/g, "");
  return rows
    .filter((r) => !status || r.status === status)
    .filter((r) => !q || [r.name, r.teacherName, ...(r.coTeacherNames ?? []), r.locationName, r.targetLabel].some((x) => String(x ?? "").toLowerCase().replace(/\s/g, "").includes(q)))
    .sort(byNewest);
}
export const countText = (rows) => `รวม ${rows.length} คำขอ · ${Object.entries(REQUEST_STATUS).map(([k, v]) => `${v.label} ${rows.filter((r) => r.status === k).length}`).join(" · ")}`;

/** ทะเบียนคำขอสำหรับ Excel */
export const requestSheet = (rows, label) => ({
  name: `คำขอ ${label}`,
  widths: [18, 36, 28, 28, 14, 16, 24, 28, 10, 34, 18, 20, 34, 36, 24, 18],
  rows: [
    ["ส่งเมื่อ", "กิจกรรม", "ผู้ขอ", "ครูผู้ร่วมจัด", "วันที่จัด", "เวลา", "สถานที่", "นักเรียน", "จำนวน (คน)", "สิ่งที่ขอให้เตรียม", "ส่งล่วงหน้า (วันทำการ)", "สถานะ", "เหตุผลของผู้พิจารณา", "เหตุผลที่ครูแจ้ง", "ผู้พิจารณา", "พิจารณาเมื่อ"],
    ...rows.map((r) => [
      thaiDateTime(r.createdAt), r.name, r.teacherName, (r.coTeacherNames ?? []).join(", "), thaiDateShort(r.start), timeText(r), r.locationName, r.targetLabel, r.targetCount, needsText(r),
      r.leadDays, REQUEST_STATUS[r.status].label, lastNote(r), r.exceptionReason, r.reviewerName ?? "", r.reviewedAt ? thaiDateTime(r.reviewedAt) : "",
    ]),
  ],
});
