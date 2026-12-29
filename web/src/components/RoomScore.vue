<template>
  <component :is="list ? 'section' : 'p'" v-if="mine" :class="list ? 'card' : 'small line'">
    <component :is="list ? 'h2' : 'span'">คะแนนห้อง {{ classLabel(classId) }} <b v-if="!list">{{ scoreText(mine.score) }}</b></component>
    <p v-if="list" class="big">{{ scoreText(mine.score) }} <small class="muted">จาก 100</small></p>
    <span class="small">{{ mine.gradeRank ? `อันดับ ${mine.gradeRank} จาก ${peers.length} ห้องของ ม.${mine.grade}` : OUT_LABEL.few }}</span>
    <template v-if="list">
      <dl>
        <div v-for="(label, k) in METRICS.room" :key="k"><dt>{{ label }}</dt><dd>{{ mine.parts[k] == null ? "-" : `${scoreText(mine.parts[k])}%` }}</dd></div>
      </dl>
      <details v-if="peers.length > 1">
        <summary>อันดับห้องใน ม.{{ mine.grade }}</summary>
        <ol><li v-for="r in peers" :key="r.id" :class="{ me: r.id === classId }"><span>{{ r.gradeRank }}. {{ r.name }}</span><span>{{ scoreText(r.score) }}</span></li></ol>
      </details>
    </template>
  </component>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { roomScores } from "../lib/awardFiles";
import { METRICS, OUT_LABEL, scoreText } from "../lib/awards";
import { classLabel } from "../lib/labels";

// list = การ์ดเต็ม (นักเรียน) · ไม่ระบุ = บรรทัดเดียว (ในการ์ดห้องของครู)
const props = defineProps({ classId: { type: String, required: true }, semesterId: { type: String, required: true }, list: Boolean });
const rows = ref([]);
const mine = computed(() => rows.value.find((r) => r.id === props.classId));
const peers = computed(() => rows.value.filter((r) => r.grade === mine.value?.grade && r.gradeRank).sort((a, b) => a.gradeRank - b.gradeRank));
watch(
  () => props.semesterId,
  async (id) => (rows.value = (await roomScores(id))?.rows ?? []),
  { immediate: true },
);
</script>

<style scoped>
.line { margin: 0; }
.line > span:first-child { font-weight: 600; margin-right: 6px; }
.big { margin: 0; }
dl { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 10px 0 0; }
dt { font-size: 0.8rem; color: var(--muted); }
dd { margin: 0; font-weight: 700; }
details { margin-top: 10px; }
summary { cursor: pointer; color: var(--primary); font-weight: 600; }
ol { list-style: none; margin: 6px 0 0; padding: 0; }
ol li { display: flex; justify-content: space-between; padding: 5px 8px; border-bottom: 1px solid var(--line); }
.me { background: var(--info-bg); font-weight: 700; }
</style>
