<template>
  <main class="container">
    <div class="row between">
      <h1>กิจกรรม</h1>
      <RouterLink v-if="isAffairs" class="btn primary" to="/t/activities/new">+ สร้างกิจกรรม</RouterLink>
    </div>
    <div class="card row">
      <label class="field">ภาคเรียน
        <select v-model="semesterId">
          <option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option>
        </select>
      </label>
      <label class="field">สถานะ
        <select v-model="status">
          <option value="">ทั้งหมด</option>
          <option v-for="(v, k) in ACTIVITY_STATUS_LABEL" :key="k" :value="k">{{ v }}</option>
        </select>
      </label>
      <label v-if="isAffairs || isExec" class="check"><input v-model="mineOnly" type="checkbox" /> เฉพาะที่ฉันรับผิดชอบ</label>
    </div>

    <p v-if="loading" class="center"><span class="spinner dark"></span></p>
    <article v-for="a in filtered" :key="a.id" class="card">
      <div class="row between">
        <h3><RouterLink :to="`/t/activities/${a.id}`">{{ a.name }}</RouterLink></h3>
        <span class="badge" :class="{ ok: a.status === 'published', info: a.status === 'draft', bad: a.status === 'cancelled' }">{{ ACTIVITY_STATUS_LABEL[a.status] }}</span>
      </div>
      <p class="small muted">
        {{ thaiWeekday(a.start) }} {{ thaiTime(a.start) }}–{{ thaiTime(a.end) }} · {{ a.type }} · {{ fmtNum(a.hours) }} ชม. ·
        เป้าหมาย {{ a.targetCount }} คน ({{ targetsText(a) }}) · ผู้รับผิดชอบ {{ ownerNamesOf(a) }}
        <span v-if="a.modes?.includes('D')"> · iPad {{ a.assignedKiosks?.length ?? 0 }}/{{ a.kioskCountOverride ?? a.kioskCountAuto }} เครื่อง</span>
      </p>
      <div class="row">
        <RouterLink class="btn sm" :to="`/t/activities/${a.id}`">ติดตามสด</RouterLink>
        <RouterLink v-if="a.status === 'published' && a.modes?.includes('A') && canManage(a)" class="btn sm" :to="`/t/activities/${a.id}/qr`">จอ QR</RouterLink>
        <RouterLink v-if="isAffairs && a.status !== 'closed' && a.status !== 'cancelled'" class="btn sm" :to="`/t/activities/${a.id}/edit`">แก้ไข</RouterLink>
      </div>
    </article>
    <p v-if="!loading && !filtered.length" class="muted">ไม่มีกิจกรรม</p>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { hasRole, ownerNamesOf, ownsActivity, state } from "../../lib/state";
import { allSemesters } from "../../lib/semester";
import { ACTIVITY_STATUS_LABEL, classLabel } from "../../lib/labels";
import { fmtNum, thaiTime, thaiWeekday } from "../../lib/time";

const isAffairs = computed(() => hasRole("affairs", "admin"));
const isExec = computed(() => hasRole("executive"));
const semesters = ref([]);
const semesterId = ref("");
const status = ref("");
const mineOnly = ref(!isAffairs.value && !isExec.value);
const list = ref([]);
const loading = ref(true);

const canManage = (a) => isAffairs.value || ownsActivity(a);
const targetsText = (a) => {
  if (a.targetLabel) return a.targetLabel;
  const t = a.targets ?? [];
  if (t.length > 4) return `${t.length} ห้อง`;
  return [...t.map(classLabel), ...((a.targetStudents ?? []).length ? [`${a.targetStudents.length} คน`] : [])].join(", ");
};

const filtered = computed(() =>
  list.value.filter((a) => (!status.value || a.status === status.value) && (!mineOnly.value || ownsActivity(a))),
);

async function load() {
  if (!semesterId.value) return;
  loading.value = true;
  const qs = isAffairs.value || isExec.value
    ? [query(collection(db, "activities"), where("semesterId", "==", semesterId.value), orderBy("start", "desc"))]
    : [
        // ผู้รับผิดชอบคนแรก (ข้อมูลเดิม) + ผู้รับผิดชอบร่วม
        query(collection(db, "activities"), where("owner", "==", state.claims.tid), orderBy("start", "desc")),
        query(collection(db, "activities"), where("owners", "array-contains", state.claims.tid), orderBy("start", "desc")),
      ];
  const snaps = await Promise.all(qs.map((q) => getDocs(q).catch(() => null)));
  const byId = new Map();
  for (const snap of snaps) snap?.docs.forEach((d) => byId.set(d.id, { id: d.id, ...d.data() }));
  list.value = [...byId.values()]
    .filter((a) => a.semesterId === semesterId.value)
    .sort((x, y) => (y.start?.toMillis?.() ?? 0) - (x.start?.toMillis?.() ?? 0));
  loading.value = false;
}

onMounted(async () => {
  semesters.value = await allSemesters();
  semesterId.value = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  if (!semesterId.value) loading.value = false;
});
watch(semesterId, load);
</script>
