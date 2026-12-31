<template>
  <div class="shell" :class="`g-${state.group}`">
    <a class="skip" href="#content">ข้ามไปที่เนื้อหา</a>

    <!-- แถบบน: มือถือและแท็บเล็ต -->
    <header ref="topbar" class="topbar no-print">
      <button v-if="!isStudent" class="icon-btn" type="button" aria-label="เปิดเมนู" :aria-expanded="open" aria-controls="side" @click="open = true"><AppIcon name="menu" size="24" /></button>
      <div class="brand">
        <RouterLink :to="group.home" aria-label="หน้าหลัก"><img :src="logo" :class="{ own: state.publicSettings.logoUrl }" alt="" width="34" height="34" /></RouterLink>
        <span>
          <RouterLink :to="group.home" class="names"><strong>{{ state.publicSettings.schoolName }}</strong><small>{{ displayName }}</small></RouterLink>
          <EmailStatus v-if="myEmail.status !== 'verified' && state.group !== 'alumni'" :kind="myKind" :doc="myDoc" :to="accountPath" />
        </span>
      </div>
      <button v-if="others.length" class="group-badge" type="button" :aria-label="`${group.label} กดเพื่อสลับหน้าที่`" @click="openSwitch"><AppIcon :name="group.icon" size="16" />{{ group.short ?? group.label }}<AppIcon name="swap" size="14" /></button>
      <span v-else class="group-badge"><AppIcon :name="group.icon" size="16" />{{ group.short ?? group.label }}</span>
      <button v-if="isStudent" class="icon-btn" type="button" aria-label="ออกจากระบบ" @click="$emit('logout')"><AppIcon name="logout" size="22" /></button>
    </header>

    <div v-if="open" class="side-back no-print" @click="open = false"></div>

    <!-- เมนูข้าง: ตรึงบนจอคอมพิวเตอร์ เลื่อนออกมาบนมือถือ -->
    <aside id="side" ref="side" class="side no-print" :class="{ open }" @keydown.esc="open = false">
      <div class="side-head">
        <RouterLink :to="group.home" class="brand">
          <img :src="logo" :class="{ own: state.publicSettings.logoUrl }" alt="" width="40" height="40" />
          <span><strong>{{ state.publicSettings.schoolName }}</strong><small>ระบบเช็กอินกิจกรรม</small></span>
        </RouterLink>
        <button class="icon-btn close" type="button" aria-label="ปิดเมนู" @click="open = false"><AppIcon name="close" size="22" /></button>
      </div>

      <div class="group-box">
        <AppIcon :name="group.icon" size="22" />
        <span><strong>{{ group.label }}</strong><small>{{ state.group === "student" ? classLabel(state.claims.classId) : group.desc }}</small></span>
      </div>
      <button v-if="others.length > 1" class="switch-btn" type="button" :aria-expanded="switching" aria-controls="duties" @click="switching = !switching"><AppIcon name="swap" size="16" />สลับหน้าที่ (อีก {{ others.length }})</button>
      <div v-if="others.length === 1 || switching" id="duties" class="switch" role="group" aria-label="สลับหน้าที่">
        <RouterLink v-for="g in others" :key="g" :to="GROUPS[g].home"><AppIcon :name="others.length > 1 ? GROUPS[g].icon : 'swap'" size="18" />{{ others.length > 1 ? "" : "สลับเป็น" }}{{ GROUPS[g].label }}</RouterLink>
      </div>

      <nav aria-label="เมนูหลัก">
        <section v-for="(s, i) in sections" :key="i">
          <h2 v-if="s.title">{{ s.title }}</h2>
          <RouterLink v-for="n in s.items" :key="n.to" :to="n.to" :target="n.newTab ? '_blank' : undefined" :class="{ active: isActive(n) }" :aria-current="isActive(n) ? 'page' : undefined">
            <AppIcon :name="n.icon" />
            <span>{{ n.label }}</span>
            <b v-if="badge(n)" class="count" :aria-label="`รอดำเนินการ ${badge(n)} รายการ`">{{ badge(n) > 99 ? "99+" : badge(n) }}</b>
          </RouterLink>
        </section>
      </nav>

      <div class="side-foot">
        <span class="me"><strong>{{ displayName }}</strong><small v-if="subName">{{ subName }}</small><EmailStatus v-if="state.group !== 'alumni'" :kind="myKind" :doc="myDoc" :to="accountPath" /></span>
        <button class="icon-btn" type="button" aria-label="ออกจากระบบ" title="ออกจากระบบ" @click="$emit('logout')"><AppIcon name="logout" size="20" /></button>
      </div>
      <VersionLink class="ver" />
    </aside>

    <div id="content" class="content" tabindex="-1"><slot /></div>

    <!-- แถบล่าง: มือถือ -->
    <nav class="bottom-nav no-print" aria-label="เมนูด่วน" :style="{ '--n': tabs.length + (isStudent ? 0 : 1) }">
      <RouterLink v-for="n in tabs" :key="n.to" :to="n.to" :class="{ active: isActive(n) }" :aria-current="isActive(n) ? 'page' : undefined">
        <span class="ic"><AppIcon :name="n.icon" size="22" /><b v-if="badge(n)" class="count">{{ badge(n) > 99 ? "99+" : badge(n) }}</b></span>
        {{ n.short ?? n.label }}
      </RouterLink>
      <button v-if="!isStudent" type="button" @click="open = true"><span class="ic"><AppIcon name="menu" size="22" /></span>เมนู</button>
    </nav>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useRoute } from "vue-router";
import AppIcon from "./AppIcon.vue";
import EmailStatus from "./EmailStatus.vue";
import VersionLink from "./VersionLink.vue";
import { hasRole, myClasses, state } from "../lib/state";
import { GROUPS, groupsOf, mobileTabs, navSections } from "../lib/groups";
import { classLabel, studentClassText } from "../lib/labels";
import { myDoc, myEmail, myKind } from "../lib/email";
import { moduleOn } from "../lib/modules";
import { refreshWork, work } from "../lib/work";

defineEmits(["logout"]);
const route = useRoute();
const open = ref(false);
const side = ref(null);
const topbar = ref(null);

const group = computed(() => GROUPS[state.group] ?? GROUPS.student);
/** แอปของนักเรียนและผู้สำเร็จการศึกษา: ไม่มีปุ่มเมนู ใช้แถบล่างแทน */
const isStudent = computed(() => state.kind === "student");
/** หน้าที่อื่นของบัญชีนี้ที่สลับไปได้ */
const others = computed(() => groupsOf(state.roles).filter((g) => g !== state.group));
const switching = ref(false);
function openSwitch() {
  switching.value = true;
  open.value = true;
}
const logo = computed(() => state.publicSettings.logoUrl || `${import.meta.env.BASE_URL}icons/icon-192.png`);
const sections = computed(() => navSections(state.group, { classes: myClasses(), classLabel, modules: state.publicSettings.modules }));
const tabs = computed(() => mobileTabs(state.group, sections.value));

const displayName = computed(() => (state.kind === "student" ? state.student?.fullName : state.teacher?.name ?? state.user?.email) ?? "");
const subName = computed(() => (isStudent.value ? (state.group === "alumni" ? studentClassText(state.student) : classLabel(state.claims.classId)) : state.teacher?.name ? state.teacher.email : ""));
const accountPath = computed(() => (isStudent.value ? "/s/profile#email" : "/t/devices#email"));

const HOMES = Object.values(GROUPS).map((g) => g.home);
const isActive = (n) => route.path === n.to || (!HOMES.includes(n.to) && route.path.startsWith(`${n.to}/`));
const badge = (n) => (n.badge === "approvals" ? (moduleOn("requests") ? (work.requests ?? 0) : 0) + (moduleOn("leaves") ? (work.appeals ?? 0) + (work.leaves ?? 0) : 0) : 0);

// ตัวเลขงานค้างบนเมนู อัปเดตเมื่อเปลี่ยนหน้า (ไม่เกินนาทีละครั้ง)
watch(
  () => [route.path, state.group],
  () => {
    open.value = false;
    switching.value = false;
    if (hasRole("affairs")) refreshWork();
    // เมนูยาวกว่าจอ: เลื่อนให้เห็นเมนูของหน้าปัจจุบัน
    nextTick(() => side.value?.querySelector("nav a.active")?.scrollIntoView({ block: "nearest" }));
  },
  { immediate: true },
);

watch(open, async (v) => {
  document.body.style.overflow = v ? "hidden" : "";
  if (!v) return;
  await nextTick();
  side.value?.querySelector(".close")?.focus();
});

// ความสูงแถบบน ใช้วางส่วนที่ตรึงบนจอ (เช่น ภาพตัวอย่างเอกสาร) ให้อยู่ใต้แถบพอดี · บนจอคอมพิวเตอร์ไม่มีแถบบน
const size = new ResizeObserver(([e]) => document.documentElement.style.setProperty("--header-h", `${Math.round(e.target.offsetHeight)}px`));
watch(topbar, (el) => {
  size.disconnect();
  if (el) size.observe(el);
});
onBeforeUnmount(() => {
  size.disconnect();
  document.body.style.overflow = "";
});
</script>

<style scoped>
/* สีของแต่ละกลุ่ม: นักเรียน = สีโรงเรียน · ครู 2 หน้าที่ = พื้นขาว (ม่วง/เขียว) · งานทั้งโรงเรียน = พื้นเข้ม (แดงเข้ม/น้ำเงิน/เทาดำ) */
.shell { --bar: var(--primary); --bar-ink: #fff; --bar-soft: rgb(255 255 255 / 0.16); --bar-muted: rgb(255 255 255 / 0.82); --bar-line: rgb(255 255 255 / 0.2); --on: rgb(255 255 255 / 0.2); --on-ink: #fff; }
.g-advisor { --bar: #fff; --bar-ink: var(--ink); --bar-soft: color-mix(in srgb, var(--primary) 9%, #fff); --bar-muted: var(--muted); --bar-line: var(--line); --on: color-mix(in srgb, var(--primary) 13%, #fff); --on-ink: var(--primary); }
.g-owner { --bar: #fff; --bar-ink: var(--ink); --bar-soft: #eef9f7; --bar-muted: var(--muted); --bar-line: var(--line); --on: #dcf3ef; --on-ink: #0b5f59; }
.g-affairs, .g-executive { --bar-soft: rgb(255 255 255 / 0.09); --bar-line: rgb(255 255 255 / 0.14); --on: rgb(255 255 255 / 0.16); }
.g-affairs { --bar: #4a1430; --bar-muted: #dcbccb; }
.g-executive { --bar: #12355c; --bar-muted: #b9cde2; }
.g-admin { --bar: #211d2b; --bar-ink: #fff; --bar-soft: rgb(255 255 255 / 0.09); --bar-muted: #bdb6c9; --bar-line: rgb(255 255 255 / 0.12); --on: rgb(255 255 255 / 0.16); --on-ink: #fff; }

.skip { position: absolute; left: -999px; top: 0; z-index: 100; background: #fff; padding: 10px 16px; }
.skip:focus { left: 8px; top: 8px; }
.content:focus { outline: none; }

.topbar { position: sticky; top: 0; z-index: 50; display: flex; align-items: center; gap: 8px; padding: calc(8px + env(safe-area-inset-top)) 12px 8px; background: var(--bar); color: var(--bar-ink); border-bottom: 1px solid var(--bar-line); }
.brand { display: flex; align-items: center; gap: 10px; min-width: 0; color: inherit; text-decoration: none; }
.topbar .brand { flex: 1; }
.brand img { border-radius: 10px; object-fit: contain; flex: none; }
.brand img.own { background: #fff; }
.brand > a { flex: none; display: grid; }
.names { display: grid; min-width: 0; color: inherit; text-decoration: none; }
.brand span, .group-box span, .me { display: grid; line-height: 1.3; min-width: 0; }
.brand strong, .brand small, .me strong, .me small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* เผื่อที่ให้สระล่าง (ุ ู) ไม่ถูกตัดเมื่อซ่อนข้อความที่ยาวเกิน */
.brand strong, .brand small, .me strong, .me small { line-height: 1.5; }
.brand small, .me small, .group-box small { color: var(--bar-muted); font-size: 0.8rem; }
.group-badge { display: inline-flex; align-items: center; gap: 5px; flex: none; padding: 4px 10px; border-radius: 999px; background: var(--on); color: var(--on-ink); font-size: 0.82rem; font-weight: 700; }
button.group-badge { min-height: 40px; border: 0; font-family: inherit; cursor: pointer; }
.icon-btn { flex: none; display: grid; place-items: center; width: 44px; height: 44px; border: 0; border-radius: 12px; background: transparent; color: inherit; cursor: pointer; }
.icon-btn:hover { background: var(--bar-soft); }
.icon-btn:focus-visible, .group-badge:focus-visible, .switch-btn:focus-visible, .side a:focus-visible, .bottom-nav :is(a, button):focus-visible { outline: 3px solid var(--accent); outline-offset: -2px; }

.side { position: fixed; inset: 0 auto 0 0; z-index: 70; width: min(290px, 86vw); display: flex; flex-direction: column; background: var(--bar); color: var(--bar-ink); padding: calc(12px + env(safe-area-inset-top)) 12px calc(10px + env(safe-area-inset-bottom)); transform: translateX(-102%); visibility: hidden; transition: transform 0.2s ease, visibility 0.2s; }
.side.open { transform: none; visibility: visible; box-shadow: 0 0 40px rgb(0 0 0 / 0.35); }
.side-back { position: fixed; inset: 0; z-index: 60; background: rgb(20 10 30 / 0.45); }
.side-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 0 4px 12px; }
.group-box { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 12px; background: var(--on); color: var(--on-ink); }
.group-box .icon { flex: none; }
.switch { display: grid; gap: 4px; margin-top: 6px; }
.switch a, .switch-btn { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 12px; border-radius: 10px; border: 1px solid var(--bar-line); background: transparent; color: inherit; text-decoration: none; font: inherit; font-size: 0.9rem; font-weight: 600; line-height: 1.3; cursor: pointer; }
.switch-btn { justify-content: center; width: 100%; flex: none; margin-top: 6px; }
.switch a:hover, .switch-btn:hover { background: var(--bar-soft); }
.side nav { flex: 1; overflow-y: auto; margin: 10px -4px 0; padding: 0 4px; scrollbar-width: thin; scrollbar-color: var(--bar-line) transparent; }
.side nav section + section { margin-top: 10px; }
.side nav h2 { margin: 0; padding: 4px 12px; font-size: 0.78rem; font-weight: 700; color: var(--bar-muted); }
.side nav a { display: flex; align-items: center; gap: 11px; min-height: 40px; padding: 7px 12px; border-radius: 10px; color: inherit; text-decoration: none; font-size: 0.95rem; font-weight: 500; line-height: 1.3; }
.side nav a .icon { flex: none; opacity: 0.85; }
.side nav a span { flex: 1; min-width: 0; }
.side nav a:hover { background: var(--bar-soft); }
.side nav a.active { background: var(--on); color: var(--on-ink); font-weight: 700; }
.count { min-width: 22px; padding: 1px 6px; border-radius: 999px; background: var(--accent); color: #2b2100; font-size: 0.76rem; font-weight: 700; text-align: center; line-height: 1.5; }
.side-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 8px; padding: 10px 0 0 8px; border-top: 1px solid var(--bar-line); }

.ver { align-self: flex-start; padding: 6px 8px 0; color: var(--bar-muted); }

.bottom-nav { position: fixed; bottom: 0; left: 0; right: 0; z-index: 50; display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); background: #fff; border-top: 1px solid var(--line); padding-bottom: env(safe-area-inset-bottom); }
.bottom-nav :is(a, button) { display: grid; justify-items: center; align-content: center; gap: 2px; min-height: 58px; padding: 6px 2px; border: 0; background: none; font: inherit; font-size: 0.76rem; font-weight: 600; line-height: 1.25; color: var(--muted); text-align: center; text-decoration: none; cursor: pointer; }
.bottom-nav a.active { color: var(--primary); }
.bottom-nav .ic { position: relative; display: grid; }
.bottom-nav .count { position: absolute; top: -6px; left: 13px; min-width: 18px; padding: 0 5px; font-size: 0.68rem; }

@media (min-width: 1024px) {
  .topbar, .bottom-nav, .side-back, .side .close { display: none; }
  .side { width: var(--side-w); transform: none; visibility: visible; transition: none; box-shadow: none; border-right: 1px solid var(--line); }
  .side.open { box-shadow: none; }
  .content { margin-left: var(--side-w); }
}
@media print { .content { margin-left: 0; } }
</style>
