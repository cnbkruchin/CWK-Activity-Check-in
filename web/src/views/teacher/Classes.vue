<template>
  <main class="container">
    <header class="page-head">
      <div><h1>ห้องเรียน</h1><p class="muted small">{{ rows.length }} ห้อง · นักเรียน {{ total.toLocaleString("th-TH") }} คน<template v-if="summary"> · ผลสรุป ณ {{ thaiDateTime(summary.updatedAt) }}</template></p></div>
    </header>
    <div class="tabs">
      <button v-for="g in grades" :key="g" :class="{ active: grade === g }" type="button" @click="grade = g">{{ g ? `ม.${g}` : "ทุกชั้น" }}</button>
      <button :class="{ active: onlyPending }" type="button" @click="onlyPending = !onlyPending">มีงานรออนุมัติ</button>
    </div>
    <div v-if="loading" class="card"><div class="skeleton tall"></div></div>
    <section v-else class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>ห้อง</th><th>ครูที่ปรึกษา</th><th class="right">นักเรียน</th><th class="right">เข้าร่วม</th><th class="right">ผ่าน</th><th class="right">เสี่ยง</th><th class="right">ไม่ผ่าน</th><th>รออนุมัติ</th></tr></thead>
          <tbody>
            <tr v-for="c in shown" :key="c.id">
              <td><RouterLink :to="`/t/class/${c.id}`"><strong>{{ classLabel(c.id) }}</strong></RouterLink></td>
              <td class="small">{{ (c.advisors ?? []).map((a) => a.name).join(", ") }}<span v-if="!c.advisors?.length" class="badge warn">ยังไม่มี</span></td>
              <td class="right">{{ c.studentCount ?? 0 }}</td>
              <td class="right">{{ c.s ? `${fmtNum(c.s.rate ?? 0)}%` : "-" }}</td>
              <td class="right">{{ c.s ? (c.s.pass ?? 0) + (c.s.pass_remedial ?? 0) : "-" }}</td>
              <td class="right">{{ c.s?.at_risk ?? "-" }}</td>
              <td class="right">{{ c.s?.fail ?? "-" }}</td>
              <td class="waits">
                <RouterLink v-if="c.faces" class="badge info" :to="`/t/class/${c.id}?tab=faces`">ใบหน้า {{ c.faces }}</RouterLink>
                <RouterLink v-if="c.devices" class="badge info" :to="`/t/class/${c.id}?tab=devices`">ย้ายเครื่อง {{ c.devices }}</RouterLink>
                <RouterLink v-if="c.leaves" class="badge info" :to="`/t/class/${c.id}?tab=leaves`">ใบลา {{ c.leaves }}</RouterLink>
              </td>
            </tr>
            <tr v-if="!shown.length"><td colspan="8" class="muted">{{ onlyPending ? "ไม่มีห้องที่มีงานรออนุมัติ" : "ยังไม่มีห้องเรียน ผู้ดูแลระบบนำเข้านักเรียนได้ที่เมนู นักเรียน" }}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { useRoute } from "vue-router";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { classLabel } from "../../lib/labels";
import { activeSemester } from "../../lib/semester";
import { loadClasses, semesterSummary } from "../../lib/data";
import { moduleOn } from "../../lib/modules";
import { countOf } from "../../lib/work";
import { fmtNum, thaiDateTime } from "../../lib/time";
import { errorText } from "../../lib/api";
import { toast } from "../../lib/toast";

const classes = ref([]);
const summary = ref(null);
const waits = reactive({ faces: {}, devices: {}, leaves: {} });
const grade = ref("");
const onlyPending = ref(useRoute().query.show === "pending");
const loading = ref(true);

const rows = computed(() => classes.value.map((c) => ({ ...c, s: summary.value?.byClass?.[c.id], faces: waits.faces[c.id], devices: waits.devices[c.id], leaves: waits.leaves[c.id] })));
const total = computed(() => classes.value.reduce((s, c) => s + (c.studentCount ?? 0), 0));
const grades = computed(() => ["", ...new Set(classes.value.map((c) => String(c.gradeLevel ?? c.id[1])))]);
const shown = computed(() => rows.value.filter((c) => (!grade.value || String(c.gradeLevel ?? c.id[1]) === grade.value) && (!onlyPending.value || c.faces || c.devices || c.leaves)));

/** จำนวนรายการที่รอ แยกตามห้อง (รายการค้างมีไม่มาก อ่านครั้งเดียวแล้วนับ) */
async function waitingByClass(name) {
  const snap = await getDocs(query(collection(db, name), where("status", "==", "pending"))).catch(() => null);
  const n = {};
  snap?.forEach((d) => (n[d.get("classId")] = (n[d.get("classId")] ?? 0) + 1));
  return n;
}
/** ใบหน้ารออนุมัติ: ช่วงต้นภาคอาจมีหลายร้อยคน จึงนับที่เซิร์ฟเวอร์ และนับรายห้องเฉพาะเมื่อมีรายการค้าง */
async function facesByClass() {
  const faceWait = where("faceStatus", "==", "pending");
  if (!(await countOf("students", where("status", "==", "active"), faceWait))) return {};
  return Object.fromEntries(await Promise.all(classes.value.map(async (c) => [c.id, await countOf("students", where("classId", "==", c.id), faceWait)])));
}

onMounted(async () => {
  try {
    const [list, sem] = await Promise.all([loadClasses(), activeSemester()]);
    classes.value = list;
    const [s, devices, leaves, faces] = await Promise.all([sem ? semesterSummary(sem.id) : null, waitingByClass("deviceRequests"), moduleOn("leaves") ? waitingByClass("leaves") : {}, moduleOn("face") ? facesByClass() : {}]);
    summary.value = s;
    Object.assign(waits, { devices, leaves, faces });
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loading.value = false;
});
</script>

<style scoped>
.waits { white-space: nowrap; }
.waits .badge { text-decoration: none; margin-right: 4px; }
</style>
