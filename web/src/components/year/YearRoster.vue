<template>
  <section id="roster" class="card stack">
    <h2>นักเรียนใหม่ ม.1 / ม.4 และการจัดห้อง</h2>
    <p class="small">ใช้ไฟล์ Excel ไฟล์เดียวได้ทุกชั้น ระบบแยกให้เองจาก<strong>รหัสนักเรียน</strong></p>
    <ul class="small how">
      <li><strong>รหัสที่มีในระบบแล้ว</strong> (เช่น ม.3 เดิมที่เรียนต่อ ม.4) กรอกแค่ชั้นและห้อง ประวัติเดิมตามไปทั้งหมด</li>
      <li><strong>รหัสที่ยังไม่มี</strong> เป็นนักเรียนใหม่ ต้องมีชื่อ นามสกุล และวันเกิด (เลขบัตรประชาชนใส่หรือไม่ใส่ก็ได้)</li>
      <li>เลขที่เว้นว่างได้ ระบบเรียงให้ · แถวที่ไม่กรอกห้องจะถูกข้าม · นำเข้าซ้ำได้</li>
    </ul>
    <div class="row">
      <button class="btn sm" type="button" @click="download(4)">ไฟล์จัดห้อง ม.4 (มีรายชื่อ ม.3 เดิม)</button>
      <button class="btn sm" type="button" @click="download(1)">ไฟล์ ม.1 ใหม่</button>
      <button class="btn sm" type="button" @click="download(null)">รายชื่อปีใหม่ทุกชั้น</button>
    </div>
    <label class="field">นำเข้าไฟล์ที่กรอกแล้ว<input type="file" accept=".xlsx,.xls,.csv" :disabled="busy" @change="read" /></label>

    <div v-if="file" class="stack box">
      <strong>อ่านได้ {{ file.rows.length }} คน</strong>
      <div class="row">
        <span v-for="c in perRoom" :key="c.c" class="chip">{{ classLabel(c.c) }} · {{ c.n }} คน<template v-if="c.fresh"> (ใหม่ {{ c.fresh }})</template></span>
      </div>
      <p v-if="file.skipped" class="small muted">ข้าม {{ file.skipped }} แถวที่ไม่ได้กรอกห้อง</p>
      <p v-if="file.dateOrder === 'mdy'" class="alert warn small">วันเกิดในไฟล์เป็นแบบเดือน/วัน/ปี ระบบแปลงให้แล้ว ตรวจตัวอย่าง: {{ sample }}</p>
      <div v-if="bad.length" class="alert bad small">
        <strong>อ่านไม่ได้ {{ bad.length }} แถว</strong> จะไม่ถูกเพิ่มเข้าแผน
        <ul><li v-for="r in bad.slice(0, 10)" :key="r.row">แถว {{ r.row }} ({{ r.studentId }}): {{ [r.classError, r.birthError].filter(Boolean).join(" · ") }}</li></ul>
      </div>
      <div class="row">
        <button class="btn primary" type="button" :disabled="busy || !good.length" @click="send">{{ busy ? `กำลังเพิ่ม ${done}/${good.length}…` : `เพิ่มเข้าแผน ${good.length} คน` }}</button>
        <button class="btn ghost" type="button" :disabled="busy" @click="file = null">ยกเลิก</button>
      </div>
    </div>
    <div v-if="report" class="alert small" :class="report.errors.length ? 'warn' : 'ok'" role="status">
      เพิ่มเข้าแผนแล้ว: จัดห้องนักเรียนเดิม {{ report.moved }} คน · นักเรียนใหม่ {{ report.entrants }} คน<template v-if="report.back"> · กลับเข้าเรียน {{ report.back }} คน</template>
      <template v-if="report.renamed.length"><br /><strong>ชื่อไม่ตรงกับในระบบ {{ report.renamed.length }} คน</strong> ตรวจว่ารหัสถูกคน (ระบบใช้ชื่อเดิม)
        <ul><li v-for="r in report.renamed.slice(0, 10)" :key="r.studentId">{{ r.studentId }}: ในระบบ “{{ r.before }}” · ในไฟล์ “{{ r.after }}”</li></ul></template>
      <template v-if="report.errors.length"><br /><strong>เพิ่มไม่ได้ {{ report.errors.length }} แถว</strong>
        <ul><li v-for="e in report.errors.slice(0, 30)" :key="e.row">แถว {{ e.row }}: {{ e.message }}</li></ul></template>
    </div>

    <div v-if="same.length" id="same" class="alert warn stack">
      <strong>อาจเป็นนักเรียนเดิม {{ same.length }} คน</strong>
      <p class="small">ชื่อตรงกับนักเรียนที่มีอยู่แล้ว แต่ใช้รหัสอื่น ถ้าเป็นคนเดียวกันระบบจะใช้รหัสเดิม ประวัติจึงไม่ขาด</p>
      <div v-for="e in same" :key="e.id" class="row between same">
        <span><strong>{{ e.name }}</strong> <span class="small muted">รหัสใหม่ {{ e.id }} → {{ classLabel(e.c2) }}</span><br /><span class="small">ในระบบ: {{ e.same.id }} {{ e.same.name }}{{ e.same.classId ? ` ${classLabel(e.same.classId)}` : "" }}{{ e.same.sure ? " · วันเกิดหรือเลขบัตรตรงกัน" : " · ไม่มีวันเกิดให้เทียบ" }}</span></span>
        <span class="row">
          <button class="btn sm primary" type="button" :disabled="busy" @click="$emit('decide', { id: e.id, decision: 'same' })">คนเดียวกัน ใช้รหัส {{ e.same.id }}</button>
          <button class="btn sm" type="button" :disabled="busy" @click="$emit('decide', { id: e.id, decision: 'new' })">คนละคน</button>
        </span>
      </div>
    </div>

    <details v-if="plan.entrants.length">
      <summary><strong>นักเรียนใหม่ในแผน {{ plan.entrants.length }} คน</strong></summary>
      <div class="table-wrap list">
        <table>
          <thead><tr><th>ห้อง</th><th>เลขที่</th><th>รหัส</th><th>ชื่อ</th><th></th></tr></thead>
          <tbody>
            <tr v-for="e in fresh" :key="e.id">
              <td>{{ classLabel(e.c2) }}</td><td>{{ e.n2 }}</td><td>{{ e.id }}</td>
              <td>{{ e.name }}<span v-if="e.back" class="badge info">กลับเข้าเรียน</span></td>
              <td><button class="btn sm ghost remove" type="button" :disabled="busy" @click="$emit('decide', { id: e.id, decision: 'drop' })">เอาออก</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </section>
</template>

<script setup>
import { computed, ref } from "vue";
import { call, errorText } from "../../lib/api";
import { thaiDate } from "../../lib/birthdate";
import { classLabel, classSort } from "../../lib/labels";
import { ROSTER_HEAD, ROSTER_WIDTHS, rosterRows } from "../../lib/schoolYear";
import { readStudentFile, uploadRow } from "../../lib/studentFile";
import { toast } from "../../lib/toast";

const props = defineProps({ plan: { type: Object, required: true } });
const emit = defineEmits(["decide", "changed"]);
const file = ref(null);
const report = ref(null);
const busy = ref(false);
const done = ref(0);
const isBad = (r) => r.classError || r.birthError;
const good = computed(() => (file.value?.rows ?? []).filter((r) => !isBad(r)));
const bad = computed(() => (file.value?.rows ?? []).filter(isBad));
const known = computed(() => new Set(props.plan.students.map((s) => s.id)));
const perRoom = computed(() => {
  const m = new Map();
  for (const r of good.value) {
    const x = m.get(r.classId) ?? { c: r.classId, n: 0, fresh: 0 };
    x.n++;
    if (!known.value.has(r.studentId)) x.fresh++;
    m.set(r.classId, x);
  }
  return [...m.values()].sort((a, b) => classSort(a.c, b.c));
});
const sample = computed(() => good.value.filter((r) => r.birthDate).slice(0, 3).map((r) => `${r.birthRaw} = ${thaiDate(r.birthDate)}`).join(", "));
const same = computed(() => props.plan.entrants.filter((e) => e.same));
const fresh = computed(() => [...props.plan.entrants].sort((a, b) => classSort(a.c2, b.c2) || a.n2 - b.n2));

async function read(ev) {
  const f = ev.target.files?.[0];
  if (!f) return;
  report.value = null;
  file.value = null;
  try {
    const r = await readStudentFile(f, { roster: true });
    if (!r.rows.length) throw new Error(r.skipped ? "ยังไม่ได้กรอกห้องในไฟล์" : "ไม่พบรายชื่อในไฟล์");
    file.value = r;
  } catch (e) {
    toast(e.message ?? "อ่านไฟล์ไม่สำเร็จ", "bad", 6000);
  }
  ev.target.value = "";
}

async function send() {
  busy.value = true;
  done.value = 0;
  const list = good.value;
  const total = { moved: 0, entrants: 0, back: 0, renamed: [], errors: bad.value.map((r) => ({ row: r.row, message: [r.classError, r.birthError].filter(Boolean).join(" · ") })) };
  try {
    for (let i = 0; i < list.length; i += 300) {
      const r = await call("schoolYearPlan", { op: "roster", from: props.plan.from, rows: list.slice(i, i + 300).map(uploadRow) }, { timeout: 300_000 });
      for (const k of ["moved", "entrants", "back"]) total[k] += r[k];
      total.renamed.push(...r.renamed);
      total.errors.push(...r.errors);
      done.value = Math.min(list.length, i + 300);
    }
    total.errors.sort((a, b) => a.row - b.row);
    file.value = null;
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  report.value = total;
  busy.value = false;
  emit("changed");
}

async function download(only) {
  const rows = rosterRows(props.plan, only);
  const { saveXlsx } = await import("../../lib/reports");
  const name = only ? `ม.${only}` : "ทุกชั้น";
  await saveXlsx([{ name: `${name} ปี ${props.plan.to}`, widths: ROSTER_WIDTHS, rows: [ROSTER_HEAD, ...rows] }], `จัดห้อง ${name} ปีการศึกษา ${props.plan.to}.xlsx`);
}
</script>

<style scoped>
.stack > p { margin: 0; }
.how { margin: 0; padding-left: 20px; }
.box { padding: 12px; border: 1px solid var(--line); border-radius: 12px; }
.same { padding-top: 8px; border-top: 1px solid #f2dca6; }
.list { max-height: 420px; overflow-y: auto; margin-top: 8px; }
summary { cursor: pointer; padding: 6px 0; }
</style>
