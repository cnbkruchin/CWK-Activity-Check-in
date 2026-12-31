<template>
  <main class="container">
    <template v-if="moduleOn('face')">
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
    </template>

    <section v-for="a in actionable" :key="`now-${a.id}`" class="card now">
      <span class="badge ok">{{ canIn(a) ? "เปิดเช็กอินแล้ว" : "เปิดเช็กเอาต์แล้ว" }}</span>
      <h2>{{ a.name }}</h2>
      <p class="small muted">{{ thaiTime(a.start) }}–{{ thaiTime(a.end) }} · {{ a.location?.name || "จุดกิจกรรม" }} · {{ fmtNum(a.hours) }} ชม.</p>
      <RouterLink v-if="canIn(a)" class="btn primary xl block" :to="`/s/checkin/${a.id}?kind=in`">เช็กอิน</RouterLink>
      <RouterLink v-else class="btn ok xl block" :to="`/s/checkin/${a.id}?kind=out`">เช็กเอาต์</RouterLink>
    </section>

    <RateActivity v-if="toRate.length" :list="toRate" @rated="onRated" />
    <MyAwards />

    <section v-if="result" class="card">
      <div class="row between">
        <h2>ชั่วโมงสาธารณประโยชน์ {{ semester?.label }}</h2>
        <span class="badge" :class="STATUS_CLASS[result.status]">{{ statusText(result) }}</span>
      </div>
      <p class="big">{{ fmtNum(awardedHours(result)) }} / {{ fmtNum(requiredHours(result)) }} ชม.
        <small v-if="!result.finalized" class="muted">(ผลถึงตอนนี้)</small>
      </p>
      <div class="progress"><span :style="{ width: `${Math.min(100, result.percent)}%` }"></span></div>
      <template v-if="isShare(result)">
        <p class="small">
          <template v-if="result.baseHours > 0">ผ่านอบรม <strong>{{ trainingText(result) }} ชม.</strong> ({{ result.percent }}%) · เกณฑ์ {{ semester?.passPercent ?? 80 }}%</template>
          <template v-else>ยังไม่มีกิจกรรมที่ใช้คิดชั่วโมง</template>
          <template v-if="!result.finalized"><br /><span class="muted">ชั่วโมงจริงสรุปตอนท้ายภาคเรียน และเปลี่ยนได้ตามกิจกรรมที่จะมีเพิ่ม</span></template>
        </p>
      </template>
      <p class="small">คะแนนเชิงบวก <strong>{{ result.points }}</strong> คะแนน</p>
      <ul v-if="result.reasons?.length" class="small reasons">
        <li v-for="r in result.reasons" :key="r.code"><strong>{{ r.code }}</strong> {{ r.text }}</li>
      </ul>
    </section>

    <RoomScore v-if="semester && state.claims.classId && moduleOn('contest')" :key="state.claims.classId" :class-id="state.claims.classId" :semester-id="semester.id" list />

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
        📍 {{ a.location?.name || "จุดกิจกรรม" }} · {{ fmtNum(a.hours) }} ชม.<template v-if="a.countsHours === false"> (ไม่ใช้คิดชั่วโมงสาธารณประโยชน์)</template> · ผู้รับผิดชอบ {{ a.ownerNames?.length ? a.ownerNames.join(", ") : a.ownerName }}
      </p>
      <p v-if="att[a.id]?.checkInAt" class="ok-text small">
        ✔ เช็กอิน {{ thaiTime(att[a.id].checkInAt) }} {{ att[a.id].onTime ? "ตรงเวลา" : "สาย" }}
        <template v-if="att[a.id].checkOutAt"> · ✔ เช็กเอาต์ {{ thaiTime(att[a.id].checkOutAt) }} ({{ fmtNum(att[a.id].hoursEarned) }} ชม.)</template>
      </p>
      <div class="row">
        <span class="small muted">{{ hint(a) }}</span>
        <RouterLink v-if="showCard(a)" class="btn sm" to="/s/profile#card">แสดงบัตร QR ให้ครูสแกน</RouterLink>
      </div>
      <p v-if="modesOf(a).includes('D') && !byPhone(a)" class="small muted">กิจกรรมนี้เช็กอินที่ iPad ส่วนกลางหน้างาน</p>
    </article>

    <h2>กิจกรรมที่ผ่านมา</h2>
    <p v-if="!past.length && !loading" class="muted">ยังไม่มีกิจกรรมที่ผ่านมา</p>
    <div class="card" v-if="past.length">
      <div class="table-wrap">
        <table>
          <thead><tr><th>วันที่</th><th>กิจกรรม</th><th>ผล</th><th class="right">ชม.</th></tr></thead>
          <tbody>
            <tr v-for="a in past" :key="a.id">
              <td>{{ thaiDateShort(a.start) }}</td>
              <td>{{ a.name }}</td>
              <td><span class="badge" :class="outcome(a).cls">{{ outcome(a).label }}</span><div v-if="outcome(a).note" class="small muted">{{ outcome(a).note }}</div></td>
              <td class="right">{{ fmtNum(rowOf(a)?.earned ?? att[a.id]?.hoursEarned ?? 0) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <RouterLink v-if="moduleOn('leaves')" class="btn ghost" to="/s/requests">มีปัญหา? ยื่นคำร้อง/ใบลา</RouterLink>
    </div>
    <InstallHint />
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { collection, collectionGroup, doc, getDoc, getDocFromCache, getDocs, getDocsFromCache, limit, orderBy, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { state } from "../../lib/state";
import { activeSemester, savedSemester } from "../../lib/semester";
import { activityResult, awardedHours, isShare, requiredHours, stateOfAttendance, statusText, trainingText } from "../../lib/hours";
import { STATUS_CLASS } from "../../lib/labels";
import { fmtNum, serverNow, thaiDateShort, thaiTime, thaiWeekday, toMs } from "../../lib/time";
import { checkInState, checkOutState, windowTimes } from "../../lib/windows";
import InstallHint from "../../components/InstallHint.vue";
import MyAwards from "../../components/MyAwards.vue";
import RateActivity from "../../components/RateActivity.vue";
import RoomScore from "../../components/RoomScore.vue";
import { followUpReady } from "../../lib/awardFiles";
import { modesOf, moduleOn } from "../../lib/modules";
import { RATE_DAYS } from "../../lib/merits";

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
    if (!redirected && student.value && state.settings && needConsent.value && moduleOn("face")) {
      redirected = true;
      router.push("/s/onboarding");
    }
  },
  { immediate: true },
);

const times = (a) => windowTimes(a, state.settings?.windows);
/** เช็กอินเองด้วยมือถือได้ */
const byPhone = (a) => modesOf(a).some((m) => m === "A" || m === "B");
const openIn = (a) => a.status === "published" && !att[a.id]?.checkInAt && ["on_time", "late"].includes(checkInState(now.value, times(a)));
const openOut = (a) => a.status === "published" && !!att[a.id]?.checkInAt && !att[a.id].checkOutAt && checkOutState(now.value, times(a)) === "open";
const canIn = (a) => byPhone(a) && openIn(a);
const canOut = (a) => byPhone(a) && openOut(a);
/** กิจกรรมที่เช็กอินด้วยมือถือไม่ได้ และถึงเวลาแล้ว: ให้เปิดบัตรให้ครูสแกน */
const showCard = (a) => !byPhone(a) && modesOf(a).includes("C") && (openIn(a) || openOut(a));
function hint(a) {
  const t = times(a);
  if (a.status === "cancelled") return "ยกเลิกกิจกรรม";
  if (att[a.id]?.checkOutAt) return "เข้าร่วมเรียบร้อยแล้ว";
  if (now.value < t.checkInOpen) return `เปิดเช็กอิน ${thaiTime(t.checkInOpen)}`;
  if (att[a.id]?.checkInAt && now.value < t.checkOutOpen) return `เปิดเช็กเอาต์ ${thaiTime(t.checkOutOpen)}`;
  if (!att[a.id]?.checkInAt && now.value > t.checkInClose) return "ปิดเช็กอินแล้ว";
  if (showCard(a)) return att[a.id]?.checkInAt ? "เปิดเช็กเอาต์แล้ว" : "เปิดเช็กอินแล้ว";
  return "";
}

const upcoming = computed(() =>
  activities.value
    .filter((a) => a.status === "published" && now.value <= times(a).checkOutClose)
    .sort((x, y) => toMs(x.start) - toMs(y.start)),
);
const actionable = computed(() => upcoming.value.filter((a) => canIn(a) || canOut(a)));
const later = computed(() => upcoming.value.filter((a) => !actionable.value.includes(a)));
const past = computed(() => activities.value.filter((a) => !upcoming.value.includes(a) && a.status !== "cancelled").sort((x, y) => toMs(y.start) - toMs(x.start)));

/** กิจกรรมที่เช็กเอาต์แล้ว ยังไม่ประเมิน และยังไม่เกินกำหนด */
const toRate = computed(() =>
  followUpReady.value
    ? activities.value
        .filter((a) => a.status !== "cancelled" && att[a.id]?.checkOutAt && !att[a.id].ratedAt && !(att[a.id].flags ?? []).includes("fraud_confirmed"))
        .map((a) => ({ id: a.id, name: a.name, start: a.start, until: toMs(att[a.id].checkOutAt) + RATE_DAYS * 86_400_000 }))
        .filter((a) => a.until > now.value)
        .sort((x, y) => x.until - y.until)
    : [],
);
const onRated = (id) => (att[id] = { ...att[id], ratedAt: now.value });

/** ผลรายกิจกรรมจากผลประเมิน · กิจกรรมที่จบแล้วแต่ยังไม่ปิด = รอสรุปผล */
const rowOf = (a) => result.value?.activities?.find((x) => x.id === a.id);
function outcome(a) {
  if (a.status !== "closed") return activityResult({});
  const row = rowOf(a);
  return row ? activityResult(row) : activityResult({ state: stateOfAttendance(att[a.id]), presence: att[a.id]?.presencePercent, remedial: a.isRemedial }, { old: true });
}

const SERVER = { list: getDocs, one: getDoc, semester: activeSemester };
/** ข้อมูลที่เครื่องนี้จำไว้จากครั้งก่อน */
const DEVICE = { list: getDocsFromCache, one: getDocFromCache, semester: savedSemester };

async function readResult(sid, from) {
  const sem = await from.semester();
  if (!sem) return { sem: null, result: null };
  const r = await from.one(doc(db, `results/${sem.id}_${sid}`)).catch(() => null);
  return { sem, result: r ? (r.exists() ? r.data() : null) : undefined };
}

/** อ่านทุกส่วนพร้อมกัน · การเข้าร่วมอ่านครั้งเดียวทุกกิจกรรมแทนการอ่านทีละกิจกรรม */
async function readAll(from) {
  const { sid, classId } = state.claims;
  const shown = where("status", "in", ["published", "closed"]);
  const list = (...q) => from.list(query(...q)).catch(() => null);
  const [byClass, byStudent, mine, summary] = await Promise.all([
    list(collection(db, "activities"), where("targets", "array-contains", classId), shown, orderBy("start", "desc"), limit(40)),
    list(collection(db, "activities"), where("targetStudents", "array-contains", sid), shown, orderBy("start", "desc"), limit(20)),
    list(collectionGroup(db, "attendance"), where("studentId", "==", sid)),
    readResult(sid, from).catch(() => null),
  ]);
  const found = new Map();
  for (const snap of [byClass, byStudent]) snap?.forEach((d) => found.set(d.id, { id: d.id, ...d.data() }));
  return { activities: byClass || byStudent ? [...found.values()] : null, mine, summary };
}

/** ส่วนที่อ่านไม่สำเร็จ (เน็ตหลุด) คงข้อมูลที่แสดงอยู่ไว้ */
function show({ activities: list, mine, summary }) {
  if (mine) {
    const now = Object.fromEntries(mine.docs.map((d) => [d.ref.parent.parent.id, d.data()]));
    for (const id of Object.keys(att)) if (!now[id]) delete att[id]; // ครูล้างหรือแก้การเข้าร่วม
    Object.assign(att, now);
  }
  if (summary) semester.value = summary.sem;
  if (summary && summary.result !== undefined) result.value = summary.result;
  if (list) activities.value = list;
  loading.value = false;
}

let run = 0;
/** แสดงข้อมูลที่เครื่องจำไว้ทันที แล้วเปลี่ยนเป็นข้อมูลล่าสุดเมื่อเซิร์ฟเวอร์ตอบ */
async function load() {
  const mine = ++run;
  if (loading.value) {
    readAll(DEVICE).then(
      (r) => mine === run && loading.value && r.activities?.length && show(r),
      () => undefined,
    );
  }
  const latest = await readAll(SERVER);
  if (mine === run) show(latest);
}

onMounted(load);
// ผู้ดูแลระบบย้ายห้องระหว่างใช้งาน → โหลดกิจกรรมของห้องใหม่
watch(() => state.claims.classId, (c) => c && load()); // ออกจากระบบแล้วไม่มีห้อง ไม่ต้องโหลด
</script>

<style scoped>
.now { display: grid; gap: 8px; justify-items: start; border: 2px solid var(--primary); }
.now h2, .now p { margin: 0; }
.act h3 { margin-bottom: 4px; }
.reasons { margin: 8px 0 0; padding-left: 18px; color: var(--bad); }
</style>
