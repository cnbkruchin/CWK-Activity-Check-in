<template>
  <main class="container narrow">
    <h1>ภาคเรียนและเกณฑ์</h1>
    <form class="card stack" @submit.prevent="save">
      <h2>{{ editing ? `แก้ไข ${editing}` : "เพิ่มภาคเรียน" }}</h2>
      <div class="grid-2">
        <label class="field">ปีการศึกษา (พ.ศ.)<input v-model.number="f.year" type="number" min="2560" max="2700" required /></label>
        <label class="field">ภาคเรียนที่<select v-model.number="f.term"><option :value="1">1</option><option :value="2">2</option><option :value="3">3 (ฤดูร้อน)</option></select></label>
        <label class="field">วันเปิดภาค<input v-model="f.startDate" type="date" required /></label>
        <label class="field">วันปิดภาค<input v-model="f.endDate" type="date" required /></label>
      </div>
      <fieldset>
        <legend>ชั่วโมงสาธารณประโยชน์ที่กำหนด (ต่อภาคเรียน)</legend>
        <div class="grid-3">
          <label v-for="g in 6" :key="g" class="field">ม.{{ g }}<input v-model.number="f.requiredHours[g]" type="number" min="0" max="200" step="0.5" required /></label>
        </div>
      </fieldset>
      <div class="grid-2">
        <label class="field">เกณฑ์ผ่าน (% {{ legacy ? "ของชั่วโมงที่กำหนด" : "ของชั่วโมงอบรมที่ใช้คิด" }})<input v-model.number="f.passPercent" type="number" min="1" max="100" required /></label>
        <label v-if="legacy" class="field">ช่วง “เสี่ยง” (ชม. ที่ขาดได้)<input v-model.number="f.riskMarginHours" type="number" min="0" max="50" step="0.5" required /></label>
      </div>
      <p v-if="legacy" class="alert info small">ภาคเรียนนี้ปิดก่อนเปลี่ยนวิธีคิดชั่วโมง ระบบคงผลตามวิธีเดิม</p>
      <div v-else class="alert info small">
        <strong>ชั่วโมงที่ได้รับ = ชั่วโมงของชั้น × ชั่วโมงอบรมที่ผ่าน ÷ ชั่วโมงอบรมทั้งหมดที่ใช้คิด</strong><br />
        เช่น กำหนด 3 ชม. ผ่านอบรม 9 จาก 10 ชม. (90%) ได้ 2.7 ชม. · จัดกิจกรรมกี่รายการก็ได้ ไม่ต้องรู้จำนวนล่วงหน้า
      </div>
      <label class="check"><input v-model="f.active" type="checkbox" /> ตั้งเป็นภาคเรียนปัจจุบัน</label>
      <button class="btn primary" :disabled="busy">บันทึก</button>
    </form>

    <p v-if="newYear" class="alert info small">
      <strong>เปลี่ยนเป็นปีการศึกษา {{ f.year }}?</strong> ถ้านักเรียนยังไม่ได้เลื่อนชั้น ให้ผู้ดูแลระบบทำที่เมนู “ขึ้นปีการศึกษาใหม่” ระบบจะเลื่อนชั้นทั้งโรงเรียนและสร้างภาคเรียนที่ 1 ให้
    </p>
    <section class="card">
      <h2>ภาคเรียนทั้งหมด</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>ภาคเรียน</th><th>ช่วงเวลา</th><th>เกณฑ์</th><th>สถานะ</th><th></th></tr></thead>
        <tbody>
          <tr v-for="s in list" :key="s.id">
            <td>{{ s.label }}</td>
            <td class="small">{{ thaiDateShort(s.startDate) }} – {{ thaiDateShort(s.endDate) }}</td>
            <td class="small">{{ Object.values(s.requiredHours ?? {}).join("/") }} ชม. · {{ s.passPercent }}%</td>
            <td><span class="badge" :class="s.status === 'active' ? 'ok' : ''">{{ s.status === "active" ? "ปัจจุบัน" : "ปิดแล้ว" }}</span><div v-if="s.frozen" class="small muted">ขึ้นปีการศึกษาใหม่แล้ว</div></td>
            <td><button class="btn sm" type="button" @click="edit(s)">แก้ไข</button></td>
          </tr>
        </tbody>
      </table></div>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { call, errorText } from "../../lib/api";
import { allSemesters, clearSemesterCache } from "../../lib/semester";
import { state } from "../../lib/state";
import { schoolYearReady } from "../../lib/studentRecord";
import { thaiDateShort } from "../../lib/time";
import { toast } from "../../lib/toast";

const list = ref([]);
const busy = ref(false);
const editing = ref("");
/** ภาคเรียนที่ปิดก่อนเวอร์ชัน 1.10.0 คิดด้วยวิธีเดิม (ตรงกับ hoursRuleOf ในเซิร์ฟเวอร์) */
const legacy = ref(false);
const hours = state.settings?.hoursByGrade ?? { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 };
const f = reactive({
  year: new Date().getFullYear() + 543,
  term: 1,
  startDate: "",
  endDate: "",
  requiredHours: { ...hours },
  passPercent: state.settings?.passPercent ?? 80,
  riskMarginHours: state.settings?.riskMarginHours ?? 1,
  active: true,
});

/** กำลังเพิ่มภาคเรียนของปีที่ยังไม่มี ขณะที่ปีก่อนยังไม่ได้เลื่อนชั้น */
const newYear = computed(() => schoolYearReady.value && !editing.value && f.active && list.value.some((s) => s.year === f.year - 1 && !s.frozen) && !list.value.some((s) => s.year === f.year));

function edit(s) {
  editing.value = s.id;
  legacy.value = (s.hoursRule ?? (s.status === "closed" ? "sum" : "share")) === "sum";
  Object.assign(f, { year: s.year, term: s.term, startDate: s.startDate, endDate: s.endDate, requiredHours: { ...s.requiredHours }, passPercent: s.passPercent, riskMarginHours: s.riskMarginHours, active: s.status === "active" });
}

async function save() {
  busy.value = true;
  try {
    await call("upsertSemester", { ...f });
    clearSemesterCache();
    toast("บันทึกภาคเรียนแล้ว", "ok");
    editing.value = "";
    legacy.value = false;
    list.value = await allSemesters();
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}

onMounted(async () => (list.value = await allSemesters()));
</script>
