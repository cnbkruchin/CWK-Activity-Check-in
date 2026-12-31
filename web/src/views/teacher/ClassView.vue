<template>
  <main class="container">
    <div class="row between">
      <h1>ห้อง {{ classLabel(classId) }}</h1>
      <select v-if="classOptions.length > 1" v-model="selected" class="room-pick" aria-label="เลือกห้อง" @change="$router.push(`/t/class/${selected}`)">
        <option v-for="c in classOptions" :key="c" :value="c">{{ classLabel(c) }}</option>
      </select>
    </div>
    <div class="tabs">
      <button v-for="(v, k) in tabs" :key="k" :class="{ active: tab === k }" type="button" @click="tab = k">{{ v }} <b v-if="todo[k]?.n" class="n" :aria-label="`${todo[k].what} ${todo[k].n} ${todo[k].unit}`" :title="todo[k].what">{{ todo[k].n }}</b></button>
    </div>
    <p v-if="todo[tab]?.n" class="err small">{{ todo[tab].what }} {{ todo[tab].n }} {{ todo[tab].unit }}</p>

    <p v-if="advisorNames" class="small muted">ครูที่ปรึกษา: {{ advisorNames }}</p>

    <!-- ภาพรวมห้อง -->
    <template v-if="tab === 'overview'">
      <div class="row between">
        <span class="small muted">{{ semester?.label ?? "ยังไม่มีภาคเรียนที่เปิดอยู่" }} · ผลคำนวณล่าสุด {{ updatedText }}</span>
        <button class="btn sm" type="button" :disabled="busy" @click="refresh">คำนวณใหม่</button>
      </div>
      <p v-if="loadingResults" class="center"><span class="spinner dark"></span></p>
      <template v-else>
        <div class="grid-3 kpis">
          <div class="kpi"><div class="v">{{ students.length }}</div><div class="l">นักเรียน (คำนวณผลแล้ว {{ summary.computed }})</div></div>
          <div class="kpi"><div class="v ok-text">{{ summary.pass }}</div><div class="l">ผ่าน</div></div>
          <div class="kpi"><div class="v">{{ summary.inProgress }}</div><div class="l">{{ STATUS_LABEL.in_progress }}</div></div>
          <div class="kpi"><div class="v warn-text">{{ summary.atRisk }}</div><div class="l">เสี่ยง</div></div>
          <div class="kpi"><div class="v err">{{ summary.fail }}</div><div class="l">ไม่ผ่าน</div></div>
          <div class="kpi"><div class="v">{{ summary.rate == null ? "-" : `${summary.rate}%` }}</div><div class="l">อัตราการเข้าร่วม (ไม่นับลา)</div></div>
          <div class="kpi"><div class="v">{{ fmtNum(summary.avgHours) }}</div><div class="l">ชั่วโมงสาธารณประโยชน์เฉลี่ยต่อคน (ถึงตอนนี้)</div></div>
          <div class="kpi"><div class="v">{{ summary.points }}</div><div class="l">คะแนนการเข้าร่วมรวมทั้งห้อง (เฉลี่ย {{ fmtNum(summary.avgPoints) }})</div></div>
        </div>

        <section class="card">
          <h2>นักเรียนที่ต้องติดตาม ({{ watchList.length }})</h2>
          <p v-if="!watchList.length" class="muted">ไม่มีนักเรียนที่เสี่ยง ไม่ผ่าน หรือต้องซ่อมกิจกรรม</p>
          <div v-else class="table-wrap">
            <table>
              <thead><tr><th>เลขที่</th><th>ชื่อ</th><th>สถานะ</th><th>กิจกรรมที่ไม่ผ่าน</th><th class="right">ต้องซ่อมอีก (ชม.)</th></tr></thead>
              <tbody>
                <tr v-for="w in watchList" :key="w.s.studentId">
                  <td>{{ w.s.number }}</td>
                  <td><button class="link" type="button" @click="openDetail(w.s)">{{ w.s.fullName }}</button>
                    <div v-if="w.r?.reasons?.length" class="small err">{{ w.r.reasons.map((r) => `${r.code} ${r.text}`).join(" · ") }}</div></td>
                  <td><span v-if="w.r" class="badge" :class="STATUS_CLASS[w.r.status]">{{ statusText(w.r) }}</span></td>
                  <td class="small">{{ w.missed.map((x) => x.name).join(", ") || "-" }}</td>
                  <td class="right">{{ needHours(w.r) > 0 ? fmtNum(needHours(w.r)) : "-" }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="card">
          <h2>การเข้าร่วมรายกิจกรรม</h2>
          <div class="table-wrap">
            <table>
              <thead><tr><th>วันที่</th><th>กิจกรรม</th><th class="right">ชม.</th><th class="right">เข้าร่วม</th><th class="right">ลา</th><th class="right">ขาด</th><th class="right">ร้อยละ</th></tr></thead>
              <tbody>
                <tr v-for="c in matrixCols" :key="c.id">
                  <td class="nowrap">{{ thaiDateShort(c.start) }}</td>
                  <td>{{ c.name }} <span v-if="c.remedial" class="badge info">ซ่อม</span><span v-else-if="c.counts === false" class="badge">ไม่ใช้คิดชั่วโมง</span></td>
                  <td class="right">{{ fmtNum(c.hours ?? 0) }}</td>
                  <td class="right">{{ colStats[c.id].joined }}</td>
                  <td class="right">{{ colStats[c.id].leave }}</td>
                  <td class="right" :class="{ err: colStats[c.id].absent }">{{ colStats[c.id].absent }}</td>
                  <td class="right">{{ colStats[c.id].rate == null ? (colStats[c.id].upcoming ? "ยังไม่ถึง" : "-") : `${colStats[c.id].rate}%` }}</td>
                </tr>
                <tr v-if="!matrixCols.length"><td colspan="7" class="muted">ยังไม่มีกิจกรรมของห้องนี้ในภาคเรียน</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="topPoints.length" class="card">
          <h2>คะแนนการเข้าร่วมสูงสุด</h2>
          <ol class="top">
            <li v-for="t in topPoints" :key="t.s.studentId"><button class="link" type="button" @click="openDetail(t.s)">{{ t.s.fullName }}</button> <span class="badge ok">{{ t.points }} คะแนน</span></li>
          </ol>
        </section>
      </template>
    </template>

    <!-- ตารางการเข้าร่วม: นักเรียน × กิจกรรม -->
    <section v-if="tab === 'matrix'" class="card">
      <div class="row between">
        <span class="small muted">{{ semester?.label }} · ผลคำนวณล่าสุด {{ updatedText }} · กดชื่อเพื่อดูเวลาเช็กอิน/เช็กเอาต์และคะแนน</span>
        <div class="row">
          <button class="btn sm" type="button" :disabled="busy" @click="refresh">คำนวณใหม่</button>
          <button class="btn sm" type="button" @click="exportMatrix">Excel</button>
        </div>
      </div>
      <p class="legend small">
        <span v-for="(v, k) in ACTIVITY_STATE_MARK" :key="k"><span class="cell" :class="v.cls">{{ v.mark }}</span> {{ ACTIVITY_STATE_LABEL[k] }}</span>
      </p>
      <p v-if="loadingResults" class="center"><span class="spinner dark"></span></p>
      <div v-else class="table-wrap matrix">
        <table>
          <thead>
            <tr>
              <th class="sticky">เลขที่ / ชื่อ</th>
              <th v-for="c in matrixCols" :key="c.id" class="act" :title="`${c.name} · ${thaiDateShort(c.start)} · ${fmtNum(c.hours ?? 0)} ชม.${c.counts === false ? ' · ไม่ใช้คิดชั่วโมง' : ''}`">
                <span class="d">{{ c.start ? thaiDateShort(c.start).replace(/ \d{2,4}$/, "") : "" }}</span><span class="n">{{ c.name }}</span>
              </th>
              <th class="right" title="ชั่วโมงสาธารณประโยชน์ที่ได้รับ/ที่กำหนด">ชม.</th><th>สถานะ</th><th class="right">คะแนน</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in students" :key="s.studentId">
              <td class="sticky nowrap"><button class="link" type="button" @click="openDetail(s)">{{ s.number }}. {{ s.fullName }}</button></td>
              <td v-for="c in matrixCols" :key="c.id" class="center">
                <span v-if="cells[s.studentId]?.[c.id]" class="cell" :class="ACTIVITY_STATE_MARK[cells[s.studentId][c.id].state]?.cls"
                  :title="`${ACTIVITY_STATE_LABEL[cells[s.studentId][c.id].state] ?? ''}${cells[s.studentId][c.id].presence == null ? '' : ` · อยู่ร่วม ${fmtNum(cells[s.studentId][c.id].presence)}%`} · ได้ ${fmtNum(cells[s.studentId][c.id].earned ?? 0)}/${fmtNum(cells[s.studentId][c.id].hours ?? 0)} ชม.`">{{ ACTIVITY_STATE_MARK[cells[s.studentId][c.id].state]?.mark ?? "?" }}</span>
                <span v-else class="muted">–</span>
              </td>
              <td class="right nowrap">{{ hoursText(results[s.studentId]) }}</td>
              <td><span v-if="results[s.studentId]" class="badge" :class="STATUS_CLASS[results[s.studentId].status]">{{ statusText(results[s.studentId]) }}</span></td>
              <td class="right">{{ results[s.studentId]?.points ?? 0 }}</td>
            </tr>
          </tbody>
          <tfoot v-if="students.length && matrixCols.length">
            <tr>
              <th class="sticky">ร้อยละเข้าร่วม</th>
              <th v-for="c in matrixCols" :key="c.id" class="center small">{{ colStats[c.id].rate == null ? "" : `${colStats[c.id].rate}%` }}</th>
              <th colspan="3"></th>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>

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
          <thead><tr><th>เลขที่</th><th>ชื่อ</th><th>ชม.</th><th>สถานะ</th><th>คะแนน</th><th v-if="moduleOn('face')">ใบหน้า</th><th>เครื่อง</th><th></th></tr></thead>
          <tbody>
            <tr v-for="s in students" :key="s.studentId">
              <td>{{ s.number }}</td>
              <td><button class="link" type="button" @click="openDetail(s)">{{ s.fullName }}</button><div v-if="results[s.studentId]?.reasons?.length" class="small err">{{ results[s.studentId].reasons.map((r) => `${r.code} ${r.text}`).join(" · ") }}</div></td>
              <td>{{ hoursText(results[s.studentId]) }}<div v-if="isShare(results[s.studentId])" class="small muted">อบรม {{ trainingText(results[s.studentId]) }}</div></td>
              <td><span v-if="results[s.studentId]" class="badge" :class="STATUS_CLASS[results[s.studentId].status]">{{ statusText(results[s.studentId]) }}</span></td>
              <td>{{ results[s.studentId]?.points ?? 0 }}</td>
              <td v-if="moduleOn('face')"><span class="badge" :class="{ ok: s.faceStatus === 'approved', warn: s.faceStatus === 'pending', bad: s.faceStatus === 'rejected' }">{{ FACE_STATUS_LABEL[s.faceStatus] }}</span></td>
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

    <!-- ติดตามการลงทะเบียนใบหน้า -->
    <template v-if="tab === 'register'">
      <p v-if="loadingStudents" class="center"><span class="spinner dark"></span></p>
      <RegistrationPanel v-else :students="students" :advisors="{ [classId]: advisorNames }" faces-link :filename="`การลงทะเบียนใบหน้า-${classLabel(classId).replace('/', '-')}.xlsx`" />
    </template>

    <!-- อนุมัติใบหน้า -->
    <section v-if="tab === 'faces'">
      <p v-if="loadingStudents" class="center"><span class="spinner dark"></span></p>
      <p v-else-if="!pendingFaces.length" class="muted">ไม่มีใบหน้ารออนุมัติ</p>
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
      <p v-if="loadingRequests" class="center"><span class="spinner dark"></span></p>
      <p v-else-if="!deviceReqs.length" class="muted">ไม่มีคำขอย้ายเครื่อง</p>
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
      <article v-for="l in sortedLeaves" :key="l.id" class="card">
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
      <p v-if="loadingRequests" class="center"><span class="spinner dark"></span></p>
      <p v-else-if="!notes.length" class="muted">ยังไม่มีหมายเหตุ</p>
    </section>

    <StudentDetail
      v-if="detail"
      :key="detail.studentId"
      :student="detail"
      :result="results[detail.studentId] ?? null"
      :semester="semester"
      :activities="activities"
      :notes="notes.filter((n) => n.studentId === detail.studentId)"
      @close="detail = null"
      @transcript="transcript(detail)"
      @note="addNote(detail)"
    />
  </main>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { addDoc, collection, doc, getDoc, getDocs, orderBy, query, serverTimestamp, where } from "firebase/firestore";
import { getDownloadURL, ref as sref } from "firebase/storage";
import { db } from "../../firebase";
import { storage } from "../../lib/storage";
import { moduleOn } from "../../lib/modules";
import { hasRole, myClasses, state } from "../../lib/state";
import { call, errorText } from "../../lib/api";
import { activeSemester } from "../../lib/semester";
import { loadClasses, studentsOfClasses } from "../../lib/data";
import { loadRecord } from "../../lib/studentRecord";
import {
  ACTIVITY_STATE_LABEL,
  ACTIVITY_STATE_MARK,
  classLabel,
  FACE_STATUS_LABEL,
  LEAVE_TYPE_LABEL,
  REQUEST_STATUS_LABEL,
  STATUS_CLASS,
  STATUS_LABEL,
} from "../../lib/labels";
import { fmtNum, thaiDateShort, thaiDateTime, toMs } from "../../lib/time";
import { awardedHours, hoursText, isShare, needHours, needsRepair, requiredHours, statusText, trainingText } from "../../lib/hours";
import { askReason, askText } from "../../lib/dialog";
import { toast } from "../../lib/toast";
import RegistrationPanel from "../../components/RegistrationPanel.vue";
import StudentDetail from "../../components/StudentDetail.vue";
import { needsFollow } from "../../lib/registration";

const route = useRoute();
const classId = computed(() => route.params.classId);
const selected = ref(classId.value);
// ครูที่ปรึกษาเลือกได้เฉพาะห้องของตน · ฝ่ายกิจการฯ เลือกได้ทุกห้อง
const allClasses = ref([]);
const classOptions = computed(() => (hasRole("affairs") ? allClasses.value : myClasses()));
const TABS = {
  overview: "ภาพรวม",
  matrix: "การเข้าร่วมรายกิจกรรม",
  students: "สถานะรายคน",
  register: "การลงทะเบียน",
  faces: "อนุมัติใบหน้า",
  devices: "ย้ายเครื่อง",
  leaves: "ใบลา",
  notes: "หมายเหตุ",
};
const TAB_MODULE = { register: "face", faces: "face", leaves: "leaves" };
const tabs = computed(() => Object.fromEntries(Object.entries(TABS).filter(([k]) => moduleOn(TAB_MODULE[k]))));
const tabOf = (v) => (typeof v === "string" && tabs.value[v] ? v : "overview");
const tab = ref(tabOf(route.query.tab));
watch(tabs, () => (tab.value = tabOf(tab.value)));
/** ผลประเมินเก่ากว่านี้จะคำนวณใหม่อัตโนมัติเมื่อเปิดหน้า */
const STALE_MS = 30 * 60_000;
const JOINED = ["attended", "partial", "no_checkout"];
const isMissed = (x) => needsRepair(x) || (x.state === "fraud" && x.counts !== false);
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
const loadingResults = ref(true);
const loadingStudents = ref(true);
const loadingRequests = ref(true);
const detail = ref(null);
const classDoc = ref(null);
let autoRefreshed = "";

const advisorNames = computed(() => (classDoc.value?.advisors ?? []).map((a) => a.name).join(", "));
/** คอลัมน์กิจกรรม: กิจกรรมที่เผยแพร่/ปิดแล้วของห้อง + กิจกรรมรายบุคคลที่อยู่ในผลประเมิน เรียงตามวัน */
const matrixCols = computed(() => {
  const m = new Map();
  for (const a of activities.value) {
    if (a.status === "published" || a.status === "closed") m.set(a.id, { id: a.id, name: a.name, start: a.start, hours: a.hours, remedial: !!a.isRemedial, counts: a.countsHours });
  }
  for (const r of Object.values(results)) {
    for (const x of r.activities ?? []) if (!m.has(x.id)) m.set(x.id, { id: x.id, name: x.name, start: x.start ?? null, hours: x.hours, remedial: x.remedial, counts: x.counts });
  }
  return [...m.values()].sort((a, b) => (toMs(a.start) ?? Number.MAX_SAFE_INTEGER) - (toMs(b.start) ?? Number.MAX_SAFE_INTEGER));
});
/** cells[studentId][activityId] = { state, earned, hours } จากผลประเมิน */
const cells = computed(() => {
  const out = {};
  for (const [sid, r] of Object.entries(results)) out[sid] = Object.fromEntries((r.activities ?? []).map((x) => [x.id, x]));
  return out;
});
const colStats = computed(() => {
  const out = {};
  for (const c of matrixCols.value) {
    const st = { joined: 0, leave: 0, absent: 0, upcoming: 0, rate: null };
    for (const s of students.value) {
      const x = cells.value[s.studentId]?.[c.id];
      if (!x) continue;
      const was = x.was ?? x.state; // ผ่านซ่อมแล้ว อัตราเข้าร่วมยังนับตามที่มาจริงในวันนั้น
      if (JOINED.includes(was)) st.joined++;
      else if (was === "leave") st.leave++;
      else if (was === "upcoming") st.upcoming++;
      else st.absent++;
    }
    const denom = st.joined + st.absent;
    if (denom > 0) st.rate = Math.round((st.joined / denom) * 100);
    out[c.id] = st;
  }
  return out;
});
const summary = computed(() => {
  const list = students.value.map((s) => results[s.studentId]).filter(Boolean);
  const n = (st) => list.filter((r) => r.status === st).length;
  const points = list.reduce((a, r) => a + (r.points ?? 0), 0);
  let joined = 0;
  let denom = 0;
  for (const st of Object.values(colStats.value)) {
    joined += st.joined;
    denom += st.joined + st.absent;
  }
  return {
    computed: list.length,
    pass: n("pass") + n("pass_remedial"),
    atRisk: n("at_risk"),
    fail: n("fail"),
    inProgress: n("in_progress"),
    rate: denom ? Math.round((joined / denom) * 100) : null,
    avgHours: list.length ? list.reduce((a, r) => a + awardedHours(r), 0) / list.length : 0,
    points,
    avgPoints: list.length ? points / list.length : 0,
  };
});
const SEVERITY = { fail: 0, at_risk: 1 };
const watchList = computed(() =>
  students.value
    .map((s) => {
      const r = results[s.studentId];
      return { s, r, missed: (r?.activities ?? []).filter(isMissed) };
    })
    .filter((w) => w.r && (w.r.status === "fail" || w.r.status === "at_risk" || w.missed.length))
    .sort((a, b) => (SEVERITY[a.r.status] ?? 2) - (SEVERITY[b.r.status] ?? 2) || b.missed.length - a.missed.length || a.s.number - b.s.number),
);
const topPoints = computed(() =>
  students.value
    .map((s) => ({ s, points: results[s.studentId]?.points ?? 0 }))
    .filter((t) => t.points > 0)
    .sort((a, b) => b.points - a.points || a.s.number - b.s.number)
    .slice(0, 5),
);

/** จำนวนที่ค้างของแต่ละแท็บ (ตัวเลขสีแดง) */
const todo = computed(() => ({
  matrix: { n: watchList.value.filter((w) => w.missed.length).length, what: "นักเรียนที่ยังค้างซ่อมกิจกรรม", unit: "คน" },
  students: { n: summary.value.atRisk + summary.value.fail, what: "นักเรียนที่เสี่ยงหรือไม่ผ่านเกณฑ์", unit: "คน" },
  register: { n: students.value.filter(needsFollow).length, what: "นักเรียนที่ยังไม่ลงทะเบียนหรือต้องลงทะเบียนใหม่", unit: "คน" },
  faces: { n: pendingFaces.value.length, what: "ใบหน้ารออนุมัติ", unit: "คน" },
  devices: { n: deviceReqs.value.length, what: "คำขอย้ายเครื่องรออนุมัติ", unit: "รายการ" },
  leaves: { n: leaves.value.filter((l) => l.status === "pending").length, what: "ใบลารออนุมัติ", unit: "รายการ" },
}));
/** ใบลาที่รออนุมัติขึ้นก่อน */
/** ใบลาของนักเรียนที่อยู่ในห้องตอนนี้ (ใบลาของปีก่อนเป็นของนักเรียนรุ่นก่อน) */
const roomLeaves = computed(() => leaves.value.filter((l) => l.status === "pending" || students.value.some((s) => s.studentId === l.studentId)));
const sortedLeaves = computed(() => [...roomLeaves.value].sort((a, b) => (b.status === "pending") - (a.status === "pending")));

const pendingFaces = computed(() => students.value.filter((s) => s.faceStatus === "pending"));
const updatedText = computed(() => (updatedAt.value ? thaiDateTime(updatedAt.value) : "-"));
const nameOf = (sid) => students.value.find((s) => s.studentId === sid)?.fullName ?? sid;

async function loadResults(cid) {
  const r = semester.value ? await getDocs(query(collection(db, "results"), where("semesterId", "==", semester.value.id), where("classId", "==", cid))) : [];
  if (cid !== classId.value) return;
  Object.keys(results).forEach((k) => delete results[k]);
  updatedAt.value = null;
  r.forEach((d) => {
    results[d.get("studentId")] = d.data();
    const at = d.get("computedAt");
    if (at && (!updatedAt.value || toMs(at) > toMs(updatedAt.value))) updatedAt.value = at;
  });
}

async function load() {
  const cid = classId.value;
  loadingResults.value = true;
  const [sem, cls, list] = await Promise.all([activeSemester(), getDoc(doc(db, `classes/${cid}`)).catch(() => null), studentsOfClasses([cid])]);
  if (cid !== classId.value) return; // เปลี่ยนห้องระหว่างโหลด
  semester.value = sem;
  classDoc.value = cls?.data() ?? null;
  students.value = list;
  loadingStudents.value = false;
  for (const s of pendingFaces.value) {
    getDownloadURL(sref(storage, `faces/${s.studentId}/thumb.jpg`)).then((url) => (thumbs[s.studentId] = url), () => undefined);
  }
  if (semester.value) {
    const acts = await getDocs(query(collection(db, "activities"), where("semesterId", "==", semester.value.id), orderBy("start", "desc")));
    if (cid !== classId.value) return;
    activities.value = acts.docs.map((d) => ({ id: d.id, ...d.data() })).filter((a) => a.targets?.includes(cid) && a.status !== "cancelled");
    await loadResults(cid);
    // ผลเก่าเกิน 30 นาที (หรือยังไม่เคยคำนวณ) → คำนวณใหม่ให้อัตโนมัติครั้งเดียวต่อห้อง
    const stale = !updatedAt.value || Date.now() - toMs(updatedAt.value) > STALE_MS;
    if (stale && students.value.length && autoRefreshed !== `${semester.value.id}/${cid}`) {
      autoRefreshed = `${semester.value.id}/${cid}`;
      const ok = await call("refreshClassResults", { classId: cid, semesterId: semester.value.id }).then(() => true, () => false);
      if (ok) await loadResults(cid);
    }
  }
  if (cid === classId.value) loadingResults.value = false;
}

/** งานรออนุมัติของห้อง โหลดแยกจากผลประเมิน ไม่ต้องรอการคำนวณผลใหม่ */
async function loadRequests() {
  const cid = classId.value;
  loadingRequests.value = true;
  const cls = where("classId", "==", cid);
  const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  try {
    const [dr, lv, nt] = await Promise.all([
      getDocs(query(collection(db, "deviceRequests"), cls, where("status", "==", "pending"))),
      moduleOn("leaves") ? getDocs(query(collection(db, "leaves"), cls, orderBy("createdAt", "desc"))) : { docs: [] },
      getDocs(query(collection(db, "notes"), cls, orderBy("at", "desc"))),
    ]);
    if (cid !== classId.value) return;
    [deviceReqs.value, leaves.value, notes.value] = [rows(dr), rows(lv), rows(nt)];
  } finally {
    if (cid === classId.value) loadingRequests.value = false;
  }
}
const loadAll = () =>
  Promise.all([load(), loadRequests()]).catch((e) => {
    loadingResults.value = loadingStudents.value = false;
    toast(errorText(e), "bad");
  });

async function act(fn, ok = "บันทึกแล้ว") {
  busy.value = true;
  try {
    await fn();
    toast(ok, "ok");
    await loadAll();
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  } finally {
    busy.value = false;
  }
}

const refresh = () => act(() => call("refreshClassResults", { classId: classId.value, semesterId: semester.value?.id }), "คำนวณผลใหม่แล้ว");
async function reviewFace(s, approve) {
  const note = approve ? "" : await askReason("นักเรียนจะเห็นข้อความนี้", { title: "เหตุผลที่ไม่อนุมัติ" });
  if (!approve && !note) return;
  act(() => call("reviewFace", { studentId: s.studentId, approve, note }));
}
function reviewDevice(r, approve) {
  act(() => call("reviewDeviceTransfer", { studentId: r.studentId, approve }));
}
async function reviewLeave(l, approve) {
  const note = approve ? "" : await askReason("นักเรียนจะเห็นข้อความนี้", { title: "เหตุผลที่ไม่อนุมัติ" });
  if (!approve && !note) return;
  act(() => call("reviewLeave", { leaveId: l.id, approve, note }));
}
function recordLeave() {
  act(async () => {
    await call("recordLeave", { ...leaveForm });
    leaveForm.reason = "";
  });
}
async function resetDevice(s) {
  const reason = await askReason(`${s.fullName} จะเข้าสู่ระบบบนเครื่องใหม่ได้`, { title: "ล้างการผูกเครื่อง" });
  if (!reason) return;
  act(() => call("resetStudentDevice", { studentId: s.studentId, reason }));
}
async function addNote(s) {
  const text = await askText(s.fullName, { title: "เพิ่มหมายเหตุ", label: "หมายเหตุ", multiline: true, okText: "บันทึก" });
  if (!text) return;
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
    const { rows, ledger, results: past } = await loadRecord(s);
    const { transcriptPdf } = await import("../../lib/reports");
    await transcriptPdf(s, rows, ledger, past.reverse());
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

function openDetail(s) {
  detail.value = s;
}

const EXPORT_STATE = { attended: "ผ่าน", remedied: "ผ่าน(ซ่อม)", partial: "ไม่ครบเวลา", no_checkout: "ไม่เช็กเอาต์", absent: "ขาด", leave: "ลา", fraud: "ทุจริต", upcoming: "" };
async function exportMatrix() {
  try {
    const { saveXlsx } = await import("../../lib/reports");
    const cols = matrixCols.value;
    const label = classLabel(classId.value);
    await saveXlsx(
      [
        {
          name: `การเข้าร่วม ${label}`,
          widths: [6, 30, ...cols.map(() => 12), 10, 10, 10, 10, 8, 16, 8],
          rows: [
            ["เลขที่", "ชื่อ-สกุล", ...cols.map((c) => `${c.start ? thaiDateShort(c.start) : ""} ${c.name}`.trim()), "ชม.สาธารณประโยชน์ที่ได้", "ชม.ที่กำหนด", "ชม.อบรมที่ผ่าน", "ชม.อบรมที่ใช้คิด", "ร้อยละ", "สถานะ", "คะแนน"],
            ...students.value.map((s) => {
              const r = results[s.studentId];
              return [
                s.number,
                s.fullName,
                ...cols.map((c) => EXPORT_STATE[cells.value[s.studentId]?.[c.id]?.state] ?? ""),
                r ? Number(fmtNum(awardedHours(r))) : "",
                r ? Number(fmtNum(requiredHours(r))) : "",
                r ? Number(fmtNum(r.earnedHours)) : "",
                r ? Number(fmtNum(r.baseHours)) : "",
                r ? Math.round(r.percent ?? 0) : "",
                statusText(r),
                r?.points ?? 0,
              ];
            }),
          ],
        },
        {
          name: "สรุปรายกิจกรรม",
          widths: [16, 40, 8, 10, 8, 8, 10],
          rows: [
            ["วันที่", "กิจกรรม", "ชม.", "เข้าร่วม", "ลา", "ขาด", "ร้อยละ"],
            ...cols.map((c) => {
              const st = colStats.value[c.id];
              return [c.start ? thaiDateShort(c.start) : "", c.name, c.hours ?? 0, st.joined, st.leave, st.absent, st.rate ?? ""];
            }),
          ],
        },
      ],
      `การเข้าร่วมกิจกรรม-${label.replace("/", "-")}-${semester.value?.id ?? ""}.xlsx`,
    );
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

// ลิงก์ภายในหน้าเดียวกัน (เช่น กดป้าย "รออนุมัติ" ในแท็บการลงทะเบียน)
watch(() => route.query.tab, (v) => v && (tab.value = tabOf(v)));
watch(classId, (c) => {
  selected.value = c;
  loadingStudents.value = true;
  // ตัวเลขงานค้างของห้องเดิมต้องไม่ค้างอยู่บนห้องใหม่
  [students.value, deviceReqs.value, leaves.value, notes.value] = [[], [], [], []];
  loadAll();
});
// ผู้ดูแลระบบเพิ่ม/เปลี่ยนห้องที่ปรึกษาระหว่างใช้งาน → โหลดใหม่เมื่อสิทธิ์อัปเดตแล้ว
watch(() => (state.claims.hc ?? []).join(","), loadAll);
onMounted(() => {
  loadAll();
  if (hasRole("affairs")) loadClasses().then((l) => (allClasses.value = l.map((c) => c.id))).catch(() => undefined);
});
</script>

<style scoped>
.room-pick { width: auto; min-width: 110px; }
.thumb { width: 120px; height: 120px; object-fit: cover; border-radius: 12px; background: #eee; }
.notes { padding-left: 18px; }
.nowrap { white-space: nowrap; }
.kpis { margin-bottom: 12px; }
.warn-text { color: var(--warn); }
.link { border: 0; background: none; padding: 0; font: inherit; color: var(--primary); cursor: pointer; text-align: left; text-decoration: underline; text-underline-offset: 3px; }
.top { padding-left: 22px; margin: 0; }
.top li { margin: 4px 0; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 14px; }
.cell { display: inline-grid; place-items: center; min-width: 24px; height: 24px; border-radius: 6px; font-weight: 700; background: #f1eef5; color: var(--muted); }
.cell.ok { background: var(--ok-bg); color: var(--ok); }
.cell.warn { background: var(--warn-bg); color: var(--warn); }
.cell.bad { background: var(--bad-bg); color: var(--bad); }
.cell.info { background: var(--info-bg); color: var(--info); }
.matrix { max-height: 70vh; }
.matrix table { border-collapse: separate; border-spacing: 0; }
.matrix th.act { min-width: 44px; max-width: 64px; vertical-align: bottom; font-weight: 600; }
.matrix th.act .d { display: block; font-size: 0.72rem; color: var(--muted); }
.matrix th.act .n { display: block; font-size: 0.75rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.matrix .sticky { position: sticky; left: 0; background: var(--card, #fff); z-index: 1; }
.matrix thead th { position: sticky; top: 0; background: var(--card, #fff); z-index: 2; }
.matrix thead th.sticky { z-index: 3; }
</style>
