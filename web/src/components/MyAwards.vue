<template>
  <section v-if="list.length" class="card awards">
    <h2><AppIcon name="trophy" /> {{ title }}</h2>
    <ul>
      <li v-for="a in shown" :key="a.id">
        <span>
          <strong>{{ a.title }}</strong><br />
          <span class="small">{{ a.kind === "room" ? `ห้อง ${classLabel(a.classId)}` : a.name }}</span>
          <span class="small muted"> · {{ a.semesterLabel }} · เลขที่ {{ a.certNo }}</span>
        </span>
        <button v-if="moduleOn('certificates')" class="btn sm primary" type="button" :disabled="!!busy" @click="download(a)">{{ busy === a.id ? "กำลังสร้างไฟล์…" : "ดาวน์โหลดเกียรติบัตร" }}</button>
      </li>
    </ul>
    <button v-if="list.length > shown.length" class="btn sm ghost" type="button" @click="all = true">ดูทั้งหมด {{ list.length }} รางวัล</button>
  </section>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import AppIcon from "./AppIcon.vue";
import { classAwards, downloadAward, myAwards } from "../lib/awardFiles";
import { errorText } from "../lib/api";
import { classLabel } from "../lib/labels";
import { moduleOn } from "../lib/modules";
import { toast } from "../lib/toast";

const props = defineProps({
  title: { type: String, default: "รางวัลของฉัน" },
  /** แสดงรางวัลของห้องเหล่านี้แทนรางวัลของตนเอง */
  classes: { type: Array, default: null },
  /** รายการที่โหลดมาแล้ว (หน้าประวัติของนักเรียน) */
  items: { type: Array, default: null },
});
const list = ref([]);
const all = ref(false);
const busy = ref("");
const shown = computed(() => (all.value ? list.value : list.value.slice(0, 4)));

async function download(a) {
  busy.value = a.id;
  try {
    await downloadAward(a.id);
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = "";
}
watch(
  () => [props.classes?.join(), props.items],
  async () => (list.value = props.items ?? (await (props.classes ? classAwards(props.classes) : myAwards()))),
  { immediate: true },
);
</script>

<style scoped>
.awards { border: 2px solid #e0b94f; }
h2 { display: flex; align-items: center; gap: 8px; }
h2 :deep(svg) { color: #8a5a00; }
ul { list-style: none; margin: 0; padding: 0; }
li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px; padding: 10px 0; border-top: 1px solid var(--line); }
</style>
