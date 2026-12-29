<template>
  <section class="card">
    <h2>{{ title }}</h2>
    <p v-if="!data" class="muted">{{ emptyText }}</p>
    <template v-else>
      <p class="score"><b>{{ scoreText(row.score) }}</b><small class="muted">จาก 100</small></p>
      <p v-for="r in ranks" :key="r.label" class="rank"><strong>อันดับ {{ r.rank }}</strong> จาก {{ r.count }} {{ r.label }}<span v-if="r.best > row.score" class="muted"> · สูงสุดตอนนี้ {{ scoreText(r.best) }}</span></p>
      <p v-if="row.out" class="small muted">{{ OUT_LABEL[row.out] }}</p>
      <ul class="parts">
        <li v-for="[m, label, w] in usedMetrics(rules, kind)" :key="m">
          <span class="row between"><span><strong>{{ label }}</strong> <small class="muted">น้ำหนัก {{ w }}</small></span><b>{{ row.parts[m] == null ? "ยังไม่มีข้อมูล" : `${scoreText(row.parts[m])}%` }}</b></span>
          <span class="progress"><span :style="{ width: `${row.parts[m] ?? 0}%` }"></span></span>
          <small v-if="countOf(m)" class="muted">{{ countOf(m) }}</small>
        </li>
      </ul>
      <div v-if="open && gains.length" class="alert info tips">
        <strong>ทำอะไรแล้วคะแนนเพิ่ม</strong>
        <ul><li v-for="g in gains" :key="g.key">{{ TIPS[kind][g.key] }} <small class="muted">({{ METRICS[kind][g.key] }} เพิ่มได้อีกไม่เกิน {{ scoreText(g.gain) }})</small></li></ul>
      </div>
      <p v-else-if="open" class="ok-text small">ได้คะแนนเต็มทุกข้อ รักษาไว้ให้ถึงปลายภาคเรียน</p>
    </template>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { METRICS, OUT_LABEL, scoreText, usedMetrics } from "../lib/awards";
import { ADVISOR_TIP, gainsOf, ORGANIZER_TIP, STUDENT_TIP } from "../lib/contest";

const TIPS = { student: STUDENT_TIP, advisor: ADVISOR_TIP, organizer: ORGANIZER_TIP };
const props = defineProps({
  kind: { type: String, required: true },
  title: { type: String, required: true },
  /** { row, of } จาก getContest · null = ยังไม่มีคะแนน */
  data: { type: Object, default: null },
  rules: { type: Object, required: true },
  emptyText: { type: String, default: "ยังไม่มีคะแนน คะแนนเริ่มแสดงหลังกิจกรรมแรกปิดและสรุปผลแล้ว" },
  /** ภาคเรียนยังเปิดอยู่ คะแนนยังเพิ่มได้ */
  open: Boolean,
});
const row = computed(() => props.data.row);
const ranks = computed(() => {
  const of = props.data.of;
  const list = { student: [["classRank", "class", "คนในห้อง"], ["gradeRank", "grade", "คนในระดับชั้น"]], advisor: [["gradeRank", "grade", "คนในระดับชั้นเดียวกัน"]], organizer: [["rank", "school", "คน"]] }[props.kind];
  return list.filter(([k]) => row.value[k]).map(([k, g, label]) => ({ label, rank: row.value[k], count: of[g].count, best: of[g].best }));
});
const gains = computed(() => gainsOf(row.value, props.rules.weights[props.kind]).slice(0, 3));
/** จำนวนครั้งที่ใช้คิดร้อยละของข้อนั้น */
function countOf(m) {
  const r = row.value;
  const text = {
    student: { full: `อยู่ครบ ${r.done} จาก ${r.acts} กิจกรรม`, review: r.toRate ? `ประเมินแล้ว ${r.rated} จาก ${r.toRate} กิจกรรม` : "", join: `มา ${r.came} จาก ${r.acts} กิจกรรม`, onTime: `ตรงเวลา ${r.onTime} จาก ${r.acts} กิจกรรม`, points: `${r.points} คะแนน` },
    advisor: { present: r.duty ? `อยู่ร่วม ${r.present} จาก ${r.duty} กิจกรรม` : "" },
    organizer: { load: `${r.acts} กิจกรรม`, report: r.toReport ? `ส่งแล้ว ${r.reports} จาก ${r.toReport} กิจกรรม` : "", photo: `ส่งแล้ว ${r.photos} จาก ${r.acts} กิจกรรม`, rating: r.raters ? `ผู้ประเมิน ${r.raters} คน` : "" },
  };
  return text[props.kind][m] ?? "";
}
</script>

<style scoped>
.score { display: flex; align-items: baseline; gap: 8px; margin: 0; }
.score b { font-size: 2.4rem; line-height: 1.1; }
.rank { margin: 4px 0; }
.parts { list-style: none; margin: 14px 0; padding: 0; display: grid; gap: 12px; }
.parts li { display: grid; gap: 4px; }
.tips { margin: 0; }
.tips ul { margin: 6px 0 0; padding-left: 20px; display: grid; gap: 4px; }
</style>
