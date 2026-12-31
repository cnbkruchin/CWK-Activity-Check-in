<template>
  <div v-if="!state.ready" class="boot">
    <img :src="`${BASE}icons/icon-192.png`" alt="" width="96" height="96" />
    <div class="spinner dark"></div>
    <p>กำลังเตรียมระบบ…</p>
  </div>

  <component :is="showShell ? AppShell : 'div'" v-else @logout="logout">
    <div v-if="!online && !route.meta.kiosk" class="notice offline no-print" role="status">
      <AppIcon name="offline" size="18" />ไม่มีอินเทอร์เน็ต ข้อมูลที่เห็นอาจไม่ใช่ล่าสุด
    </div>
    <div v-if="isInAppBrowser" class="alert warn inapp no-print">
      <strong>กำลังเปิดในเบราว์เซอร์ของแอป{{ isLineApp ? " LINE" : "" }}</strong>
      — กล้อง GPS และการเข้าสู่ระบบอาจใช้ไม่ได้ กรุณาแตะเมนู <strong>⋯</strong> แล้วเลือก
      <strong>{{ isIOS ? "เปิดใน Safari" : "เปิดใน Chrome / เปิดในเบราว์เซอร์" }}</strong>
      <button class="btn sm" type="button" @click="copyLink">คัดลอกลิงก์</button>
    </div>
    <div v-if="updateReady" class="alert info update no-print">
      <span>มีเวอร์ชันใหม่{{ nextVersion ? ` ${nextVersion}` : "" }} <small class="muted">(ตอนนี้ใช้ {{ RELEASE.version }})</small></span>
      <button class="btn sm primary" type="button" @click="applyUpdate">อัปเดตเลย</button>
    </div>
    <div v-else-if="showUpdated" class="alert ok update no-print" role="status">
      <span>อัปเดตเป็นเวอร์ชัน <strong>{{ RELEASE.version }}</strong> แล้ว · {{ RELEASE.title }}</span>
      <RouterLink class="btn sm" to="/about">ดูสิ่งที่เปลี่ยน</RouterLink>
      <button class="btn sm ghost" type="button" @click="justUpdated = null">ปิด</button>
    </div>

    <RouterView />
  </component>

  <NewPassword v-if="state.mustSetPassword && state.session.status === 'ok'" @logout="logout" />
  <DialogHost />
  <div class="toasts no-print" aria-live="assertive">
    <div v-for="t in toasts" :key="t.id" class="toast" :class="t.type">{{ t.message }}</div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppIcon from "./components/AppIcon.vue";
import AppShell from "./components/AppShell.vue";
import DialogHost from "./components/DialogHost.vue";
import { signOut, state } from "./lib/state";
import { closedModule, homePath, pageGroup } from "./router";
import { toast, toasts } from "./lib/toast";
import { applyUpdate, nextVersion, updateReady } from "./lib/updates";
import { justUpdated, RELEASE, rememberVersion } from "./lib/version";
import { isIOS, isInAppBrowser, isLineApp } from "./lib/platform";
import { online } from "./lib/net";
import { watchEmail } from "./lib/email";

const route = useRoute();
const router = useRouter();
const BASE = import.meta.env.BASE_URL;

const NewPassword = defineAsyncComponent(() => import("./components/NewPassword.vue"));

const showShell = computed(() => !!state.user && !!state.group && !route.meta.public && !route.meta.full && !route.meta.kiosk);

// แจ้งเวอร์ชันใหม่ครั้งเดียวหลังอัปเดต ไม่ขึ้นทับหน้าที่กำลังกรอกข้อมูลหรือเปิดกล้อง
const showUpdated = computed(() => !!justUpdated.value && showShell.value && !route.meta.busy);
watch(showUpdated, (v) => v && rememberVersion(), { immediate: true });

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
      if (route.name !== "login" && !route.meta.open) router.replace({ path: "/login" });
    } else if (kind === "kiosk") {
      router.replace("/kiosk");
    } else if (session === "blocked" && route.name !== "blocked") {
      router.replace("/blocked");
    } else if (session === "ok" && (route.name === "login" || route.name === "blocked")) {
      const next = route.query.next;
      router.replace(typeof next === "string" && next.startsWith("/") ? next : homePath());
      import("./lib/push").then((m) => m.refreshPush()).catch(() => undefined);
    }
  },
);

// ผู้ดูแลระบบถอนบทบาท/ห้องระหว่างใช้งาน จนหน้าที่เปิดอยู่ไม่มีสิทธิ์แล้ว → กลับหน้าแรก
watch(
  () => [state.roles, state.group, state.teacher?.homeroomClasses],
  () => {
    const to = router.currentRoute.value;
    if (state.group && to.meta.roles && !pageGroup(to)) router.replace(homePath());
  },
);

// ผู้ดูแลระบบปิดโมดูลของหน้าที่เปิดอยู่
watch(
  () => state.publicSettings.modules,
  () => {
    const to = router.currentRoute.value;
    if (state.group && to.meta.roles && closedModule(to)) router.replace(homePath());
  },
);

watchEmail();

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
.inapp, .update { margin: 10px 16px; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.notice.offline { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 7px 14px; background: #3b3446; color: #fff; font-size: 0.88rem; font-weight: 600; }
</style>
