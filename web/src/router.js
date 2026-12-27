import { createRouter, createWebHistory } from "vue-router";
import { state, whenReady } from "./lib/state";
import LoginView from "./views/LoginView.vue";

const TEACHERS = ["homeroom", "activity_owner", "affairs", "executive", "admin"];
const MANAGE_ACTIVITY = ["activity_owner", "affairs", "admin"];
const AFFAIRS = ["affairs", "admin"];
const ADMIN = ["admin"];

const routes = [
  { path: "/", name: "home", redirect: () => homePath() },
  { path: "/login", name: "login", component: LoginView, meta: { public: true, title: "เข้าสู่ระบบ" } },
  { path: "/blocked", name: "blocked", component: () => import("./views/SessionBlockedView.vue"), meta: { public: true, title: "จำกัดจำนวนเครื่อง" } },
  { path: "/q/:token", name: "qr", component: () => import("./views/QrLanding.vue"), meta: { title: "สแกน QR" } },
  { path: "/kiosk", name: "kiosk", component: () => import("./views/kiosk/KioskView.vue"), meta: { kiosk: true, title: "iPad ส่วนกลาง" } },

  // นักเรียน
  { path: "/s", component: () => import("./views/student/StudentHome.vue"), meta: { roles: ["student"], title: "หน้าหลัก" } },
  { path: "/s/onboarding", component: () => import("./views/student/Onboarding.vue"), meta: { roles: ["student"], title: "ลงทะเบียนใบหน้า" } },
  { path: "/s/checkin/:id", component: () => import("./views/student/CheckInFlow.vue"), meta: { roles: ["student"], title: "เช็กอิน", full: true } },
  { path: "/s/history", component: () => import("./views/student/History.vue"), meta: { roles: ["student"], title: "ประวัติและคะแนน" } },
  { path: "/s/requests", component: () => import("./views/student/Requests.vue"), meta: { roles: ["student"], title: "ใบลา/คำร้อง" } },
  { path: "/s/profile", component: () => import("./views/student/Profile.vue"), meta: { roles: ["student"], title: "บัญชีของฉัน" } },

  // ครู
  { path: "/t", component: () => import("./views/teacher/TeacherHome.vue"), meta: { roles: TEACHERS, title: "หน้าหลัก" } },
  { path: "/t/activities", component: () => import("./views/teacher/ActivitiesList.vue"), meta: { roles: [...MANAGE_ACTIVITY, "executive"], title: "กิจกรรม" } },
  { path: "/t/activities/new", component: () => import("./views/teacher/ActivityForm.vue"), meta: { roles: AFFAIRS, title: "สร้างกิจกรรม" } },
  { path: "/t/activities/:id/edit", component: () => import("./views/teacher/ActivityForm.vue"), meta: { roles: AFFAIRS, title: "แก้ไขกิจกรรม" } },
  { path: "/t/activities/:id", component: () => import("./views/teacher/ActivityLive.vue"), meta: { roles: [...MANAGE_ACTIVITY, "executive"], title: "ติดตามกิจกรรม" } },
  { path: "/t/activities/:id/qr", component: () => import("./views/teacher/QrDisplay.vue"), meta: { roles: MANAGE_ACTIVITY, title: "จอ QR", full: true } },
  { path: "/t/activities/:id/scan", component: () => import("./views/teacher/CardScan.vue"), meta: { roles: MANAGE_ACTIVITY, title: "สแกนบัตรนักเรียน" } },
  { path: "/t/class/:classId", component: () => import("./views/teacher/ClassView.vue"), meta: { roles: ["homeroom", ...AFFAIRS], title: "ห้องที่ปรึกษา" } },
  { path: "/t/approvals", component: () => import("./views/teacher/Approvals.vue"), meta: { roles: AFFAIRS, title: "คำร้อง/ใบลา" } },
  { path: "/t/results", component: () => import("./views/teacher/Results.vue"), meta: { roles: AFFAIRS, title: "ผลการประเมิน" } },
  { path: "/t/semesters", component: () => import("./views/teacher/Semesters.vue"), meta: { roles: AFFAIRS, title: "ภาคเรียนและเกณฑ์" } },
  { path: "/t/groups", component: () => import("./views/teacher/StudentGroups.vue"), meta: { roles: AFFAIRS, title: "กลุ่มนักเรียน" } },
  { path: "/t/dashboard", component: () => import("./views/teacher/Dashboard.vue"), meta: { roles: ["executive", ...AFFAIRS], title: "Dashboard" } },
  { path: "/t/executive", component: () => import("./views/teacher/ExecutiveReport.vue"), meta: { roles: ["executive", ...AFFAIRS], title: "รายงานผู้บริหาร" } },
  { path: "/led", component: () => import("./views/LedBoard.vue"), meta: { roles: ["executive", ...AFFAIRS], title: "จอแสดงผล LED", full: true } },
  { path: "/t/reports", component: () => import("./views/teacher/Reports.vue"), meta: { roles: TEACHERS, title: "รายงาน" } },
  { path: "/t/certificates", component: () => import("./views/teacher/Certificates.vue"), meta: { roles: AFFAIRS, title: "ออกแบบเกียรติบัตร" } },
  { path: "/t/consent-letter", component: () => import("./views/teacher/ConsentLetter.vue"), meta: { roles: ["homeroom", ...AFFAIRS], title: "หนังสือขออนุญาตผู้ปกครอง" } },
  { path: "/t/devices", component: () => import("./views/MyDevices.vue"), meta: { roles: TEACHERS, title: "อุปกรณ์ของฉัน" } },

  // ผู้ดูแลระบบ
  { path: "/t/admin/teachers", component: () => import("./views/admin/Teachers.vue"), meta: { roles: ADMIN, title: "บัญชีครู" } },
  { path: "/t/admin/students", component: () => import("./views/admin/Students.vue"), meta: { roles: ADMIN, title: "นักเรียน" } },
  { path: "/t/admin/kiosks", component: () => import("./views/admin/Kiosks.vue"), meta: { roles: ADMIN, title: "iPad ส่วนกลาง" } },
  { path: "/t/admin/settings", component: () => import("./views/admin/Settings.vue"), meta: { roles: ADMIN, title: "ตั้งค่าระบบ" } },
  { path: "/t/admin/sessions", component: () => import("./views/admin/Sessions.vue"), meta: { roles: ADMIN, title: "เซสชันผู้ใช้" } },
  { path: "/t/admin/audit", component: () => import("./views/admin/Audit.vue"), meta: { roles: ADMIN, title: "Audit log" } },
  { path: "/t/admin/export", component: () => import("./views/admin/BehaviorExport.vue"), meta: { roles: ADMIN, title: "ส่งออกคะแนนพฤติกรรม" } },

  { path: "/:pathMatch(.*)*", redirect: "/" },
];

export function homePath() {
  if (!state.user || state.kind === "unlinked") return "/login";
  if (state.kind === "kiosk") return "/kiosk";
  if (state.session.status === "blocked") return "/blocked";
  if (state.kind === "student") return "/s";
  return "/t";
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach(async (to) => {
  await whenReady();
  if (to.meta.kiosk) return true;
  if (state.kind === "kiosk") return "/kiosk";
  if (to.meta.public) {
    if (to.name === "login" && state.user && state.kind && state.kind !== "unlinked" && state.session.status === "ok") {
      return typeof to.query.next === "string" && to.query.next.startsWith("/") ? to.query.next : homePath();
    }
    return true;
  }
  if (!state.user || state.kind === "unlinked") return { path: "/login", query: { next: to.fullPath } };
  if (state.session.status === "blocked") return "/blocked";
  if (to.meta.roles && !to.meta.roles.some((r) => state.roles.includes(r))) return homePath();
  return true;
});

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · CWK เช็กอิน` : "CWK Activity Check-in";
});
