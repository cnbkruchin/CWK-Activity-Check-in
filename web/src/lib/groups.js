/**
 * กลุ่มผู้ใช้ 6 กลุ่ม: นักเรียน และครู/ผู้บริหาร 5 หน้าที่
 * 1 หน้าที่ (บทบาท) = 1 กลุ่ม มีหน้าแรก เมนู และขอบเขตข้อมูลของตัวเอง ไม่ปนกัน
 * ผู้ที่ทำหลายหน้าที่ใช้บัญชีเดียว แล้วสลับกลุ่มในเมนู
 *
 * สิทธิ์จริงตรวจจากบทบาทที่ Security Rules และ Cloud Functions · ไฟล์นี้กำหนดว่าแต่ละหน้าที่เห็นอะไร
 */
import { allows } from "./moduleList.js";

export const GROUPS = {
  student: {
    label: "นักเรียน",
    role: "student",
    home: "/s",
    icon: "student",
    desc: "เช็กอินกิจกรรม ดูชั่วโมงและคะแนน ยื่นใบลา",
    duties: ["เช็กอิน เช็กเอาต์ และประเมินกิจกรรม", "ดูชั่วโมง คะแนน และผลการประกวดดีเด่น", "ยื่นใบลาและคำร้อง"],
  },
  // บัญชีนักเรียนที่จบแล้ว เข้าทางเดียวกับนักเรียน ดูผลของตนได้ 1 ปี
  alumni: {
    label: "ผู้สำเร็จการศึกษา",
    role: "alumni",
    home: "/s/history",
    icon: "student",
    desc: "ดูผลและดาวน์โหลดเกียรติบัตรของตน",
    duties: ["ดูชั่วโมง คะแนน และประวัติการเข้าร่วมทุกปี", "ดาวน์โหลด Activity Transcript และเกียรติบัตร", "ใช้ได้ 1 ปีหลังสำเร็จการศึกษา"],
  },
  advisor: {
    label: "ครูที่ปรึกษา",
    role: "homeroom",
    home: "/t",
    icon: "users",
    desc: "ดูแลนักเรียนในห้องที่ปรึกษา",
    duties: ["ดูการเข้าร่วม ชั่วโมง และคะแนนของนักเรียนในห้อง", "อนุมัติใบหน้า ใบลา และการย้ายเครื่อง", "พิมพ์รายงานและหนังสือขออนุญาตของห้อง", "ขอจัดกิจกรรม"],
  },
  owner: {
    label: "ครูผู้รับผิดชอบกิจกรรม",
    short: "รับผิดชอบกิจกรรม",
    role: "activity_owner",
    home: "/t/owner",
    icon: "calendar",
    desc: "ดูแลกิจกรรมที่ตนรับผิดชอบ",
    duties: ["เปิดจอ QR สแกนบัตร และเช็กอินแทน", "ติดตามการเข้าร่วมสด ขยายเวลา และปิดกิจกรรม", "พิมพ์รายงานของกิจกรรมที่รับผิดชอบ", "ขอจัดกิจกรรม"],
  },
  affairs: {
    label: "ฝ่ายกิจการนักเรียน",
    short: "ฝ่ายกิจการฯ",
    role: "affairs",
    home: "/t/affairs",
    icon: "inbox",
    desc: "จัดกิจกรรมและประเมินผลทั้งโรงเรียน",
    duties: ["สร้าง/แก้ไขกิจกรรม เพิ่ม iPad ส่วนกลาง กำหนดภาคเรียนและเกณฑ์", "เปิดระบบตามคำขอของครู พิจารณาคำร้องและใบลา ปรับชั่วโมงและคะแนน", "ดูผลทุกห้อง ติดตามการลงทะเบียน อนุมัติรางวัล และออกเกียรติบัตร"],
  },
  executive: {
    label: "ผู้บริหาร",
    role: "executive",
    home: "/t/overview",
    icon: "chart",
    desc: "ดูผลทั้งโรงเรียน (อ่านอย่างเดียว)",
    duties: ["ดูภาพรวม แดชบอร์ด และจอ LED ทั้งโรงเรียน", "พิมพ์รายงานผู้บริหารและสรุปภาคเรียน", "อ่านอย่างเดียว แก้ไขข้อมูลไม่ได้"],
  },
  admin: {
    label: "ผู้ดูแลระบบ",
    role: "admin",
    home: "/t/admin",
    icon: "shield",
    desc: "จัดการบัญชีผู้ใช้และตั้งค่าระบบ",
    duties: ["จัดการบัญชีครู นักเรียน และ iPad", "ตั้งค่าระบบ ดูเครื่องที่เข้าสู่ระบบและประวัติการใช้งาน", "ส่งออกคะแนนพฤติกรรม และลบกิจกรรมทดสอบหรือที่ลงซ้ำ"],
  },
};
/** กลุ่มที่เลือกได้ในหน้าเข้าสู่ระบบ (ผู้สำเร็จการศึกษาใช้ช่องของนักเรียน) */
export const GROUP_IDS = Object.keys(GROUPS).filter((g) => g !== "alumni");
export const STAFF_GROUPS = GROUP_IDS.filter((g) => g !== "student");

/** กลุ่มที่บัญชีนี้ใช้ได้ */
export const groupsOf = (roles) => Object.keys(GROUPS).filter((g) => roles.includes(GROUPS[g].role));

/** บทบาทที่มีผลในกลุ่มที่กำลังใช้งาน (null = บัญชีนี้ไม่ได้ทำหน้าที่นั้น) */
export const activeRole = (group, roles) => (roles.includes(GROUPS[group]?.role) ? GROUPS[group].role : null);

/** กลุ่มที่จะเปิดให้หลังเข้าสู่ระบบ: ตามที่เลือกไว้ก่อน ถ้าไม่ได้เลือกหรือไม่มีสิทธิ์ ใช้ลำดับนี้ */
const FALLBACK = ["affairs", "admin", "executive", "advisor", "owner", "student", "alumni"];
export function defaultGroup(roles, preferred) {
  const mine = groupsOf(roles);
  return mine.includes(preferred) ? preferred : FALLBACK.find((g) => mine.includes(g)) ?? null;
}

/**
 * หน้านี้ต้องเปิดในกลุ่มใด: อยู่กลุ่มเดิมถ้าเปิดได้ ไม่เช่นนั้นสลับไปกลุ่มอื่นของผู้ใช้ที่มีสิทธิ์ (เช่น กดลิงก์จากการแจ้งเตือน)
 * คืน null เมื่อไม่มีสิทธิ์ · ในกลุ่มครูที่ปรึกษาเปิดได้เฉพาะห้องของตน
 */
export function groupForPage({ roles: need, classId }, { roles, group, classes = [] }) {
  const mine = groupsOf(roles);
  const canOpen = (g) => need.includes(GROUPS[g].role) && !(g === "advisor" && classId && !classes.includes(classId));
  return [group, ...mine].find((g) => mine.includes(g) && canOpen(g)) ?? null;
}

const item = (to, label, icon, extra = {}) => ({ to, label, icon, ...extra });
const DEVICES = item("/t/devices", "บัญชีของฉัน", "user", { short: "บัญชี" });
const CONTEST = item("/t/contest", "การประกวดดีเด่น", "trophy", { short: "ประกวด", module: "contest" });
const REGISTER = item("/t/certificate-register", "ทะเบียนคุมเกียรติบัตร", "report", { short: "ทะเบียน", module: "certificates" });
const REQUESTS = item("/t/requests", "ขอจัดกิจกรรม", "plus", { short: "ขอจัด", module: "requests" });
const REQUEST_REGISTER = item("/t/request-register", "ทะเบียนคำขอจัดกิจกรรม", "file", { short: "ทะเบียนคำขอ", module: "requests" });
const LED = item("/led", "จอ LED", "screen", { newTab: true, module: "led" });

/** หน้ารวมเรื่องรอพิจารณา: ชื่อตามโมดูลที่เปิดอยู่ */
export const approvalsLabel = (modules) => (!allows(modules, "leaves") ? "คำขอจัดกิจกรรม" : !allows(modules, "requests") ? "คำร้องและใบลา" : "คำขอ คำร้อง และใบลา");

/** เมนูของแต่ละกลุ่ม แบ่งเป็นหมวด */
const NAV = {
  student: () => [
    ["", [
      item("/s", "หน้าหลัก", "home"),
      item("/s/contest", "การประกวดดีเด่น", "trophy", { short: "ประกวด", module: "contest" }),
      item("/s/history", "ชั่วโมงและคะแนน", "chart", { short: "ชั่วโมง/คะแนน" }),
      item("/s/requests", "ใบลาและคำร้อง", "inbox", { short: "ใบลา/คำร้อง", module: "leaves" }),
      item("/s/profile", "บัญชีของฉัน", "user", { short: "บัญชี" }),
    ]],
  ],
  alumni: () => [["", [item("/s/history", "ผลและเกียรติบัตร", "chart", { short: "ผลของฉัน" }), item("/s/profile", "บัญชีของฉัน", "user", { short: "บัญชี" })]]],
  advisor: ({ classes, classLabel }) => [
    ["", [item("/t", "หน้าหลัก", "home"), REQUESTS, CONTEST]],
    ["ห้องที่ปรึกษา", classes.map((c) => item(`/t/class/${c}`, `ห้อง ${classLabel(c)}`, "users", { short: classLabel(c) }))],
    ["เอกสาร", [
      item("/t/reports", "รายงาน", "report"),
      ...(classes.length ? [item("/t/consent-letter", "หนังสือขออนุญาตผู้ปกครอง", "letter", { short: "หนังสือขออนุญาต", module: "face" })] : []),
    ]],
    ["บัญชี", [DEVICES]],
  ],
  owner: () => [
    ["", [
      item("/t/owner", "หน้าหลัก", "home"),
      item("/t/activities", "กิจกรรมที่รับผิดชอบ", "calendar", { short: "กิจกรรม" }),
      REQUESTS,
      item("/t/reports", "รายงานกิจกรรม", "report", { short: "รายงาน" }),
      CONTEST,
    ]],
    ["บัญชี", [DEVICES]],
  ],
  affairs: ({ modules }) => [
    ["", [item("/t/affairs", "หน้าหลัก", "home")]],
    ["งานกิจกรรม", [
      item("/t/activities", "กิจกรรม", "calendar"),
      item("/t/approvals", approvalsLabel(modules), "inbox", { short: "คำขอ/คำร้อง", badge: "approvals", module: ["requests", "leaves"] }),
      REQUEST_REGISTER,
      item("/t/kiosks", "iPad ส่วนกลาง", "tablet", { short: "iPad", module: "kiosk" }),
      item("/t/semesters", "ภาคเรียนและเกณฑ์", "sliders"),
    ]],
    ["นักเรียน", [
      item("/t/classes", "ห้องเรียน", "users"),
      item("/t/registration", "การลงทะเบียนใบหน้า", "face", { short: "ลงทะเบียน", module: "face" }),
      item("/t/groups", "กลุ่มนักเรียน", "tag", { module: "groups" }),
      item("/t/results", "ผลการประเมิน", "check"),
    ]],
    ["การประกวดดีเด่น", [
      item("/t/contest", "กระดานคะแนนสด", "chart", { short: "ประกวด", module: "contest" }),
      item("/t/awards", "คะแนนห้องและรางวัล", "trophy", { short: "รางวัล", module: "contest" }),
      REGISTER,
    ]],
    ["รายงาน", [
      item("/t/dashboard", "แดชบอร์ด", "chart"),
      item("/t/reports", "รายงาน", "file"),
      item("/t/executive", "รายงานผู้บริหาร", "report"),
      LED,
    ]],
    ["เอกสาร", [
      item("/t/certificates", "เกียรติบัตร", "award", { module: "certificates" }),
      item("/t/consent-letter", "หนังสือขออนุญาตผู้ปกครอง", "letter", { module: "face" }),
    ]],
    ["บัญชี", [DEVICES]],
  ],
  executive: () => [
    ["", [
      item("/t/overview", "หน้าหลัก", "home"),
      item("/t/dashboard", "แดชบอร์ด", "chart"),
      item("/t/executive", "รายงานผู้บริหาร", "report", { short: "รายงาน A4" }),
      item("/t/reports", "รายงาน", "file"),
      item("/t/registration", "การลงทะเบียนใบหน้า", "face", { short: "ลงทะเบียน", module: "face" }),
      item("/t/contest", "กระดานคะแนนสด", "chart", { short: "ประกวด", module: "contest" }),
      item("/t/awards", "คะแนนห้องและรางวัล", "trophy", { short: "รางวัล", module: "contest" }),
      REGISTER,
      item("/t/activities", "กิจกรรม", "calendar"),
      REQUEST_REGISTER,
      LED,
    ]],
    ["บัญชี", [DEVICES]],
  ],
  admin: () => [
    ["", [item("/t/admin", "หน้าหลัก", "home")]],
    ["ผู้ใช้งาน", [
      item("/t/admin/teachers", "ครูและผู้ดูแลระบบ", "teacher", { short: "ครู" }),
      item("/t/admin/students", "นักเรียน", "student"),
      item("/t/admin/school-year", "ขึ้นปีการศึกษาใหม่", "calendar", { short: "ปีการศึกษาใหม่" }),
      item("/t/admin/sessions", "เครื่องที่เข้าสู่ระบบ", "device"),
    ]],
    ["ระบบ", [
      item("/t/admin/kiosks", "iPad ส่วนกลาง", "tablet", { short: "iPad", module: "kiosk" }),
      item("/t/admin/modules", "โมดูลที่เปิดใช้", "grid", { short: "โมดูล" }),
      item("/t/admin/settings", "ตั้งค่าระบบ", "settings"),
      item("/t/admin/activities", "ข้อมูลกิจกรรม", "calendar"),
      item("/t/admin/audit", "ประวัติการใช้งานระบบ", "history"),
      item("/t/admin/export", "ส่งออกคะแนนพฤติกรรม", "export", { module: "behaviorExport" }),
    ]],
    ["บัญชี", [DEVICES]],
  ],
};

/** modules = สถานะโมดูลที่บันทึกไว้ เมนูของโมดูลที่ปิดไม่แสดง (หมวดที่ไม่เหลือเมนูก็ไม่แสดง) */
export function navSections(group, { classes = [], classLabel = (c) => c, modules } = {}) {
  return (NAV[group]?.({ classes, classLabel, modules }) ?? [])
    .map(([title, items]) => ({ title, items: items.filter((i) => allows(modules, i.module)) }))
    .filter((s) => s.items.length);
}

const TABS = {
  student: ["/s", "/s/contest", "/s/history", "/s/requests", "/s/profile"],
  alumni: ["/s/history", "/s/profile"],
  advisor: ["/t", "/t/class/", "/t/reports", "/t/consent-letter"],
  owner: ["/t/owner", "/t/activities", "/t/reports", "/t/devices"],
  affairs: ["/t/affairs", "/t/activities", "/t/approvals", "/t/classes"],
  executive: ["/t/overview", "/t/dashboard", "/t/executive", "/t/activities"],
  admin: ["/t/admin", "/t/admin/teachers", "/t/admin/students", "/t/admin/kiosks"],
};
/** แถบเมนูล่างบนมือถือ: รายการหลักไม่เกิน 4 รายการ ที่เหลืออยู่ในปุ่ม "เมนู" (นักเรียนไม่มีปุ่มเมนู จึงมีครบ 5 รายการ) */
export function mobileTabs(group, sections) {
  const all = sections.flatMap((s) => s.items);
  const pick = (p) => all.find((i) => (p.endsWith("/") ? i.to.startsWith(p) : i.to === p));
  return (TABS[group] ?? []).map(pick).filter(Boolean).slice(0, group === "student" ? 5 : 4);
}
