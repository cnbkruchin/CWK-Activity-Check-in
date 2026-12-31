<template>
  <main class="container">
    <h1>ผลการประเมินชั่วโมงสาธารณประโยชน์</h1>
    <section class="card row">
      <label class="field">ภาคเรียน
        <select v-model="semesterId"><option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }} {{ s.status === "active" ? "(ปัจจุบัน)" : "" }}</option></select>
      </label>
      <label class="field">ระดับชั้น
        <select v-model="grade"><option value="">ทั้งหมด</option><option v-for="g in 6" :key="g" :value="g">ม.{{ g }}</option></select>
      </label>
      <label class="field">ห้อง
        <select v-model="classId"><option value="">ทั้งหมด</option><option v-for="c in classOptions" :key="c" :value="c">{{ classLabel(c) }}</option></select>
      </label>
      <label class="field">สถานะ
        <select v-model="status"><option value="">ทั้งหมด</option><option v-for="(v, k) in statusLabels" :key="k" :value="k">{{ v }}</option></select>
      </label>
    </section>

    <p v-if="semester && semester.status !== 'closed'" class="alert info">
      <strong>ผลถึงตอนนี้ ยังไม่ใช่ผลปลายภาค</strong> · ชั่วโมงที่ได้รับ = ชั่วโมงของชั้น × ชั่วโมงอบรมที่ผ่าน ÷ ชั่วโมงอบรมทั้งหมดที่ใช้คิด (ผ่านเมื่อถึง {{ semester.passPercent }}%)
    </p>

    <section class="card row">
      <button class="btn" type="button" :disabled="busy" @click="process(false)">ประมวลผลใหม่ (ระหว่างภาค)</button>
      <button class="btn danger" type="button" :disabled="busy" @click="process(true)">ประมวลผลปลายภาค (ปิดภาค)</button>
      <button class="btn" type="button" @click="exportPdf">PDF (1 ห้อง/หน้า)</button>
      <button class="btn" type="button" @click="exportXlsx">Excel (1 ห้อง/ชีต)</button>
      <button class="btn" type="button" @click="showCerts = !showCerts">เกียรติบัตรผู้ผ่าน</button>
      <span v-if="busy" class="spinner dark"></span>
    </section>

    <section v-if="showCerts" class="card stack">
      <div class="row between"><h2>เกียรติบัตรผู้ผ่าน</h2><button class="btn sm" type="button" @click="showCerts = false">ปิด</button></div>
      <CertificateIssue v-if="moduleOn('certificates')" :semester="semester" :passers="passers" />
    </section>

    <div class="grid-3 kpis">
      <div v-for="(v, k) in statusLabels" :key="k" class="kpi"><div class="v">{{ loading ? "–" : (counts[k] ?? 0) }}</div><div class="l">{{ v }}</div></div>
    </div>

    <section class="card">
      <div v-if="loading" class="skeleton tall"></div>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th>ห้อง</th><th>เลขที่</th><th>ชื่อ</th><th>ชม.ที่ได้รับ</th><th>อบรมที่ผ่าน</th><th>%</th><th>สถานะ</th><th>เหตุผล</th><th>คะแนน</th><th></th></tr></thead>
          <tbody>
            <tr v-for="r in shown" :key="r.studentId">
              <td>{{ classLabel(r.classId) }}</td>
              <td>{{ r.number }}</td>
              <td>{{ r.studentName }}</td>
              <td>{{ hoursText(r) }}</td>
              <td>{{ trainingText(r) }}</td>
              <td>{{ r.percent }}</td>
              <td><span class="badge" :class="STATUS_CLASS[r.status]">{{ statusText(r) }}</span></td>
              <td class="small">{{ (r.reasons ?? []).map((x) => `${x.code} ${x.text}`).join(" · ") }}</td>
              <td>{{ r.points }}</td>
              <td><button class="btn sm" type="button" @click="adjust(r)">ปรับคะแนน</button></td>
            </tr>
            <tr v-if="!shown.length"><td colspan="10" class="muted">ไม่มีข้อมูล (กด “ประมวลผลใหม่”)</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import CertificateIssue from "../../components/CertificateIssue.vue";
import { call, errorText } from "../../lib/api";
import { allSemesters, clearSemesterCache } from "../../lib/semester";
import { classesOf } from "../../lib/data";
import { classLabel, classSort, passersOf, STATUS_CLASS } from "../../lib/labels";
import { hoursText, statusLabelsOf, statusText, trainingText } from "../../lib/hours";
import { askForm, confirmBox, reasonField } from "../../lib/dialog";
import { moduleOn } from "../../lib/modules";
import { toast } from "../../lib/toast";

const semesters = ref([]);
const semesterId = ref("");
const grade = ref("");
const classId = ref("");
const status = ref("");
const results = ref([]);
const classes = ref([]);
const busy = ref(false);
const showCerts = ref(false);
const semester = computed(() => semesters.value.find((s) => s.id === semesterId.value));
const statusLabels = computed(() => statusLabelsOf(semester.value));
const classOptions = computed(() => classes.value.map((c) => c.id).filter((c) => !grade.value || c.startsWith(`m${grade.value}-`)));
const filtered = computed(() =>
  results.value.filter((r) => (!grade.value || r.gradeLevel === Number(grade.value)) && (!classId.value || r.classId === classId.value)),
);
const passers = computed(() => passersOf(filtered.value));
const shown = computed(() => filtered.value.filter((r) => !status.value || r.status === status.value));
const counts = computed(() => filtered.value.reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {}));

const loading = ref(true);
async function load() {
  const sem = semesterId.value;
  if (!sem) return;
  const snap = await getDocs(query(collection(db, "results"), where("semesterId", "==", sem)));
  if (sem !== semesterId.value) return; // เปลี่ยนภาคเรียนระหว่างโหลด
  results.value = snap.docs.map((d) => d.data()).sort((a, b) => classSort(a.classId, b.classId) || a.number - b.number);
}

function finalizeText() {
  const risk = results.value.filter((r) => r.status === "at_risk").length;
  return `ภาคเรียนจะถูกปิด และชั่วโมงสาธารณประโยชน์ของทุกคนเป็นผลปลายภาค\nคนที่ผ่านอบรมไม่ถึงเกณฑ์จะเป็น “ไม่ผ่าน”${risk ? ` (ตอนนี้ ${risk} คน)` : ""}`;
}

async function process(finalize) {
  if (finalize && !(await confirmBox(finalizeText(), { title: "ประมวลผลปลายภาค?", okText: "ปิดภาคเรียน", danger: true }))) return;
  busy.value = true;
  try {
    const r = await call("processSemester", { semesterId: semesterId.value, finalize }, { timeout: 540_000 });
    toast(r.message, "ok");
    if (finalize) {
      clearSemesterCache();
      semesters.value = await allSemesters();
    }
    await load();
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}

async function adjust(r) {
  const v = await askForm(
    r.studentName,
    [
      { key: "points", label: "คะแนนที่ปรับ", inputmode: "text", placeholder: "เช่น 5 หรือ -5", validate: (x) => (/^-?\d+$/.test(x) && Number(x) !== 0 ? "" : "กรุณากรอกจำนวนเต็ม เช่น 5 หรือ -5") },
      reasonField(),
    ],
    { title: "ปรับคะแนน" },
  );
  if (!v) return;
  try {
    await call("adjustPoints", { studentId: r.studentId, semesterId: semesterId.value, points: Number(v.points), reason: v.reason });
    toast("ปรับคะแนนแล้ว (บันทึกในประวัติการใช้งานระบบ)", "ok");
    await load();
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

const classIdsForExport = () => (classId.value ? [classId.value] : classes.value.map((c) => c.id).filter((c) => !grade.value || c.startsWith(`m${grade.value}-`)));
async function exportPdf() {
  const { resultsPdf } = await import("../../lib/reports");
  await resultsPdf(semester.value, filtered.value, classIdsForExport()).catch((e) => toast(errorText(e), "bad"));
}
async function exportXlsx() {
  const { resultsXlsx } = await import("../../lib/reports");
  await resultsXlsx(semester.value, filtered.value, classIdsForExport()).catch((e) => toast(errorText(e), "bad"));
}

watch(semesterId, async () => {
  loading.value = true;
  classId.value = "";
  classesOf(semester.value).then((l) => (classes.value = l), () => undefined);
  await load().catch((e) => toast(errorText(e), "bad"));
  loading.value = false;
});
onMounted(async () => {
  semesters.value = await allSemesters();
  semesterId.value = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  if (!semesterId.value) loading.value = false;
});
</script>
