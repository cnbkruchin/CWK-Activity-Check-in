<template>
  <main class="container narrow">
    <h1>ส่งออกคะแนนเข้าระบบคะแนนพฤติกรรม</h1>
    <section class="card stack">
      <div class="tabs">
        <button :class="{ active: by === 'semester' }" type="button" @click="by = 'semester'">ตามภาคเรียน</button>
        <button :class="{ active: by === 'range' }" type="button" @click="by = 'range'">ตามช่วงวันที่</button>
      </div>
      <label v-if="by === 'semester'" class="field">ภาคเรียน
        <select v-model="semesterId"><option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option></select>
      </label>
      <div v-else class="grid-2">
        <label class="field">ตั้งแต่<input v-model="from" type="date" /></label>
        <label class="field">ถึง<input v-model="to" type="date" /></label>
      </div>
      <p class="small muted">ส่งออกเฉพาะคะแนนที่ยังไม่เคยส่งออก ระบบบันทึกเลขชุดการส่งออก (exportedBatchId) ใน ledger เพื่อกันส่งซ้ำ · ชื่อคอลัมน์ตั้งได้ที่หน้าตั้งค่า</p>
      <button class="btn primary xl block" type="button" :disabled="busy" @click="run">ส่งออก .xlsx</button>
    </section>

    <section class="card">
      <h2>ประวัติการส่งออก</h2>
      <table>
        <thead><tr><th>วันที่</th><th>ช่วง</th><th class="right">นักเรียน</th><th>โดย</th><th></th></tr></thead>
        <tbody>
          <tr v-for="b in batches" :key="b.id">
            <td>{{ thaiDateTime(b.createdAt) }}</td>
            <td>{{ b.rangeText }}</td>
            <td class="right">{{ b.count }}</td>
            <td>{{ b.createdByName }}</td>
            <td><button class="btn sm" type="button" @click="download(b)">ดาวน์โหลดอีกครั้ง</button></td>
          </tr>
          <tr v-if="!batches.length"><td colspan="5" class="muted">{{ loading ? "กำลังโหลด…" : "ยังไม่มีการส่งออก" }}</td></tr>
        </tbody>
      </table>
    </section>
  </main>
</template>

<script setup>
import { onMounted, ref } from "vue";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { db } from "../../firebase";
import { call, errorText } from "../../lib/api";
import { allSemesters } from "../../lib/semester";
import { dateKey, thaiDateTime } from "../../lib/time";
import { toast } from "../../lib/toast";

const by = ref("semester");
const semesters = ref([]);
const semesterId = ref("");
const from = ref(dateKey(Date.now() - 30 * 86_400_000));
const to = ref(dateKey());
const busy = ref(false);
const batches = ref([]);

async function toXlsx(columns, sheetName, rows, batchId) {
  const order = ["studentId", "fullName", "classLabel", "number", "points", "detail", "dateRange"];
  const { saveXlsx } = await import("../../lib/reports");
  await saveXlsx(
    [{ name: sheetName, widths: [14, 30, 10, 8, 8, 60, 24], rows: [order.map((k) => columns[k]), ...rows.map((r) => order.map((k) => r[k]))] }],
    `คะแนนพฤติกรรม-${batchId}.xlsx`,
  );
}

async function run() {
  busy.value = true;
  try {
    const r = await call("exportBehaviorScores", by.value === "semester" ? { semesterId: semesterId.value } : { from: from.value, to: to.value }, { timeout: 300_000 });
    if (!r.batchId) {
      toast(r.message, "info");
    } else {
      await toXlsx(r.columns, r.sheetName, r.rows, r.batchId);
      toast(`ส่งออก ${r.rows.length} คนแล้ว`, "ok");
      await loadBatches();
    }
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}

async function download(b) {
  await toXlsx(b.columns, b.sheetName, b.rows, b.id).catch((e) => toast(errorText(e), "bad"));
}

const loading = ref(true);
async function loadBatches() {
  const snap = await getDocs(query(collection(db, "exportBatches"), orderBy("createdAt", "desc"), limit(20)));
  batches.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

onMounted(async () => {
  semesters.value = await allSemesters();
  semesterId.value = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  await loadBatches().finally(() => (loading.value = false));
});
</script>
