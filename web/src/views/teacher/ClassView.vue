<template>
  <main class="container">
    <div class="row between">
      <h1>ห้อง {{ classLabel(classId) }}</h1>
      <select v-if="myClasses.length > 1" v-model="selected" @change="$router.push(`/t/class/${selected}`)">
        <option v-for="c in myClasses" :key="c" :value="c">{{ classLabel(c) }}</option>
      </select>
    </div>
    <div class="tabs">
      <button v-for="(v, k) in tabs" :key="k" :class="{ active: tab === k }" type="button" @click="tab = k">{{ v }}</button>
    </div>

    <!-- สถานะรายคน -->
    <section v-if="tab === 'students'" class="card">
      <div class="row between">
        <span class="small muted">{{ semester?.label }} · อัปเดต {{ updatedText }}</span>
        <div class="row">
          <button class="btn sm" type="button" :disabled="busy" @click="refresh">คำนวณใหม่</button>
          <button class="btn sm" type="button" @click="exportPdf">PDF ผลประเมิน</button>
          <button class="btn sm" type="button" @click="exportXlsx">Excel</button>
          <button class="btn sm" type="button" @click="printCards">พิมพ์บัตร QR</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>เลขที่</th><th>ชื่อ</th><th>ชม.</th><th>สถานะ</th><th>คะแนน</th><th>ใบหน้า</th><th>เครื่อง</th><th></th></tr></thead>
          <tbody>
            <tr v-for="s in students" :key="s.studentId">
              <td>{{ s.number }}</td>
              <td>{{ s.fullName }}<div v-if="results[s.studentId]?.reasons?.length" class="small err">{{ results[s.studentId].reasons.map((r) => `${r.code} ${r.text}`).join(" · ") }}</div></td>
              <td>{{ results[s.studentId] ? `${fmtNum(results[s.studentId].earnedHours)}/${fmtNum(results[s.studentId].baseHours)}` : "-" }}</td>
              <td><span v-if="results[s.studentId]" class="badge" :class="STATUS_CLASS[results[s.studentId].status]">{{ STATUS_LABEL[results[s.studentId].status] }}</span></td>
              <td>{{ results[s.studentId]?.points ?? 0 }}</td>
              <td><span class="badge" :class="{ ok: s.faceStatus === 'approved', warn: s.faceStatus === 'pending', bad: s.faceStatus === 'rejected' }">{{ FACE_STATUS_LABEL[s.faceStatus] }}</span></td>
              <td>{{ s.boundDeviceId ? "ผูกแล้ว" : "-" }}</td>
              <td class="row">
                <button class="btn sm" type="button" @click="transcript(s)">Transcript</button>
                <button class="btn sm" type="button" @click="addNote(s)">หมายเหตุ</button>
                <button v-if="s.boundDeviceId" class="btn sm" type="button" @click="resetDevice(s)">ล้างเครื่อง</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- อนุมัติใบหน้า -->
    <section v-if="tab === 'faces'">
      <p v-if="!pendingFaces.length" class="muted">ไม่มีใบหน้ารออนุมัติ</p>
      <div class="grid-2">
        <article v-for="s in pendingFaces" :key="s.studentId" class="card row">
          <img :src="thumbs[s.studentId]" alt="ภาพย่อใบหน้า" class="thumb" />
          <div class="stack">
            <strong>{{ s.fullName }}</strong>
            <span class="small muted">เลขที่ {{ s.number }} · {{ s.studentId }}</span>
            <div class="row">
              <button class="btn sm ok" type="button" @click="reviewFace(s, true)">อนุมัติ</button>
              <button class="btn sm danger" type="button" @click="reviewFace(s, false)">ไม่อนุมัติ</button>
            </div>
          </div>
        </article>
      </div>
    </section>

    <!-- ย้ายเครื่อง -->
    <section v-if="tab === 'devices'">
      <p v-if="!deviceReqs.length" class="muted">ไม่มีคำขอย้ายเครื่อง</p>
      <article v-for="r in deviceReqs" :key="r.id" class="card">
        <strong>{{ r.studentName }}</strong>
        <p class="small">ขอย้ายไปใช้ {{ r.toLabel }} · เหตุผล: {{ r.reason }} · {{ thaiDateTime(r.createdAt) }}</p>
        <div class="row">
          <button class="btn sm ok" type="button" @click="reviewDevice(r, true)">อนุมัติ</button>
          <button class="btn sm danger" type="button" @click="reviewDevice(r, false)">ไม่อนุมัติ</button>
        </div>
      </article>
    </section>

    <!-- ใบลา -->
    <section v-if="tab === 'leaves'">
      <form class="card stack" @submit.prevent="recordLeave">
        <h3>บันทึกการลาแทนนักเรียน</h3>
        <div class="grid-2">
          <label class="field">นักเรียน
            <select v-model="leaveForm.studentId" required><option v-for="s in students" :key="s.studentId" :value="s.studentId">{{ s.number }}. {{ s.fullName }}</option></select>
          </label>
          <label class="field">กิจกรรม
            <select v-model="leaveForm.activityId" required><option v-for="a in activities" :key="a.id" :value="a.id">{{ thaiDateShort(a.start) }} {{ a.name }}</option></select>
          </label>
          <label class="field">ประเภท
            <select v-model="leaveForm.leaveType"><option v-for="(v, k) in LEAVE_TYPE_LABEL" :key="k" :value="k">{{ v }}</option></select>
          </label>
          <label class="field">เหตุผล<input v-model="leaveForm.reason" required minlength="3" maxlength="500" /></label>
        </div>
        <button class="btn primary">บันทึกการลา (อนุมัติทันที)</button>
      </form>
      <article v-for="l in leaves" :key="l.id" class="card">
        <div class="row between">
          <strong>{{ l.studentName }} · {{ l.activityName }}</strong>
          <span class="badge" :class="{ ok: l.status === 'approved', bad: l.status === 'rejected', info: l.status === 'pending' }">{{ REQUEST_STATUS_LABEL[l.status] }}</span>
        </div>
        <p class="small">{{ LEAVE_TYPE_LABEL[l.leaveType] }} · {{ l.reason }}</p>
        <button v-if="l.attachmentPath" class="btn sm" type="button" @click="openFile(l.attachmentPath)">ดูไฟล์แนบ</button>
        <div v-if="l.status === 'pending'" class="row">
          <button class="btn sm ok" type="button" @click="reviewLeave(l, true)">อนุมัติ</button>
          <button class="btn sm danger" type="button" @click="reviewLeave(l, false)">ไม่อนุมัติ</button>
        </div>
      </article>
    </section>

    <!-- หมายเหตุ -->
    <section v-if="tab === 'notes'" class="card">
      <ul class="notes">
        <li v-for="n in notes" :key="n.id"><strong>{{ nameOf(n.studentId) }}</strong>: {{ n.text }} <span class="small muted">— {{ n.byName }} {{ thaiDateTime(n.at) }}</span></li>
      </ul>
      <p v-if="!notes.length" class="muted">ยังไม่มีหมายเหตุ</p>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { addDoc, collection, getDocs, orderBy, query, serverTimestamp, where } from "firebase/firestore";
import { getDownloadURL, ref as sref } from "firebase/storage";
import { db, storage } from "../../firebase";
import { state } from "../../lib/state";
import { call, errorText } from "../../lib/api";
import { activeSemester } from "../../lib/semester";
import { studentsOfClasses } from "../../lib/data";
import { classLabel, FACE_STATUS_LABEL, LEAVE_TYPE_LABEL, REQUEST_STATUS_LABEL, STATUS_CLASS, STATUS_LABEL } from "../../lib/labels";
import { fmtNum, thaiDateShort, thaiDateTime, toMs } from "../../lib/time";
import { askReason, toast } from "../../lib/toast";

const route = useRoute();
const classId = computed(() => route.params.classId);
const selected = ref(classId.value);
const myClasses = computed(() => state.teacher?.homeroomClasses ?? []);
const tabs = { students: "สถานะรายคน", faces: "อนุมัติใบหน้า", devices: "ย้ายเครื่อง", leaves: "ใบลา", notes: "หมายเหตุ" };
const tab = ref(typeof route.query.tab === "string" && tabs[route.query.tab] ? route.query.tab : "students");
const students = ref([]);
const results = reactive({});
const semester = ref(null);
const thumbs = reactive({});
const deviceReqs = ref([]);
const leaves = ref([]);
const notes = ref([]);
const activities = ref([]);
const busy = ref(false);
const updatedAt = ref(null);
const leaveForm = reactive({ studentId: "", activityId: "", leaveType: "sick", reason: "" });

const pendingFaces = computed(() => students.value.filter((s) => s.faceStatus === "pending"));
const updatedText = computed(() => (updatedAt.value ? thaiDateTime(updatedAt.value) : "-"));
const nameOf = (sid) => students.value.find((s) => s.studentId === sid)?.fullName ?? sid;

async function load() {
  const cid = classId.value;
  semester.value = await activeSemester();
  students.value = await studentsOfClasses([cid]);
  if (semester.value) {
    const r = await getDocs(query(collection(db, "results"), where("semesterId", "==", semester.value.id), where("classId", "==", cid)));
    Object.keys(results).forEach((k) => delete results[k]);
    r.forEach((d) => {
      results[d.get("studentId")] = d.data();
      updatedAt.value = d.get("computedAt") ?? updatedAt.value;
    });
    const acts = await getDocs(query(collection(db, "activities"), where("semesterId", "==", semester.value.id), orderBy("start", "desc")));
    activities.value = acts.docs.map((d) => ({ id: d.id, ...d.data() })).filter((a) => a.targets?.includes(cid) && a.status !== "cancelled");
  }
  for (const s of pendingFaces.value) {
    thumbs[s.studentId] = await getDownloadURL(sref(storage, `faces/${s.studentId}/thumb.jpg`)).catch(() => "");
  }
  const dr = await getDocs(query(collection(db, "deviceRequests"), where("classId", "==", cid), where("status", "==", "pending")));
  deviceReqs.value = dr.docs.map((d) => ({ id: d.id, ...d.data() }));
  const lv = await getDocs(query(collection(db, "leaves"), where("classId", "==", cid), orderBy("createdAt", "desc")));
  leaves.value = lv.docs.map((d) => ({ id: d.id, ...d.data() }));
  const nt = await getDocs(query(collection(db, "notes"), where("classId", "==", cid), orderBy("at", "desc")));
  notes.value = nt.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function act(fn, ok = "บันทึกแล้ว") {
  busy.value = true;
  try {
    await fn();
    toast(ok, "ok");
    await load();
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  } finally {
    busy.value = false;
  }
}

const refresh = () => act(() => call("refreshClassResults", { classId: classId.value, semesterId: semester.value?.id }), "คำนวณผลใหม่แล้ว");
function reviewFace(s, approve) {
  const note = approve ? "" : askReason("เหตุผลที่ไม่อนุมัติ (นักเรียนจะเห็นข้อความนี้)");
  if (!approve && !note) return;
  act(() => call("reviewFace", { studentId: s.studentId, approve, note }));
}
function reviewDevice(r, approve) {
  act(() => call("reviewDeviceTransfer", { studentId: r.studentId, approve }));
}
function reviewLeave(l, approve) {
  const note = approve ? "" : askReason("เหตุผลที่ไม่อนุมัติ");
  if (!approve && !note) return;
  act(() => call("reviewLeave", { leaveId: l.id, approve, note }));
}
function recordLeave() {
  act(async () => {
    await call("recordLeave", { ...leaveForm });
    leaveForm.reason = "";
  });
}
function resetDevice(s) {
  const reason = askReason(`ล้างการผูกเครื่องของ ${s.fullName}`);
  if (!reason) return;
  act(() => call("resetStudentDevice", { studentId: s.studentId, reason }));
}
function addNote(s) {
  const text = window.prompt(`หมายเหตุสำหรับ ${s.fullName}`);
  if (!text?.trim()) return;
  act(() =>
    addDoc(collection(db, "notes"), { studentId: s.studentId, classId: classId.value, text: text.trim().slice(0, 1000), by: state.claims.tid, byName: state.teacher?.name ?? "ครู", at: serverTimestamp() }),
  );
}
async function openFile(path) {
  try {
    window.open(await getDownloadURL(sref(storage, path)), "_blank", "noopener");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function transcript(s) {
  try {
    const rows = [];
    for (const a of activities.value) {
      const att = await getDocs(query(collection(db, `activities/${a.id}/attendance`), where("studentId", "==", s.studentId)));
      att.forEach((d) => rows.push({ ...d.data(), activity: a }));
    }
    const ledger = await getDocs(query(collection(db, "pointsLedger"), where("classId", "==", s.classId), where("studentId", "==", s.studentId)));
    const { transcriptPdf } = await import("../../lib/reports");
    const res = results[s.studentId] ? [{ ...results[s.studentId], semesterLabel: semester.value?.label }] : [];
    await transcriptPdf(s, rows.sort((x, y) => toMs(x.activity.start) - toMs(y.activity.start)), ledger.docs.map((d) => d.data()), res);
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function exportPdf() {
  const { resultsPdf } = await import("../../lib/reports");
  await resultsPdf(semester.value, Object.values(results), [classId.value]).catch((e) => toast(errorText(e), "bad"));
}
async function exportXlsx() {
  const { resultsXlsx } = await import("../../lib/reports");
  await resultsXlsx(semester.value, Object.values(results), [classId.value]).catch((e) => toast(errorText(e), "bad"));
}
async function printCards() {
  try {
    const { cards } = await call("getStudentCards", { classId: classId.value });
    const { cardsPdf } = await import("../../lib/reports");
    await cardsPdf(cards, classLabel(classId.value));
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

watch(classId, load);
onMounted(load);
</script>

<style scoped>
.thumb { width: 120px; height: 120px; object-fit: cover; border-radius: 12px; background: #eee; }
.notes { padding-left: 18px; }
</style>
