<template>
  <section id="students" class="card stack">
    <div class="row between">
      <h2>นักเรียนปัจจุบัน</h2>
      <input v-model.trim="q" class="find" type="search" placeholder="ค้นหาชื่อหรือรหัส" aria-label="ค้นหานักเรียน" />
    </div>
    <div class="tabs" role="tablist" aria-label="ระดับชั้น">
      <button v-for="g in grades" :key="g" type="button" :class="{ active: !q && !kind && grade === g }" @click="show({ grade: g })">ม.{{ g }}</button>
      <template v-for="(k, id) in KINDS" :key="id">
        <button v-if="id !== 'up' && counts[id]" type="button" :class="{ active: !q && kind === id }" @click="show({ kind: id })">{{ k.label }} ({{ counts[id] }})</button>
      </template>
    </div>

    <template v-if="!q && !kind && !room">
      <p class="small muted">{{ HINT[grade] ?? HINT.other }} · กดห้องเพื่อแก้รายคน</p>
      <ul class="rooms">
        <li v-for="r in rooms" :key="r.c">
          <button type="button" @click="room = r.c">
            <strong>{{ classLabel(r.c) }}</strong>
            <small class="muted">{{ r.n }} คน</small>
            <span class="to"><span v-for="t in r.to" :key="t.key" class="badge" :class="KINDS[t.kind].cls">→ {{ t.label }} · {{ t.n }}</span></span>
          </button>
        </li>
        <li v-if="!rooms.length" class="muted">ไม่มีนักเรียนชั้นนี้</li>
      </ul>
    </template>

    <template v-else>
      <div class="row between">
        <strong>{{ q ? `ผลการค้นหา “${q}”` : kind ? KINDS[kind].label : `ห้อง ${classLabel(room)}` }} · {{ list.length }} คน</strong>
        <button v-if="!q && !kind" class="btn sm ghost" type="button" @click="room = ''">กลับไปดูทุกห้อง</button>
      </div>
      <form class="bulk" @submit.prevent="save">
        <span class="n">เลือก {{ picked.size }} คน</span>
        <select v-model="target" aria-label="ผลในปีการศึกษาใหม่" :disabled="!picked.size">
          <option value="">เลือกผลในปีใหม่…</option>
          <optgroup v-if="next && next <= 6" :label="next === 4 ? 'เรียนต่อ ม.4' : `เลื่อนขึ้น ม.${next}`"><option v-for="c in roomChoices(plan, next)" :key="c" :value="c">{{ classLabel(c) }}</option></optgroup>
          <optgroup v-if="next" label="เรียนซ้ำชั้น"><option v-for="c in roomChoices(plan, next - 1)" :key="c" :value="c">ซ้ำชั้น {{ classLabel(c) }}</option></optgroup>
          <optgroup label="อื่น ๆ">
            <option v-if="next === 4 || next === 7" value="grad">จบ ม.{{ next - 1 }}</option>
            <option v-if="next === 4" value="wait">รอยืนยันเรียนต่อ</option>
            <option value="out">ย้ายออก / ลาออก</option>
            <option value="reset">คืนค่าเริ่มต้น</option>
          </optgroup>
        </select>
        <button class="btn sm primary" :disabled="busy || !picked.size || !target">{{ busy ? "กำลังบันทึก…" : "บันทึก" }}</button>
      </form>
      <p v-if="picked.size && !next" class="small muted">เลือกนักเรียนชั้นเดียวกัน จึงกำหนดห้องได้</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th><input type="checkbox" :checked="allPicked" :indeterminate.prop="!allPicked && picked.size > 0" aria-label="เลือกทั้งหมด" @change="toggleAll" /></th><th>เลขที่</th><th>รหัส</th><th>ชื่อ</th><th v-if="q || kind">ห้อง</th><th>ปีใหม่</th></tr></thead>
          <tbody>
            <tr v-for="s in list.slice(0, limit)" :key="s.id" :class="{ on: picked.has(s.id) }">
              <td><input :id="`y-${s.id}`" type="checkbox" :checked="picked.has(s.id)" @change="toggle(s.id)" /></td>
              <td>{{ s.n }}</td><td>{{ s.id }}</td>
              <td><label :for="`y-${s.id}`">{{ s.name }}</label><span v-if="s.off" class="badge warn">ระงับอยู่</span></td>
              <td v-if="q || kind">{{ classLabel(s.c) }}</td>
              <td><span class="badge" :class="KINDS[kindOf(s)].cls">{{ resultText(s) }}</span></td>
            </tr>
            <tr v-if="!list.length"><td :colspan="q || kind ? 6 : 5" class="muted">ไม่พบนักเรียน</td></tr>
          </tbody>
        </table>
      </div>
      <button v-if="list.length > limit" class="btn sm" type="button" @click="limit += 200">แสดงเพิ่ม (เหลือ {{ list.length - limit }} คน)</button>
    </template>
  </section>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { classLabel, classSort } from "../../lib/labels";
import { countKinds, gradeOf, KINDS, kindOf, resultText, roomChoices, roomSummary } from "../../lib/schoolYear";

const props = defineProps({ plan: { type: Object, required: true }, busy: Boolean });
const emit = defineEmits(["move"]);
const HINT = { 3: "เลือกนักเรียนที่เรียนต่อ ม.4 แล้วกำหนดห้อง หรือกรอกห้องในไฟล์ Excel ด้านล่าง", 6: "ทุกคนจบ ม.6 อัตโนมัติ เลือกเฉพาะคนที่ซ้ำชั้นหรือย้ายออก", other: "ทุกคนเลื่อนชั้นไปห้องเลขเดิมอัตโนมัติ เลือกเฉพาะคนที่ซ้ำชั้น ย้ายออก หรือเปลี่ยนห้อง" };

const q = ref("");
const kind = ref("");
const grade = ref(1);
const room = ref("");
const target = ref("");
const limit = ref(200);
const picked = ref(new Set());
const grades = computed(() => [...new Set(props.plan.students.map((s) => gradeOf(s.c)))].filter(Boolean).sort());
const counts = computed(() => countKinds(props.plan.students));
const rooms = computed(() => roomSummary(props.plan.students, grade.value));
const list = computed(() => {
  const key = q.value.replace(/\s+/g, "");
  const has = q.value ? (s) => s.id.includes(key) || s.name.replace(/\s+/g, "").includes(key) : kind.value ? (s) => kindOf(s) === kind.value : (s) => s.c === room.value;
  return props.plan.students.filter(has).sort((a, b) => classSort(a.c, b.c) || a.n - b.n);
});
const allPicked = computed(() => list.value.length > 0 && picked.value.size === list.value.length);
/** ชั้นถัดไปของคนที่เลือก (null = เลือกหลายชั้นปนกัน) */
const next = computed(() => {
  const g = new Set(props.plan.students.filter((s) => picked.value.has(s.id)).map((s) => gradeOf(s.c)));
  return g.size === 1 ? [...g][0] + 1 : null;
});

function show(v) {
  q.value = "";
  kind.value = v.kind ?? "";
  if (v.grade) grade.value = v.grade;
  room.value = "";
}
defineExpose({ show });
function toggle(id) {
  const s = new Set(picked.value);
  if (!s.delete(id)) s.add(id);
  picked.value = s;
}
const toggleAll = (e) => (picked.value = new Set(e.target.checked ? list.value.map((s) => s.id) : []));
function save() {
  emit("move", { ids: [...picked.value], target: target.value });
  picked.value = new Set();
  target.value = "";
}
watch([q, kind, grade, room], () => {
  picked.value = new Set();
  limit.value = 200;
});
watch(next, () => (target.value = ""));
</script>

<style scoped>
.stack > p { margin: 0; }
.find { max-width: 260px; }
.rooms { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); }
.rooms button { display: grid; grid-template-columns: 1fr auto; gap: 6px 10px; align-items: center; width: 100%; height: 100%; align-content: start; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: #fff; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.rooms button:hover, .rooms button:focus-visible { border-color: var(--primary); }
.to { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 4px; }
.bulk { position: sticky; top: var(--header-h); z-index: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px; border-radius: 12px; background: #f3eef8; }
.bulk select { flex: 1 1 200px; max-width: 320px; min-height: 40px; padding: 6px 10px; }
.bulk .n { font-weight: 700; }
tr.on td { background: #f6f1fb; }
</style>
