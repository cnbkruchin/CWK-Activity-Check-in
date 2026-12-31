<template>
  <main class="container">
    <header class="page-head">
      <div>
        <h1>{{ canManage ? "งานกิจการนักเรียน" : "ภาพรวมโรงเรียน" }}</h1>
        <p class="muted small">{{ thaiWeekday(Date.now()) }}<template v-if="semester"> · {{ semester.label }}</template><template v-if="!canManage"> · อ่านอย่างเดียว</template></p>
      </div>
      <div v-if="canManage" class="row">
        <RouterLink class="btn primary" to="/t/activities/new"><AppIcon name="plus" size="18" />สร้างกิจกรรม</RouterLink>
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

    <RouterLink v-if="register && moduleOn('face')" class="card register" to="/t/registration">
      <span class="row between">
        <strong>การลงทะเบียนใบหน้า</strong>
        <span class="small">ลงทะเบียนแล้ว <b>{{ register.registered.toLocaleString("th-TH") }}</b> / {{ register.total.toLocaleString("th-TH") }} คน<template v-if="register.registeredPercent != null"> ({{ register.registeredPercent }}%)</template></span>
      </span>
      <RegisterMeter :totals="register" legend />
    </RouterLink>

    <SetupList v-if="canManage && !loading" :key="`${moduleOn('face')}${moduleOn('certificates')}`" title="เตรียมงานกิจกรรมให้พร้อม" name="affairs" :load="setupItems" />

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
    <DutyCards />
    <InstallHint />
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { hasRole } from "../../lib/state";
import { classLabel } from "../../lib/labels";
import { fmtNum, thaiDateTime, thaiWeekday } from "../../lib/time";
import { activeSemester } from "../../lib/semester";
import { activitiesToday, loadClasses, semesterSummary } from "../../lib/data";
import { declinedOf, regTotals } from "../../lib/registration";
import { moduleOn } from "../../lib/modules";
import { countOf, refreshWork, work } from "../../lib/work";
import { toast } from "../../lib/toast";
import { errorText } from "../../lib/api";
import AppIcon from "../../components/AppIcon.vue";
import DutyCards from "../../components/DutyCards.vue";
import InstallHint from "../../components/InstallHint.vue";
import RegisterMeter from "../../components/RegisterMeter.vue";
import SetupList from "../../components/SetupList.vue";
import TodayActivities from "../../components/TodayActivities.vue";
import WorkList from "../../components/WorkList.vue";

const canManage = computed(() => hasRole("affairs"));
const semester = ref(null);
const summary = ref(null);
const classes = ref([]);
const today = ref(null);
const faces = ref(0);
const devices = ref(0);
const register = ref(null);
const loading = ref(true);
const loadingTodo = ref(true);

const totals = computed(() => summary.value?.totals ?? {});
const tiles = computed(() => {
  const t = totals.value;
  const n = classes.value.reduce((s, c) => s + (c.studentCount ?? 0), 0);
  const show = (v) => (summary.value ? (v ?? 0).toLocaleString("th-TH") : "-");
  return [
    { label: "นักเรียน", value: n.toLocaleString("th-TH"), note: `${classes.value.length} ห้อง`, to: canManage.value ? "/t/classes" : undefined },
    { label: "อัตราเข้าร่วม", value: summary.value ? `${fmtNum(summary.value.participationRate)}%` : "-", note: `ตรงเวลา ${fmtNum(summary.value?.onTimeRate ?? 0)}%`, to: "/t/dashboard" },
    { label: "ผ่านเกณฑ์", dot: "#0aac23", value: show((t.pass ?? 0) + (t.pass_remedial ?? 0)), note: `${summary.value?.finalized === false ? "ถึงตอนนี้ · " : ""}ยังไม่มีผล ${show(t.in_progress)}` },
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
  { module: "requests", label: "ครูขอจัดกิจกรรม", icon: "calendar", to: "/t/approvals?tab=requests", count: work.requests ?? 0, note: "ตรวจคำขอแล้วเปิดระบบให้" },
  { module: "leaves", label: "คำร้องรอพิจารณา", icon: "inbox", to: "/t/approvals?tab=appeals", count: work.appeals ?? 0 },
  { module: "leaves", label: "ใบลารอพิจารณา", icon: "letter", to: "/t/approvals?tab=leaves", count: work.leaves ?? 0, note: "ครูที่ปรึกษาพิจารณาได้เช่นกัน" },
  { module: "face", label: "ใบหน้ารออนุมัติ", icon: "face", to: "/t/classes?show=pending", count: faces.value ?? 0, note: "ครูที่ปรึกษาพิจารณาได้เช่นกัน" },
  { label: "คำขอย้ายเครื่อง", icon: "device", to: "/t/classes?show=pending", count: devices.value ?? 0, note: "ครูที่ปรึกษาพิจารณาได้เช่นกัน" },
].filter((x) => moduleOn(x.module)));

/** รายการที่ฝ่ายกิจการฯ ตั้งครั้งเดียว */
async function setupItems() {
  const [letter, template] = await Promise.all([getDoc(doc(db, "settings/consentLetter")), getDocs(query(collection(db, "certificateTemplates"), limit(1)))]);
  return [
    { label: "ภาคเรียนที่เปิดใช้งาน", note: "กำหนดวันและเกณฑ์ชั่วโมงก่อนสร้างกิจกรรม", to: "/t/semesters", done: !!semester.value },
    { module: "face", label: "หนังสือขออนุญาตผู้ปกครอง", note: "อัปโหลดตราครุฑ และกรอกชื่อผู้ลงนาม", to: "/t/consent-letter", done: !!letter.get("garuda") && !!letter.get("signerName") },
    { module: "certificates", label: "แบบเกียรติบัตร", note: "เลือกหรืออัปโหลดภาพฟอร์มแล้วบันทึก", to: "/t/certificates", done: !template.empty },
  ].filter((x) => moduleOn(x.module));
}

/** ยอดการลงทะเบียนใบหน้า นับที่เซิร์ฟเวอร์ ไม่โหลดรายชื่อทั้งโรงเรียน */
async function loadRegister() {
  const active = where("status", "==", "active");
  const face = (v, ...more) => countOf("students", active, where("faceStatus", "==", v), ...more);
  const agree = where("consent.declined", "==", false);
  const [approved, pending, rejected, none, refused, agreed, waiting] = await Promise.all([
    ...["approved", "pending", "rejected", "none"].map((v) => face(v)),
    face("none", where("consent.declined", "==", true)),
    face("none", agree),
    face("none", agree, where("consent.withdrawnAt", "==", null)),
  ]);
  if ([approved, pending, rejected, none].some((n) => n === null)) return;
  const declined = Math.min(none, declinedOf({ refused, agreed, waiting }));
  register.value = regTotals({ approved, pending, rejected, none: none - declined, declined });
}

function loadTodo() {
  loadingTodo.value = true;
  Promise.all([
    refreshWork({ maxAge: 0 }),
    countOf("students", where("status", "==", "active"), where("faceStatus", "==", "pending")).then((n) => (faces.value = n)),
    countOf("deviceRequests", where("status", "==", "pending")).then((n) => (devices.value = n)),
  ]).finally(() => (loadingTodo.value = false));
}
// ฝ่ายกิจการฯ และผู้บริหารใช้หน้านี้ร่วมกัน สลับกลุ่มแล้วต้องโหลดงานของฝ่ายกิจการฯ ด้วย
watch(canManage, (v) => v && loadTodo(), { immediate: true });

onMounted(async () => {
  if (moduleOn("face")) loadRegister();
  activitiesToday().then(
    (list) => (today.value = list),
    (e) => {
      today.value = [];
      toast(errorText(e), "bad");
    },
  );
  try {
    const [sem] = await Promise.all([activeSemester(), loadClasses().then((l) => (classes.value = l))]);
    semester.value = sem;
    if (sem) summary.value = await semesterSummary(sem.id);
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loading.value = false;
});
</script>

<style scoped>
.register { display: grid; gap: 10px; color: inherit; text-decoration: none; }
.register:hover { box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 35%, transparent); }
.page-head .btn { gap: 6px; }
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
