<template>
  <main class="container">
    <h1>ข้อมูลกิจกรรม</h1>
    <p class="muted small">ลบกิจกรรมที่สร้างไว้ทดสอบหรือลงซ้ำ และล้างผลการเช็กอิน · งานจัดกิจกรรมอยู่ในกลุ่มฝ่ายกิจการนักเรียน</p>
    <div class="card row">
      <label class="field">ภาคเรียน
        <select v-model="semesterId"><option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option></select>
      </label>
      <label class="field">ค้นหาชื่อกิจกรรม<input v-model="q" type="search" /></label>
      <label v-if="dups.size" class="check"><input v-model="dupOnly" type="checkbox" /> เฉพาะที่อาจลงซ้ำ ({{ dups.size }})</label>
    </div>

    <p v-if="loading" class="center"><span class="spinner dark"></span></p>
    <article v-for="a in shown" :key="a.id" class="card">
      <div class="row between">
        <h3>{{ a.name }}</h3>
        <span class="row">
          <span v-if="dups.has(a.id)" class="badge warn">อาจลงซ้ำ</span>
          <span class="badge" :class="{ ok: a.status === 'published', info: a.status === 'draft', bad: a.status === 'cancelled' }">{{ ACTIVITY_STATUS_LABEL[a.status] }}</span>
        </span>
      </div>
      <p class="small muted">
        {{ thaiWeekday(a.start) }} {{ hm(a.start) }}–{{ thaiTime(a.end) }} · เป้าหมาย {{ a.targetCount ?? 0 }} คน · ผู้รับผิดชอบ {{ ownerNamesOf(a) }}<template v-if="a.createdAt"> · สร้างเมื่อ {{ thaiDateTime(a.createdAt) }}</template>
      </p>
      <div class="row">
        <button v-if="a.status !== 'draft'" class="btn sm remove" type="button" :disabled="!!busyId" @click="act(a, clearAttendance)">ล้างผลการเช็กอิน</button>
        <button class="btn sm remove" type="button" :disabled="!!busyId" @click="act(a, deleteActivity)">ลบกิจกรรม</button>
      </div>
    </article>
    <p v-if="!loading && !shown.length" class="muted">ไม่มีกิจกรรม</p>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { errorText } from "../../lib/api";
import { clearAttendance, deleteActivity } from "../../lib/activityActions";
import { duplicateIds } from "../../lib/activityPurge";
import { ACTIVITY_STATUS_LABEL } from "../../lib/labels";
import { allSemesters } from "../../lib/semester";
import { ownerNamesOf } from "../../lib/state";
import { hm, thaiDateTime, thaiTime, thaiWeekday } from "../../lib/time";
import { toast } from "../../lib/toast";

const semesters = ref([]);
const semesterId = ref("");
const q = ref("");
const dupOnly = ref(false);
const list = ref([]);
const loading = ref(true);
const busyId = ref("");

const dups = computed(() => duplicateIds(list.value));
const shown = computed(() => list.value.filter((a) => a.name.toLowerCase().includes(q.value.trim().toLowerCase()) && (!dupOnly.value || !dups.value.size || dups.value.has(a.id))));

async function load() {
  const sem = semesterId.value;
  if (!sem) return;
  loading.value = true;
  try {
    const snap = await getDocs(query(collection(db, "activities"), where("semesterId", "==", sem), orderBy("start", "desc")));
    if (sem !== semesterId.value) return; // เปลี่ยนภาคเรียนระหว่างโหลด
    list.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    toast(errorText(e), "bad");
  }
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
