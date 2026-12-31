<template>
  <main class="container">
    <header class="page-head">
      <div>
        <h1>สวัสดี {{ state.teacher?.name }}</h1>
        <p class="muted small">ครูผู้รับผิดชอบกิจกรรม · {{ thaiWeekday(Date.now()) }}<template v-if="semester"> · {{ semester.label }}</template></p>
      </div>
      <RouterLink class="btn" to="/t/activities">กิจกรรมที่รับผิดชอบทั้งหมด</RouterLink>
    </header>

    <p v-if="mine && !mine.length" class="alert info">ยังไม่มีกิจกรรมที่กำหนดให้คุณเป็นผู้รับผิดชอบ เมื่อฝ่ายกิจการนักเรียนเปิดระบบให้แล้ว กิจกรรมจะแสดงที่หน้านี้<template v-if="moduleOn('requests')"> · <RouterLink to="/t/requests">ขอจัดกิจกรรม</RouterLink></template></p>

    <MyRequestsNote />

    <MyAwards />
    <TodayActivities :list="today" />
    <WorkList v-if="followUp.length" title="งานหลังจัดกิจกรรม" :items="followUp" />

    <div class="cols">
      <section class="card">
        <h2>กำลังจะมาถึง</h2>
        <div v-if="!mine" class="skeleton" aria-label="กำลังโหลด"></div>
        <p v-else-if="!upcoming.length" class="muted">ไม่มีกิจกรรมที่กำลังจะมาถึง</p>
        <ul v-else class="list">
          <li v-for="a in upcoming.slice(0, 5)" :key="a.id">
            <RouterLink :to="`/t/activities/${a.id}`"><strong>{{ a.name }}</strong></RouterLink>
            <span class="small muted">{{ thaiWeekday(a.start) }} {{ thaiTime(a.start) }}–{{ thaiTime(a.end) }} · {{ a.location?.name || "จุดกิจกรรม" }} · เป้าหมาย {{ a.targetCount }} คน</span>
            <span v-if="a.status === 'draft'" class="badge info">ฉบับร่าง รอฝ่ายกิจการฯ เผยแพร่</span>
          </li>
        </ul>
        <p v-if="upcoming.length > 5" class="small muted">และอีก {{ upcoming.length - 5 }} กิจกรรม</p>
      </section>

      <section class="card">
        <h2>จัดไปแล้ว</h2>
        <div v-if="!mine" class="skeleton" aria-label="กำลังโหลด"></div>
        <p v-else-if="!past.length" class="muted">ยังไม่มีกิจกรรมที่จัดไปแล้วในภาคเรียนนี้</p>
        <ul v-else class="list">
          <li v-for="a in past.slice(0, 5)" :key="a.id">
            <div class="row between">
              <RouterLink :to="`/t/activities/${a.id}`"><strong>{{ a.name }}</strong></RouterLink>
              <span class="badge" :class="a.status === 'closed' ? 'ok' : 'warn'">{{ a.status === "closed" ? "ปิดแล้ว" : "รอปิดกิจกรรม" }}</span>
            </div>
            <span class="small muted">{{ thaiDateShort(a.start) }}<template v-if="a.actual"> · เข้าร่วม {{ a.actual.checkedIn ?? 0 }}/{{ a.targetCount }} คน ({{ a.targetCount ? Math.round(((a.actual.checkedIn ?? 0) / a.targetCount) * 100) : 0 }}%)</template></span>
          </li>
        </ul>
        <p v-if="past.length > 5" class="small muted">และอีก {{ past.length - 5 }} กิจกรรม</p>
      </section>
    </div>
    <DutyCards />
    <InstallHint />
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { state } from "../../lib/state";
import { activitiesOwnedBy } from "../../lib/data";
import { activeSemester } from "../../lib/semester";
import { dateKey, thaiDateShort, thaiTime, thaiWeekday, toMs } from "../../lib/time";
import { toast } from "../../lib/toast";
import { errorText } from "../../lib/api";
import DutyCards from "../../components/DutyCards.vue";
import InstallHint from "../../components/InstallHint.vue";
import MyAwards from "../../components/MyAwards.vue";
import MyRequestsNote from "../../components/MyRequestsNote.vue";
import TodayActivities from "../../components/TodayActivities.vue";
import WorkList from "../../components/WorkList.vue";
import { followUpReady } from "../../lib/awardFiles";
import { useRoomBoard } from "../../lib/liveBoard";
import { moduleOn } from "../../lib/modules";

const semester = ref(null);
const mine = ref(null); // null ระหว่างโหลด · ใหม่สุดก่อน
/** กิจกรรมที่จัดแล้วแต่ยังไม่ส่งรายงานหรือภาพ · กิจกรรมก่อนเริ่มใช้รายงานในระบบไม่ต้องส่งย้อนหลัง */
const { base } = useRoomBoard(() => semester.value?.id);
const followUp = computed(() => {
  // ปิดการประกวดไว้ตั้งแต่ต้นภาค ไม่มีเอกสารคะแนน: เตือนเฉพาะกิจกรรมใน 30 วันล่าสุด
  const since = base.value?.trackedSince ?? (moduleOn("contest") ? null : Date.now() - 30 * 86_400_000);
  if (!followUpReady.value || !since || semester.value?.status !== "active") return [];
  return past.value
    .filter((a) => toMs(a.end) > since)
    .map((a) => ({ a, missing: [!a.reportedAt && "รายงาน", !a.photos?.length && "ภาพกิจกรรม"].filter(Boolean) }))
    .filter((x) => x.missing.length)
    .map(({ a, missing }) => ({ key: a.id, label: a.name, note: `ยังไม่ส่ง${missing.join("และ")} · จัดเมื่อ ${thaiDateShort(a.start)}`, icon: "report", tone: "warn", to: `/t/activities/${a.id}` }));
});
const isToday = (a) => dateKey(toMs(a.start)) === dateKey();
const today = computed(() => mine.value?.filter((a) => a.status === "published" && isToday(a)).reverse() ?? null);
const upcoming = computed(() => (mine.value ?? []).filter((a) => ["draft", "published"].includes(a.status) && toMs(a.start) > Date.now() && !isToday(a)).reverse());
const past = computed(() => (mine.value ?? []).filter((a) => a.status === "closed" || (a.status === "published" && toMs(a.end) < Date.now() && !isToday(a))));

onMounted(async () => {
  try {
    const [sem, list] = await Promise.all([activeSemester(), activitiesOwnedBy(state.claims.tid)]);
    semester.value = sem;
    mine.value = sem ? list.filter((a) => a.semesterId === sem.id) : list;
  } catch (e) {
    mine.value = [];
    toast(errorText(e), "bad");
  }
});
</script>

<style scoped>
.list { list-style: none; margin: 0; padding: 0; }
.list li { display: grid; gap: 4px; justify-items: start; padding: 10px 0; border-top: 1px solid var(--line); }
.list li:first-child { border-top: 0; padding-top: 0; }
.list .between { width: 100%; }
</style>
