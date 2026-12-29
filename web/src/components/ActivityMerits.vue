<template>
  <section v-if="came.length" class="card">
    <div class="row between">
      <h2>บันทึกความดี <span class="muted">({{ given.length }}/{{ limit }} คน)</span></h2>
      <button v-if="!adding" class="btn sm" type="button" :disabled="given.length >= limit" @click="adding = true">+ บันทึกความดี</button>
    </div>
    <p class="small muted">ให้นักเรียนที่มาร่วมและทำความดีเด่นชัดในกิจกรรมนี้ คนละ +{{ MERIT_POINTS }} คะแนนเชิงบวก ให้ได้ไม่เกินร้อยละ 20 ของผู้มาร่วม</p>
    <form v-if="adding" class="stack form" @submit.prevent="give">
      <label class="field">เรื่องที่ทำความดี<select v-model="type"><option v-for="(v, k) in MERIT_TYPES" :key="k" :value="k">{{ v }}</option></select></label>
      <label class="field">รายละเอียด (ไม่บังคับ)<input v-model.trim="note" maxlength="200" placeholder="เช่น ช่วยจัดเก้าอี้และเก็บขยะหลังจบงาน" /></label>
      <label class="field">เลือกนักเรียน<input v-model.trim="find" type="search" placeholder="พิมพ์ชื่อ รหัส หรือห้อง" /></label>
      <div class="picks">
        <label v-for="s in choices" :key="s.studentId" class="check"><input v-model="picked" type="checkbox" :value="s.studentId" :disabled="!picked.includes(s.studentId) && given.length + picked.length >= limit" /> {{ s.fullName }} <small class="muted">{{ classLabel(s.classId) }}</small></label>
        <p v-if="!choices.length" class="small muted">{{ find ? "ไม่พบนักเรียนที่มาร่วมและยังไม่ได้รับบันทึก" : "พิมพ์เพื่อค้นหา" }}</p>
      </div>
      <div class="row"><button class="btn primary" :disabled="busy || !picked.length">{{ busy ? "กำลังบันทึก…" : `บันทึกให้ ${picked.length} คน` }}</button><button class="btn" type="button" :disabled="busy" @click="close">ยกเลิก</button></div>
    </form>
    <ul v-if="given.length">
      <li v-for="s in given" :key="s.studentId">
        <span><strong>{{ s.fullName }}</strong> <small class="muted">{{ classLabel(s.classId) }}</small><br /><small>{{ MERIT_TYPES[att[s.studentId].merit.type] }}{{ att[s.studentId].merit.note ? `: ${att[s.studentId].merit.note}` : "" }} · โดย {{ att[s.studentId].merit.byName }}</small></span>
        <button class="btn sm ghost remove" type="button" :disabled="busy" @click="remove(s)">ยกเลิก</button>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, ref } from "vue";
import { call, errorText } from "../lib/api";
import { askReason } from "../lib/dialog";
import { classLabel } from "../lib/labels";
import { MERIT_POINTS, MERIT_TYPES, meritLimit } from "../lib/merits";
import { toast } from "../lib/toast";

const props = defineProps({ activityId: { type: String, required: true }, students: { type: Array, required: true }, att: { type: Object, required: true } });
const came = computed(() => props.students.filter((s) => props.att[s.studentId]?.checkInAt));
const given = computed(() => came.value.filter((s) => props.att[s.studentId].merit));
const limit = computed(() => meritLimit(came.value.length));
const adding = ref(false);
const type = ref("lead");
const note = ref("");
const find = ref("");
const picked = ref([]);
const busy = ref(false);
const choices = computed(() => {
  const q = find.value;
  const open = came.value.filter((s) => !props.att[s.studentId].merit && !(props.att[s.studentId].flags ?? []).includes("fraud_confirmed"));
  const chosen = open.filter((s) => picked.value.includes(s.studentId));
  return [...chosen, ...(q ? open.filter((s) => !picked.value.includes(s.studentId) && [s.fullName, s.studentId, classLabel(s.classId)].some((x) => x.includes(q))).slice(0, 20) : [])];
});

function close() {
  adding.value = false;
  picked.value = [];
  find.value = note.value = "";
}
async function run(work) {
  busy.value = true;
  try {
    toast(await work(), "ok");
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = false;
}
const give = () => run(async () => {
  const r = await call("giveMerit", { activityId: props.activityId, studentIds: picked.value, type: type.value, note: note.value });
  close();
  return `บันทึกความดีให้ ${r.given} คนแล้ว`;
});
async function remove(s) {
  const reason = await askReason(`${s.fullName}\nคะแนนเชิงบวก ${MERIT_POINTS} คะแนนจะถูกยกเลิก`, { title: "ยกเลิกบันทึกความดี?", okText: "ยกเลิกบันทึก", cancelText: "ไม่ยกเลิก", danger: true });
  if (reason) await run(async () => (await call("removeMerit", { activityId: props.activityId, studentId: s.studentId, reason }), "ยกเลิกแล้ว"));
}
</script>

<style scoped>
.form { max-width: 560px; margin-bottom: 12px; }
.picks { display: grid; gap: 6px; max-height: 260px; overflow: auto; padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; }
.picks p { margin: 0; }
ul { list-style: none; margin: 0; padding: 0; }
li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid var(--line); }
</style>
