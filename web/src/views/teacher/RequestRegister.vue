<template>
  <main class="container wide">
    <header class="page-head">
      <div>
        <h1>ทะเบียนคำขอจัดกิจกรรม</h1>
        <p class="muted small">คำขอของครูทุกรายการในภาคเรียน รวมที่ไม่อนุมัติและที่ถอนคำขอ</p>
      </div>
      <div class="row">
        <select v-model="semesterId" class="pick" aria-label="ภาคเรียน"><option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option></select>
        <button class="btn" type="button" :disabled="!shown.length" @click="xlsx">Excel</button>
      </div>
    </header>

    <BackendNotice v-if="serverVersion !== undefined && !requestsReady" need="1.16.0" />
    <section v-else class="card">
      <div class="row">
        <input v-model.trim="find" class="find" type="search" placeholder="ค้นหาชื่อกิจกรรม ครู สถานที่ หรือห้อง" aria-label="ค้นหา" />
        <select v-model="status" class="pick" aria-label="สถานะ"><option value="">ทุกสถานะ</option><option v-for="(v, k) in REQUEST_STATUS" :key="k" :value="k">{{ v.label }}</option></select>
      </div>
      <div v-if="loading" class="skeleton tall"></div>
      <template v-else>
        <p class="small muted">{{ countText(shown) }}</p>
        <p v-if="!shown.length" class="muted">{{ rows.length ? "ไม่พบรายการที่ค้นหา" : "ยังไม่มีคำขอในภาคเรียนนี้" }}</p>
        <div v-else class="table-wrap">
          <table>
            <thead><tr><th>กิจกรรม</th><th>ผู้ขอ</th><th>วันที่จัด</th><th>นักเรียน</th><th>ส่งเมื่อ</th><th>สถานะ</th></tr></thead>
            <tbody>
              <tr v-for="r in shown" :key="r.id">
                <td class="name"><RouterLink v-if="r.activityId" :to="`/t/activities/${r.activityId}`"><strong>{{ r.name }}</strong></RouterLink><strong v-else>{{ r.name }}</strong><div class="small muted">{{ r.locationName }}</div></td>
                <td>{{ r.teacherName }}<div v-if="r.coTeacherNames?.length" class="small muted">ร่วมกับ {{ r.coTeacherNames.join(", ") }}</div></td>
                <td class="nowrap">{{ thaiDateShort(r.start) }}<div class="small muted">{{ timeText(r) }}</div></td>
                <td>{{ r.targetLabel }}<div class="small muted">{{ r.targetCount.toLocaleString("th-TH") }} คน</div></td>
                <td class="nowrap">{{ thaiDateShort(r.createdAt) }}<div v-if="r.late" class="small"><span class="badge warn">ล่วงหน้า {{ r.leadDays }} วันทำการ</span></div></td>
                <td class="state"><span class="badge" :class="REQUEST_STATUS[r.status].tone">{{ REQUEST_STATUS[r.status].label }}</span><div v-if="r.reviewerName && r.status !== 'pending'" class="small muted">{{ thaiDateShort(r.reviewedAt) }} โดย {{ r.reviewerName }}</div><div v-if="lastNote(r)" class="small">{{ lastNote(r) }}</div></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>
  </main>
</template>

<script setup>
import BackendNotice from "../../components/BackendNotice.vue";
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { countText, filterRequests, lastNote, REQUEST_STATUS, requestSheet, timeText } from "../../lib/activityRequest";
import { errorText } from "../../lib/api";
import { requestsOf, requestsReady } from "../../lib/requests";
import { allSemesters } from "../../lib/semester";
import { thaiDateShort } from "../../lib/time";
import { toast } from "../../lib/toast";
import { serverVersion } from "../../lib/version";

const semesters = ref([]);
const semesterId = ref("");
const rows = shallowRef([]);
const loading = ref(true);
const find = ref("");
const status = ref("");
const shown = computed(() => filterRequests(rows.value, { find: find.value, status: status.value }));

watch([semesterId, requestsReady], async ([id, ok]) => {
  if (!id || !ok) return;
  loading.value = true;
  try {
    const list = await requestsOf(id);
    if (id === semesterId.value) rows.value = list;
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loading.value = false;
});
onMounted(async () => {
  try {
    semesters.value = await allSemesters();
    semesterId.value = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  } catch (e) {
    toast(errorText(e), "bad");
  }
  if (!semesterId.value) loading.value = false;
});

async function xlsx() {
  const { saveXlsx } = await import("../../lib/reports");
  const label = semesters.value.find((s) => s.id === semesterId.value)?.label ?? semesterId.value;
  await saveXlsx([requestSheet(shown.value, semesterId.value)], `ทะเบียนคำขอจัดกิจกรรม-${label.replace("/", "-")}.xlsx`).catch((e) => toast(errorText(e), "bad"));
}
</script>

<style scoped>
.pick { width: auto; }
.find { flex: 1; min-width: 220px; }
.name { min-width: 180px; }
.state { min-width: 150px; }
td { vertical-align: top; }
</style>
