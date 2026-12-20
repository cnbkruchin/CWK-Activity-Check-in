<template>
  <main class="container">
    <InstallHint />
    <h1>สวัสดี {{ state.teacher?.name }}</h1>
    <p class="muted small">บทบาท: {{ state.roles.map((r) => ROLE_LABEL[r]).join(", ") }} · {{ thaiWeekday(Date.now()) }}</p>

    <div v-if="hasRole('homeroom') && hc.length" class="grid-3">
      <RouterLink v-for="c in hc" :key="c" class="kpi link" :to="`/t/class/${c}`">
        <div class="v">{{ classLabel(c) }}</div>
        <div class="l">ใบหน้ารออนุมัติ {{ pending[c]?.faces ?? 0 }} · ใบลา {{ pending[c]?.leaves ?? 0 }} · ย้ายเครื่อง {{ pending[c]?.devices ?? 0 }}</div>
        <div v-if="pending[c]?.res" class="l">
          ผ่าน {{ pending[c].res.pass }} · <span :class="{ warn: pending[c].res.atRisk }">เสี่ยง {{ pending[c].res.atRisk }}</span> ·
          <span :class="{ bad: pending[c].res.fail }">ไม่ผ่าน {{ pending[c].res.fail }}</span> · คะแนนรวม {{ pending[c].res.points }}
        </div>
      </RouterLink>
    </div>

    <div v-if="hasRole('affairs', 'admin')" class="grid-3 mt">
      <RouterLink class="kpi link" to="/t/approvals"><div class="v">{{ appeals }}</div><div class="l">คำร้องรอพิจารณา</div></RouterLink>
      <RouterLink class="kpi link" to="/t/activities/new"><div class="v">+</div><div class="l">สร้างกิจกรรมใหม่</div></RouterLink>
      <RouterLink class="kpi link" to="/t/dashboard"><div class="v">📊</div><div class="l">Dashboard</div></RouterLink>
    </div>

    <h2 class="mt">กิจกรรมวันนี้</h2>
    <p v-if="loading" class="center"><span class="spinner dark"></span></p>
    <p v-else-if="!today.length" class="muted">ไม่มีกิจกรรมวันนี้</p>
    <article v-for="a in today" :key="a.id" class="card">
      <div class="row between">
        <h3><RouterLink :to="`/t/activities/${a.id}`">{{ a.name }}</RouterLink></h3>
        <span class="small">{{ thaiTime(a.start) }}–{{ thaiTime(a.end) }}</span>
      </div>
      <p class="small muted">📍 {{ a.location?.name }} · ผู้รับผิดชอบ {{ ownerNamesOf(a) }} · เป้าหมาย {{ a.targetCount }} คน</p>
      <div v-if="ownsActivity(a) || hasRole('affairs', 'admin')" class="row">
        <RouterLink class="btn sm primary" :to="`/t/activities/${a.id}`">ติดตามสด</RouterLink>
        <RouterLink v-if="a.modes?.includes('A')" class="btn sm" :to="`/t/activities/${a.id}/qr`">จอ QR</RouterLink>
        <RouterLink v-if="a.modes?.includes('C')" class="btn sm" :to="`/t/activities/${a.id}/scan`">สแกนบัตร</RouterLink>
      </div>
    </article>
  </main>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { collection, getCountFromServer, getDocs, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { hasRole, ownerNamesOf, ownsActivity, state } from "../../lib/state";
import { classLabel, ROLE_LABEL } from "../../lib/labels";
import { dateKey, thaiTime, thaiWeekday } from "../../lib/time";
import { activeSemester } from "../../lib/semester";
import InstallHint from "../../components/InstallHint.vue";

const hc = computed(() => state.teacher?.homeroomClasses ?? state.claims.hc ?? []);
const pending = reactive({});
const appeals = ref(0);
const today = ref([]);
const loading = ref(true);

async function count(q) {
  try {
    return (await getCountFromServer(q)).data().count;
  } catch {
    return 0;
  }
}

onMounted(async () => {
  const key = dateKey();
  const start = new Date(`${key}T00:00:00+07:00`);
  const end = new Date(start.getTime() + 86_400_000);
  const snap = await getDocs(query(collection(db, "activities"), where("status", "==", "published"), where("start", ">=", start), where("start", "<", end))).catch(() => null);
  today.value = (snap?.docs ?? [])
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((a) => hasRole("affairs", "admin", "executive") || ownsActivity(a) || a.targets?.some((c) => hc.value.includes(c)))
    .sort((x, y) => x.start.toMillis() - y.start.toMillis());
  loading.value = false;

  const sem = hc.value.length ? await activeSemester().catch(() => null) : null;
  for (const c of hc.value) {
    let res = null;
    if (sem) {
      const r = await getDocs(query(collection(db, "results"), where("semesterId", "==", sem.id), where("classId", "==", c))).catch(() => null);
      const list = r?.docs.map((d) => d.data()) ?? [];
      if (list.length) {
        const n = (...st) => list.filter((x) => st.includes(x.status)).length;
        res = { pass: n("pass", "pass_remedial"), atRisk: n("at_risk"), fail: n("fail"), points: list.reduce((a, x) => a + (x.points ?? 0), 0) };
      }
    }
    pending[c] = {
      res,
      faces: await count(query(collection(db, "students"), where("classId", "==", c), where("faceStatus", "==", "pending"))),
      leaves: await count(query(collection(db, "leaves"), where("classId", "==", c), where("status", "==", "pending"))),
      devices: await count(query(collection(db, "deviceRequests"), where("classId", "==", c), where("status", "==", "pending"))),
    };
  }
  if (hasRole("affairs", "admin")) appeals.value = await count(query(collection(db, "appeals"), where("status", "==", "pending")));
});
</script>

<style scoped>
.kpi.link { text-decoration: none; color: inherit; }
.kpi .warn { color: var(--warn); font-weight: 700; }
.kpi .bad { color: var(--bad); font-weight: 700; }
.mt { margin-top: 14px; }
</style>
