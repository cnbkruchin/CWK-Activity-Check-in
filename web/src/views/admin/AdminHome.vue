<template>
  <main class="container">
    <header class="page-head">
      <div>
        <h1>ดูแลระบบ</h1>
        <p class="muted small">บัญชีผู้ใช้ โมดูล และการตั้งค่าระบบ · {{ thaiWeekday(Date.now()) }}</p>
      </div>
      <div class="row">
        <RouterLink class="btn primary" to="/t/admin/students">นำเข้านักเรียน</RouterLink>
        <RouterLink class="btn" to="/t/admin/teachers">จัดการบัญชีครู</RouterLink>
      </div>
    </header>

    <div v-if="outdated" class="alert warn note">
      <span>ระบบหลังบ้านยังเก่ากว่าหน้าเว็บเวอร์ชัน {{ RELEASE.version }} ความสามารถใหม่บางอย่างจึงยังใช้ไม่ได้</span>
      <span><RouterLink class="btn sm" to="/about">ดูวิธีอัปเดต</RouterLink></span>
    </div>
    <div v-if="showNote" class="alert info note">
      <span>หน้านี้มีเฉพาะงานดูแลระบบ ส่วนกิจกรรม คำร้อง และรายงานเป็นหน้าที่ของ<strong>ฝ่ายกิจการนักเรียน</strong> ถ้าคุณทำงานนั้นด้วย ให้แก้ไขบัญชีของตนเองแล้วเลือกหน้าที่เพิ่ม</span>
      <span class="row"><RouterLink class="btn sm" to="/t/admin/teachers">ไปเลือกหน้าที่</RouterLink><button class="btn sm ghost" type="button" @click="hideNote">รับทราบ</button></span>
    </div>

    <div class="tiles">
      <RouterLink v-for="k in tiles" :key="k.label" class="kpi" :to="k.to">
        <div class="l">{{ k.label }}</div>
        <div v-if="loading" class="skeleton"></div>
        <div v-else class="v" :class="{ err: k.bad }">{{ k.value }}</div>
        <div class="l">{{ k.note }}</div>
      </RouterLink>
    </div>

    <SetupList v-if="!loading" :key="`${moduleOn('kiosk')}`" title="ตั้งค่าระบบให้พร้อมใช้งาน" name="admin" :load="setupItems" />

    <div class="cols">
      <section class="card">
        <h2>ผู้ใช้ตามกลุ่ม</h2>
        <ul class="people">
          <li v-for="g in GROUP_IDS" :key="g">
            <RouterLink :to="g === 'student' ? '/t/admin/students' : `/t/admin/teachers?group=${g}`">
              <span class="ic" :class="`duty-${g}`"><AppIcon :name="GROUPS[g].icon" size="18" /></span>
              <span class="tx"><strong>{{ GROUPS[g].label }}</strong><small class="muted">{{ GROUPS[g].desc }}</small></span>
              <b>{{ loading ? "…" : countOfGroup(g).toLocaleString("th-TH") }}</b>
            </RouterLink>
          </li>
        </ul>
        <p class="small muted">ผู้ที่ทำหลายหน้าที่นับในทุกกลุ่มของตน</p>
      </section>

      <section class="card">
        <div class="row between"><h2>การใช้งานล่าสุด</h2><RouterLink class="small" to="/t/admin/audit">ดูทั้งหมด</RouterLink></div>
        <div v-if="!logs" class="skeleton" aria-label="กำลังโหลด"></div>
        <p v-else-if="!logs.length" class="muted">ยังไม่มีรายการ</p>
        <ul v-else class="logs">
          <li v-for="l in logs" :key="l.id"><span><strong>{{ auditText(l) }}</strong><small class="muted">{{ l.actorName }}</small></span><small class="muted">{{ thaiDateTime(l.at) }}</small></li>
        </ul>
      </section>
    </div>
    <DutyCards />
    <InstallHint />
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { db } from "../../firebase";
import { canSwitchTo, state } from "../../lib/state";
import { auditText } from "../../lib/audit";
import { classLabel } from "../../lib/labels";
import { GROUP_IDS, GROUPS } from "../../lib/groups";
import { thaiDateTime, thaiWeekday } from "../../lib/time";
import { loadClasses, loadTeachers } from "../../lib/data";
import { store } from "../../lib/platform";
import { MODULE_IDS } from "../../lib/moduleList";
import { moduleOn } from "../../lib/modules";
import { backendStatus } from "../../lib/semver";
import { recheckBackend } from "../../lib/backend";
import { RELEASE, serverVersion } from "../../lib/version";
import { toast } from "../../lib/toast";
import { errorText } from "../../lib/api";
import AppIcon from "../../components/AppIcon.vue";
import DutyCards from "../../components/DutyCards.vue";
import InstallHint from "../../components/InstallHint.vue";
import SetupList from "../../components/SetupList.vue";

const outdated = computed(() => backendStatus(serverVersion.value, RELEASE.backend) === "old");
const loading = ref(true);
const classes = ref([]);
const teachers = ref([]);
const kiosks = ref([]);
const logs = ref(null);

const studentCount = computed(() => classes.value.reduce((s, c) => s + (c.studentCount ?? 0), 0));
const active = computed(() => teachers.value.filter((t) => t.active !== false));
const countOfGroup = (g) => (g === "student" ? studentCount.value : active.value.filter((t) => t.roles?.includes(GROUPS[g].role)).length);
const noAdvisor = computed(() => classes.value.filter((c) => (c.studentCount ?? 0) > 0 && !c.homeroomTeachers?.length));
const paired = computed(() => kiosks.value.filter((k) => k.status === "active").length);

const tiles = computed(() => [
  { label: "นักเรียน", value: studentCount.value.toLocaleString("th-TH"), note: `${classes.value.length} ห้อง`, to: "/t/admin/students" },
  { label: "บัญชีครู", value: active.value.length.toLocaleString("th-TH"), note: `ปิดใช้งาน ${teachers.value.length - active.value.length}`, to: "/t/admin/teachers" },
  { label: "ห้องที่ไม่มีครูที่ปรึกษา", value: noAdvisor.value.length, note: noAdvisor.value.length ? "ต้องกำหนดครู" : "ครบทุกห้อง", bad: noAdvisor.value.length > 0, to: "/t/admin/teachers?tab=advisors" },
  { module: "kiosk", label: "iPad ที่จับคู่แล้ว", value: paired.value, note: `ใช้ได้สูงสุด ${state.settings?.maxKiosks ?? 10} เครื่อง`, to: "/t/admin/kiosks" },
  { label: "โมดูลที่เปิดใช้", value: MODULE_IDS.filter(moduleOn).length, note: `จากทั้งหมด ${MODULE_IDS.length}`, to: "/t/admin/modules" },
].filter((x) => moduleOn(x.module)));

/** รายการที่ผู้ดูแลระบบตั้งครั้งเดียว (ภาคเรียน หนังสือ และเกียรติบัตรอยู่ที่หน้าหลักของฝ่ายกิจการฯ) */
async function setupItems() {
  const rooms = noAdvisor.value;
  return [
    { label: "ผู้ทำหน้าที่ฝ่ายกิจการนักเรียน", note: "ต้องมีอย่างน้อย 1 คน เพื่อสร้างกิจกรรมและพิจารณาคำร้อง", to: "/t/admin/teachers", done: countOfGroup("affairs") > 0 },
    { label: "รายชื่อนักเรียน", note: "นำเข้าจาก Excel หรือ CSV", to: "/t/admin/students", done: studentCount.value > 0 },
    { label: "ครูที่ปรึกษาครบทุกห้อง", note: `ยังไม่มี ${rooms.length} ห้อง: ${rooms.slice(0, 6).map((c) => classLabel(c.id)).join(", ")}${rooms.length > 6 ? " …" : ""}`, to: "/t/admin/teachers?tab=advisors", done: !rooms.length },
    { label: "โลโก้โรงเรียน", note: "แสดงในแอป เกียรติบัตร และรายงาน", to: "/t/admin/settings", done: !!state.publicSettings.logoUrl },
    { module: "kiosk", label: "iPad ส่วนกลาง", note: "จับคู่อย่างน้อย 1 เครื่อง หากใช้การเช็กอินด้วย iPad", to: "/t/admin/kiosks", done: paired.value > 0 },
  ].filter((x) => moduleOn(x.module));
}

// บัญชีที่เป็นผู้ดูแลระบบอย่างเดียวเคยเห็นเมนูงานกิจกรรมในกลุ่มนี้ จึงบอกว่าย้ายไปอยู่ที่ใด
const NOTE_KEY = "cwk.note.adminOnly";
const noted = ref(store.get(NOTE_KEY) === "1");
const showNote = computed(() => !noted.value && !canSwitchTo("affairs"));
function hideNote() {
  noted.value = true;
  store.set(NOTE_KEY, "1");
}

onMounted(async () => {
  if (outdated.value) recheckBackend(); // เปิดแอปค้างไว้ก่อนอัปเดตระบบหลังบ้าน
  getDocs(query(collection(db, "auditLogs"), orderBy("at", "desc"), limit(6))).then(
    (s) => (logs.value = s.docs.map((d) => ({ id: d.id, ...d.data() }))),
    () => (logs.value = []),
  );
  try {
    [classes.value, teachers.value, kiosks.value] = await Promise.all([loadClasses(), loadTeachers(), getDocs(collection(db, "kiosks")).then((s) => s.docs.map((d) => d.data()))]);
    loading.value = false;
  } catch (e) {
    toast(errorText(e), "bad");
  }
});
</script>

<style scoped>
.note { display: grid; gap: 8px; }
.tiles { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); margin-bottom: 14px; }
.tiles .kpi { color: inherit; text-decoration: none; display: grid; gap: 3px; align-content: start; }
.tiles .kpi:hover { box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 35%, transparent); }
.tiles .skeleton { height: 34px; }
ul { list-style: none; padding: 0; margin: 0; }
.people { margin: 0 -8px; }
.people a { display: flex; align-items: center; gap: 12px; min-height: 50px; padding: 6px 8px; border-radius: 12px; color: inherit; text-decoration: none; }
.people a:hover { background: var(--bg); }
.ic { flex: none; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; }
.tx { flex: 1; min-width: 0; display: grid; line-height: 1.35; }
.logs li { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-top: 1px solid var(--line); }
.logs li:first-child { border-top: 0; }
.logs li span { display: grid; line-height: 1.35; }
.logs li > small { flex: none; }
</style>
