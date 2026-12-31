import { createRouter, createWebHistory } from "vue-router";
import { myClasses, setGroup, state, whenReady } from "./lib/state";
import { GROUPS, groupForPage } from "./lib/groups";
import { MODULES } from "./lib/moduleList";
import { moduleOn } from "./lib/modules";
import { toast } from "./lib/toast";
import LoginView from "./views/LoginView.vue";

// หน้าที่ที่เปิดแต่ละหน้าได้ (1 หน้าที่ = 1 กลุ่ม ดู lib/groups.js)
const STAFF = ["homeroom", "activity_owner", "affairs", "executive", "admin"];
const RUN_ACTIVITY = ["activity_owner", "affairs"];
const AFFAIRS = ["affairs"];
const SCHOOL = ["affairs", "executive"];
const ADMIN = ["admin"];

// meta.module = โมดูลที่ต้องเปิดอยู่จึงใช้หน้านี้ได้ (ดู lib/moduleList.js)
// meta.busy = หน้าที่ผู้ใช้อาจกรอกข้อมูลหรือเปิดกล้องค้างไว้ ห้ามโหลดแอปใหม่เองระหว่างนี้ (ดู lib/updates.js)
const routes = [
  { path: "/", name: "home", redirect: () => homePath() },
  { path: "/login", name: "login", component: LoginView, meta: { public: true, title: "เข้าสู่ระบบ" } },
  { path: "/blocked", name: "blocked", component: () => import("./views/SessionBlockedView.vue"), meta: { public: true, title: "จำกัดจำนวนเครื่อง" } },
  // meta.open = เปิดได้ทั้งก่อนและหลังเข้าสู่ระบบ
  { path: "/about", name: "about", component: () => import("./views/AboutView.vue"), meta: { open: true, title: "เวอร์ชันของระบบ" } },
  { path: "/verify/:code?", name: "verify", component: () => import("./views/VerifyView.vue"), meta: { open: true, title: "ตรวจสอบเกียรติบัตร" } },
  { path: "/q/:token", name: "qr", component: () => import("./views/QrLanding.vue"), meta: { title: "สแกน QR" } },
  { path: "/kiosk", name: "kiosk", component: () => import("./views/kiosk/KioskView.vue"), meta: { kiosk: true, title: "iPad ส่วนกลาง" } },

  // นักเรียน
  { path: "/s", component: () => import("./views/student/StudentHome.vue"), meta: { roles: ["student"], title: "หน้าหลัก" } },
  { path: "/s/onboarding", component: () => import("./views/student/Onboarding.vue"), meta: { roles: ["student"], module: "face", title: "ลงทะเบียนใบหน้า", busy: true } },
  { path: "/s/checkin/:id", component: () => import("./views/student/CheckInFlow.vue"), meta: { roles: ["student"], title: "เช็กอิน", full: true, busy: true } },
  { path: "/s/history", component: () => import("./views/student/History.vue"), meta: { roles: ["student", "alumni"], title: "ชั่วโมงและคะแนน" } },
  { path: "/s/contest", component: () => import("./views/Contest.vue"), meta: { roles: ["student"], module: "contest", title: "การประกวดดีเด่น" } },
  { path: "/s/requests", component: () => import("./views/student/Requests.vue"), meta: { roles: ["student"], module: "leaves", title: "ใบลาและคำร้อง", busy: true } },
  { path: "/s/profile", component: () => import("./views/student/Profile.vue"), meta: { roles: ["student", "alumni"], title: "บัญชีของฉัน" } },

  // หน้าแรกของแต่ละกลุ่ม
  { path: "/t", component: () => import("./views/teacher/TeacherHome.vue"), meta: { roles: ["homeroom"], title: "ครูที่ปรึกษา" } },
  { path: "/t/owner", component: () => import("./views/teacher/OwnerHome.vue"), meta: { roles: ["activity_owner"], title: "ครูผู้รับผิดชอบกิจกรรม" } },
  { path: "/t/affairs", component: () => import("./views/teacher/SchoolHome.vue"), meta: { roles: AFFAIRS, title: "ฝ่ายกิจการนักเรียน" } },
  { path: "/t/overview", component: () => import("./views/teacher/SchoolHome.vue"), meta: { roles: ["executive"], title: "ผู้บริหาร" } },
  { path: "/t/admin", component: () => import("./views/admin/AdminHome.vue"), meta: { roles: ADMIN, title: "ผู้ดูแลระบบ" } },

  { path: "/t/activities", component: () => import("./views/teacher/ActivitiesList.vue"), meta: { roles: [...RUN_ACTIVITY, "executive"], title: "กิจกรรม" } },
  { path: "/t/activities/new", component: () => import("./views/teacher/ActivityForm.vue"), meta: { roles: AFFAIRS, title: "สร้างกิจกรรม", busy: true } },
  { path: "/t/activities/:id/edit", component: () => import("./views/teacher/ActivityForm.vue"), meta: { roles: AFFAIRS, title: "แก้ไขกิจกรรม", busy: true } },
  { path: "/t/activities/:id", component: () => import("./views/teacher/ActivityLive.vue"), meta: { roles: [...RUN_ACTIVITY, "executive"], title: "ติดตามกิจกรรม" } },
  { path: "/t/activities/:id/qr", component: () => import("./views/teacher/QrDisplay.vue"), meta: { roles: RUN_ACTIVITY, title: "จอ QR", full: true, busy: true } },
  { path: "/t/activities/:id/scan", component: () => import("./views/teacher/CardScan.vue"), meta: { roles: RUN_ACTIVITY, title: "สแกนบัตรนักเรียน", busy: true } },
  { path: "/t/class/:classId", component: () => import("./views/teacher/ClassView.vue"), meta: { roles: ["homeroom", ...AFFAIRS], title: "ห้องที่ปรึกษา" } },
  { path: "/t/classes", component: () => import("./views/teacher/Classes.vue"), meta: { roles: AFFAIRS, title: "ห้องเรียน" } },
  { path: "/t/registration", component: () => import("./views/teacher/Registration.vue"), meta: { roles: SCHOOL, module: "face", title: "การลงทะเบียนใบหน้า" } },
  { path: "/t/awards", component: () => import("./views/teacher/Awards.vue"), meta: { roles: SCHOOL, module: "contest", title: "คะแนนห้องและรางวัล", busy: true } },
  { path: "/t/contest", component: () => import("./views/Contest.vue"), meta: { roles: ["homeroom", "activity_owner", ...SCHOOL], module: "contest", title: "การประกวดดีเด่น" } },
  { path: "/t/certificate-register", component: () => import("./views/teacher/CertificateRegister.vue"), meta: { roles: SCHOOL, module: "certificates", title: "ทะเบียนคุมเกียรติบัตร" } },
  { path: "/t/requests", component: () => import("./views/teacher/ActivityRequests.vue"), meta: { roles: ["homeroom", "activity_owner"], module: "requests", title: "ขอจัดกิจกรรม" } },
  { path: "/t/requests/new", component: () => import("./views/teacher/RequestForm.vue"), meta: { roles: ["homeroom", "activity_owner"], module: "requests", title: "ขอจัดกิจกรรม", busy: true } },
  { path: "/t/requests/:id/edit", component: () => import("./views/teacher/RequestForm.vue"), meta: { roles: ["homeroom", "activity_owner"], module: "requests", title: "แก้ไขคำขอจัดกิจกรรม", busy: true } },
  { path: "/t/request-register", component: () => import("./views/teacher/RequestRegister.vue"), meta: { roles: SCHOOL, module: "requests", title: "ทะเบียนคำขอจัดกิจกรรม" } },
  { path: "/t/approvals", component: () => import("./views/teacher/Approvals.vue"), meta: { roles: AFFAIRS, module: ["requests", "leaves"], title: "คำขอ คำร้อง และใบลา" } },
  { path: "/t/results", component: () => import("./views/teacher/Results.vue"), meta: { roles: AFFAIRS, title: "ผลการประเมิน" } },
  { path: "/t/semesters", component: () => import("./views/teacher/Semesters.vue"), meta: { roles: AFFAIRS, title: "ภาคเรียนและเกณฑ์", busy: true } },
  { path: "/t/groups", component: () => import("./views/teacher/StudentGroups.vue"), meta: { roles: AFFAIRS, module: "groups", title: "กลุ่มนักเรียน", busy: true } },
  { path: "/t/kiosks", component: () => import("./views/admin/Kiosks.vue"), meta: { roles: AFFAIRS, module: "kiosk", title: "iPad ส่วนกลาง" } },
  { path: "/t/dashboard", component: () => import("./views/teacher/Dashboard.vue"), meta: { roles: SCHOOL, title: "แดชบอร์ด" } },
  { path: "/t/executive", component: () => import("./views/teacher/ExecutiveReport.vue"), meta: { roles: SCHOOL, title: "รายงานผู้บริหาร" } },
  { path: "/led", component: () => import("./views/LedBoard.vue"), meta: { roles: SCHOOL, module: "led", title: "จอแสดงผล LED", full: true, busy: true } },
  { path: "/t/reports", component: () => import("./views/teacher/Reports.vue"), meta: { roles: ["homeroom", "activity_owner", ...SCHOOL], title: "รายงาน" } },
  { path: "/t/certificates", component: () => import("./views/teacher/Certificates.vue"), meta: { roles: AFFAIRS, module: "certificates", title: "ออกแบบเกียรติบัตร", busy: true } },
  { path: "/t/consent-letter", component: () => import("./views/teacher/ConsentLetter.vue"), meta: { roles: ["homeroom", ...AFFAIRS], module: "face", title: "หนังสือขออนุญาตผู้ปกครอง", busy: true } },
  { path: "/t/devices", component: () => import("./views/MyDevices.vue"), meta: { roles: STAFF, title: "บัญชีของฉัน" } },

  // ผู้ดูแลระบบ
  { path: "/t/admin/teachers", component: () => import("./views/admin/Teachers.vue"), meta: { roles: ADMIN, title: "ครูและผู้ดูแลระบบ", busy: true } },
  { path: "/t/admin/students", component: () => import("./views/admin/Students.vue"), meta: { roles: ADMIN, title: "นักเรียน", busy: true } },
  { path: "/t/admin/school-year", component: () => import("./views/admin/SchoolYear.vue"), meta: { roles: ADMIN, title: "ขึ้นปีการศึกษาใหม่", busy: true } },
  { path: "/t/admin/kiosks", component: () => import("./views/admin/Kiosks.vue"), meta: { roles: ADMIN, module: "kiosk", title: "iPad ส่วนกลาง" } },
  { path: "/t/admin/modules", component: () => import("./views/admin/Modules.vue"), meta: { roles: ADMIN, title: "โมดูลที่เปิดใช้" } },
  { path: "/t/admin/settings", component: () => import("./views/admin/Settings.vue"), meta: { roles: ADMIN, title: "ตั้งค่าระบบ", busy: true } },
  { path: "/t/admin/sessions", component: () => import("./views/admin/Sessions.vue"), meta: { roles: ADMIN, title: "เครื่องที่เข้าสู่ระบบ" } },
  { path: "/t/admin/audit", component: () => import("./views/admin/Audit.vue"), meta: { roles: ADMIN, title: "ประวัติการใช้งานระบบ" } },
  { path: "/t/admin/activities", component: () => import("./views/admin/ActivityData.vue"), meta: { roles: ADMIN, title: "ข้อมูลกิจกรรม" } },
  { path: "/t/admin/export", component: () => import("./views/admin/BehaviorExport.vue"), meta: { roles: ADMIN, module: "behaviorExport", title: "ส่งออกคะแนนพฤติกรรม" } },

  { path: "/:pathMatch(.*)*", redirect: "/" },
];

export function homePath() {
  if (!state.user || state.kind === "unlinked") return "/login";
  if (state.kind === "kiosk") return "/kiosk";
  if (state.session.status === "blocked") return "/blocked";
  return GROUPS[state.group]?.home ?? "/login";
}

/** กลุ่มที่ต้องใช้เปิดหน้านี้ (null = ไม่มีสิทธิ์) */
export function pageGroup(to) {
  if (!to.meta.roles) return state.group;
  return groupForPage({ roles: to.meta.roles, classId: to.params.classId }, { roles: state.roles, group: state.group, classes: myClasses() });
}

/** หน้าของโมดูลที่ปิดอยู่: บอกเหตุผลแล้วกลับหน้าหลัก */
export function closedModule(to) {
  if (moduleOn(to.meta.module)) return false;
  toast(`โรงเรียนปิดใช้งาน “${MODULES[[to.meta.module].flat()[0]].label}” อยู่`, "info", 6000);
  return true;
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
});

router.beforeEach(async (to) => {
  await whenReady();
  if (to.meta.kiosk) return true;
  if (state.kind === "kiosk") return "/kiosk";
  if (to.meta.open) return true;
  if (to.meta.public) {
    if (to.name === "login" && state.user && state.kind && state.kind !== "unlinked" && state.group && state.session.status === "ok") {
      return typeof to.query.next === "string" && to.query.next.startsWith("/") ? to.query.next : homePath();
    }
    return true;
  }
  if (!state.user || state.kind === "unlinked") return { path: "/login", query: { next: to.fullPath } };
  if (state.session.status === "blocked") return "/blocked";
  if (!pageGroup(to) || closedModule(to)) return homePath();
  return true;
});

// เปิดหน้าของอีกกลุ่ม (เช่น กดสลับกลุ่ม หรือกดลิงก์จากการแจ้งเตือน) → เปลี่ยนเมนูและขอบเขตข้อมูลให้ตรงกับหน้านั้น
router.beforeResolve((to) => {
  if (!to.meta.roles) return;
  const g = pageGroup(to);
  if (!g || g === state.group) return;
  setGroup(g);
  // ผู้ใช้ไม่ได้กดสลับเอง จึงบอกว่าเมนูเปลี่ยนเพราะอะไร
  if (to.path !== GROUPS[g].home && !to.meta.full) toast(`หน้านี้เป็นงานของ${GROUPS[g].label} สลับกลุ่มให้แล้ว`, "info");
});

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · CWK เช็กอิน` : "CWK Activity Check-in";
});
