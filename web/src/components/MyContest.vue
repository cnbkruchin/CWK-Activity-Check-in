<template>
  <BackendNotice v-if="!followUpReady && serverVersion !== undefined" need="1.14.0" text="คะแนนรายบุคคลดูได้" />
  <div v-else-if="!data && !err" class="card"><div class="skeleton tall"></div></div>
  <p v-else-if="err" class="alert bad">{{ err }} <button class="btn sm" type="button" @click="load">ลองใหม่</button></p>
  <template v-else>
    <p v-if="data.finalized" class="alert info small">ปิดภาคเรียนแล้ว คะแนนนี้เป็นคะแนนสุดท้าย</p>
    <p v-else class="small muted">เห็นเฉพาะคะแนนของตนเอง · ปรับเมื่อปิดกิจกรรม และทุกคืน<template v-if="updated"> · ล่าสุด {{ thaiDateTime(updated) }}</template></p>
    <ScoreCard v-if="hasRole('student')" kind="student" title="นักเรียนดีเด่น" :data="data.student" :rules="rules" :open="open" />
    <ScoreCard v-if="hasRole('homeroom')" kind="advisor" title="ครูที่ปรึกษาดีเด่น" :data="data.advisor" :rules="rules" :open="open" empty-text="ยังไม่มีคะแนน คะแนนเริ่มแสดงหลังห้องที่ปรึกษามีกิจกรรมที่ปิดแล้ว" />
    <ScoreCard v-if="hasRole('activity_owner')" kind="organizer" title="ครูผู้จัดกิจกรรมดีเด่น" :data="data.organizer" :rules="rules" :open="open" empty-text="ยังไม่มีคะแนน คะแนนเริ่มแสดงหลังกิจกรรมที่รับผิดชอบปิดแล้ว" />
    <template v-if="hasRole('homeroom')">
      <ClassNominees v-for="(rows, c) in data.students" :key="c" :class-id="c" :rows="rows" :semester-id="semesterId" :rules="rules" />
    </template>
  </template>
</template>

<script setup>
import { ref, watch } from "vue";
import BackendNotice from "./BackendNotice.vue";
import ClassNominees from "./ClassNominees.vue";
import ScoreCard from "./ScoreCard.vue";
import { call, errorText } from "../lib/api";
import { followUpReady } from "../lib/awardFiles";
import { hasRole } from "../lib/state";
import { thaiDateTime } from "../lib/time";
import { serverVersion } from "../lib/version";

const props = defineProps({
  semesterId: { type: String, required: true },
  rules: { type: Object, required: true },
  /** เวลาที่สรุปคะแนนล่าสุด: เปลี่ยน = มีคะแนนใหม่ */
  updated: { type: Number, default: 0 },
  open: Boolean,
});
const data = ref(null);
const err = ref("");
async function load() {
  if (!followUpReady.value) return;
  err.value = "";
  try {
    data.value = await call("getContest", { semesterId: props.semesterId });
  } catch (e) {
    err.value = errorText(e);
  }
}
watch(() => [followUpReady.value, props.updated], load, { immediate: true });
</script>
