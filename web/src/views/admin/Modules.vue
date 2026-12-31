<template>
  <main class="container">
    <header class="page-head">
      <div>
        <h1>โมดูลที่เปิดใช้</h1>
        <p class="muted small">ปิดส่วนที่โรงเรียนไม่ใช้ เมนูจะสั้นลงและระบบทำงานเบาลง ปิดแล้วข้อมูลเดิมยังอยู่ครบ เปิดกลับได้ทุกเมื่อ</p>
      </div>
      <strong class="nowrap">เปิดอยู่ {{ openCount }} จาก {{ MODULE_IDS.length }}</strong>
    </header>

    <BackendNotice v-if="serverVersion !== undefined && !ready" need="1.18.0" text="เปิดและปิดโมดูลได้" />

    <section v-for="g in MODULE_GROUPS" :key="g.title" class="card">
      <h2>{{ g.title }}</h2>
      <ul class="mods">
        <li v-for="id in g.ids" :key="id">
          <div class="tx">
            <strong :id="`m-${id}`">{{ MODULES[id].label }}</strong>
            <p class="small">{{ MODULES[id].desc }}</p>
            <p v-if="!moduleOn(id)" class="small muted"><strong class="off">ปิดอยู่</strong> {{ MODULES[id].off }}</p>
            <p v-else-if="workOf(id).length" class="small muted">{{ workOf(id).join(" · ") }}</p>
          </div>
          <button class="sw" type="button" role="switch" :aria-checked="moduleOn(id)" :aria-labelledby="`m-${id}`" :disabled="!loaded || !!busy" @click="toggle(id)">
            <span class="track"><span class="knob"></span></span>
            <span class="st">{{ busy === id ? "กำลังบันทึก…" : moduleOn(id) ? "เปิด" : "ปิด" }}</span>
          </button>
        </li>
      </ul>
    </section>

    <section class="card">
      <h2>แกนหลักของระบบ <span class="muted">(เปิดเสมอ)</span></h2>
      <ul class="core"><li v-for="c in CORE" :key="c"><AppIcon name="check" size="18" />{{ c }}</li></ul>
    </section>
    <p class="small muted">การเปิดและปิดมีผลกับทุกคนทันที และบันทึกไว้ใน<RouterLink to="/t/admin/audit">ประวัติการใช้งาน</RouterLink></p>
  </main>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import AppIcon from "../../components/AppIcon.vue";
import BackendNotice from "../../components/BackendNotice.vue";
import { call, errorText } from "../../lib/api";
import { confirmBox } from "../../lib/dialog";
import { CORE, MODULE_GROUPS, MODULE_IDS, MODULES } from "../../lib/moduleList";
import { moduleOn } from "../../lib/modules";
import { state } from "../../lib/state";
import { toast } from "../../lib/toast";
import { serverSince, serverVersion } from "../../lib/version";

const ready = serverSince("1.18.0");
const usage = ref({});
const loaded = ref(false); // รู้งานที่ค้างก่อน จึงกดปิดได้
const busy = ref("");
const openCount = computed(() => MODULE_IDS.filter(moduleOn).length);
const workOf = (id) => (MODULES[id].work?.(usage.value) ?? []).filter(Boolean);

function apply(r) {
  usage.value = r.usage;
  state.publicSettings.modules = r.modules; // ไม่ต้องรอประกาศจากฐานข้อมูล
}

async function toggle(id) {
  const on = !moduleOn(id);
  const { label, off } = MODULES[id];
  if (!on) {
    const work = workOf(id);
    const text = `${off}${work.length ? `\n\nตอนนี้:\n${work.map((w) => `• ${w}`).join("\n")}` : ""}`;
    if (!(await confirmBox(text, { title: `ปิด “${label}”?`, okText: "ปิดโมดูล" }))) return;
  }
  busy.value = id;
  try {
    const r = await call("manageModules", { id, on }, { timeout: 300_000 });
    apply(r);
    if (r.ready) toast(`${on ? "เปิด" : "ปิด"} “${label}” แล้ว`, "ok");
    else toast(`${on ? "เปิด" : "ปิด"} “${label}” แล้ว คะแนนประกวดจะคิดใหม่ให้ในรอบกลางคืน`, "warn", 8000);
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = "";
}

watch(
  ready,
  async (ok) => {
    if (!ok) return;
    await call("manageModules", {}).then(apply, (e) => toast(errorText(e), "bad"));
    loaded.value = true;
  },
  { immediate: true },
);
</script>

<style scoped>
.nowrap { white-space: nowrap; }
.mods, .core { list-style: none; margin: 0; padding: 0; }
.mods li { display: flex; gap: 16px; align-items: center; justify-content: space-between; padding: 12px 0; border-top: 1px solid var(--line); }
.mods li:first-child { border-top: 0; padding-top: 0; }
.tx { min-width: 0; }
.tx p { margin: 2px 0 0; }
.off { color: var(--ink); }
.sw { flex: none; display: grid; justify-items: center; align-content: center; gap: 2px; min-width: 64px; min-height: 48px; padding: 0; border: 0; background: none; color: var(--ink); font: inherit; font-size: 0.82rem; cursor: pointer; }
.sw:disabled { opacity: 0.55; cursor: not-allowed; }
.track { width: 48px; height: 28px; padding: 3px; border-radius: 14px; background: var(--muted); transition: background 0.15s; }
.knob { display: block; width: 22px; height: 22px; border-radius: 50%; background: #fff; transition: transform 0.15s; }
.sw[aria-checked="true"] .track { background: var(--primary); }
.sw[aria-checked="true"] .knob { transform: translateX(20px); }
.core { display: grid; gap: 6px 16px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
.core li { display: flex; gap: 8px; align-items: center; }
.core svg { color: var(--ok); flex: none; }
@media (prefers-reduced-motion: reduce) { .track, .knob { transition: none; } }
</style>
