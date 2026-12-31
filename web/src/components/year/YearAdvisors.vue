<template>
  <section id="advisors" class="card stack">
    <h2>ครูที่ปรึกษาปีการศึกษา {{ plan.to }}</h2>
    <p class="small muted">ครูตามนักเรียนขึ้นชั้นอัตโนมัติ (ม.1 → ม.2, ม.2 → ม.3, ม.4 → ม.5, ม.5 → ม.6) แก้รายห้องได้</p>
    <div v-if="count(give31) || count(give64)" class="row">
      <button v-if="count(give31)" class="btn sm" type="button" :disabled="busy" @click="$emit('set', give31)">ให้ครู ม.3 เดิมดูแล ม.1 ({{ count(give31) }} ห้อง)</button>
      <button v-if="count(give64)" class="btn sm" type="button" :disabled="busy" @click="$emit('set', give64)">ให้ครู ม.6 เดิมดูแล ม.4 ({{ count(give64) }} ห้อง)</button>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>ห้อง</th><th class="right">นักเรียน</th><th>ครูที่ปรึกษา</th><th></th></tr></thead>
        <tbody>
          <tr v-for="r in rooms" :key="r.c">
            <td class="nowrap"><strong>{{ classLabel(r.c) }}</strong></td>
            <td class="right">{{ r.n }}</td>
            <td>
              <template v-if="editing === r.c">
                <span v-for="id in pick" :key="id" class="chip">{{ nameOf(id) }} <button class="x" type="button" :aria-label="`เอา ${nameOf(id)} ออก`" @click="pick = pick.filter((x) => x !== id)">×</button></span>
                <select v-if="pick.length < MAX_ADVISORS" :value="''" aria-label="เพิ่มครูที่ปรึกษา" @change="add">
                  <option value="">+ เลือกครู…</option>
                  <option v-for="t in plan.teachers.filter((x) => !pick.includes(x.id))" :key="t.id" :value="t.id">{{ t.name }}{{ load.get(t.id) ? ` (${load.get(t.id).map(classLabel).join(", ")})` : "" }}</option>
                </select>
              </template>
              <template v-else>
                <span v-for="id in plan.advisors[r.c] ?? []" :key="id" class="chip">{{ nameOf(id) }}</span>
                <span v-if="!plan.advisors[r.c]?.length" class="badge warn">ยังไม่มี</span>
              </template>
            </td>
            <td class="right nowrap">
              <template v-if="editing === r.c">
                <button class="btn sm primary" type="button" :disabled="busy" @click="save">บันทึก</button>
                <button class="btn sm ghost" type="button" @click="editing = ''">ยกเลิก</button>
              </template>
              <button v-else class="btn sm" type="button" @click="edit(r.c)">แก้ไข</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from "vue";
import { classLabel } from "../../lib/labels";
import { handOver, nextRooms } from "../../lib/schoolYear";

const props = defineProps({ plan: { type: Object, required: true }, busy: Boolean });
const emit = defineEmits(["set"]);
/** ตรงกับ MAX_ADVISORS_PER_CLASS ในเซิร์ฟเวอร์ */
const MAX_ADVISORS = 4;
const editing = ref("");
const pick = ref([]);
const rooms = computed(() => nextRooms(props.plan));
const names = computed(() => new Map(props.plan.teachers.map((t) => [t.id, t.name])));
const nameOf = (id) => names.value.get(id) ?? id;
/** ห้องในปีใหม่ของครูแต่ละคน */
const load = computed(() => {
  const m = new Map();
  for (const { c } of rooms.value) for (const id of props.plan.advisors[c] ?? []) m.set(id, [...(m.get(id) ?? []), c]);
  return m;
});
const give31 = computed(() => handOver(props.plan, 3, 1));
const give64 = computed(() => handOver(props.plan, 6, 4));
const count = (o) => Object.keys(o).length;

function edit(c) {
  editing.value = c;
  pick.value = [...(props.plan.advisors[c] ?? [])];
}
function add(e) {
  if (e.target.value) pick.value = [...pick.value, e.target.value];
  e.target.value = "";
}
function save() {
  emit("set", { [editing.value]: pick.value });
  editing.value = "";
}
</script>

<style scoped>
.stack > p { margin: 0; }
.nowrap { white-space: nowrap; }
.chip { margin: 2px 4px 2px 0; }
.x { border: 0; background: none; cursor: pointer; font-size: 1rem; line-height: 1; padding: 0 0 0 4px; color: inherit; }
select { min-height: 40px; margin-top: 4px; }
</style>
