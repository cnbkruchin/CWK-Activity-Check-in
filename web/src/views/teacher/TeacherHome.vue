<template>
  <main class="container">
    <header class="page-head">
      <div>
        <h1>สวัสดี {{ state.teacher?.name }}</h1>
        <p class="muted small">ครูที่ปรึกษา · {{ thaiWeekday(Date.now()) }}<template v-if="semester"> · {{ semester.label }}</template></p>
      </div>
    </header>
    <p v-if="!classes.length" class="alert info">ยังไม่ได้กำหนดห้องที่ปรึกษาให้บัญชีนี้ กรุณาติดต่อผู้ดูแลระบบ</p>

    <section v-if="classes.length" class="rooms" aria-label="ห้องที่ปรึกษา">
      <RouterLink v-for="c in classes" :key="c" class="card room" :to="`/t/class/${c}`">
        <div class="row between">
          <h2>ห้อง {{ classLabel(c) }}</h2>
          <span class="small muted">{{ stats(c) ? `${stats(c).students} คน` : "" }}</span>
        </div>
        <div v-if="loading" class="skeleton"></div>
        <template v-else-if="stats(c)">
          <div class="meter" role="img" :aria-label="`ผ่าน ${passOf(c)} ยังไม่มีผล ${stats(c).in_progress} เสี่ยง ${stats(c).at_risk} ไม่ผ่าน ${stats(c).fail}`">
            <span v-for="p in parts(c)" :key="p.key" :class="p.key" :style="{ flexGrow: p.n }"></span>
          </div>
          <dl>
            <div v-for="p in PARTS" :key="p.key"><dt><i :class="p.key"></i>{{ p.label }}</dt><dd>{{ p.of(stats(c)) }}</dd></div>
          </dl>
          <p class="small muted">อัตราเข้าร่วม {{ fmtNum(stats(c).rate ?? 0) }}% · คะแนนรวม {{ (stats(c).points ?? 0).toLocaleString("th-TH") }}</p>
        </template>
        <p v-else class="small muted">ยังไม่มีผลสรุปของภาคเรียนนี้</p>
        <RoomScore v-if="semester && moduleOn('contest')" :class-id="c" :semester-id="semester.id" />
      </RouterLink>
    </section>
    <p v-if="summary && classes.length" class="small muted asof">ผลสรุป ณ {{ thaiDateTime(summary.updatedAt) }}</p>

    <MyRequestsNote />
    <MyAwards />
    <MyAwards v-if="classes.length" title="รางวัลของห้องและนักเรียนในห้อง" :classes="classes" />

    <div class="cols">
      <WorkList v-if="classes.length" title="งานที่ต้องทำ" :items="todo" :loading="loadingTodo" />
      <TodayActivities :list="today" />
    </div>
    <DutyCards />
    <InstallHint />
  </main>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { where } from "firebase/firestore";
import { canSwitchTo, myClasses, ownsActivity, state } from "../../lib/state";
import { classLabel } from "../../lib/labels";
import { fmtNum, thaiDateTime, thaiWeekday } from "../../lib/time";
import { activeSemester } from "../../lib/semester";
import { activitiesToday, semesterSummary, studentsOfClasses } from "../../lib/data";
import { regTally } from "../../lib/registration";
import { moduleOn } from "../../lib/modules";
import { countOf } from "../../lib/work";
import { toast } from "../../lib/toast";
import { errorText } from "../../lib/api";
import DutyCards from "../../components/DutyCards.vue";
import InstallHint from "../../components/InstallHint.vue";
import MyAwards from "../../components/MyAwards.vue";
import MyRequestsNote from "../../components/MyRequestsNote.vue";
import RoomScore from "../../components/RoomScore.vue";
import TodayActivities from "../../components/TodayActivities.vue";
import WorkList from "../../components/WorkList.vue";

const classes = computed(() => myClasses());
const semester = ref(null);
const summary = ref(null);
const today = ref(null);
const pending = reactive({});
const loading = ref(true);
const loadingTodo = ref(true);

const stats = (c) => summary.value?.byClass?.[c] ?? null;
const passOf = (c) => (stats(c).pass ?? 0) + (stats(c).pass_remedial ?? 0);
const PARTS = [
  { key: "pass", label: "ผ่าน", of: (s) => (s.pass ?? 0) + (s.pass_remedial ?? 0) },
  { key: "wait", label: "ยังไม่มีผล", of: (s) => s.in_progress ?? 0 },
  { key: "risk", label: "เสี่ยง", of: (s) => s.at_risk ?? 0 },
  { key: "fail", label: "ไม่ผ่าน", of: (s) => s.fail ?? 0 },
];
const parts = (c) => PARTS.map((p) => ({ key: p.key, n: p.of(stats(c)) })).filter((p) => p.n > 0);

const todo = computed(() =>
  classes.value.flatMap((c) => {
    const p = pending[c] ?? {};
    const note = classes.value.length > 1 ? `ห้อง ${classLabel(c)}` : "";
    const watchlist = stats(c) ? (stats(c).at_risk ?? 0) + (stats(c).fail ?? 0) : 0;
    return [
      { module: "face", key: `n${c}`, label: "ยังไม่ลงทะเบียนใบหน้า", icon: "student", tone: "warn", to: `/t/class/${c}?tab=register`, count: p.follow ?? 0, note: [note, "รวมผู้ที่ไม่อนุมัติและต้องส่งใหม่"].filter(Boolean).join(" · ") },
      { module: "face", key: `f${c}`, label: "ใบหน้ารออนุมัติ", icon: "face", to: `/t/class/${c}?tab=faces`, count: p.faces ?? 0, note },
      { module: "leaves", key: `l${c}`, label: "ใบลารออนุมัติ", icon: "letter", to: `/t/class/${c}?tab=leaves`, count: p.leaves ?? 0, note },
      { key: `d${c}`, label: "คำขอย้ายเครื่อง", icon: "device", to: `/t/class/${c}?tab=devices`, count: p.devices ?? 0, note },
      { key: `r${c}`, label: "นักเรียนที่ต้องติดตาม", icon: "alert", tone: "warn", to: `/t/class/${c}?tab=students`, count: watchlist, note: [note, "เสี่ยงหรือไม่ผ่านเกณฑ์"].filter(Boolean).join(" · ") },
    ].filter((x) => moduleOn(x.module));
  }),
);

async function loadClasses(list) {
  loadingTodo.value = true;
  const wait = where("status", "==", "pending");
  await Promise.all(
    list.map(async (c) => {
      const cls = where("classId", "==", c);
      const [students, leaves, devices] = await Promise.all([studentsOfClasses([c]).catch(() => []), countOf("leaves", cls, wait), countOf("deviceRequests", cls, wait)]);
      const reg = regTally(students);
      pending[c] = { faces: reg.pending, follow: reg.follow, leaves, devices };
    }),
  );
  loadingTodo.value = false;
}

onMounted(() => {
  activitiesToday()
    // กิจกรรมของห้อง และกิจกรรมที่ตนรับผิดชอบ (เปิดจอ QR ได้ทันทีโดยไม่ต้องสลับกลุ่มก่อน)
    .then((list) => (today.value = list.filter((a) => (canSwitchTo("activity_owner") && ownsActivity(a)) || a.targets?.some((c) => classes.value.includes(c)))))
    .catch((e) => {
      today.value = [];
      toast(errorText(e), "bad");
    });
  activeSemester()
    .then(async (s) => {
      semester.value = s;
      if (s && classes.value.length) summary.value = await semesterSummary(s.id);
    })
    .catch(() => undefined)
    .finally(() => (loading.value = false));
});
// ผู้ดูแลระบบเปลี่ยนห้องที่ปรึกษาระหว่างใช้งาน → โหลดงานของห้องใหม่
watch(() => classes.value.join(), () => loadClasses(classes.value), { immediate: true });
</script>

<style scoped>
.rooms { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); }
.room { display: grid; gap: 10px; align-content: start; margin: 0; color: inherit; text-decoration: none; border: 1px solid transparent; }
.room:hover { border-color: color-mix(in srgb, var(--primary) 40%, transparent); }
.room h2, .room p { margin: 0; }
.meter { display: flex; gap: 2px; height: 12px; border-radius: 6px; overflow: hidden; background: var(--line); }
.meter span { min-width: 4px; }
.pass { background: #0aac23; }
.wait { background: #9c9c9c; }
.risk { background: #fbb315; }
.fail { background: #dc3c3d; }
dl { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 0; }
@media (max-width: 480px) { dl { grid-template-columns: repeat(2, 1fr); } dl div { display: flex; align-items: center; justify-content: space-between; } }
dt { display: flex; align-items: center; gap: 5px; font-size: 0.8rem; color: var(--muted); }
dt i { width: 9px; height: 9px; border-radius: 3px; flex: none; }
dd { margin: 0; font-size: 1.3rem; font-weight: 700; }
.asof { margin: 8px 0 14px; }
</style>
