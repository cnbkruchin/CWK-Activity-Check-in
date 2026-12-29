<template>
  <div class="stack">
    <p v-if="!passers.length" class="alert warn">ไม่มีนักเรียนที่ผ่านเกณฑ์ในรายการที่เลือก</p>
    <template v-else>
      <p v-if="semester && semester.status !== 'closed'" class="alert warn small">ยังไม่ปิดภาคเรียน ชั่วโมงและรายชื่อผู้ผ่านยังเปลี่ยนได้ ควรออกเกียรติบัตรหลัง “ประมวลผลปลายภาค”</p>
      <div class="row">
        <label class="field">แบบเกียรติบัตร
          <select v-model="templateId">
            <option v-if="!templates.length" value="">แบบมาตรฐาน</option>
            <option v-for="t in templates" :key="t.id" :value="t.id">{{ t.name }}{{ t.isDefault ? " (แบบหลัก)" : "" }}</option>
          </select>
        </label>
        <label class="field">วันที่มอบ<input v-model="date" type="date" /></label>
        <RouterLink v-if="canDesign" class="btn sm" to="/t/certificates">ออกแบบ / เปลี่ยนภาพฟอร์ม</RouterLink>
      </div>
      <p v-if="err" class="err">{{ err }}</p>
      <p v-if="assets?.signsHidden" class="alert info small">แบบนี้มีภาพลายเซ็น ซึ่งพิมพ์ได้เฉพาะฝ่ายกิจการนักเรียน ไฟล์ที่คุณพิมพ์จะเว้นช่องไว้ให้ลงนาม</p>
      <template v-if="page">
        <PaperPreview :page="page" :class="{ portrait: template.orientation === 'portrait' }" :label="`ตัวอย่างเกียรติบัตรของ ${current.studentName}`" />
        <div class="row between">
          <button class="btn sm" type="button" :disabled="index === 0" @click="index--">‹ ก่อนหน้า</button>
          <span class="small">ใบที่ {{ index + 1 }} จาก {{ passers.length }} · {{ current.studentName }} {{ classLabel(current.classId) }}</span>
          <button class="btn sm" type="button" :disabled="index >= passers.length - 1" @click="index++">ถัดไป ›</button>
        </div>
      </template>
      <p v-else-if="!err" class="center"><span class="spinner dark"></span></p>
      <div class="row">
        <button class="btn primary" type="button" :disabled="!page || busy" @click="download(passers)">ดาวน์โหลดทั้งหมด {{ passers.length }} ใบ (PDF)</button>
        <button v-if="passers.length > 1" class="btn" type="button" :disabled="!page || busy" @click="download([current])">เฉพาะใบนี้</button>
        <span v-if="busy" class="spinner dark"></span>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import PaperPreview from "./PaperPreview.vue";
import { buildCertificate, certificateData, defaultTemplate, isAwardTemplate } from "../lib/certificate";
import { certificateAssets, loadTemplates } from "../lib/paperAssets";
import { errorText } from "../lib/api";
import { classLabel } from "../lib/labels";
import { hasRole, state } from "../lib/state";
import { dateKey } from "../lib/time";
import { toast } from "../lib/toast";

const props = defineProps({ semester: { type: Object, default: null }, passers: { type: Array, required: true } });

const templates = ref([]);
const templateId = ref("");
const loaded = ref(false);
const date = ref(dateKey());
const index = ref(0);
const assets = shallowRef(null);
const err = ref("");
const busy = ref(false);
const canDesign = hasRole("affairs");

const template = computed(() => templates.value.find((t) => t.id === templateId.value) ?? defaultTemplate());
const current = computed(() => props.passers[Math.min(index.value, props.passers.length - 1)]);
const build = (r) => buildCertificate(template.value, certificateData(r, props.semester, date.value || dateKey(), state.publicSettings.schoolName), assets.value);
const page = computed(() => (assets.value && current.value ? build(current.value) : null));

async function loadAssets() {
  assets.value = null;
  err.value = "";
  const t = template.value;
  try {
    const a = await certificateAssets(t);
    if (t.id === template.value.id) assets.value = a;
  } catch (e) {
    err.value = errorText(e);
  }
}

async function download(list) {
  busy.value = true;
  try {
    const { papersPdf } = await import("../lib/reports");
    const who = list.length === 1 ? `-${list[0].studentId}` : "";
    await papersPdf(list.map(build), `เกียรติบัตร-${props.semester?.id ?? ""}${who}.pdf`);
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = false;
}

watch(() => props.passers, () => (index.value = 0));
watch([templateId, loaded], () => loaded.value && loadAssets());
onMounted(async () => {
  try {
    templates.value = (await loadTemplates()).filter((t) => !isAwardTemplate(t)); // แบบรางวัลใช้ในหน้าคะแนนห้องและรางวัล
    templateId.value = templates.value[0]?.id ?? "";
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loaded.value = true;
});
</script>

<style scoped>
.portrait { max-width: 460px; margin: 0 auto; }
</style>
