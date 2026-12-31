<template>
  <div>
    <section class="card">
      <h2>กติกาที่ใช้กับทุกประเภท</h2>
      <ul>
        <li>คะแนนเต็ม 100 ระบบคิดจากการร่วมกิจกรรมที่บันทึกไว้ ใช้สูตรเดียวกันทุกคน</li>
        <li>นับตลอดภาคเรียน จัดอันดับเมื่อห้องหรือนักเรียนมีกิจกรรมครบ {{ rules.minActivities }} กิจกรรม และเสนอชื่อเมื่อได้ตั้งแต่ {{ scoreText(rules.minScore) }} คะแนน</li>
        <li>ผู้ที่ลาและได้รับอนุมัติไม่เสียคะแนน · นักเรียนที่มีบันทึกทุจริตหรือไม่ผ่านเกณฑ์ชั่วโมงไม่ได้รับการเสนอชื่อ</li>
        <li>ระบบเสนอชื่อตามคะแนน ครูที่ปรึกษาให้ความเห็นต่อนักเรียนในห้อง แล้วฝ่ายกิจการนักเรียนเป็นผู้อนุมัติ โดยอนุมัติให้ตนเองไม่ได้</li>
        <li>เกียรติบัตรทุกใบมีเลขที่ในทะเบียนคุม พร้อม QR และรหัสสำหรับ<RouterLink to="/verify">ตรวจสอบว่าเป็นของจริง</RouterLink></li>
        <li v-if="isStudent && moduleOn('leaves')">คะแนนไม่ถูกต้อง เช่น มาแล้วแต่ไม่มีชื่อ <RouterLink to="/s/requests">ยื่นคำร้อง</RouterLink>ได้</li>
        <li v-if="since" class="muted">ข้อร่วมประเมิน ครูอยู่ร่วมกิจกรรม และรายงาน นับเฉพาะกิจกรรมที่จัดตั้งแต่ {{ thaiDate(since) }} ซึ่งเป็นวันที่เริ่มใช้</li>
      </ul>
    </section>
    <div class="cols">
      <section v-for="k in KINDS" :key="k" class="card">
        <h2>{{ AWARD_LABEL[k] }}</h2>
        <p class="small muted">{{ SCOPE_LABEL[rules.quota[k].scope] }} {{ rules.quota[k].count }} {{ KIND_UNIT[k] }}</p>
        <ul class="weights">
          <li v-for="[m, label, w] in usedMetrics(rules, k)" :key="m">
            <b>{{ w }}</b><span><strong>{{ label }}</strong><small class="muted">{{ hint(k, m) }}</small></span>
          </li>
        </ul>
        <p class="small"><strong>คะแนนเท่ากัน</strong> ดูตามลำดับ: {{ TIEBREAKS[k].join(" → ") }}</p>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue";
import { AWARD_LABEL, KIND_UNIT, KINDS, METRIC_HINT, SCOPE_LABEL, scoreText, TIEBREAKS, usedMetrics } from "../lib/awards";
import { moduleOn } from "../lib/modules";
import { hasRole } from "../lib/state";
import { thaiDate } from "../lib/time";

const props = defineProps({ rules: { type: Object, required: true }, /** เริ่มเก็บข้อมูลของข้อใหม่เมื่อใด (ms) */ since: { type: Number, default: null } });
const isStudent = computed(() => hasRole("student"));
const hint = (k, m) => (k === "room" && m === "steady" ? `ร้อยละของกิจกรรมที่ห้องมาร่วมตั้งแต่ร้อยละ ${props.rules.steadyPercent} ขึ้นไป` : METRIC_HINT[k][m]);
</script>

<style scoped>
section > ul:not(.weights) { margin: 0; padding-left: 20px; display: grid; gap: 6px; }
.weights { list-style: none; margin: 0 0 12px; padding: 0; }
.weights li { display: grid; grid-template-columns: 46px 1fr; gap: 10px; padding: 8px 0; border-top: 1px solid var(--line); }
.weights b { display: grid; place-items: center; align-self: start; min-height: 34px; border-radius: 9px; background: #efe7f7; color: var(--primary); }
.weights span { display: grid; line-height: 1.4; }
h2 + p { margin: -6px 0 10px; }
</style>
