<template>
  <main class="container">
    <header class="page-head">
      <div>
        <h1>การประกวดดีเด่นด้านกิจกรรม</h1>
        <p class="muted small">ห้องเรียน นักเรียน ครูที่ปรึกษา และครูผู้จัดกิจกรรม · ใช้เกณฑ์เดียวกันทุกคน</p>
      </div>
      <select v-if="semesters.length > 1" v-model="semesterId" class="sem" aria-label="ภาคเรียน"><option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}{{ s.status === "active" ? " (ปัจจุบัน)" : "" }}</option></select>
    </header>

    <div ref="bar" class="tabs">
      <button v-for="(label, k) in tabs" :key="k" type="button" :class="{ active: tab === k }" @click="tab = k">{{ label }}</button>
    </div>

    <div v-if="loading" class="card"><div class="skeleton tall"></div></div>
    <p v-else-if="!semesterId" class="card muted">ยังไม่มีภาคเรียนที่เปิดใช้งาน</p>
    <RoomBoard v-else-if="tab === 'rooms'" :key="`r${semesterId}`" :semester-id="semesterId" :mine="myRooms" />
    <MyContest v-else-if="tab === 'mine'" :key="`m${semesterId}`" :semester-id="semesterId" :rules="rules" :updated="updated" :open="semester?.status === 'active'" />
    <AwardCriteria v-else-if="tab === 'rules'" :rules="rules" :since="base?.trackedSince ?? null" />
    <AwardResults v-else :key="`w${semesterId}`" :semester-id="semesterId" :semesters="semesters" :mine="myRooms" @pick="semesterId = $event" />
  </main>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebase";
import AwardCriteria from "../components/AwardCriteria.vue";
import AwardResults from "../components/AwardResults.vue";
import MyContest from "../components/MyContest.vue";
import RoomBoard from "../components/RoomBoard.vue";
import { errorText } from "../lib/api";
import { rulesOf } from "../lib/awards";
import { classesOf } from "../lib/data";
import { useRoomBoard } from "../lib/liveBoard";
import { allSemesters } from "../lib/semester";
import { hasRole, myClasses, state } from "../lib/state";
import { toMs } from "../lib/time";
import { toast } from "../lib/toast";

const route = useRoute();
const isStudent = computed(() => hasRole("student"));
const roomsNow = computed(() => (isStudent.value ? [state.claims.classId] : hasRole("homeroom") ? myClasses() : []).filter(Boolean));
/** ห้องของฉันในปีการศึกษาที่ผ่านไปแล้ว (null = ปีปัจจุบัน) */
const roomsThen = ref(null);
const myRooms = computed(() => roomsThen.value ?? roomsNow.value);
// ฝ่ายกิจการฯ และผู้บริหารไม่มีคะแนนของตนเองในหน้านี้ (ดูทุกคนได้ที่หน้าคะแนนห้องและรางวัล)
const tabs = computed(() => ({ rooms: "คะแนนห้อง", ...(hasRole("student", "homeroom", "activity_owner") ? { mine: "คะแนนของฉัน" } : {}), rules: "เกณฑ์", results: "ประกาศผล" }));
const tab = ref("rooms");
watch(() => route.query.tab, (t) => (tab.value = tabs.value[t] ? t : "rooms"), { immediate: true });

// มือถือ: แท็บที่เลือกอยู่ต้องไม่ถูกตัดขอบเมื่อเปิดจากลิงก์
const bar = ref(null);
const showTab = () => nextTick(() => bar.value?.querySelector(".active")?.scrollIntoView({ inline: "center", block: "nearest" }));
watch(tab, showTab);
onMounted(showTab);

const semesters = ref([]);
const semesterId = ref("");
const saved = ref(null);
const loading = ref(true);
const semester = computed(() => semesters.value.find((s) => s.id === semesterId.value));
watch(semester, async (s) => {
  roomsThen.value = s?.frozen ? [] : null;
  if (!s?.frozen) return;
  const rooms = isStudent.value ? [state.student?.classHistory?.[`y${s.year}`]?.classId].filter(Boolean) : hasRole("homeroom") ? (await classesOf(s).catch(() => [])).filter((c) => c.homeroomTeachers.includes(state.claims.tid)).map((c) => c.id) : [];
  if (semester.value?.id === s.id) roomsThen.value = rooms;
});
const { base } = useRoomBoard(() => semesterId.value);
// เกณฑ์ที่ใช้คิดคะแนนที่แสดงอยู่ · ยังไม่มีคะแนนใช้เกณฑ์ที่โรงเรียนตั้งไว้
const rules = computed(() => rulesOf(base.value?.rules ?? saved.value));
const updated = computed(() => toMs(base.value?.updatedAt) ?? 0);

onMounted(async () => {
  try {
    const [list, settings] = await Promise.all([allSemesters(), getDoc(doc(db, "settings/awards")).catch(() => null)]);
    semesters.value = list;
    saved.value = settings?.data() ?? null;
    semesterId.value = (list.find((s) => s.status === "active") ?? list[0])?.id ?? "";
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loading.value = false;
});
</script>

<style scoped>
.sem { width: auto; max-width: 100%; }
</style>
