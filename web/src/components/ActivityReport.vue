<template>
  <section class="card">
    <div class="row between">
      <h2>รายงานผลการจัดกิจกรรม</h2>
      <span class="row">
        <span v-if="ready" class="badge" :class="sent ? 'ok' : ended ? 'warn' : ''">{{ sent ? "ส่งรายงานแล้ว" : ended ? "ยังไม่ส่งรายงาน" : "ส่งได้หลังกิจกรรมจบ" }}</span>
        <span class="badge" :class="activity.photos?.length ? 'ok' : ended ? 'warn' : ''">{{ activity.photos?.length ? `ภาพ ${activity.photos.length} ภาพ` : "ยังไม่มีภาพ" }}</span>
      </span>
    </div>

    <template v-if="ready">
      <dl v-if="report && !editing">
        <template v-for="[k, label] in FIELDS" :key="k"><dt v-if="report[k]">{{ label }}</dt><dd v-if="report[k]">{{ report[k] }}</dd></template>
        <dd class="small muted">ส่งโดย {{ report.createdByName }} {{ thaiDateTime(report.createdAt) }}<template v-if="toMs(report.updatedAt) - toMs(report.createdAt) > 60000"> · แก้ไขล่าสุด {{ report.updatedByName }} {{ thaiDateTime(report.updatedAt) }}</template></dd>
      </dl>
      <form v-else-if="editing" class="stack" @submit.prevent="save">
        <label v-for="[k, label, hint, max] in FIELDS" :key="k" class="field">{{ label }}{{ k === "result" ? " (บังคับ)" : "" }}
          <textarea v-model.trim="form[k]" :rows="k === 'result' ? 5 : 3" :minlength="k === 'result' ? 20 : undefined" :required="k === 'result'" :maxlength="max" :placeholder="hint"></textarea>
        </label>
        <div class="row"><button class="btn primary" :disabled="busy">{{ busy ? "กำลังบันทึก…" : "ส่งรายงาน" }}</button><button class="btn" type="button" :disabled="busy" @click="editing = false">ยกเลิก</button></div>
      </form>
    </template>

    <div class="row acts">
      <button v-if="ready && canManage && ended && !editing" class="btn" :class="{ primary: !sent }" :disabled="!loaded" type="button" @click="edit">{{ sent ? "แก้ไขรายงาน" : "เขียนรายงาน" }}</button>
      <label v-if="canManage" class="btn" :class="{ disabled: uploading }">{{ uploading ? "กำลังส่งภาพ…" : "ส่งภาพกิจกรรม" }}<input type="file" accept="image/*" multiple hidden :disabled="uploading" @change="upload" /></label>
      <button class="btn" type="button" :disabled="busy || !loaded" @click="pdf">รายงาน A4 (PDF)</button>
    </div>

    <template v-if="ratings">
      <h3>ผลประเมินจากนักเรียน</h3>
      <p v-if="!ratings.n" class="small muted">ยังไม่มีผู้ประเมิน นักเรียนประเมินได้ภายใน {{ RATE_DAYS }} วันหลังเช็กเอาต์</p>
      <p v-else-if="ratings.average === null" class="small muted">มีผู้ประเมิน {{ ratings.n }} คน แสดงผลเมื่อครบ {{ ratings.min }} คน เพื่อไม่ให้รู้ว่าใครประเมิน</p>
      <template v-else>
        <p class="avg"><b>{{ fmtNum(ratings.average) }}</b> จาก 5 · {{ ratings.n }} คน</p>
        <div v-for="s in ratings.stars" :key="s.stars" class="star"><span>{{ s.stars }} {{ STAR_LABEL[s.stars] }}</span><span class="progress"><span :style="{ width: `${(s.count / ratings.n) * 100}%` }"></span></span><span class="right">{{ s.count }}</span></div>
        <details v-if="ratings.comments.length" class="small"><summary>ความเห็น {{ ratings.comments.length }} ข้อความ (ไม่ระบุชื่อ)</summary><ul><li v-for="(c, i) in ratings.comments" :key="i">{{ c.stars }} ดาว · {{ c.text }}</li></ul></details>
      </template>
    </template>

    <template v-if="photos.length">
      <h3>ภาพกิจกรรม</h3>
      <div class="photos"><a v-for="p in photos" :key="p" :href="p" target="_blank" rel="noopener"><img :src="p" alt="ภาพกิจกรรม" loading="lazy" /></a></div>
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { doc, onSnapshot } from "firebase/firestore";
import { getDownloadURL, ref as sref } from "firebase/storage";
import { db } from "../firebase";
import { uploadActivityPhotos } from "../lib/activityActions";
import { call, errorText } from "../lib/api";
import { followUpReady as ready } from "../lib/awardFiles";
import { RATE_DAYS, STAR_LABEL } from "../lib/merits";
import { storage } from "../lib/storage";
import { fmtNum, serverNow, thaiDateTime, toMs } from "../lib/time";
import { toast } from "../lib/toast";

const FIELDS = [
  ["result", "ผลการดำเนินงาน", "ทำอะไรบ้าง ผลเป็นอย่างไร นักเรียนได้อะไร", 3000],
  ["problems", "ปัญหาและอุปสรรค", "ไม่มีให้เว้นว่าง", 2000],
  ["suggestions", "ข้อเสนอแนะครั้งต่อไป", "ไม่มีให้เว้นว่าง", 2000],
];
const props = defineProps({
  activity: { type: Object, required: true },
  canManage: Boolean,
  /** ผู้ใช้ดูผลประเมินได้ (ครูผู้รับผิดชอบ ฝ่ายกิจการฯ ผู้บริหาร) */
  canRate: Boolean,
  /** ยอดรายห้องของหน้าติดตามกิจกรรม ใช้ในรายงาน A4 */
  perClass: { type: Array, default: () => [] },
});
const report = ref(null);
const loaded = ref(false); // รอรายงานเดิมมาก่อนจึงเขียนหรือออกไฟล์ได้ ไม่เช่นนั้นจะทับของเดิม
const sent = computed(() => !!(report.value ?? (loaded.value ? null : props.activity.reportedAt)));
const ratings = ref(null);
const photos = ref([]);
const editing = ref(false);
const busy = ref(false);
const uploading = ref(false);
const form = reactive({ result: "", problems: "", suggestions: "" });
const ended = computed(() => props.activity.status === "closed" || (props.activity.status === "published" && toMs(props.activity.end) < serverNow()));

function edit() {
  for (const [k] of FIELDS) form[k] = report.value?.[k] ?? "";
  editing.value = true;
}
async function save() {
  busy.value = true;
  try {
    const r = await call("saveActivityReport", { activityId: props.activity.id, ...form });
    editing.value = false;
    toast(r.first ? "ส่งรายงานแล้ว" : "แก้ไขรายงานแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = false;
}
async function upload(ev) {
  uploading.value = true;
  await uploadActivityPhotos(props.activity.id, ev.target);
  uploading.value = false;
}
async function pdf() {
  busy.value = true;
  try {
    const { activityReportPdf } = await import("../lib/reports");
    await activityReportPdf(props.activity, { report: report.value, ratings: ratings.value, perClass: props.perClass, photos: props.activity.photos?.length && ready.value ? await call("getActivityPhotos", { activityId: props.activity.id }).catch(() => null) : null });
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = false;
}

watch(
  () => (props.activity.photos ?? []).join(),
  async (list) => (photos.value = (await Promise.all((list ? list.split(",") : []).map((p) => getDownloadURL(sref(storage, p)).catch(() => null)))).filter(Boolean)),
  { immediate: true },
);
let off = () => {};
onMounted(() => {
  off = onSnapshot(doc(db, `activityReports/${props.activity.id}`), (s) => {
    report.value = s.data({ serverTimestamps: "estimate" }) ?? null;
    loaded.value = true;
  }, () => (loaded.value = true));
});
onBeforeUnmount(() => off());
watch(
  () => ready.value && props.canRate && props.activity.status !== "draft",
  async (ok) => ok && (ratings.value = await call("getActivityRatings", { activityId: props.activity.id }).catch(() => null)),
  { immediate: true },
);
</script>

<style scoped>
.acts { margin: 12px 0; }
dl { margin: 0; }
dt { font-weight: 700; margin-top: 8px; }
dd { margin: 0; white-space: pre-line; }
h3 { margin: 16px 0 6px; }
.avg b { font-size: 1.8rem; }
.avg { margin: 0 0 6px; }
.star { display: grid; grid-template-columns: 120px 1fr 44px; align-items: center; gap: 10px; font-size: 0.9rem; }
summary { cursor: pointer; font-weight: 600; color: var(--primary); }
.photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
.photos img { display: block; border-radius: 10px; aspect-ratio: 4 / 3; object-fit: cover; width: 100%; }
</style>
