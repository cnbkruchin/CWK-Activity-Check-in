<template>
  <main class="container">
    <header class="page-head">
      <div>
        <h1>การลงทะเบียนใบหน้า</h1>
        <p class="muted small">{{ scopeText }}<template v-if="loadedAt"> · ข้อมูล ณ {{ thaiDateTime(loadedAt) }}</template></p>
      </div>
      <button class="btn sm" type="button" :disabled="loading" @click="load">โหลดใหม่</button>
    </header>
    <div class="tabs">
      <button v-for="g in grades" :key="g" :class="{ active: grade === g }" type="button" @click="pickGrade(g)">{{ g ? `ม.${g}` : "ทุกชั้น" }}</button>
    </div>
    <div v-if="loading" class="card"><div class="skeleton tall"></div></div>
    <RegistrationPanel v-else :students="scope" :advisors="advisors" :faces-link="canManage" :filename="`การลงทะเบียนใบหน้า-${scopeText.replace(/[ /]/g, '-')}.xlsx`">
      <section class="card">
        <div class="row between">
          <h2>แยกตามห้อง</h2>
          <label class="check small"><input v-model="worstFirst" type="checkbox" /> ห้องที่ต้องติดตามมากสุดขึ้นก่อน</label>
        </div>
        <div class="table-wrap rooms">
          <table>
            <thead><tr><th>ห้อง</th><th>ครูที่ปรึกษา</th><th class="right">นักเรียน</th><th class="right">ลงทะเบียนแล้ว</th><th class="right">ยังไม่ลงทะเบียน</th><th class="right">อนุมัติแล้ว</th><th class="right">รออนุมัติ</th><th class="right">ไม่อนุมัติ</th><th class="right">ไม่ยินยอม</th></tr></thead>
            <tbody>
              <tr v-for="c in rooms" :key="c.id" :class="{ on: classId === c.id }">
                <td><button class="link" type="button" :aria-pressed="classId === c.id" @click="classId = classId === c.id ? '' : c.id">{{ classLabel(c.id) }}</button></td>
                <td class="small">{{ advisors[c.id] }}<span v-if="!advisors[c.id]" class="badge warn">ยังไม่มี</span></td>
                <td class="right">{{ c.total }}</td>
                <td class="right nowrap">{{ c.registered }}<span v-if="c.registeredPercent != null" class="small muted"> ({{ c.registeredPercent }}%)</span></td>
                <td class="right" :class="{ err: c.none }">{{ c.none }}</td>
                <td class="right">{{ c.approved }}</td>
                <td class="right"><RouterLink v-if="canManage && c.pending" class="badge warn" :to="`/t/class/${c.id}?tab=faces`">{{ c.pending }}</RouterLink><template v-else>{{ c.pending }}</template></td>
                <td class="right" :class="{ err: c.rejected }">{{ c.rejected }}</td>
                <td class="right">{{ c.declined }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="small muted">กดชื่อห้องเพื่อดูเฉพาะห้องนั้น กดซ้ำเพื่อกลับมาดูทั้งหมด<template v-if="classId && canManage"> · <RouterLink :to="`/t/class/${classId}?tab=register`">เปิดหน้าห้อง {{ classLabel(classId) }}</RouterLink></template></p>
      </section>
    </RegistrationPanel>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, shallowRef } from "vue";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import RegistrationPanel from "../../components/RegistrationPanel.vue";
import { loadClasses } from "../../lib/data";
import { classLabel, classSort } from "../../lib/labels";
import { regByClass } from "../../lib/registration";
import { hasRole } from "../../lib/state";
import { thaiDateTime } from "../../lib/time";
import { errorText } from "../../lib/api";
import { toast } from "../../lib/toast";

const canManage = computed(() => hasRole("affairs"));
const classes = ref([]);
const students = shallowRef([]);
const grade = ref("");
const classId = ref("");
const worstFirst = ref(false);
const loading = ref(true);
const loadedAt = ref(null);

const inGrade = (id) => !grade.value || String(id)[1] === grade.value;
const grades = computed(() => ["", ...new Set(classes.value.map((c) => c.id[1]))]);
const advisors = computed(() => Object.fromEntries(classes.value.map((c) => [c.id, (c.advisors ?? []).map((a) => a.name).join(", ")])));
const scope = computed(() => students.value.filter((s) => (classId.value ? s.classId === classId.value : inGrade(s.classId))));
const scopeText = computed(() => (classId.value ? classLabel(classId.value) : grade.value ? `ม.${grade.value}` : "ทั้งโรงเรียน"));
const rooms = computed(() => {
  const list = regByClass(students.value.filter((s) => inGrade(s.classId)), classes.value.map((c) => c.id).filter(inGrade)).filter((c) => c.total);
  return worstFirst.value ? list.sort((a, b) => b.follow - a.follow || classSort(a.id, b.id)) : list;
});
function pickGrade(g) {
  grade.value = g;
  classId.value = "";
}

async function load() {
  loading.value = true;
  try {
    const [list, snap] = await Promise.all([loadClasses(), getDocs(query(collection(db, "students"), where("status", "==", "active")))]);
    classes.value = list;
    students.value = snap.docs.map((d) => d.data()).sort((a, b) => classSort(a.classId, b.classId) || a.number - b.number);
    loadedAt.value = Date.now();
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loading.value = false;
}
onMounted(load);
</script>

<style scoped>
.rooms { max-height: 60vh; }
.rooms thead th { z-index: 1; }
.link { border: 0; background: none; padding: 0; font: inherit; font-weight: 700; color: var(--primary); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
tr.on td { background: var(--info-bg); }
.nowrap { white-space: nowrap; }
.badge { text-decoration: none; }
td.err { margin: 0; }
</style>
