/**
 * กลุ่มผู้ใช้ 3 กลุ่ม: นักเรียน / ครูที่ปรึกษา / ผู้ดูแลระบบ
 * แต่ละกลุ่มมีหน้าแรก เมนู และขอบเขตข้อมูลของตัวเอง
 *
 * "บทบาท" (homeroom, affairs, …) ยังเป็นตัวกำหนดสิทธิ์จริงใน Security Rules และ Cloud Functions
 * กลุ่มเป็นการจัดบทบาทเหล่านั้นให้ผู้ใช้เห็นชัดว่ากำลังทำงานในฐานะใด ครูที่มีบทบาททั้งสองกลุ่มสลับไปมาได้
 */
export const GROUPS = {
  student: {
    label: "นักเรียน",
    desc: "เช็กอินกิจกรรม ดูชั่วโมงและคะแนน ยื่นใบลา",
    icon: "student",
    roles: ["student"],
    home: "/s",
  },
  advisor: {
    label: "ครูที่ปรึกษา",
    desc: "ดูแลนักเรียนในห้อง และกิจกรรมที่รับผิดชอบ",
    icon: "users",
    roles: ["homeroom", "activity_owner"],
    home: "/t",
  },
  admin: {
    label: "ผู้ดูแลระบบ",
    desc: "จัดการกิจกรรม ผู้ใช้งาน และดูผลทั้งโรงเรียน",
    icon: "shield",
    roles: ["admin", "affairs", "executive"],
    home: "/t/admin",
  },
};
export const GROUP_IDS = Object.keys(GROUPS);

/** กลุ่มที่บัญชีนี้ใช้ได้ */
export const groupsOf = (roles) => GROUP_IDS.filter((g) => GROUPS[g].roles.some((r) => roles.includes(r)));

/** เฉพาะบทบาทที่อยู่ในกลุ่มนั้น */
export const rolesInGroup = (group, roles) => (GROUPS[group]?.roles ?? []).filter((r) => roles.includes(r));

/** กลุ่มที่จะเปิดให้หลังเข้าสู่ระบบ: ตามที่เลือกไว้ก่อน ถ้าไม่ได้เลือกให้เปิดกลุ่มที่เห็นข้อมูลกว้างที่สุด */
export function defaultGroup(roles, preferred) {
  const mine = groupsOf(roles);
  if (mine.includes(preferred)) return preferred;
  return mine.at(-1) ?? null;
}

/**
 * หน้านี้ต้องเปิดในกลุ่มใด: อยู่กลุ่มเดิมถ้าเปิดได้ ไม่เช่นนั้นสลับไปกลุ่มอื่นของผู้ใช้ที่มีสิทธิ์ (เช่น กดลิงก์จากการแจ้งเตือน)
 * คืน null เมื่อไม่มีสิทธิ์ · ในกลุ่มครูที่ปรึกษาเปิดได้เฉพาะห้องของตน
 */
export function groupForPage({ roles: need, classId }, { roles, group, classes = [] }) {
  const mine = groupsOf(roles);
  const canOpen = (g) => rolesInGroup(g, roles).some((r) => need.includes(r)) && !(g === "advisor" && classId && !classes.includes(classId));
  return [group, ...mine].find((g) => mine.includes(g) && canOpen(g)) ?? null;
}

const item = (to, label, icon, extra = {}) => ({ to, label, icon, ...extra });

/** เมนูของแต่ละกลุ่ม แบ่งเป็นหมวด (หมวดที่ไม่มีรายการจะไม่แสดง) */
export function navSections(group, { roles = [], classes = [], classLabel = (c) => c } = {}) {
  const mine = rolesInGroup(group, roles);
  const has = (...rs) => rs.some((r) => mine.includes(r));
  const sections = [];
  const add = (title, items) => {
    const list = items.filter(Boolean);
    if (list.length) sections.push({ title, items: list });
  };

  if (group === "student") {
    add("", [
      item("/s", "หน้าหลัก", "home"),
      item("/s/history", "ชั่วโมงและคะแนน", "chart", { short: "ชั่วโมง/คะแนน" }),
      item("/s/requests", "ใบลาและคำร้อง", "inbox", { short: "ใบลา/คำร้อง" }),
      item("/s/profile", "บัญชีของฉัน", "user", { short: "บัญชี" }),
    ]);
  }

  if (group === "advisor") {
    const homeroom = has("homeroom") && classes.length > 0;
    add("", [item("/t", "หน้าหลัก", "home")]);
    add("ห้องที่ปรึกษา", homeroom ? classes.map((c) => item(`/t/class/${c}`, `ห้อง ${classLabel(c)}`, "users", { short: classLabel(c) })) : []);
    add("งานของฉัน", [
      has("activity_owner") && item("/t/activities", "กิจกรรมที่รับผิดชอบ", "calendar", { short: "กิจกรรม" }),
      item("/t/reports", "รายงาน", "report"),
      homeroom && item("/t/consent-letter", "หนังสือขออนุญาตผู้ปกครอง", "letter", { short: "หนังสือขออนุญาต" }),
    ]);
    add("บัญชี", [item("/t/devices", "อุปกรณ์ของฉัน", "device")]);
  }

  if (group === "admin") {
    const affairs = has("affairs", "admin");
    const admin = has("admin");
    add("ภาพรวม", [
      item("/t/admin", "ภาพรวมโรงเรียน", "home", { short: "ภาพรวม" }),
      item("/t/dashboard", "แดชบอร์ด", "chart"),
      item("/t/executive", "รายงานผู้บริหาร", "report"),
      item("/led", "จอ LED", "screen", { newTab: true }),
    ]);
    add("งานกิจกรรม", [
      item("/t/activities", "กิจกรรม", "calendar"),
      affairs && item("/t/approvals", "คำร้องและใบลา", "inbox", { short: "คำร้อง", badge: "approvals" }),
      affairs && item("/t/classes", "ห้องเรียน", "users"),
      affairs && item("/t/groups", "กลุ่มนักเรียน", "tag"),
    ]);
    add("ผลและเอกสาร", [
      affairs && item("/t/results", "ผลการประเมิน", "check"),
      item("/t/reports", "รายงาน", "file"),
      affairs && item("/t/certificates", "เกียรติบัตร", "award"),
      affairs && item("/t/consent-letter", "หนังสือขออนุญาตผู้ปกครอง", "letter"),
      admin && item("/t/admin/export", "ส่งออกคะแนนพฤติกรรม", "export"),
    ]);
    add("ผู้ใช้งาน", [
      admin && item("/t/admin/students", "นักเรียน", "student"),
      admin && item("/t/admin/teachers", "ครูและผู้ดูแลระบบ", "teacher"),
      admin && item("/t/admin/sessions", "เครื่องที่เข้าสู่ระบบ", "device"),
    ]);
    add("ระบบ", [
      affairs && item("/t/semesters", "ภาคเรียนและเกณฑ์", "sliders"),
      admin && item("/t/admin/kiosks", "iPad ส่วนกลาง", "tablet"),
      admin && item("/t/admin/settings", "ตั้งค่าระบบ", "settings"),
      admin && item("/t/admin/audit", "ประวัติการใช้งานระบบ", "history"),
      item("/t/devices", "อุปกรณ์ของฉัน", "device"),
    ]);
  }
  return sections;
}

const TAB_PRIORITY = {
  student: ["/s", "/s/history", "/s/requests", "/s/profile"],
  advisor: ["/t", "/t/class/", "/t/activities", "/t/reports", "/t/consent-letter"],
  admin: ["/t/admin", "/t/activities", "/t/approvals", "/t/dashboard", "/t/reports"],
};
/** แถบเมนูล่างบนมือถือ: รายการหลักไม่เกิน 4 รายการ (ที่เหลืออยู่ในปุ่ม "เมนู") */
export function mobileTabs(group, sections) {
  const all = sections.flatMap((s) => s.items);
  const pick = (p) => all.find((i) => (p.endsWith("/") ? i.to.startsWith(p) : i.to === p));
  return (TAB_PRIORITY[group] ?? []).map(pick).filter(Boolean).slice(0, 4);
}
