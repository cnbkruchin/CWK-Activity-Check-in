<template>
  <main class="container narrow about">
    <RouterLink v-if="!state.user" class="btn sm ghost back" to="/login">‹ กลับหน้าเข้าสู่ระบบ</RouterLink>
    <h1>เวอร์ชันของระบบ</h1>

    <section class="card">
      <p class="now"><strong>{{ RELEASE.version }}</strong><span class="muted small">{{ thaiDate(RELEASE.date) }}</span></p>
      <dl>
        <div>
          <dt>หน้าเว็บ</dt>
          <dd>
            <span v-if="newer" class="badge warn">มีเวอร์ชันใหม่ {{ latest?.version }}</span>
            <span v-else-if="latest" class="badge ok">เป็นเวอร์ชันล่าสุด</span>
            <span v-else class="muted small">{{ checking ? "กำลังตรวจ…" : "ตรวจไม่ได้ในขณะนี้" }}</span>
            <button v-if="newer" class="btn sm primary" type="button" :disabled="updating" @click="update">{{ updating ? "กำลังอัปเดต…" : "อัปเดตเลย" }}</button>
          </dd>
        </div>
        <div>
          <dt>ระบบหลังบ้าน</dt>
          <dd>
            <span v-if="backend === 'ok'" class="badge ok">ตรงกับหน้าเว็บ</span>
            <span v-else-if="backend === 'old'" class="badge bad">ต้องอัปเดต</span>
            <span v-else-if="backend === 'newer'" class="badge warn">ใหม่กว่าหน้าเว็บนี้</span>
            <span v-else class="muted small">{{ checking ? "กำลังตรวจ…" : "ตรวจไม่ได้ในขณะนี้" }}</span>
          </dd>
        </div>
      </dl>

      <div v-if="backend === 'old'" class="alert warn old">
        <p>ระบบหลังบ้านยังเป็นเวอร์ชัน{{ serverVersion ? ` ${serverVersion}` : `ก่อน ${RELEASE.backend}` }} ความสามารถใหม่บางอย่างจึงยังใช้ไม่ได้</p>
        <template v-if="isAdmin">
          <p>เปิด <a href="https://shell.cloud.google.com" target="_blank" rel="noopener">Google Cloud Shell</a> แล้ววางคำสั่งนี้ (ข้อมูลเดิมไม่หาย)</p>
          <code>{{ COMMAND }}</code>
          <button class="btn sm" type="button" @click="copy">คัดลอกคำสั่ง</button>
        </template>
        <p v-else>กรุณาแจ้งผู้ดูแลระบบให้อัปเดต</p>
      </div>
      <p v-if="backend === 'newer'" class="small muted">ปิดแอปแล้วเปิดใหม่ เพื่อใช้หน้าเว็บเวอร์ชันล่าสุด</p>
    </section>

    <h2>ประวัติการปรับปรุง</h2>
    <details v-for="(r, i) in releases" :key="r.version" class="card rel" :open="i === 0">
      <summary>
        <span class="v">{{ r.version }}</span>
        <span class="t"><strong>{{ r.title }}</strong><small class="muted">{{ thaiDateMid(r.date) }}</small></span>
      </summary>
      <template v-for="(label, kind) in KINDS" :key="kind">
        <template v-if="r[kind]?.length">
          <h3>{{ label }}</h3>
          <ul><li v-for="t in r[kind]" :key="t">{{ t }}</li></ul>
        </template>
      </template>
    </details>

    <details class="small muted how">
      <summary>เลขเวอร์ชันบอกอะไร</summary>
      <p>เลข 3 ชุดตามมาตรฐาน Semantic Versioning เช่น 1.8.0</p>
      <ul>
        <li><strong>ชุดแรก</strong> เปลี่ยนครั้งใหญ่ วิธีใช้งานเดิมเปลี่ยนไป</li>
        <li><strong>ชุดกลาง</strong> เพิ่มความสามารถใหม่ ของเดิมใช้ได้เหมือนเดิม</li>
        <li><strong>ชุดท้าย</strong> แก้ข้อผิดพลาด</li>
      </ul>
    </details>
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import releases from "../releases.json";
import { call } from "../lib/api";
import { state } from "../lib/state";
import { backendStatus, compareVersions } from "../lib/semver";
import { thaiDate, thaiDateMid } from "../lib/time";
import { toast } from "../lib/toast";
import { checkForUpdate } from "../lib/updates";
import { fetchLatest, justUpdated, RELEASE, rememberVersion, serverVersion } from "../lib/version";

const KINDS = { added: "เพิ่มใหม่", changed: "ปรับปรุง", fixed: "แก้ไข", removed: "นำออก", security: "ความปลอดภัย" };
const COMMAND = `bash <(curl -fsSL https://raw.githubusercontent.com/cnbkruchin/CWK-Activity-Check-in/main/cloudshell.sh) --project ${import.meta.env.VITE_FIREBASE_PROJECT_ID}`;

const checking = ref(true);
const updating = ref(false);
const latest = ref(null);
const newer = computed(() => !!latest.value && compareVersions(latest.value.version, RELEASE.version) > 0);
const backend = computed(() => backendStatus(serverVersion.value, RELEASE.backend));
const isAdmin = computed(() => state.roles.includes("admin"));

async function update() {
  updating.value = true;
  // โหลดเวอร์ชันใหม่แล้วแอปเปิดใหม่เอง · ถ้ายังไม่มาใน 20 วินาที ให้กดใหม่ได้
  await checkForUpdate();
  setTimeout(() => (updating.value = false), 20_000);
}

async function copy() {
  try {
    await navigator.clipboard.writeText(COMMAND);
    toast("คัดลอกคำสั่งแล้ว", "ok");
  } catch {
    toast("คัดลอกไม่ได้ กรุณาเลือกข้อความแล้วคัดลอกเอง", "warn");
  }
}

onMounted(async () => {
  justUpdated.value = null;
  rememberVersion();
  await Promise.all([
    fetchLatest().then((v) => (latest.value = v)),
    call("serverTime", {}, { timeout: 10_000 }).then((r) => (serverVersion.value = r.version ?? null), () => undefined),
  ]);
  checking.value = false;
});
</script>

<style scoped>
.back { margin: 0 0 4px -12px; }
.now { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; margin: 0 0 6px; }
.now strong { font-size: 2.2rem; line-height: 1.2; color: var(--primary); }
dl { margin: 0; }
dl div { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; border-top: 1px solid var(--line); }
dd { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin: 0; padding: 6px 0; }
.old { display: grid; gap: 8px; justify-items: start; margin: 8px 0 0; }
.old p { margin: 0; }
.old code { width: 100%; padding: 10px 12px; border-radius: 10px; background: #211d2b; color: #fff; font-size: 0.82rem; overflow-wrap: anywhere; user-select: all; }
.rel { padding: 0; margin-bottom: 10px; }
.rel summary { display: flex; align-items: center; gap: 14px; min-height: 60px; padding: 10px 16px; cursor: pointer; list-style: none; }
.rel summary::-webkit-details-marker { display: none; }
.rel summary::after { content: ""; flex: none; width: 9px; height: 9px; margin: 0 4px 4px auto; border: solid var(--muted); border-width: 0 2px 2px 0; transform: rotate(45deg); }
.rel[open] summary::after { margin: 4px 4px 0 auto; transform: rotate(-135deg); }
.rel .v { flex: none; min-width: 48px; font-weight: 700; color: var(--primary); }
.rel .t { display: grid; line-height: 1.4; min-width: 0; }
.rel h3 { margin: 4px 16px 2px; font-size: 0.95rem; }
.rel ul { margin: 0; padding: 0 16px 14px 36px; }
.how { padding: 4px 2px; }
.how summary { padding: 10px 0; cursor: pointer; }
</style>
