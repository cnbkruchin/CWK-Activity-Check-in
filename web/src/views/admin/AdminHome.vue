<template>
  <main class="container">
    <header class="page-head">
      <div>
        <h1>ภาพรวมโรงเรียน</h1>
        <p class="muted small">{{ thaiWeekday(Date.now()) }}<template v-if="semester"> · {{ semester.label }}</template></p>
      </div>
      <div v-if="canManage" class="row">
        <RouterLink class="btn primary" to="/t/activities/new"><AppIcon name="plus" size="18" />สร้างกิจกรรม</RouterLink>
        <RouterLink v-if="isAdmin" class="btn" to="/t/admin/students">นำเข้านักเรียน</RouterLink>
      </div>
    </header>
    <div class="tiles">
      <component :is="k.to ? 'RouterLink' : 'div'" v-for="k in tiles" :key="k.label" class="kpi" :to="k.to">
        <div class="l"><i v-if="k.dot" :style="{ background: k.dot }"></i>{{ k.label }}</div>
        <div v-if="loading" class="skeleton"></div>
        <div v-else class="v">{{ k.value }}</div>
        <div class="l">{{ k.note }}</div>
      </component>
    </div>
    <p v-if="summary" class="small muted asof">ผลการประเมินและอัตราเข้าร่วม ณ {{ thaiDateTime(summary.updatedAt) }}</p>
    <p v-else-if="!loading" class="small muted asof">ยังไม่มีผลสรุปของภาคเรียนนี้ ระบบสรุปให้ทุกคืนและเมื่อปิดกิจกรรม</p>

    <section v-if="setup && missing.length" class="card setup">
      <div class="row between">
        <h2>ตั้งค่าระบบให้พร้อมใช้งาน <small class="muted">เหลือ {{ missing.length }} จาก {{ setup.length }} รายการ</small></h2>
        <button class="btn sm ghost" type="button" @click="snooze">ซ่อน 7 วัน</button>
      </div>
      <ul>
        <li v-for="s in missing" :key="s.label">
          <span><strong>{{ s.label }}</strong><small class="muted">{{ s.note }}</small></span>
          <RouterLink class="btn sm" :to="s.to">ไปตั้งค่า</RouterLink>
        </li>
      </ul>
    </section>

    <div class="cols">
      <WorkList v-if="canManage" title="งานรอดำเนินการ" :items="todo" :loading="loadingTodo" />
      <TodayActivities :list="today" />
      <section v-if="watchRooms.length" class="card">
        <h2>ห้องที่ควรติดตาม</h2>
        <p class="small muted">ห้องที่มีนักเรียนเสี่ยงหรือไม่ผ่านเกณฑ์มากที่สุด</p>
        <ul class="rooms">
          <li v-for="r in watchRooms" :key="r.id">
            <component :is="canManage ? 'RouterLink' : 'span'" :to="`/t/class/${r.id}?tab=students`"><strong>{{ classLabel(r.id) }}</strong></component>
            <span class="bar"><span :style="{ width: `${r.share}%` }"></span></span>
            <span class="small">{{ r.n }}/{{ r.students }} คน ({{ r.share }}%)</span>
          </li>
        </ul>
      </section>
    </div>
    <InstallHint />
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { hasRole, state } from "../../lib/state";
import { classLabel } from "../../lib/labels";
import { fmtNum, thaiDateTime, thaiWeekday } from "../../lib/time";
import { activeSemester } from "../../lib/semester";
import { activitiesToday, loadClasses, semesterSummary } from "../../lib/data";
import { countOf, refreshWork, work } from "../../lib/work";
import { store } from "../../lib/platform";
import { toast } from "../../lib/toast";
import { errorText } from "../../lib/api";
import AppIcon from "../../components/AppIcon.vue";
import InstallHint from "../../components/InstallHint.vue";
import TodayActivities from "../../components/TodayActivities.vue";
import WorkList from "../../components/WorkList.vue";

const canManage = computed(() => hasRole("affairs", "admin"));
const isAdmin = computed(() => hasRole("admin"));
const semester = ref(null);
const summary = ref(null);
const classes = ref([]);
const today = ref(null);
const faces = ref(0);
const devices = ref(0);
const loading = ref(true);
const loadingTodo = ref(true);
const setup = ref(null);
const missing = computed(() => (setup.value ?? []).filter((s) => !s.done));

const totals = computed(() => summary.value?.totals ?? {});
const tiles = computed(() => {
  const t = totals.value;
  const n = classes.value.reduce((s, c) => s + (c.studentCount ?? 0), 0);
  const show = (v) => (summary.value ? (v ?? 0).toLocaleString("th-TH") : "-");
  return [
    { label: "นักเรียน", value: n.toLocaleString("th-TH"), note: `${classes.value.length} ห้อง`, to: isAdmin.value ? "/t/admin/students" : canManage.value ? "/t/classes" : undefined },
    { label: "อัตราเข้าร่วม", value: summary.value ? `${fmtNum(summary.value.participationRate)}%` : "-", note: `ตรงเวลา ${fmtNum(summary.value?.onTimeRate ?? 0)}%`, to: "/t/dashboard" },
    { label: "ผ่านเกณฑ์", dot: "#0aac23", value: show((t.pass ?? 0) + (t.pass_remedial ?? 0)), note: `ระหว่างสะสม ${show(t.in_progress)}` },
    { label: "เสี่ยง", dot: "#fbb315", value: show(t.at_risk), note: "ต้องติดตาม" },
    { label: "ไม่ผ่าน", dot: "#dc3c3d", value: show(t.fail), note: "ต้องซ่อมกิจกรรม" },
  ];
});

const watchRooms = computed(() =>
  Object.entries(summary.value?.byClass ?? {})
    .map(([id, c]) => ({ id, students: c.students, n: (c.at_risk ?? 0) + (c.fail ?? 0) }))
    .filter((r) => r.n > 0 && r.students > 0)
    .map((r) => ({ ...r, share: Math.round((r.n / r.students) * 100) }))
    .sort((a, b) => b.share - a.share || b.n - a.n)
    .slice(0, 5),
);

const todo = computed(() => [
  { label: "คำร้องรอพิจารณา", icon: "inbox", to: "/t/approvals", count: work.appeals ?? 0 },
  { label: "ใบลารอพิจารณา", icon: "letter", to: "/t/approvals?tab=leaves", count: work.leaves ?? 0, note: "ครูที่ปรึกษาพิจารณาได้เช่นกัน" },
  { label: "ใบหน้ารออนุมัติ", icon: "face", to: "/t/classes?show=pending", count: faces.value ?? 0, note: "ครูที่ปรึกษาพิจารณาได้เช่นกัน" },
  { label: "คำขอย้ายเครื่อง", icon: "device", to: "/t/classes?show=pending", count: devices.value ?? 0, note: "ครูที่ปรึกษาพิจารณาได้เช่นกัน" },
]);

const SETUP_KEY = "cwk.setup.done";
/** รายการที่ต้องตั้งครั้งเดียว ครบแล้วไม่ตรวจซ้ำ 7 วัน */
async function checkSetup(sem) {
  if (!isAdmin.value || Date.now() - Number(store.get(SETUP_KEY) ?? 0) < 7 * 86_400_000) return;
  const [letter, template, kiosk] = await Promise.all([
    getDoc(doc(db, "settings/consentLetter")),
    getDocs(query(collection(db, "certificateTemplates"), limit(1))),
    getDocs(query(collection(db, "kiosks"), where("status", "==", "active"), limit(1))),
  ]);
  const noAdvisor = classes.value.filter((c) => (c.studentCount ?? 0) > 0 && !c.homeroomTeachers?.length);
  const list = [
    { label: "ภาคเรียนที่เปิดใช้งาน", note: "กำหนดวันและเกณฑ์ชั่วโมงก่อนสร้างกิจกรรม", to: "/t/semesters", done: !!sem },
    { label: "รายชื่อนักเรียน", note: "นำเข้าจาก Excel หรือ CSV", to: "/t/admin/students", done: classes.value.some((c) => c.studentCount > 0) },
    { label: "ครูที่ปรึกษาครบทุกห้อง", note: `ยังไม่มี ${noAdvisor.length} ห้อง: ${noAdvisor.slice(0, 6).map((c) => classLabel(c.id)).join(", ")}${noAdvisor.length > 6 ? " …" : ""}`, to: "/t/admin/teachers?tab=advisors", done: !noAdvisor.length },
    { label: "โลโก้โรงเรียน", note: "แสดงในแอป เกียรติบัตร และรายงาน", to: "/t/admin/settings", done: !!state.publicSettings.logoUrl },
    { label: "ตราครุฑในหนังสือขออนุญาตผู้ปกครอง", note: "อัปโหลดครั้งเดียว", to: "/t/consent-letter", done: !!letter.get("garuda") },
    { label: "แบบเกียรติบัตร", note: "เลือกหรืออัปโหลดภาพฟอร์มแล้วบันทึก", to: "/t/certificates", done: !template.empty },
    { label: "iPad ส่วนกลาง", note: "จับคู่อย่างน้อย 1 เครื่อง หากใช้การเช็กอินด้วย iPad", to: "/t/admin/kiosks", done: !kiosk.empty },
  ];
  if (list.every((s) => s.done)) store.set(SETUP_KEY, String(Date.now()));
  setup.value = list;
}

function snooze() {
  store.set(SETUP_KEY, String(Date.now()));
  setup.value = null;
}

onMounted(async () => {
  activitiesToday().then(
    (list) => (today.value = list),
    (e) => {
      today.value = [];
      toast(errorText(e), "bad");
    },
  );
  if (canManage.value) {
    Promise.all([
      refreshWork({ maxAge: 0 }),
      countOf("students", where("status", "==", "active"), where("faceStatus", "==", "pending")).then((n) => (faces.value = n)),
      countOf("deviceRequests", where("status", "==", "pending")).then((n) => (devices.value = n)),
    ]).finally(() => (loadingTodo.value = false));
  }
  try {
    const [sem] = await Promise.all([activeSemester(), loadClasses().then((l) => (classes.value = l))]);
    semester.value = sem;
    if (sem) summary.value = await semesterSummary(sem.id);
    loading.value = false;
    await checkSetup(sem);
  } catch (e) {
    loading.value = false;
    toast(errorText(e), "bad");
  }
});
</script>

<style scoped>
.page-head .btn { gap: 6px; }
.setup { border: 1px solid #f2dca6; background: #fffaf0; }
.setup h2 { margin: 0; }
.setup h2 small { font-size: 0.88rem; font-weight: 500; }
.setup ul { list-style: none; margin: 0; padding: 0; display: grid; }
.setup li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 0; border-top: 1px solid #f2e6c8; }
.setup li span { display: grid; line-height: 1.35; }
.setup .btn { flex: none; }
.tiles { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
.tiles .kpi { color: inherit; text-decoration: none; display: grid; gap: 3px; align-content: start; }
.tiles a.kpi:hover { box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 35%, transparent); }
.tiles .l { display: flex; align-items: center; gap: 6px; }
.tiles .l i { width: 10px; height: 10px; border-radius: 3px; }
.tiles .skeleton { height: 34px; }
.asof { margin: 8px 0 14px; }
.rooms { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.rooms li { display: grid; grid-template-columns: 62px 1fr auto; align-items: center; gap: 10px; }
.bar { height: 12px; border-radius: 4px; background: var(--line); overflow: hidden; }
.bar span { display: block; height: 100%; background: #fbb315; border-radius: 0 4px 4px 0; }
</style>
