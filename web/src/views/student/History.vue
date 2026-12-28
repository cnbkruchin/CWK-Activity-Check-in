<template>
  <main class="container">
    <div class="row between">
      <h1>ชั่วโมงและคะแนนของฉัน</h1>
      <button class="btn" type="button" :disabled="busy" @click="transcript">📄 Activity Transcript (PDF)</button>
    </div>

    <div class="grid-3 kpis">
      <div class="kpi"><div class="v">{{ fmtNum(totalHours) }}</div><div class="l">ชั่วโมงสาธารณประโยชน์ (รวมทุกภาค)</div></div>
      <div class="kpi"><div class="v">{{ totalPoints }}</div><div class="l">คะแนนเชิงบวกรวม</div></div>
      <div class="kpi"><div class="v">{{ rows.filter((r) => r.checkInAt).length }}</div><div class="l">กิจกรรมที่เข้าร่วม</div></div>
    </div>

    <section v-if="results.length" class="card">
      <h2>ชั่วโมงสาธารณประโยชน์รายภาคเรียน</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>ภาคเรียน</th><th class="right">ได้รับ (ชม.)</th><th class="right">ผ่านอบรม (ชม.)</th></tr></thead>
          <tbody>
            <tr v-for="r in results" :key="r.semesterId">
              <td>{{ r.semesterLabel }}<br /><span class="badge" :class="STATUS_CLASS[r.status]">{{ statusText(r) }}</span></td>
              <td class="right">{{ hoursText(r) }}</td>
              <td class="right">{{ trainingText(r) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>ประวัติการเข้าร่วม</h2>
      <p v-if="loading" class="center"><span class="spinner dark"></span></p>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th>วันที่</th><th>กิจกรรม</th><th>เช็กอิน</th><th>เช็กเอาต์</th><th>วิธี</th><th class="right">ชม.</th></tr></thead>
          <tbody>
            <tr v-for="r in rows" :key="r.activityId">
              <td>{{ thaiDateShort(r.activity?.start) }}</td>
              <td>{{ r.activity?.name ?? r.activityId }}</td>
              <td>{{ r.checkInAt ? thaiTime(r.checkInAt) : "-" }} <span v-if="r.checkInAt" class="badge" :class="r.onTime ? 'ok' : 'warn'">{{ r.onTime ? "ตรงเวลา" : "สาย" }}</span></td>
              <td>{{ r.checkOutAt ? thaiTime(r.checkOutAt) : "-" }}</td>
              <td>{{ MODE_SHORT[r.mode] ?? "-" }}</td>
              <td class="right">{{ fmtNum(r.hoursEarned ?? 0) }}</td>
            </tr>
            <tr v-if="!rows.length"><td colspan="6" class="muted">ยังไม่มีประวัติ</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="card">
      <h2>รายการคะแนน</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>วันที่</th><th>รายการ</th><th class="right">คะแนน</th></tr></thead>
          <tbody>
            <tr v-for="l in ledger" :key="l.id">
              <td>{{ thaiDateShort(l.createdAt) }}</td>
              <td>{{ l.activityName ? `${l.activityName} – ` : "" }}{{ l.reason }}</td>
              <td class="right" :class="l.points < 0 ? 'err' : 'ok-text'">{{ l.points > 0 ? "+" : "" }}{{ l.points }}</td>
            </tr>
            <tr v-if="!ledger.length"><td colspan="3" class="muted">ยังไม่มีคะแนน</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { collection, collectionGroup, doc, getDoc, getDocs, orderBy, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { state } from "../../lib/state";
import { awardedHours, hoursText, statusText, trainingText } from "../../lib/hours";
import { MODE_SHORT, STATUS_CLASS } from "../../lib/labels";
import { allSemesters } from "../../lib/semester";
import { fmtNum, thaiDateShort, thaiTime, toMs } from "../../lib/time";
import { errorText } from "../../lib/api";
import { toast } from "../../lib/toast";

const rows = ref([]);
const ledger = ref([]);
const results = ref([]);
const loading = ref(true);
const busy = ref(false);
const totalHours = computed(() => results.value.reduce((s, r) => s + awardedHours(r), 0));
const totalPoints = computed(() => ledger.value.reduce((s, l) => s + (l.points ?? 0), 0));

async function loadResults(sid) {
  const [snap, semesters] = await Promise.all([getDocs(query(collection(db, "results"), where("studentId", "==", sid))), allSemesters()]);
  const label = (id) => semesters.find((s) => s.id === id)?.label ?? id;
  results.value = snap.docs.map((d) => ({ ...d.data(), semesterLabel: label(d.get("semesterId")) })).sort((a, b) => b.semesterId.localeCompare(a.semesterId));
}

onMounted(async () => {
  const sid = state.claims.sid;
  loadResults(sid).catch((e) => toast(errorText(e), "bad"));
  try {
    const snap = await getDocs(query(collectionGroup(db, "attendance"), where("studentId", "==", sid)));
    const list = await Promise.all(
      snap.docs.map(async (d) => {
        const activityId = d.ref.parent.parent.id;
        const a = await getDoc(doc(db, `activities/${activityId}`)).catch(() => null);
        return { activityId, ...d.data(), activity: a?.exists() ? a.data() : null };
      }),
    );
    rows.value = list.sort((x, y) => (toMs(y.activity?.start) ?? 0) - (toMs(x.activity?.start) ?? 0));
    const l = await getDocs(query(collection(db, "pointsLedger"), where("studentId", "==", sid), orderBy("createdAt", "desc")));
    ledger.value = l.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loading.value = false;
});

async function transcript() {
  busy.value = true;
  try {
    const { transcriptPdf } = await import("../../lib/reports");
    await transcriptPdf(state.student, rows.value, ledger.value, results.value);
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}
</script>
