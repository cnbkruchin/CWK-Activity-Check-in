<template>
  <main class="container">
    <div v-if="needConsent" class="alert warn stack">
      <strong>{{ consentOutdated ? "ข้อความความยินยอมมีการปรับปรุง" : "ยังไม่ได้ตั้งค่าการยืนยันตัวตนด้วยใบหน้า" }}</strong>
      <span class="small">อ่านข้อมูลการเก็บใบหน้า แล้วเลือกยินยอมหรือไม่ยินยอม (ไม่ยินยอมยังเช็กอินด้วยบัตร QR ได้โดยไม่เสียสิทธิ์)</span>
      <RouterLink class="btn primary" to="/s/onboarding">ดำเนินการ</RouterLink>
    </div>
    <div v-else-if="student?.faceStatus === 'pending'" class="alert info">⏳ ใบหน้ารอครูที่ปรึกษาอนุมัติ ระหว่างนี้เช็กอินด้วยบัตร QR กับครู (รูปแบบ C) หรือที่ iPad ได้</div>
    <div v-else-if="student?.faceStatus === 'rejected'" class="alert bad stack">
      <span>ใบหน้าไม่ผ่านการอนุมัติ: {{ student.faceNote }}</span>
      <RouterLink class="btn" to="/s/onboarding">ลงทะเบียนใบหน้าใหม่</RouterLink>
    </div>

    <section v-for="a in actionable" :key="`now-${a.id}`" class="card now">
      <span class="badge ok">{{ canIn(a) ? "เปิดเช็กอินแล้ว" : "เปิดเช็กเอาต์แล้ว" }}</span>
      <h2>{{ a.name }}</h2>
      <p class="small muted">{{ thaiTime(a.start) }}–{{ thaiTime(a.end) }} · {{ a.location?.name || "จุดกิจกรรม" }} · {{ fmtNum(a.hours) }} ชม.</p>
      <RouterLink v-if="canIn(a)" class="btn primary xl block" :to="`/s/checkin/${a.id}?kind=in`">เช็กอิน</RouterLink>
      <RouterLink v-else class="btn ok xl block" :to="`/s/checkin/${a.id}?kind=out`">เช็กเอาต์</RouterLink>
    </section>

    <section v-if="result" class="card">
      <div class="row between">
        <h2>ชั่วโมงสาธารณประโยชน์ {{ semester?.label }}</h2>
        <span class="badge" :class="STATUS_CLASS[result.status]">{{ STATUS_LABEL[result.status] }}</span>
      </div>
      <p class="big">{{ fmtNum(result.earnedHours) }} / {{ fmtNum(result.baseHours) }} ชม.
        <small class="muted">(เกณฑ์ผ่าน {{ fmtNum(result.thresholdHours) }} ชม.)</small>
      </p>
      <div class="progress"><span :style="{ width: `${Math.min(100, result.percent)}%` }"></span></div>
      <p class="row between small"><span>คะแนนเชิงบวก <strong>{{ result.points }}</strong> คะแนน</span><span>ร้อยละ {{ result.percent }}</span></p>
      <ul v-if="result.reasons?.length" class="small reasons">
        <li v-for="r in result.reasons" :key="r.code"><strong>{{ r.code }}</strong> {{ r.text }}</li>
      </ul>
    </section>

    <h2>กิจกรรมวันนี้และที่กำลังจะมาถึง</h2>
    <div v-if="loading" class="card"><div class="skeleton"></div></div>
    <p v-else-if="!later.length" class="muted">{{ actionable.length ? "ไม่มีกิจกรรมอื่นที่กำลังจะมาถึง" : "ยังไม่มีกิจกรรมที่กำลังจะมาถึง" }}</p>
    <article v-for="a in later" :key="a.id" class="card act">
      <div class="row between">
        <h3>{{ a.name }}</h3>
        <span v-if="a.isRemedial" class="badge warn">กิจกรรมซ่อม</span>
      </div>
      <p class="small muted">
        {{ thaiWeekday(a.start) }} · {{ thaiTime(a.start) }}–{{ thaiTime(a.end) }}<br />
        📍 {{ a.location?.name || "จุดกิจกรรม" }} · {{ fmtNum(a.hours) }} ชม. · ผู้รับผิดชอบ {{ a.ownerNames?.length ? a.ownerNames.join(", ") : a.ownerName }}
      </p>
      <p v-if="att[a.id]?.checkInAt" class="ok-text small">
        ✔ เช็กอิน {{ thaiTime(att[a.id].checkInAt) }} {{ att[a.id].onTime ? "ตรงเวลา" : "สาย" }}
        <template v-if="att[a.id].checkOutAt"> · ✔ เช็กเอาต์ {{ thaiTime(att[a.id].checkOutAt) }} ({{ fmtNum(att[a.id].hoursEarned) }} ชม.)</template>
      </p>
      <div class="row">
        <span class="small muted">{{ hint(a) }}</span>
      </div>
      <p v-if="a.modes?.includes('D') && !a.modes.includes('A') && !a.modes.includes('B')" class="small muted">กิจกรรมนี้เช็กอินที่ iPad ส่วนกลางหน้างาน</p>
    </article>

    <h2>กิจกรรมที่ผ่านมา</h2>
    <p v-if="!past.length && !loading" class="muted">ยังไม่มีกิจกรรมที่ผ่านมา</p>
    <div class="card" v-if="past.length">
      <div class="table-wrap">
        <table>
          <thead><tr><th>วันที่</th><th>กิจกรรม</th><th>สถานะ</th><th class="right">ชม.</th></tr></thead>
          <tbody>
            <tr v-for="a in past" :key="a.id">
              <td>{{ thaiDateShort(a.start) }}</td>
              <td>{{ a.name }}</td>
              <td>{{ pastState(a) }}</td>
              <td class="right">{{ fmtNum(att[a.id]?.hoursEarned ?? 0) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <RouterLink class="btn ghost" to="/s/requests">มีปัญหา? ยื่นคำร้อง/ใบลา</RouterLink>
    </div>
    <InstallHint />
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { collection, collectionGroup, doc, getDoc, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { state } from "../../lib/state";
import { activeSemester } from "../../lib/semester";
import { STATUS_CLASS, STATUS_LABEL } from "../../lib/labels";
import { fmtNum, serverNow, thaiDateShort, thaiTime, thaiWeekday, toMs } from "../../lib/time";
import { checkInState, checkOutState, windowTimes } from "../../lib/windows";
import InstallHint from "../../components/InstallHint.vue";

const router = useRouter();
const student = computed(() => state.student);
const semester = ref(null);
const result = ref(null);
const activities = ref([]);
const att = reactive({});
const loading = ref(true);
const now = ref(serverNow());
const tick = setInterval(() => (now.value = serverNow()), 15_000);
onBeforeUnmount(() => clearInterval(tick));

const consentVersion = computed(() => state.settings?.consent?.version ?? "1.0");
const consentOutdated = computed(() => !!student.value?.consent && student.value.consent.version !== consentVersion.value);
const needConsent = computed(() => {
  const c = student.value?.consent;
  if (!student.value) return false;
  return !c || c.version !== consentVersion.value;
});

// ไปหน้าความยินยอมอัตโนมัติครั้งแรก
let redirected = false;
watch(
  () => [student.value?.id, needConsent.value, state.settings],
  () => {
    if (!redirected && student.value && state.settings && needConsent.value) {
      redirected = true;
      router.push("/s/onboarding");
    }
  },
  { immediate: true },
);

const times = (a) => windowTimes(a, state.settings?.windows);
const canIn = (a) => {
  if (a.status !== "published" || att[a.id]?.checkInAt) return false;
  if (!a.modes?.some((m) => m === "A" || m === "B")) return false;
  const s = checkInState(now.value, times(a));
  return s === "on_time" || s === "late";
};
const canOut = (a) => {
  if (a.status !== "published" || !att[a.id]?.checkInAt || att[a.id]?.checkOutAt) return false;
  if (!a.modes?.some((m) => m === "A" || m === "B")) return false;
  return checkOutState(now.value, times(a)) === "open";
};
function hint(a) {
  const t = times(a);
  if (a.status === "cancelled") return "ยกเลิกกิจกรรม";
  if (att[a.id]?.checkOutAt) return "เข้าร่วมเรียบร้อยแล้ว";
  if (now.value < t.checkInOpen) return `เปิดเช็กอิน ${thaiTime(t.checkInOpen)}`;
  if (att[a.id]?.checkInAt && now.value < t.checkOutOpen) return `เปิดเช็กเอาต์ ${thaiTime(t.checkOutOpen)}`;
  if (!att[a.id]?.checkInAt && now.value > t.checkInClose) return "ปิดเช็กอินแล้ว";
  return "";
}

const upcoming = computed(() =>
  activities.value
    .filter((a) => a.status === "published" && now.value <= times(a).checkOutClose)
    .sort((x, y) => toMs(x.start) - toMs(y.start)),
);
const actionable = computed(() => upcoming.value.filter((a) => canIn(a) || canOut(a)));
const later = computed(() => upcoming.value.filter((a) => !actionable.value.includes(a)));
const past = computed(() => activities.value.filter((a) => !upcoming.value.includes(a) && a.status !== "cancelled"));

function pastState(a) {
  const r = att[a.id];
  if (!r?.checkInAt) return "ขาด";
  if (!r.checkOutAt) return "ไม่เช็กเอาต์";
  if (!(r.hoursEarned > 0)) return "อยู่ไม่ครบตามเกณฑ์";
  return r.onTime ? "เข้าร่วม (ตรงเวลา)" : "เข้าร่วม (สาย)";
}

async function loadResult(sid) {
  semester.value = await activeSemester();
  if (!semester.value) return;
  const r = await getDoc(doc(db, `results/${semester.value.id}_${sid}`));
  result.value = r.exists() ? r.data() : null;
}

/** อ่านทุกส่วนพร้อมกัน · การเข้าร่วมอ่านครั้งเดียวทุกกิจกรรมแทนการอ่านทีละกิจกรรม */
async function load() {
  const sid = state.claims.sid;
  const classId = state.claims.classId;
  const shown = where("status", "in", ["published", "closed"]);
  const [byClass, byStudent, mine] = await Promise.all([
    getDocs(query(collection(db, "activities"), where("targets", "array-contains", classId), shown, orderBy("start", "desc"), limit(40))).catch(() => null),
    getDocs(query(collection(db, "activities"), where("targetStudents", "array-contains", sid), shown, orderBy("start", "desc"), limit(20))).catch(() => null),
    getDocs(query(collectionGroup(db, "attendance"), where("studentId", "==", sid))).catch(() => null),
    loadResult(sid).catch(() => undefined),
  ]);
  mine?.forEach((d) => (att[d.ref.parent.parent.id] = d.data()));
  const map = new Map();
  for (const snap of [byClass, byStudent]) snap?.forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
  activities.value = [...map.values()];
  loading.value = false;
}

onMounted(load);
// ผู้ดูแลระบบย้ายห้องระหว่างใช้งาน → โหลดกิจกรรมของห้องใหม่
watch(() => state.claims.classId, load);
</script>

<style scoped>
.now { display: grid; gap: 8px; justify-items: start; border: 2px solid var(--primary); }
.now h2, .now p { margin: 0; }
.act h3 { margin-bottom: 4px; }
.reasons { margin: 8px 0 0; padding-left: 18px; color: var(--bad); }
</style>
