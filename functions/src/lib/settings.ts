import { db } from "./firebase";
import type { ModuleId } from "./modules";

export type Role =
  | "student"
  | "alumni"
  | "homeroom"
  | "activity_owner"
  | "affairs"
  | "executive"
  | "admin"
  | "kiosk";

export const TEACHER_ROLES: Role[] = [
  "homeroom",
  "activity_owner",
  "affairs",
  "executive",
  "admin",
];

export interface WindowSettings {
  /** เปิดเช็กอินก่อนเวลาเริ่ม (นาที) */
  openBeforeMin: number;
  /** ตรงเวลาถึงเวลาเริ่ม + N นาที */
  onTimeMin: number;
  /** สายได้ถึงเวลาเริ่ม + N นาที จากนั้นปิดเช็กอิน */
  lateUntilMin: number;
  /** เปิดเช็กเอาต์ก่อนเวลาจบ (นาที) */
  checkoutBeforeEndMin: number;
  /** ปิดเช็กเอาต์หลังเวลาจบ (นาที) */
  checkoutAfterEndMin: number;
  /** ขยายเวลาปิดเช็กอิน (นาที) โดยครูผู้รับผิดชอบ */
  extendInMin?: number;
  /** ขยายเวลาปิดเช็กเอาต์ (นาที) โดยครูผู้รับผิดชอบ */
  extendOutMin?: number;
}

export interface AppSettings {
  schoolName: string;
  schoolShortName: string;
  schoolAddress: string;
  logoUrl: string;
  logoPath: string;
  themeColor: string;
  qr: { rotationSec: number; graceSec: number };
  face: { threshold: number; kioskThreshold: number };
  gps: { maxAccuracyM: number; defaultRadiusM: number };
  windows: WindowSettings;
  presence: { minPercent: number; checkoutWindowCountsAsEnd: boolean };
  hoursByGrade: Record<string, number>;
  passPercent: number;
  riskMarginHours: number;
  points: {
    perActivity: number;
    onTimeBonus: { enabled: boolean; points: number };
    streakBonus: { enabled: boolean; streak: number; points: number };
  };
  maxDevicesByRole: Record<string, number>;
  sessionTtlDays: number;
  maxKiosks: number;
  /** ครูต้องส่งคำขอจัดกิจกรรมล่วงหน้ากี่วันทำการ (0 = ไม่กำหนด) ส่งช้ากว่านี้ต้องบอกเหตุผล */
  requestLeadDays: number;
  kiosk: {
    rateFacePerMin: number;
    rateQrPerMin: number;
    defaultSharePercent: number;
    spare: number;
    historyMinActivities: number;
    utilization: number;
  };
  behaviorExport: {
    columns: {
      studentId: string;
      fullName: string;
      classLabel: string;
      number: string;
      points: string;
      detail: string;
      dateRange: string;
    };
    sheetName: string;
  };
  consent: { version: string; title: string; text: string };
  /** โมดูลที่ปิดใช้งาน = false · ไม่มีในรายการ = เปิด (ดู lib/modules.ts) */
  modules: Partial<Record<ModuleId, boolean>>;
}

export const DEFAULT_CONSENT_TEXT = [
  "โรงเรียนจุนวิทยาคม (งานกิจการนักเรียน) ขอความยินยอมเก็บและใช้ข้อมูลใบหน้าของนักเรียนตามพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 ดังนี้",
  "1. วัตถุประสงค์: ใช้ยืนยันตัวตนเพื่อบันทึกการเข้าร่วมกิจกรรมของโรงเรียนเท่านั้น ไม่ใช้เพื่อวัตถุประสงค์อื่น",
  "2. ข้อมูลที่เก็บ: ค่าตัวเลขลักษณะใบหน้า (face descriptor) ที่คำนวณบนเครื่องของนักเรียน 3 ชุด และภาพย่อใบหน้า 1 ภาพสำหรับให้ครูที่ปรึกษาตรวจสอบ ระบบไม่เก็บภาพขณะเช็กอิน",
  "3. ระยะเวลาเก็บ: ตลอดระยะเวลาที่เป็นนักเรียนของโรงเรียน และลบทันทีเมื่อจบการศึกษา ย้ายออก หรือถอนความยินยอม",
  "4. ผู้เข้าถึง: ครูที่ปรึกษา งานกิจการนักเรียน และผู้ดูแลระบบ เท่าที่จำเป็นต่อการปฏิบัติหน้าที่ ข้อมูลจัดเก็บบนระบบคลาวด์ที่เข้ารหัส",
  "5. สิทธิ์ของนักเรียนและผู้ปกครอง: ไม่ยินยอมได้โดยไม่เสียสิทธิ์ใด ๆ (ใช้การเช็กอินด้วยบัตร QR แทน) และถอนความยินยอมได้ทุกเมื่อในแอป ระบบจะลบข้อมูลใบหน้าทันที",
  "6. ติดต่อ: งานกิจการนักเรียน โรงเรียนจุนวิทยาคม อ.จุน จ.พะเยา",
].join("\n");

export const DEFAULT_SETTINGS: AppSettings = {
  schoolName: "โรงเรียนจุนวิทยาคม",
  schoolShortName: "จ.ว.",
  schoolAddress: "อำเภอจุน จังหวัดพะเยา",
  logoUrl: "",
  logoPath: "",
  themeColor: "#5b2a86",
  qr: { rotationSec: 20, graceSec: 40 },
  face: { threshold: 0.5, kioskThreshold: 0.45 },
  gps: { maxAccuracyM: 30, defaultRadiusM: 30 },
  windows: {
    openBeforeMin: 30,
    onTimeMin: 10,
    lateUntilMin: 30,
    checkoutBeforeEndMin: 15,
    checkoutAfterEndMin: 30,
  },
  presence: { minPercent: 80, checkoutWindowCountsAsEnd: true },
  hoursByGrade: { "1": 3, "2": 3, "3": 3, "4": 3, "5": 3, "6": 3 },
  passPercent: 80,
  riskMarginHours: 1,
  points: {
    perActivity: 5,
    onTimeBonus: { enabled: false, points: 1 },
    streakBonus: { enabled: false, streak: 3, points: 3 },
  },
  maxDevicesByRole: {
    student: 1,
    homeroom: 2,
    activity_owner: 2,
    affairs: 3,
    executive: 3,
    admin: 3,
  },
  sessionTtlDays: 7,
  maxKiosks: 10,
  requestLeadDays: 3,
  kiosk: {
    rateFacePerMin: 8,
    rateQrPerMin: 12,
    defaultSharePercent: 10,
    spare: 1,
    historyMinActivities: 5,
    utilization: 0.8,
  },
  behaviorExport: {
    columns: {
      studentId: "รหัสนักเรียน",
      fullName: "ชื่อ-สกุล",
      classLabel: "ชั้น",
      number: "เลขที่",
      points: "คะแนน",
      detail: "รายการ",
      dateRange: "ช่วงวันที่",
    },
    sheetName: "คะแนนพฤติกรรม",
  },
  consent: {
    version: "1.0",
    title: "หนังสือแจ้งและขอความยินยอมเก็บข้อมูลใบหน้าเพื่อการศึกษา",
    text: DEFAULT_CONSENT_TEXT,
  },
  modules: {},
};

/** รวมค่าแบบลึก (deep merge) โดยใช้ค่าเริ่มต้นเติมช่องที่ขาด */
export function mergeDeep<T>(base: T, patch: unknown): T {
  if (patch === undefined || patch === null) return base;
  if (
    typeof base !== "object" ||
    base === null ||
    Array.isArray(base) ||
    typeof patch !== "object" ||
    Array.isArray(patch)
  ) {
    return (patch as T) ?? base;
  }
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] =
      b !== undefined && typeof b === "object" && b !== null && !Array.isArray(b)
        ? mergeDeep(b, v)
        : v;
  }
  return out as T;
}

let cache: { at: number; value: AppSettings } | null = null;
/** ในฐานข้อมูลจำลองอ่านใหม่ทุกครั้ง ชุดทดสอบจึงเห็นค่าที่เพิ่งเปลี่ยนทันที */
const CACHE_MS = process.env.FUNCTIONS_EMULATOR === "true" ? 0 : 60_000;

let loading: Promise<AppSettings> | null = null;

const readSettings = async (): Promise<AppSettings> => {
  const snap = await db.doc("settings/app").get();
  return mergeDeep(DEFAULT_SETTINGS, snap.exists ? snap.data() : {});
};

/** อ่านค่าตั้งค่าระบบ (แคช 60 วินาทีต่อ instance · หลายคำสั่งที่มาพร้อมกันอ่านครั้งเดียวแล้วใช้ร่วมกัน) */
export async function getSettings(force = false): Promise<AppSettings> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (!force && loading && CACHE_MS) return loading;
  const mine = (loading = readSettings());
  try {
    const value = await mine;
    if (loading === mine) cache = { at: Date.now(), value };
    return value;
  } finally {
    if (loading === mine) loading = null;
  }
}

export function clearSettingsCache(): void {
  cache = null;
  loading = null;
}

/** ค่าที่เปิดเผยได้ก่อนเข้าสู่ระบบ */
export function publicSettings(s: AppSettings) {
  return {
    schoolName: s.schoolName,
    schoolShortName: s.schoolShortName,
    schoolAddress: s.schoolAddress,
    logoUrl: s.logoUrl,
    themeColor: s.themeColor,
    modules: s.modules,
  };
}

/** จำนวนเครื่องสูงสุดตามบทบาท (ใช้ค่ามากสุดของทุกบทบาท) หรือค่าที่ตั้งทับรายบุคคล */
export function maxDevicesFor(
  roles: string[],
  settings: AppSettings,
  override?: number | null,
): number {
  if (typeof override === "number" && override > 0) return override;
  let max = 0;
  for (const r of roles) {
    const v = settings.maxDevicesByRole[r];
    if (typeof v === "number" && v > max) max = v;
  }
  return max || 1;
}
