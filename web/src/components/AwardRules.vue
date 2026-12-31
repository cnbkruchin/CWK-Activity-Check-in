<template>
  <form class="stack" @submit.prevent="save">
    <p class="alert info small">
      คะแนนเต็ม 100 ทุกประเภท = ผลรวมของ (ร้อยละแต่ละข้อ × น้ำหนัก) ข้อที่ยังไม่มีข้อมูลจะไม่นำมาคิด · ระบบเสนอชื่อตามจำนวนรางวัลเท่านั้น ผู้อนุมัติคือฝ่ายกิจการนักเรียน นักเรียนและครูเห็นเกณฑ์นี้ในหน้า “การประกวดดีเด่น”<template v-if="!canManage"> · หน้านี้แก้ไขได้เฉพาะฝ่ายกิจการนักเรียนและผู้ดูแลระบบ</template>
    </p>
    <div v-if="canManage && old.length" class="alert warn small stack">
      <span><strong>มีข้อประเมินใหม่ที่ยังไม่ได้ใช้</strong> น้ำหนักที่โรงเรียนตั้งไว้เองยังใช้ตามเดิม ข้อใหม่ของ{{ old.map((k) => AWARD_LABEL[k]).join(" และ") }}จึงมีน้ำหนัก 0</span>
      <div><button class="btn sm" type="button" :disabled="busy" @click="useNew">ใช้น้ำหนักแนะนำชุดใหม่</button> <span class="muted">ยังไม่บันทึกจนกว่าจะกดบันทึกด้านล่าง</span></div>
    </div>
    <p v-if="closed.length" class="alert info small">โรงเรียนปิดใช้งาน {{ closed.join(" และ ") }} อยู่ ข้อที่ใช้ข้อมูลนี้ไม่นำมาคิดคะแนน</p>
    <fieldset class="card plain" :disabled="!canManage || busy">
      <h2>เกณฑ์ทั่วไป</h2>
      <div class="grid-3">
        <label class="field">จัดอันดับเมื่อมีกิจกรรมอย่างน้อย<input v-model.number="f.minActivities" type="number" min="1" max="50" required /></label>
        <label class="field">ห้องมาร่วมถึงร้อยละเท่าใดจึงนับว่าสม่ำเสมอ<input v-model.number="f.steadyPercent" type="number" min="1" max="100" required /></label>
        <label class="field">คะแนนขั้นต่ำที่เสนอชื่อ<input v-model.number="f.minScore" type="number" min="0" max="100" step="0.01" required /></label>
      </div>
    </fieldset>
    <div class="cols">
      <fieldset v-for="k in KINDS" :key="k" class="card plain" :disabled="!canManage || busy">
        <h2>{{ AWARD_LABEL[k] }}</h2>
        <label class="field">ชื่อรางวัลบนเกียรติบัตร<input v-model="f.titles[k]" maxlength="120" required /></label>
        <div class="quota">
          <label class="field">คัดเลือก
            <select v-model="f.quota[k].scope"><option v-for="s in SCOPES[k]" :key="s" :value="s">{{ SCOPE_LABEL[s] }}</option></select>
          </label>
          <label class="field">จำนวน ({{ KIND_UNIT[k] }})<input v-model.number="f.quota[k].count" type="number" min="1" max="50" required /></label>
        </div>
        <table>
          <thead><tr><th>ข้อที่ใช้คิดคะแนน</th><th class="right">น้ำหนัก</th></tr></thead>
          <tbody>
            <tr v-for="(label, m) in METRICS[k]" :key="m">
              <td><strong>{{ label }}</strong><div class="small muted">{{ METRIC_HINT[k][m] }}</div></td>
              <td class="w"><input v-model.number="f.weights[k][m]" type="number" min="0" max="100" step="0.01" required :aria-label="`น้ำหนัก ${label}`" /></td>
            </tr>
            <tr><td>รวม</td><td class="right" :class="weightSum(f.weights[k]) === 100 ? 'ok-text' : 'err'">{{ weightSum(f.weights[k]) }}</td></tr>
          </tbody>
        </table>
        <p class="small muted">คะแนนเท่ากัน ดูตามลำดับ: {{ TIEBREAKS[k].join(" → ") }}</p>
      </fieldset>
    </div>
    <template v-if="canManage">
      <p v-if="bad.length" class="alert bad small">น้ำหนักต้องรวมกันได้ 100: {{ bad.join(" · ") }}</p>
      <div class="row">
        <button class="btn primary" :disabled="busy || !ready || !!bad.length">{{ busy ? "กำลังคิดคะแนนใหม่…" : "บันทึกเกณฑ์และคิดคะแนนใหม่" }}</button>
        <button class="btn" type="button" :disabled="busy" @click="f = rulesOf()">คืนค่าเริ่มต้น</button>
      </div>
      <p class="small muted">รางวัลที่อนุมัติไปแล้วไม่เปลี่ยนตามเกณฑ์ใหม่</p>
    </template>
  </form>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { AWARD_LABEL, DEFAULT_RULES, KIND_UNIT, KINDS, METRIC_HINT, METRICS, oldRuleKinds, rulesOf, SCOPE_LABEL, SCOPES, TIEBREAKS, weightSum } from "../lib/awards";
import { call, errorText } from "../lib/api";
import { MODULES } from "../lib/moduleList";
import { moduleOn } from "../lib/modules";
import { toast } from "../lib/toast";

const props = defineProps({ rules: { type: Object, default: null }, semesterId: { type: String, required: true }, canManage: Boolean, ready: Boolean });
const emit = defineEmits(["saved"]);
const closed = computed(() => ["face", "followUp"].filter((m) => !moduleOn(m)).map((m) => `“${MODULES[m].label}”`));
const f = ref(rulesOf(props.rules));
const busy = ref(false);
const old = computed(() => oldRuleKinds(props.rules).filter((k) => Object.keys(METRICS[k]).some((m) => props.rules.weights[k][m] === undefined && !f.value.weights[k][m])));
const useNew = () => oldRuleKinds(props.rules).forEach((k) => (f.value.weights[k] = { ...DEFAULT_RULES.weights[k] }));
const bad = computed(() => KINDS.filter((k) => weightSum(f.value.weights[k]) !== 100).map((k) => `${AWARD_LABEL[k]} (${weightSum(f.value.weights[k])})`));
watch(() => props.rules, (r) => (f.value = rulesOf(r)));

async function save() {
  busy.value = true;
  try {
    await call("saveAwardRules", { rules: f.value, semesterId: props.semesterId }, { timeout: 540_000 });
    toast("บันทึกเกณฑ์และคิดคะแนนใหม่แล้ว", "ok");
    emit("saved");
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = false;
}
</script>

<style scoped>
.plain { border: 0; display: grid; gap: 12px; min-width: 0; }
.quota { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.grid-3 { align-items: end; }
.w { width: 96px; }
.w input { text-align: right; }
</style>
