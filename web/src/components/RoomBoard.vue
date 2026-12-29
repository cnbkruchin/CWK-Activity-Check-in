<template>
  <div>
    <section v-for="n in board?.running ?? []" :key="n.id" class="card running">
      <LiveTag />
      <div><strong>{{ n.name }}</strong><span class="small muted">{{ PHASE_LABEL[n.phase] }}<template v-if="n.phase === 'in'"> · ปิดเช็กอิน {{ thaiTime(n.inUntil) }}</template><template v-else-if="n.phase === 'on'"> · เช็กเอาต์ได้ถึง {{ thaiTime(n.outUntil) }}</template> · มาแล้ว {{ total(n, "a") }} จาก {{ total(n, "e") }} คน</span></div>
    </section>

    <section class="card">
      <div class="row between">
        <h2>อันดับห้อง</h2>
        <div class="tabs flat" role="group" aria-label="ระดับชั้น">
          <button v-for="g in grades" :key="g" type="button" :class="{ active: grade === g }" @click="grade = g">ม.{{ g }}</button>
          <button v-if="grades.length > 1" type="button" :class="{ active: grade === 0 }" @click="grade = 0">ทุกชั้น</button>
        </div>
      </div>
      <div v-if="!board" class="skeleton tall"></div>
      <p v-else-if="!board.rows.length" class="muted">ยังไม่มีคะแนนของภาคเรียนนี้ คะแนนเริ่มนับตั้งแต่กิจกรรมแรก</p>
      <template v-else>
        <p class="small muted">{{ school ? "จัดอันดับรวมทั้งโรงเรียน" : "จัดอันดับแยกตามระดับชั้น" }} · คิดเป็นร้อยละ ห้องใหญ่และห้องเล็กจึงแข่งกันได้เท่ากัน · แตะที่ห้องเพื่อดูรายละเอียด</p>
        <template v-for="g in groups" :key="g.key">
          <h3 v-if="groups.length > 1">ม.{{ g.key }}</h3>
          <p v-if="g.rows.every((r) => r.early)" class="small muted">ยังไม่มีห้องที่ครบ {{ board.rules.minActivities }} กิจกรรม อันดับตอนนี้เป็นอันดับชั่วคราว</p>
          <TransitionGroup name="slide" tag="ol" class="board">
            <li v-for="r in g.rows" :key="r.id" :class="{ me: mine.includes(r.id) }">
              <button type="button" :aria-expanded="open === r.id" @click="open = open === r.id ? '' : r.id">
                <span class="rank" :class="`r${rankIn(r)}`">{{ rankIn(r) ?? "-" }}</span>
                <span class="room"><strong>{{ r.name }}</strong><small v-if="mine.includes(r.id)">ห้องของฉัน</small><RankMove v-if="!school" :move="r.move" /></span>
                <span class="track"><i :style="{ width: `${r.score}%` }"></i></span>
                <b>{{ scoreText(r.score) }}</b>
              </button>
              <p v-for="n in r.live" :key="n.id" class="small now"><LiveTag /> {{ n.name }} · มาแล้ว {{ n.a }}/{{ n.e }} คน</p>
              <dl v-if="open === r.id" class="more">
                <div v-for="[k, label, w] in usedMetrics(board.rules, 'room')" :key="k">
                  <dt>{{ label }} <small class="muted">น้ำหนัก {{ w }}</small></dt>
                  <dd>{{ r.parts[k] == null ? "-" : `${scoreText(r.parts[k])}%` }}</dd>
                </div>
                <p class="small muted">{{ r.acts }} กิจกรรม เข้าร่วมดี {{ r.goodActs }}<template v-if="r.early"> · ยังไม่ครบ {{ board.rules.minActivities }} กิจกรรม</template></p>
              </dl>
            </li>
          </TransitionGroup>
        </template>
        <p class="small muted">ระหว่างเปิดเช็กอิน คนที่ยังไม่มายังไม่ถูกหักคะแนน เมื่อปิดเช็กอินแล้วจึงนับเป็นไม่มา ผู้ที่ลาและได้รับอนุมัติไม่นำมาคิด<template v-if="base?.updatedAt"> · สรุปล่าสุด {{ thaiDateTime(base.updatedAt) }}</template></p>
      </template>
    </section>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import LiveTag from "./LiveTag.vue";
import RankMove from "./RankMove.vue";
import { scoreText, usedMetrics } from "../lib/awards";
import { PHASE_LABEL } from "../lib/contest";
import { useRoomBoard } from "../lib/liveBoard";
import { thaiDateTime, thaiTime } from "../lib/time";

const props = defineProps({
  semesterId: { type: String, required: true },
  /** ห้องของผู้ใช้ (เน้นสีและเปิดระดับชั้นของห้องนี้ก่อน) */
  mine: { type: Array, default: () => [] },
});
const { board, base } = useRoomBoard(() => props.semesterId);
const open = ref("");
const grade = ref(null);
const school = computed(() => board.value?.rules.quota.room.scope === "school");
const grades = computed(() => [...new Set((board.value?.rows ?? []).map((r) => r.grade))].sort());
const rankIn = (r) => (school.value ? r.rank : r.gradeRank);
const groups = computed(() => {
  const rows = (board.value?.rows ?? []).filter((r) => !grade.value || r.grade === grade.value);
  if (school.value) return [{ key: 0, rows: [...rows].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.score - a.score) }];
  return grades.value.map((g) => ({ key: g, rows: rows.filter((r) => r.grade === g) })).filter((g) => g.rows.length);
});
const total = (n, k) => Object.values(n.per).reduce((s, c) => s + (c[k] ?? 0), 0).toLocaleString("th-TH");
// เปิดระดับชั้นของห้องตนเองก่อน · แข่งรวมทั้งโรงเรียนแสดงทุกชั้น
watch(
  grades,
  (list) => {
    if (grade.value !== null || !list.length) return;
    const own = Number(props.mine[0]?.[1]);
    grade.value = school.value ? 0 : list.includes(own) ? own : list[0];
  },
  { immediate: true },
);
</script>

<style scoped>
.running { display: flex; align-items: flex-start; gap: 10px; padding: 12px 16px; }
.running div { display: grid; }
.tabs.flat { margin: 0; }
.board { list-style: none; margin: 8px 0 16px; padding: 0; }
.board li { border-top: 1px solid var(--line); background: var(--card); }
.board li.me { background: var(--info-bg); border-radius: 10px; }
.board button { display: grid; grid-template-columns: 34px minmax(92px, auto) 1fr 58px; align-items: center; gap: 10px; width: 100%; min-height: 50px; padding: 8px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.rank { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: var(--bg); font-weight: 700; }
.r1 { background: #f5c518; color: #3a2c00; }
.r2 { background: #cfd3da; color: #23262b; }
.r3 { background: #e2a873; color: #3a1f06; }
.room { display: grid; line-height: 1.3; }
.room small { color: var(--info); font-weight: 600; }
.track { height: 12px; border-radius: 6px; background: var(--line); overflow: hidden; }
.track i { display: block; height: 100%; border-radius: 0 6px 6px 0; background: var(--primary); transition: width 0.6s; }
.board b { text-align: right; font-variant-numeric: tabular-nums; }
.now { margin: 0; padding: 0 8px 8px 52px; }
.more { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; margin: 0; padding: 4px 8px 12px 52px; }
.more dt { font-size: 0.88rem; }
.more dd { margin: 0; font-weight: 700; }
.more p { grid-column: 1 / -1; margin: 0; }
.slide-move { transition: transform 0.6s; }
@media (max-width: 480px) { .now, .more { padding-left: 8px; } .board button { grid-template-columns: 34px minmax(84px, auto) 1fr 52px; gap: 8px; } }
@media (prefers-reduced-motion: reduce) { .slide-move, .track i { transition: none; } }
</style>
