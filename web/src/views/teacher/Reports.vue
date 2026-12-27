<template>
  <main class="container">
    <h1>{{ isOwner ? "รายงานกิจกรรมที่รับผิดชอบ" : "รายงาน" }}</h1>
    <div v-if="Object.keys(tabs).length > 1" class="tabs">
      <button v-for="(v, k) in tabs" :key="k" :class="{ active: tab === k }" type="button" @click="tab = k">{{ v }}</button>
    </div>

    <!-- รายงานประจำวัน -->
    <section v-if="tab === 'daily'" class="card stack">
      <p class="small muted">ระบบสร้าง PDF สรุปการเข้าร่วมประจำวันอัตโนมัติเวลา 17:00 น. ทุกวัน</p>
      <div v-if="canRunDaily" class="row">
        <input v-model="dailyDate" type="date" style="max-width: 200px" />
        <button class="btn" type="button" :disabled="busy" @click="runDaily">สร้างรายงานวันนี้/วันที่เลือก</button>
      </div>
      <table>
        <thead><tr><th>วันที่</th><th class="right">กิจกรรม</th><th class="right">เข้าร่วม</th><th></th></tr></thead>
        <tbody>
          <tr v-for="d in days" :key="d.date">
            <td>{{ thaiDate(d.date) }}</td>
            <td class="right">{{ d.activities?.length ?? 0 }}</td>
            <td class="right">{{ d.participationRate ?? 0 }}%</td>
            <td><button v-if="d.pdfPath" class="btn sm" type="button" @click="openFile(d.pdfPath)">PDF</button></td>
          </tr>
          <tr v-if="!days.length"><td colspan="4" class="muted">ยังไม่มีรายงาน</td></tr>
        </tbody>
      </table>
    </section>

    <!-- ภาคเรียนสำหรับรายงานอื่น -->
    <section v-if="tab !== 'daily'" class="card row">
      <label class="field">ภาคเรียน
        <select v-model="semesterId"><option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option></select>
      </label>
      <label v-if="tab === 'results' || tab === 'cert'" class="field">ห้อง
        <select v-model="classId"><option value="">{{ isSchoolWide ? "ทุกห้อง" : "ทุกห้องที่รับผิดชอบ" }}</option><option v-for="c in myClassIds" :key="c" :value="c">{{ classLabel(c) }}</option></select>
      </label>
    </section>

    <section v-if="tab === 'activity'" class="card stack">
      <label class="field">กิจกรรม
        <select v-model="activityId"><option v-for="a in activities" :key="a.id" :value="a.id">{{ thaiDateShort(a.start) }} – {{ a.name }}</option></select>
      </label>
      <p class="small muted">รายชื่อเข้า / ไม่เข้า / สาย / ลา แยกห้อง{{ isSchoolWide || isOwner ? "" : " (เฉพาะห้องที่ปรึกษา)" }}</p>
      <div class="row">
        <button class="btn primary" type="button" :disabled="busy || !activityId" @click="activityReport('pdf')">PDF</button>
        <button class="btn" type="button" :disabled="busy || !activityId" @click="activityReport('xlsx')">Excel</button>
      </div>
    </section>

    <section v-if="tab === 'results'" class="card stack">
      <p class="small muted">ผลผ่าน/ไม่ผ่านพร้อมเหตุผล · PDF 1 ห้องต่อหน้า · Excel 1 ห้องต่อชีต</p>
      <div class="row">
        <button class="btn primary" type="button" :disabled="busy" @click="resultsReport('pdf')">PDF</button>
        <button class="btn" type="button" :disabled="busy" @click="resultsReport('xlsx')">Excel</button>
      </div>
    </section>

    <section v-if="tab === 'transcript'" class="card stack">
      <label class="field">รหัสนักเรียน<input v-model="studentId" inputmode="numeric" maxlength="15" /></label>
      <button class="btn primary" type="button" :disabled="busy || !studentId" @click="transcript">สร้าง Activity Transcript (PDF)</button>
    </section>

    <section v-if="tab === 'summary'" class="card stack">
      <p class="small muted">สรุปภาคเรียน และสารสนเทศประจำปี (หลักฐานประกอบ SAR)</p>
      <div class="row">
        <button class="btn primary" type="button" :disabled="busy" @click="summaryReport('pdf', false)">สรุปภาคเรียน PDF</button>
        <button class="btn" type="button" :disabled="busy" @click="summaryReport('xlsx', false)">สรุปภาคเรียน Excel</button>
      </div>
      <div class="row">
        <button class="btn primary" type="button" :disabled="busy" @click="summaryReport('pdf', true)">สารสนเทศประจำปี PDF</button>
        <button class="btn" type="button" :disabled="busy" @click="summaryReport('xlsx', true)">สารสนเทศประจำปี Excel</button>
      </div>
    </section>

    <section v-if="tab === 'cert'" class="card stack">
      <p class="small muted">เกียรติบัตรสำหรับนักเรียนที่ผ่านเกณฑ์ (1 คนต่อหน้า) ตรวจตัวอย่างก่อนดาวน์โหลด</p>
      <CertificateIssue v-if="passers" :semester="semester" :passers="passers" />
    </section>

    <p v-if="busy" class="center"><span class="spinner dark"></span> กำลังสร้างรายงาน…</p>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { collection, collectionGroup, doc, getDoc, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { getDownloadURL, ref as sref } from "firebase/storage";
import { useRoute } from "vue-router";
import { db } from "../../firebase";
import { storage } from "../../lib/storage";
import CertificateIssue from "../../components/CertificateIssue.vue";
import { hasRole, myClasses, ownsActivity } from "../../lib/state";
import { call, errorText } from "../../lib/api";
import { allSemesters } from "../../lib/semester";
import { loadClasses, targetStudents } from "../../lib/data";
import { classLabel, passersOf } from "../../lib/labels";
import { dateKey, thaiDate, thaiDateShort, toMs } from "../../lib/time";
import { toast } from "../../lib/toast";

const TABS = { daily: "ประจำวัน", activity: "รายกิจกรรม", results: "ผ่าน/ไม่ผ่าน", transcript: "Transcript", summary: "สรุปภาค/SAR", cert: "เกียรติบัตร" };
const route = useRoute();
const tab = ref("activity");
const isSchoolWide = computed(() => hasRole("affairs", "executive"));
const isOwner = computed(() => hasRole("activity_owner"));
/** รายงานตามหน้าที่: ผู้รับผิดชอบกิจกรรม = รายกิจกรรมของตน · ครูที่ปรึกษา = ห้องของตน · ที่เหลือ = ทั้งโรงเรียน */
const tabs = computed(() => {
  if (isOwner.value) return { activity: TABS.activity };
  const { summary, ...rest } = TABS;
  return isSchoolWide.value ? { ...rest, summary } : rest;
});
const canRunDaily = computed(() => hasRole("affairs", "executive"));
const semesters = ref([]);
const semesterId = ref("");
const classes = ref([]);
const classId = ref("");
const activities = ref([]);
const activityId = ref("");
const studentId = ref("");
const days = ref([]);
const dailyDate = ref(dateKey());
const busy = ref(false);
const passers = ref(null);
const semester = computed(() => semesters.value.find((s) => s.id === semesterId.value));
const myClassIds = computed(() => (isSchoolWide.value ? classes.value.map((c) => c.id) : isOwner.value ? [] : myClasses()));

async function run(fn) {
  busy.value = true;
  try {
    await fn();
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = false;
}

async function loadActivities() {
  if (!semesterId.value) return;
  const snap = await getDocs(query(collection(db, "activities"), where("semesterId", "==", semesterId.value), orderBy("start", "desc")));
  activities.value = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((a) => a.status !== "draft" && a.status !== "cancelled")
    .filter((a) => isSchoolWide.value || (isOwner.value ? ownsActivity(a) : a.targets?.some((c) => myClassIds.value.includes(c))));
  activityId.value = activities.value[0]?.id ?? "";
}

async function loadDays() {
  const snap = await getDocs(query(collection(db, "summaries"), where("date", ">=", "2000-01-01"), orderBy("date", "desc"), limit(31))).catch(() => null);
  days.value = (snap?.docs ?? []).map((d) => d.data());
}

const runDaily = () =>
  run(async () => {
    await call("runDailyReport", { date: dailyDate.value }, { timeout: 300_000 });
    toast("สร้างรายงานแล้ว", "ok");
    await loadDays();
  });

async function openFile(path) {
  try {
    window.open(await getDownloadURL(sref(storage, path)), "_blank", "noopener");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

const activityReport = (format) =>
  run(async () => {
    const a = activities.value.find((x) => x.id === activityId.value);
    let students = await targetStudents(a);
    if (!isSchoolWide.value && !isOwner.value) students = students.filter((s) => myClassIds.value.includes(s.classId));
    const attSnap = await getDocs(collection(db, `activities/${a.id}/attendance`));
    const att = {};
    attSnap.forEach((d) => (att[d.id] = d.data()));
    const leaves = new Set();
    for (const c of [...new Set(students.map((s) => s.classId))]) {
      const l = await getDocs(query(collection(db, "leaves"), where("classId", "==", c), where("activityId", "==", a.id), where("status", "==", "approved"))).catch(() => null);
      l?.forEach((d) => leaves.add(d.get("studentId")));
    }
    const R = await import("../../lib/reports");
    const rows = R.attendanceRows(students, att, leaves);
    if (format === "pdf") await R.attendancePdf(a, rows);
    else await R.attendanceXlsx(a, rows);
  });

async function loadResults() {
  const ids = classId.value ? [classId.value] : myClassIds.value;
  if (isSchoolWide.value && !classId.value) {
    const snap = await getDocs(query(collection(db, "results"), where("semesterId", "==", semesterId.value)));
    return { results: snap.docs.map((d) => d.data()), ids };
  }
  const results = [];
  for (const c of ids) {
    const snap = await getDocs(query(collection(db, "results"), where("semesterId", "==", semesterId.value), where("classId", "==", c)));
    snap.forEach((d) => results.push(d.data()));
  }
  return { results, ids };
}

const resultsReport = (format) =>
  run(async () => {
    const { results, ids } = await loadResults();
    const R = await import("../../lib/reports");
    if (format === "pdf") await R.resultsPdf(semester.value, results, ids);
    else await R.resultsXlsx(semester.value, results, ids);
  });

const loadPassers = () =>
  run(async () => {
    passers.value = null;
    const key = `${semesterId.value}|${classId.value}`;
    const { results } = await loadResults();
    if (key === `${semesterId.value}|${classId.value}`) passers.value = passersOf(results);
  });

const transcript = () =>
  run(async () => {
    const sid = studentId.value.trim();
    const s = await getDoc(doc(db, `students/${sid}`));
    if (!s.exists()) throw new Error("ไม่พบนักเรียนรหัสนี้");
    const student = s.data();
    if (!isSchoolWide.value && !myClassIds.value.includes(student.classId)) throw new Error("นักเรียนคนนี้ไม่อยู่ในห้องที่คุณรับผิดชอบ");
    const att = await getDocs(query(collectionGroup(db, "attendance"), where("studentId", "==", sid)));
    const rows = await Promise.all(
      att.docs.map(async (d) => {
        const a = await getDoc(doc(db, `activities/${d.ref.parent.parent.id}`));
        return { ...d.data(), activity: a.data() };
      }),
    );
    const ledger = await getDocs(query(collection(db, "pointsLedger"), where("classId", "==", student.classId), where("studentId", "==", sid)));
    const res = await getDocs(query(collection(db, "results"), where("classId", "==", student.classId), where("studentId", "==", sid))).catch(() => null);
    const results = (res?.docs ?? []).map((d) => ({ ...d.data(), semesterLabel: semesters.value.find((x) => x.id === d.get("semesterId"))?.label }));
    const R = await import("../../lib/reports");
    await R.transcriptPdf(student, rows.sort((x, y) => (toMs(x.activity?.start) ?? 0) - (toMs(y.activity?.start) ?? 0)), ledger.docs.map((d) => d.data()), results);
  });

const summaryReport = (format, annual) =>
  run(async () => {
    const list = annual ? semesters.value.filter((s) => s.year === semester.value.year) : [semester.value];
    const sums = [];
    for (const s of list.sort((a, b) => a.term - b.term)) {
      const d = await getDoc(doc(db, `summaries/sem_${s.id}`));
      if (d.exists()) sums.push({ ...d.data(), semesterId: s.id, label: s.label });
    }
    if (!sums.length) throw new Error("ยังไม่มีข้อมูลสรุป กรุณาประมวลผลก่อน");
    const title = annual ? `สารสนเทศการเข้าร่วมกิจกรรม ปีการศึกษา ${semester.value.year}` : `สรุปการเข้าร่วมกิจกรรม ${semester.value.label}`;
    const R = await import("../../lib/reports");
    if (format === "pdf") await R.semesterSummaryPdf(sums, title);
    else await R.semesterSummaryXlsx(sums, title);
  });

watch(semesterId, loadActivities);
watch(tab, (t) => t === "daily" && loadDays());
watch([tab, semesterId, classId], () => tab.value === "cert" && semesterId.value && loadPassers());
onMounted(async () => {
  [semesters.value, classes.value] = await Promise.all([allSemesters(), loadClasses()]);
  semesterId.value = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  if (route.query.tab in tabs.value) tab.value = route.query.tab;
});
</script>
