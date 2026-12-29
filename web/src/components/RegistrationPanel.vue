<template>
  <div>
    <div class="tiles">
      <button v-for="k in tiles" :key="k.id" type="button" class="kpi" :class="{ on: show === k.id }" :aria-pressed="show === k.id" @click="show = k.id">
        <span class="l"><i v-if="k.dot" :style="{ background: k.dot }"></i>{{ k.label }}</span>
        <span class="v">{{ k.n.toLocaleString("th-TH") }}</span>
        <span class="l">{{ k.note }}</span>
      </button>
    </div>
    <RegisterMeter :totals="t" class="share" />

    <slot />

    <section class="card">
      <div class="row between">
        <h2>{{ current.label }} <span class="muted">({{ rows.length.toLocaleString("th-TH") }} คน)</span></h2>
        <button class="btn sm" type="button" :disabled="!students.length || busy" @click="exportXlsx">Excel</button>
      </div>
      <p v-if="!rows.length" class="muted">{{ show === "follow" ? "ไม่มีนักเรียนที่ต้องติดตาม" : "ไม่มีรายชื่อในสถานะนี้" }}</p>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th v-if="manyClasses">ห้อง</th><th>เลขที่</th><th>ชื่อ</th><th>สถานะ</th></tr></thead>
          <tbody>
            <tr v-for="s in rows.slice(0, limit)" :key="s.studentId">
              <td v-if="manyClasses" class="nowrap">{{ classLabel(s.classId) }}</td>
              <td>{{ s.number }}</td>
              <td>{{ s.fullName }}<div class="small muted">{{ s.studentId }}</div></td>
              <td>
                <RouterLink v-if="facesLink && regState(s) === 'pending'" class="badge warn" :to="`/t/class/${s.classId}?tab=faces`">{{ REG_LABEL.pending }}</RouterLink>
                <span v-else class="badge" :class="REG_CLASS[regState(s)]">{{ REG_LABEL[regState(s)] }}</span>
                <div class="small muted">{{ regNote(s) }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <button v-if="rows.length > limit" class="btn block" type="button" @click="limit += 200">แสดงเพิ่ม (อีก {{ (rows.length - limit).toLocaleString("th-TH") }} คน)</button>
    </section>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import RegisterMeter from "./RegisterMeter.vue";
import { classLabel } from "../lib/labels";
import { needsFollow, REG_CLASS, REG_LABEL, regNote, regSheets, regState, regTally } from "../lib/registration";
import { errorText } from "../lib/api";
import { toast } from "../lib/toast";

const props = defineProps({
  students: { type: Array, required: true },
  /** ชื่อครูที่ปรึกษารายห้อง สำหรับไฟล์ Excel */
  advisors: { type: Object, default: () => ({}) },
  filename: { type: String, required: true },
  /** ผู้ใช้เปิดหน้าอนุมัติใบหน้าของห้องได้ */
  facesLink: Boolean,
});

const show = ref("follow");
const limit = ref(100);
const busy = ref(false);
const t = computed(() => regTally(props.students));
const manyClasses = computed(() => new Set(props.students.map((s) => s.classId)).size > 1);
const tiles = computed(() => {
  const v = t.value;
  const pct = (n) => (n == null ? "" : `${n}%`);
  return [
    { id: "all", label: "นักเรียนทั้งหมด", n: v.total, note: "" },
    { id: "registered", label: "ลงทะเบียนแล้ว", n: v.registered, note: pct(v.registeredPercent) },
    { id: "none", label: "ยังไม่ลงทะเบียน", n: v.none, note: "", dot: "#9c9c9c" },
    { id: "declined", label: "ไม่ยินยอม", n: v.declined, note: "ใช้บัตร QR ไม่ต้องติดตาม", dot: "#8fb4dd" },
    { id: "approved", label: "ครูอนุมัติแล้ว", n: v.approved, note: pct(v.approvedPercent), dot: "#0aac23" },
    { id: "pending", label: "รอครูอนุมัติ", n: v.pending, note: "ครูที่ปรึกษาต้องตรวจ", dot: "#fbb315" },
    { id: "rejected", label: "ไม่อนุมัติ", n: v.rejected, note: "ต้องลงทะเบียนใหม่", dot: "#dc3c3d" },
    { id: "follow", label: "ต้องติดตาม", n: v.follow, note: "ยังไม่ลงทะเบียน + ไม่อนุมัติ" },
  ];
});
const current = computed(() => tiles.value.find((x) => x.id === show.value));
const IN = {
  all: () => true,
  registered: (s) => ["approved", "pending", "rejected"].includes(regState(s)),
  follow: needsFollow,
};
const rows = computed(() => props.students.filter(IN[show.value] ?? ((s) => regState(s) === show.value)));
watch([show, () => props.students], () => (limit.value = 100));

async function exportXlsx() {
  busy.value = true;
  try {
    const { saveXlsx } = await import("../lib/reports");
    await saveXlsx(regSheets(props.students, props.advisors), props.filename);
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}
</script>

<style scoped>
.tiles { display: grid; gap: 10px; grid-template-columns: repeat(2, 1fr); margin-bottom: 10px; }
@media (min-width: 720px) { .tiles { grid-template-columns: repeat(4, 1fr); } }
.tiles .kpi { display: grid; gap: 2px; align-content: start; border: 2px solid transparent; font: inherit; color: inherit; text-align: left; cursor: pointer; padding: 12px; }
.tiles .kpi.on { border-color: var(--primary); }
.tiles .kpi:focus-visible { outline: 3px solid color-mix(in srgb, var(--primary) 35%, transparent); }
.tiles .l { display: flex; align-items: center; gap: 6px; }
.tiles i { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.share { margin-bottom: 14px; }
.nowrap { white-space: nowrap; }
.badge { text-decoration: none; }
</style>
