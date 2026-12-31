<template>
  <main class="container">
    <div class="row between">
      <h1>{{ seesAll ? "กิจกรรม" : "กิจกรรมที่รับผิดชอบ" }}</h1>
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
      <label v-if="seesAll" class="check"><input v-model="mineOnly" type="checkbox" /> เฉพาะที่ฉันรับผิดชอบ</label>
    </div>

    <p v-if="loading" class="center"><span class="spinner dark"></span></p>
    <article v-for="a in filtered" :key="a.id" class="card">
      <div class="row between">
        <h3><RouterLink :to="`/t/activities/${a.id}`">{{ a.name }}</RouterLink></h3>
        <span class="row">
          <span v-if="isAffairs && dups.has(a.id)" class="badge warn dup">อาจลงซ้ำ</span>
          <span v-if="a.isRemedial" class="badge info">ซ่อม</span>
          <span v-else-if="a.countsHours === false" class="badge">ไม่ใช้คิดชั่วโมง</span>
          <span class="badge" :class="{ ok: a.status === 'published', info: a.status === 'draft', bad: a.status === 'cancelled' }">{{ ACTIVITY_STATUS_LABEL[a.status] }}</span>
        </span>
      </div>
      <p class="small muted">
        {{ thaiWeekday(a.start) }} {{ thaiTime(a.start) }}–{{ thaiTime(a.end) }} · {{ a.type }} · {{ fmtNum(a.hours) }} ชม. ·
        เป้าหมาย {{ a.targetCount }} คน ({{ targetsText(a) }}) · ผู้รับผิดชอบ {{ ownerNamesOf(a) }}
        <span v-if="modesOf(a).includes('D')"> · iPad {{ a.assignedKiosks?.length ?? 0 }}/{{ a.kioskCountOverride ?? a.kioskCountAuto }} เครื่อง</span>
      </p>
      <div class="row">
        <RouterLink class="btn sm" :to="`/t/activities/${a.id}`">{{ isEnded(a) ? "ดูรายละเอียด" : "ติดตามสด" }}</RouterLink>
        <RouterLink v-if="a.status === 'published' && modesOf(a).includes('A') && canManage(a)" class="btn sm" :to="`/t/activities/${a.id}/qr`">จอ QR</RouterLink>
        <template v-if="isAffairs">
          <RouterLink class="btn sm" :to="`/t/activities/${a.id}/edit`">แก้ไข</RouterLink>
          <button v-if="isEnded(a)" class="btn sm" type="button" :disabled="busyId === a.id" @click="act(a, reopenActivity)">เปิดอีกครั้ง</button>
          <RouterLink class="btn sm" :to="{ path: '/t/activities/new', query: { from: a.id } }">คัดลอก</RouterLink>
          <button class="btn sm ghost remove" type="button" :disabled="busyId === a.id" :aria-label="`ลบกิจกรรม ${a.name}`" @click="act(a, deleteActivity)">ลบ</button>
        </template>
      </div>
    </article>
    <p v-if="!loading && !filtered.length" class="muted">ไม่มีกิจกรรม</p>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { modesOf } from "../../lib/modules";
import { hasRole, ownerNamesOf, ownsActivity, state } from "../../lib/state";
import { activitiesOwnedBy } from "../../lib/data";
import { allSemesters } from "../../lib/semester";
import { ACTIVITY_STATUS_LABEL, classLabel } from "../../lib/labels";
import { fmtNum, thaiTime, thaiWeekday } from "../../lib/time";
import { isEnded } from "../../lib/activityForm";
import { deleteActivity, reopenActivity } from "../../lib/activityActions";
import { duplicateIds } from "../../lib/activityPurge";

const isAffairs = computed(() => hasRole("affairs"));
const seesAll = computed(() => hasRole("affairs", "executive"));
const semesters = ref([]);
const semesterId = ref("");
const status = ref("");
const mineOnly = ref(!seesAll.value);
const list = ref([]);
const loading = ref(true);
const busyId = ref("");

const canManage = (a) => isAffairs.value || (hasRole("activity_owner") && ownsActivity(a));
const targetsText = (a) => {
  if (a.targetLabel) return a.targetLabel;
  const t = a.targets ?? [];
  if (t.length > 4) return `${t.length} ห้อง`;
  return [...t.map(classLabel), ...((a.targetStudents ?? []).length ? [`${a.targetStudents.length} คน`] : [])].join(", ");
};

const filtered = computed(() =>
  list.value.filter((a) => (!status.value || a.status === status.value) && (!mineOnly.value || ownsActivity(a))),
);

const dups = computed(() => duplicateIds(list.value));

async function load() {
  if (!semesterId.value) return;
  loading.value = true;
  const sem = semesterId.value;
  const all = seesAll.value
    ? (await getDocs(query(collection(db, "activities"), where("semesterId", "==", sem), orderBy("start", "desc"))).catch(() => null))?.docs.map((d) => ({ id: d.id, ...d.data() })) ?? []
    : (await activitiesOwnedBy(state.claims.tid)).filter((a) => a.semesterId === sem);
  if (sem !== semesterId.value) return; // เปลี่ยนภาคเรียนระหว่างโหลด
  list.value = all;
  loading.value = false;
}

async function act(a, action) {
  busyId.value = a.id;
  if (await action(a)) await load();
  busyId.value = "";
}

onMounted(async () => {
  semesters.value = await allSemesters();
  semesterId.value = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  if (!semesterId.value) loading.value = false;
});
watch(semesterId, load);
</script>
