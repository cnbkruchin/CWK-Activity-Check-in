// ค่าในฟอร์มกิจกรรม: เติมจากกิจกรรมเดิมเพื่อแก้ไข หรือคัดลอกเป็นกิจกรรมใหม่ (ฟังก์ชันล้วน ทดสอบได้ใน web/scripts)
import { dateKey, splitBangkok, thaiDateShort } from "./time.js";

const DAY = 86_400_000;

export const isEnded = (a) => a?.status === "closed" || a?.status === "cancelled";

/** กิจกรรม → ค่าในฟอร์ม (spec = กลุ่มเป้าหมายที่แปลงแล้ว) */
export function formOfActivity(a, spec, defaults = {}) {
  const s = splitBangkok(a.start);
  return {
    name: a.name,
    type: a.type,
    description: a.description ?? "",
    semesterId: a.semesterId,
    date: s.date,
    startTime: s.time,
    endTime: splitBangkok(a.end).time,
    hours: a.hours,
    points: a.points ?? "",
    owners: a.owners?.length ? [...a.owners] : a.owner ? [a.owner] : [],
    locationName: a.location?.name ?? "",
    lat: a.location?.lat ?? null,
    lng: a.location?.lng ?? null,
    radiusM: a.radiusM,
    spec,
    isRemedial: !!a.isRemedial,
    countsHours: a.countsHours !== false,
    remedialFor: a.remedialFor ?? "",
    modes: [...(a.modes ?? [])],
    windows: { ...(defaults.windows ?? {}), ...(a.windows ?? {}) },
    noPhones: !!a.noPhones,
    kioskMethod: a.kioskMethod ?? "face",
    kioskShare: a.kioskShare ?? "",
    kioskSpare: a.kioskSpare ?? "",
    kioskCountOverride: a.kioskCountOverride ?? "",
    status: a.status,
  };
}

/** กลุ่มนักเรียนที่ถูกลบไปแล้ว → ใช้ห้องและรายชื่อเดิมของกิจกรรมแทน */
export function replaceMissingGroups(spec, a, groupIds) {
  const missing = (spec.groups ?? []).filter((g) => !groupIds.includes(g));
  if (!missing.length) return { spec, missing: [] };
  const union = (x = [], y = []) => [...new Set([...x, ...y])];
  return {
    spec: { ...spec, groups: spec.groups.filter((g) => groupIds.includes(g)), classes: union(spec.classes, a.targets), students: union(spec.students, a.targetStudents) },
    missing: missing.map((g) => a.targetGroupNames?.[g] ?? g),
  };
}

/**
 * คัดลอกเป็นกิจกรรมใหม่: ใช้ข้อมูลเดิมทั้งหมด ยกเว้นวันที่ (ต้องเลือกใหม่) ภาคเรียน (ภาคเรียนปัจจุบัน) และสถานะ (ฉบับร่าง)
 * ครูที่ปิดบัญชีหรือไม่มีหน้าที่นี้แล้วถูกนำออก · เวลาที่เคยขยายไว้ไม่ตามมา
 */
export function copyOfForm(form, { semesterId, ownerIds }) {
  const owners = form.owners.filter((o) => ownerIds.includes(o));
  const semester = semesterId || form.semesterId;
  return {
    // กิจกรรมซ่อมซ่อมได้เฉพาะกิจกรรมในภาคเรียนเดียวกัน
    form: { ...form, date: "", semesterId: semester, remedialFor: semester === form.semesterId ? form.remedialFor : "", owners, windows: { ...form.windows, extendInMin: 0, extendOutMin: 0 }, status: "draft" },
    droppedOwners: form.owners.filter((o) => !owners.includes(o)),
  };
}

/** ตัวเลือก "เปิดไว้ถึงเมื่อไร" ของกิจกรรมที่เลยเวลาแล้ว (ค่า = จำนวนวันนับจากวันนี้ ถึงสิ้นวัน) */
export const keepOpenOptions = (now) =>
  [
    ["0", "สิ้นวันนี้"],
    ["1", "พรุ่งนี้"],
    ["3", "อีก 3 วัน"],
    ["7", "อีก 7 วัน"],
  ].map(([value, label]) => ({ value, label: `${label} (${thaiDateShort(Date.parse(`${dateKey(now)}T12:00:00+07:00`) + Number(value) * DAY)})` }));
