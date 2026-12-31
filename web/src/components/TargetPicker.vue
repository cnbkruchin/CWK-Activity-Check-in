<template>
  <div class="tp stack">
    <label class="check all-box" :class="{ on: spec.all }">
      <input type="checkbox" :checked="spec.all" @change="setAll($event.target.checked)" />
      <span><strong>นักเรียนทุกคน (ทุกคนต้องเข้า)</strong><br /><span class="small muted">รวม {{ totalStudents }} คน และห้องที่นำเข้าภายหลังโดยอัตโนมัติ</span></span>
    </label>

    <div v-if="groups && (groups.length || moduleOn('groups'))" class="block">
      <div class="row between">
        <h3>กลุ่มนักเรียนที่ตั้งไว้ล่วงหน้า</h3>
        <RouterLink v-if="canManageGroups" class="small" to="/t/groups">จัดการกลุ่ม →</RouterLink>
      </div>
      <p v-if="!groups.length" class="small muted">ยังไม่มีกลุ่ม<template v-if="canManageGroups"> — <RouterLink to="/t/groups">สร้างกลุ่มนักเรียน</RouterLink> เช่น ม.ต้น, นักกีฬา, ชุมนุมดนตรี แล้วเลือกใช้ได้ทุกกิจกรรม</template></p>
      <div class="opts">
        <label v-for="g in groups" :key="g.id" class="opt" :class="{ on: spec.groups.includes(g.id) }" :title="g.label">
          <input type="checkbox" :checked="spec.groups.includes(g.id)" @change="toggleIn('groups', g.id, $event.target.checked)" />
          <span>{{ g.name }} <span class="muted small">{{ g.studentCount ?? 0 }} คน</span></span>
        </label>
      </div>
    </div>

    <div class="block" :class="{ dim: spec.all }">
      <h3>ระดับชั้น / ห้อง</h3>
      <p v-if="!classes.length" class="alert warn small">
        ยังไม่มีข้อมูลห้องเรียนในระบบ (ห้องจะถูกสร้างเมื่อนำเข้านักเรียนที่เมนู “นักเรียน”) —
        เลือก “นักเรียนทุกคน” หรือ “ทั้งระดับชั้น” ไว้ก่อนได้ ระบบจะเติมห้องให้อัตโนมัติเมื่อนำเข้านักเรียน
      </p>
      <div v-for="g in 6" :key="g" class="grade">
        <label class="check">
          <input type="checkbox" :checked="spec.all || spec.grades.includes(g)" :disabled="spec.all" @change="toggleGrade(g, $event.target.checked)" />
          <strong>ม.{{ g }} ทั้งระดับ</strong>
          <span class="small muted">{{ gradeCount(g) }} คน</span>
        </label>
        <div v-if="classesOf(g).length" class="rooms">
          <label v-for="c in classesOf(g)" :key="c.id" class="check">
            <input
              type="checkbox"
              :checked="spec.all || spec.grades.includes(g) || spec.classes.includes(c.id)"
              :disabled="spec.all || spec.grades.includes(g)"
              @change="toggleIn('classes', c.id, $event.target.checked)"
            />
            {{ c.label ?? classLabel(c.id) }} <span class="small muted">({{ c.studentCount ?? 0 }})</span>
          </label>
        </div>
      </div>
    </div>

    <div class="block">
      <div class="row between">
        <h3>รายบุคคล <span class="small muted">{{ spec.students.length }} คน</span></h3>
        <button v-if="spec.students.length" class="btn ghost sm" type="button" @click="emitSpec({ students: [] })">ล้างรายบุคคล</button>
      </div>
      <div class="grid-2">
        <label class="field">เลือกจากรายชื่อห้อง
          <select v-model="pickClass">
            <option value="">— เลือกห้อง —</option>
            <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.label ?? classLabel(c.id) }}</option>
          </select>
        </label>
        <label class="field">หรือวางรหัสนักเรียน (คัดลอกคอลัมน์จาก Excel ได้)
          <span class="row paste">
            <textarea v-model="pasteText" rows="1" placeholder="เช่น 10001 10002"></textarea>
            <button class="btn sm" type="button" :disabled="!pasteText.trim()" @click="addPasted">เพิ่ม</button>
          </span>
        </label>
      </div>
      <div v-if="pickClass" class="pick">
        <p v-if="pickLoading" class="small muted">กำลังโหลดรายชื่อ…</p>
        <template v-else>
          <div class="row">
            <button class="btn ghost sm" type="button" @click="pickAll(true)">เลือกทั้งห้อง</button>
            <button class="btn ghost sm" type="button" @click="pickAll(false)">ไม่เลือกทั้งห้อง</button>
            <span class="small muted">ติ๊กชื่อที่ต้องเข้ากิจกรรม (เฉพาะบางคนในห้อง)</span>
          </div>
          <div class="pick-list">
            <label v-for="s in pickStudents" :key="s.id" class="check">
              <input type="checkbox" :checked="spec.students.includes(s.id)" @change="toggleIn('students', s.id, $event.target.checked)" />
              {{ s.number }}. {{ s.fullName }} <span class="small muted">{{ s.id }}</span>
            </label>
            <p v-if="!pickStudents.length" class="small muted">ไม่มีนักเรียนในห้องนี้</p>
          </div>
        </template>
      </div>
      <div v-if="spec.students.length" class="chips">
        <span v-for="id in spec.students.slice(0, showAll ? undefined : 40)" :key="id" class="chip">
          {{ names[id] ? `${names[id].fullName} (${classLabel(names[id].classId)})` : id }}
          <button type="button" class="x" :aria-label="`ลบ ${id}`" @click="toggleIn('students', id, false)">×</button>
        </span>
        <button v-if="spec.students.length > 40 && !showAll" type="button" class="btn ghost sm" @click="showAll = true">แสดงทั้งหมด {{ spec.students.length }} คน</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { studentsByIds, studentsOfClasses } from "../lib/data";
import { classLabel } from "../lib/labels";
import { moduleOn } from "../lib/modules";
import { hasRole } from "../lib/state";
import { cloneSpec, parseStudentIds } from "../lib/targets";
import { toast } from "../lib/toast";

const props = defineProps({
  modelValue: { type: Object, required: true },
  classes: { type: Array, default: () => [] },
  /** null = ไม่แสดงส่วนเลือกกลุ่ม (ใช้ตอนแก้ไขกลุ่มเอง) */
  groups: { type: Array, default: null },
});
const emit = defineEmits(["update:modelValue"]);

const spec = computed(() => cloneSpec(props.modelValue));
const canManageGroups = computed(() => hasRole("affairs") && moduleOn("groups"));
const pickClass = ref("");
const pickStudents = ref([]);
const pickLoading = ref(false);
const pasteText = ref("");
const showAll = ref(false);
const names = ref({});

const classesOf = (g) => props.classes.filter((c) => Number(c.gradeLevel) === g);
const gradeCount = (g) => classesOf(g).reduce((n, c) => n + (c.studentCount ?? 0), 0);
const totalStudents = computed(() => props.classes.reduce((n, c) => n + (c.studentCount ?? 0), 0));

function emitSpec(patch) {
  emit("update:modelValue", { ...spec.value, ...patch });
}
function setAll(on) {
  emitSpec({ all: on });
}
function toggleIn(key, value, on) {
  const cur = spec.value[key];
  emitSpec({ [key]: on ? [...new Set([...cur, value])] : cur.filter((x) => x !== value) });
}
function toggleGrade(g, on) {
  const grades = on ? [...new Set([...spec.value.grades, g])].sort() : spec.value.grades.filter((x) => x !== g);
  // เลือกทั้งระดับแล้ว ห้องในระดับนั้นไม่ต้องเก็บแยก
  const classes = on ? spec.value.classes.filter((c) => !classesOf(g).some((x) => x.id === c) && !c.startsWith(`m${g}-`)) : spec.value.classes;
  emitSpec({ grades, classes });
}
function pickAll(on) {
  const ids = pickStudents.value.map((s) => s.id);
  const cur = spec.value.students;
  emitSpec({ students: on ? [...new Set([...cur, ...ids])] : cur.filter((x) => !ids.includes(x)) });
}
function addPasted() {
  const ids = parseStudentIds(pasteText.value);
  if (!ids.length) {
    toast("ไม่พบรหัสนักเรียนในข้อความที่วาง", "warn");
    return;
  }
  emitSpec({ students: [...new Set([...spec.value.students, ...ids])] });
  pasteText.value = "";
  toast(`เพิ่ม ${ids.length} รหัส`, "ok");
}

watch(pickClass, async (cid) => {
  pickStudents.value = [];
  if (!cid) return;
  pickLoading.value = true;
  try {
    pickStudents.value = await studentsOfClasses([cid]);
    for (const s of pickStudents.value) names.value[s.id] = s;
  } finally {
    pickLoading.value = false;
  }
});

// ดึงชื่อของรหัสที่ยังไม่รู้จัก (เช่น วางรหัส หรือเปิดกิจกรรมเดิม) ทีละไม่เกิน 120 คน
watch(
  () => spec.value.students.join(),
  async () => {
    const unknown = spec.value.students.filter((id) => !names.value[id]).slice(0, 120);
    if (!unknown.length) return;
    try {
      const list = await studentsByIds(unknown);
      for (const s of list) names.value[s.id] = s;
    } catch {
      /* แสดงเป็นรหัสแทน */
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.tp h3 { margin: 0; font-size: 1.02rem; }
.block { border-top: 1px dashed var(--line); padding-top: 10px; display: flex; flex-direction: column; gap: 8px; }
.block.dim { opacity: 0.55; }
.all-box { border: 2px solid var(--line); border-radius: 12px; padding: 10px 12px; align-items: flex-start; }
.all-box.on { border-color: var(--primary); background: #f3ecfa; }
.opts { display: flex; flex-wrap: wrap; gap: 8px; }
.opt { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 999px; padding: 4px 12px; cursor: pointer; background: var(--card); }
.opt.on { border-color: var(--primary); background: #f3ecfa; }
.grade { border-bottom: 1px dashed var(--line); padding-bottom: 6px; }
.rooms { display: flex; flex-wrap: wrap; gap: 4px 14px; padding-left: 30px; }
.paste { flex-wrap: nowrap; align-items: stretch; }
.paste textarea { flex: 1; min-height: 42px; resize: vertical; }
.pick { border: 1px solid var(--line); border-radius: 12px; padding: 8px 10px; background: #faf8fc; }
.pick-list { max-height: 260px; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 2px 12px; margin-top: 6px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip .x { border: 0; background: none; cursor: pointer; color: var(--muted); font-size: 1rem; padding: 0 0 0 4px; }
</style>
