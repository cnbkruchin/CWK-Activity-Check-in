<template>
  <div v-if="!state.ready" class="boot">
    <img :src="`${BASE}icons/icon-192.png`" alt="" width="96" height="96" />
    <div class="spinner dark"></div>
    <p>กำลังเตรียมระบบ…</p>
  </div>

  <template v-else>
    <header v-if="showShell" ref="header" class="app-header">
      <div class="inner">
        <RouterLink :to="homePath()" class="brand">
          <img :src="state.publicSettings.logoUrl || `${BASE}icons/icon-192.png`" alt="โลโก้" width="36" height="36" />
          <span>
            <strong>{{ state.publicSettings.schoolName }}</strong>
            <small>ระบบเช็กอินกิจกรรม</small>
          </span>
        </RouterLink>
        <div class="who">
          <span class="name">{{ displayName }}</span>
          <button class="btn sm ghost" type="button" @click="logout">ออกจากระบบ</button>
        </div>
      </div>
      <nav v-if="state.kind === 'teacher'" class="top-nav">
        <RouterLink v-for="n in teacherNav" :key="n.to" :to="n.to">{{ n.label }}</RouterLink>
      </nav>
    </header>

    <div v-if="isInAppBrowser" class="alert warn inapp no-print">
      <strong>กำลังเปิดในเบราว์เซอร์ของแอป{{ isLineApp ? " LINE" : "" }}</strong>
      — กล้อง GPS และการเข้าสู่ระบบอาจใช้ไม่ได้ กรุณาแตะเมนู <strong>⋯</strong> แล้วเลือก
      <strong>{{ isIOS ? "เปิดใน Safari" : "เปิดใน Chrome / เปิดในเบราว์เซอร์" }}</strong>
      <button class="btn sm" type="button" @click="copyLink">คัดลอกลิงก์</button>
    </div>

    <div v-if="updateReady" class="alert info update no-print">
      มีเวอร์ชันใหม่ของแอป
      <button class="btn sm primary" type="button" @click="applyUpdate">อัปเดตเลย</button>
    </div>

    <RouterView />

    <nav v-if="showShell && state.kind === 'student'" class="bottom-nav no-print">
      <RouterLink to="/s"><span>🏠</span>หน้าหลัก</RouterLink>
      <RouterLink to="/s/history"><span>📊</span>ชั่วโมง/คะแนน</RouterLink>
      <RouterLink to="/s/requests"><span>📝</span>ใบลา/คำร้อง</RouterLink>
      <RouterLink to="/s/profile"><span>👤</span>บัญชี</RouterLink>
    </nav>
  </template>

  <div class="toasts" aria-live="assertive">
    <div v-for="t in toasts" :key="t.id" class="toast" :class="t.type">{{ t.message }}</div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { hasRole, signOut, state } from "./lib/state";
import { homePath } from "./router";
import { toast, toasts } from "./lib/toast";
import { applyUpdate, updateReady } from "./lib/updates";
import { isIOS, isInAppBrowser, isLineApp } from "./lib/platform";
import { refreshPush } from "./lib/push";

const route = useRoute();
const router = useRouter();
const BASE = import.meta.env.BASE_URL;

const showShell = computed(() => !!state.user && state.kind && state.kind !== "kiosk" && state.kind !== "unlinked" && !route.meta.public && !route.meta.full && !route.meta.kiosk);

const displayName = computed(() => {
  if (state.kind === "student") return state.student ? `${state.student.fullName}` : "";
  if (state.kind === "teacher") return state.teacher?.name ?? state.user?.email ?? "";
  return "";
});

const teacherNav = computed(() => {
  const items = [{ to: "/t", label: "หน้าหลัก" }];
  if (hasRole("activity_owner", "affairs", "admin", "executive")) items.push({ to: "/t/activities", label: "กิจกรรม" });
  const hc = state.teacher?.homeroomClasses ?? [];
  if (hasRole("homeroom") && hc.length) items.push({ to: `/t/class/${hc[0]}`, label: "ห้องที่ปรึกษา" });
  if (hasRole("affairs", "admin")) {
    items.push(
      { to: "/t/groups", label: "กลุ่มนักเรียน" },
      { to: "/t/approvals", label: "คำร้อง/ใบลา" },
      { to: "/t/results", label: "ผลการประเมิน" },
      { to: "/t/semesters", label: "ภาคเรียน" },
    );
  }
  if (hasRole("executive", "affairs", "admin")) items.push({ to: "/t/dashboard", label: "Dashboard" }, { to: "/t/executive", label: "รายงานผู้บริหาร" });
  items.push({ to: "/t/reports", label: "รายงาน" });
  if (hasRole("affairs", "admin")) items.push({ to: "/t/certificates", label: "เกียรติบัตร" });
  if (hasRole("affairs", "admin") || (hasRole("homeroom") && hc.length)) items.push({ to: "/t/consent-letter", label: "หนังสือขออนุญาต" });
  if (hasRole("admin")) {
    items.push(
      { to: "/t/admin/teachers", label: "ครู" },
      { to: "/t/admin/students", label: "นักเรียน" },
      { to: "/t/admin/kiosks", label: "iPad" },
      { to: "/t/admin/settings", label: "ตั้งค่า" },
      { to: "/t/admin/sessions", label: "เซสชัน" },
      { to: "/t/admin/audit", label: "Audit" },
      { to: "/t/admin/export", label: "ส่งออกคะแนน" },
    );
  }
  items.push({ to: "/t/devices", label: "อุปกรณ์ของฉัน" });
  return items;
});

// ความสูงแถบหัว ใช้วางส่วนที่ตรึงบนจอ (เช่น ภาพตัวอย่างเอกสาร) ให้อยู่ใต้แถบหัวพอดี
const header = ref(null);
const headerSize = new ResizeObserver(([e]) => document.documentElement.style.setProperty("--header-h", `${Math.round(e.target.offsetHeight)}px`));
watch(header, (el) => {
  headerSize.disconnect();
  if (el) headerSize.observe(el);
});

// เปลี่ยนหน้าอัตโนมัติเมื่อสถานะการเข้าสู่ระบบเปลี่ยน
watch(
  () => [state.ready, state.user?.uid, state.kind, state.session.status],
  async ([ready, uid, kind, session]) => {
    if (!ready) return;
    // รอให้ router รู้หน้าแรกก่อน (เช่น เปิด /kiosk โดยตรงขณะยังไม่ได้เข้าสู่ระบบ)
    await router.isReady();
    const route = router.currentRoute.value;
    if (route.meta.kiosk) return;
    if (!uid || kind === "unlinked") {
      if (route.name !== "login") router.replace({ path: "/login" });
    } else if (kind === "kiosk") {
      router.replace("/kiosk");
    } else if (session === "blocked" && route.name !== "blocked") {
      router.replace("/blocked");
    } else if (session === "ok" && (route.name === "login" || route.name === "blocked")) {
      const next = route.query.next;
      router.replace(typeof next === "string" && next.startsWith("/") ? next : homePath());
      refreshPush();
    }
  },
);

async function logout() {
  await signOut();
  router.replace("/login");
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(location.href);
    toast("คัดลอกลิงก์แล้ว นำไปวางใน Safari/Chrome", "ok");
  } catch {
    toast(location.href, "info", 8000);
  }
}
</script>

<style>
.boot { min-height: 100dvh; display: grid; place-content: center; justify-items: center; gap: 14px; color: var(--muted); }
.app-header { background: var(--primary); color: #fff; position: sticky; top: 0; z-index: 50; padding-top: env(safe-area-inset-top); }
.app-header .inner { max-width: 1100px; margin: 0 auto; display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 16px; }
.app-header .brand { display: flex; gap: 10px; align-items: center; color: #fff; text-decoration: none; min-width: 0; }
.app-header .brand img { border-radius: 10px; background: #fff; object-fit: contain; }
.app-header .brand span { display: grid; line-height: 1.2; min-width: 0; }
.app-header .brand strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.app-header .brand small { opacity: 0.85; }
.app-header .who { display: flex; align-items: center; gap: 6px; }
.app-header .who .name { font-size: 0.9rem; opacity: 0.95; max-width: 40vw; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.app-header .btn.ghost { color: #fff; }
.top-nav { display: flex; gap: 4px; overflow-x: auto; padding: 0 12px 8px; max-width: 1100px; margin: 0 auto; }
@media (min-width: 960px) { .top-nav { flex-wrap: wrap; gap: 2px 4px; } }
.top-nav a { color: #fff; text-decoration: none; padding: 6px 12px; border-radius: 999px; white-space: nowrap; font-weight: 600; font-size: 0.95rem; opacity: 0.9; }
.top-nav a.router-link-exact-active { background: rgba(255, 255, 255, 0.2); opacity: 1; }
.bottom-nav { position: fixed; bottom: 0; left: 0; right: 0; background: #fff; border-top: 1px solid var(--line); display: grid; grid-template-columns: repeat(4, 1fr); padding-bottom: env(safe-area-inset-bottom); z-index: 50; }
.bottom-nav a { display: grid; justify-items: center; padding: 8px 4px; font-size: 0.78rem; color: var(--muted); text-decoration: none; font-weight: 600; }
.bottom-nav a span { font-size: 1.35rem; }
.bottom-nav a.router-link-exact-active { color: var(--primary); }
.inapp, .update { margin: 10px 16px; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
</style>
