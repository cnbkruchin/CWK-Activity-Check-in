<template>
  <component :is="list ? 'section' : 'p'" v-if="mine" :class="list ? 'card' : 'small line'">
    <template v-if="list">
      <div class="row between">
        <h2>คะแนนห้อง {{ classLabel(classId) }}</h2>
        <LiveTag v-if="mine.live.length" />
      </div>
      <p class="score">
        <b>{{ scoreText(mine.score) }}</b><small class="muted">จาก 100</small>
        <span>{{ rankText }} <RankMove :move="mine.move" /></span>
      </p>
      <p v-if="mine.early" class="small muted">ยังไม่ครบ {{ board.rules.minActivities }} กิจกรรม อันดับนี้เป็นอันดับชั่วคราว</p>
      <p v-for="n in mine.live" :key="n.id" class="now small"><strong>{{ n.name }}</strong> · ห้องเรามาแล้ว {{ n.a }} จาก {{ n.e }} คน</p>
      <dl>
        <div v-for="[k, label] in usedMetrics(board.rules, 'room')" :key="k"><dt>{{ label }}</dt><dd>{{ mine.parts[k] == null ? "-" : `${scoreText(mine.parts[k])}%` }}</dd></div>
      </dl>
      <p v-if="gain" class="small tip">เพิ่มได้อีกมากที่สุดจาก “{{ METRICS.room[gain.key] }}”: {{ ROOM_TIP[gain.key] }}</p>
      <RouterLink class="btn sm" to="/s/contest">ดูกระดานคะแนนทุกห้อง</RouterLink>
    </template>
    <template v-else>
      <span>คะแนนห้อง <b>{{ scoreText(mine.score) }}</b> · {{ rankText }} <RankMove :move="mine.move" /></span>
      <span v-for="n in mine.live" :key="n.id" class="now"><LiveTag /> มาแล้ว {{ n.a }}/{{ n.e }} คน</span>
    </template>
  </component>
</template>

<script setup>
import { computed } from "vue";
import LiveTag from "./LiveTag.vue";
import RankMove from "./RankMove.vue";
import { METRICS, OUT_LABEL, scoreText, usedMetrics } from "../lib/awards";
import { gainsOf, ROOM_TIP } from "../lib/contest";
import { classLabel } from "../lib/labels";
import { useRoomBoard } from "../lib/liveBoard";

// list = การ์ดเต็ม (นักเรียน) · ไม่ระบุ = บรรทัดเดียว (ในการ์ดห้องของครู)
const props = defineProps({ classId: { type: String, required: true }, semesterId: { type: String, required: true }, list: Boolean });
const { board } = useRoomBoard(() => props.semesterId);
const mine = computed(() => board.value?.rows.find((r) => r.id === props.classId));
const peers = computed(() => board.value?.rows.filter((r) => r.grade === mine.value?.grade && r.gradeRank).length ?? 0);
const rankText = computed(() => (mine.value.gradeRank ? `อันดับ ${mine.value.gradeRank} จาก ${peers.value} ห้องของ ม.${mine.value.grade}` : OUT_LABEL.few));
const gain = computed(() => gainsOf(mine.value, board.value.rules.weights.room)[0]);
</script>

<style scoped>
.line { display: grid; gap: 2px; margin: 0; }
.line b { font-size: 1.05rem; }
.score { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; margin: 0 0 4px; }
.score b { font-size: 2rem; line-height: 1.1; }
.score span { font-weight: 600; }
.now { margin: 6px 0 0; }
dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(76px, 1fr)); gap: 6px; margin: 10px 0 0; }
dt { font-size: 0.8rem; color: var(--muted); }
dd { margin: 0; font-weight: 700; }
.tip { margin: 10px 0; }
dl + .btn { margin-top: 10px; }
</style>
