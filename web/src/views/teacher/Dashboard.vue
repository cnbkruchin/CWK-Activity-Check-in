<template>
  <main class="container dash">
    <div class="dash-head">
      <h1>แดชบอร์ด</h1>
      <div class="dash-links">
        <RouterLink class="btn" to="/t/executive">รายงานผู้บริหาร (A4)</RouterLink>
        <RouterLink v-if="moduleOn('led')" class="btn" to="/led" target="_blank">เปิดจอ LED</RouterLink>
      </div>
    </div>

    <section class="card filters">
      <label class="field">ปี/ภาคเรียน
        <select v-model="semesterId"><option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option></select>
      </label>
      <label class="field">ประเภทกิจกรรม
        <select v-model="type"><option value="">ทั้งหมด</option><option v-for="t in types" :key="t" :value="t">{{ t }}</option></select>
      </label>
      <label class="field">ระดับชั้น
        <select v-model="grade"><option value="">ทั้งหมด</option><option v-for="g in 6" :key="g" :value="String(g)">ม.{{ g }}</option></select>
      </label>
      <label class="field">ห้อง
        <select v-model="classId"><option value="">ทั้งหมด</option><option v-for="c in classOptions" :key="c" :value="c">{{ classLabel(c) }}</option></select>
      </label>
    </section>

    <p v-if="!summary" class="muted">{{ loading ? "กำลังโหลด…" : "ยังไม่มีข้อมูลสรุปของภาคเรียนนี้ (ระบบสรุปทุกคืน หรือกด “ประมวลผลใหม่” ที่หน้าผลการประเมิน)" }}</p>
    <template v-else>
      <p class="small muted">ข้อมูล ณ {{ thaiDateTime(summary.updatedAt) }}</p>
      <div class="grid-3 kpis tiles">
        <div class="kpi"><div class="l">อัตราเข้าร่วม</div><div class="v">{{ kpi.participation }}%</div><div class="l">{{ kpi.attended }}/{{ kpi.expected }} คน-ครั้ง</div></div>
        <div class="kpi"><div class="l">อัตราตรงเวลา</div><div class="v">{{ kpi.onTime }}%</div><div class="l">ของผู้เข้าร่วม</div></div>
        <div class="kpi"><div class="l">✅ ผ่าน</div><div class="v">{{ kpi.pass }}</div><div class="l">จาก {{ kpi.students }} คน</div></div>
        <div class="kpi"><div class="l">⚠️ เสี่ยง</div><div class="v">{{ kpi.risk }}</div><div class="l">ต้องติดตาม</div></div>
        <div class="kpi"><div class="l">⛔ ไม่ผ่าน</div><div class="v">{{ kpi.fail }}</div><div class="l">ยังไม่มีผล {{ kpi.progress }}</div></div>
        <div class="kpi"><div class="l">กิจกรรมวันนี้</div><div class="v">{{ today?.activities?.length ?? 0 }}</div><div class="l">เข้าร่วม {{ today?.participationRate ?? 0 }}%</div></div>
      </div>

      <section class="card">
        <h2>แนวโน้มรายสัปดาห์</h2>
        <div class="chart-box"><canvas ref="trendCanvas" role="img" aria-label="กราฟเส้นอัตราเข้าร่วมและอัตราตรงเวลารายสัปดาห์"></canvas></div>
      </section>

      <div class="grid-2">
        <section class="card">
          <h2>สัดส่วนผลการประเมินตามระดับชั้น</h2>
          <div class="chart-box"><canvas ref="gradeCanvas" role="img" aria-label="กราฟแท่งสัดส่วนผ่าน เสี่ยง ไม่ผ่าน ตามระดับชั้น"></canvas></div>
        </section>
        <section class="card">
          <h2>ห้องที่เข้าร่วมสูงสุด</h2>
          <ol class="rank">
            <li v-for="r in ranking" :key="r.classId">
              <span class="name">{{ classLabel(r.classId) }}</span>
              <span class="bar"><span :style="{ width: `${r.rate}%` }"></span></span>
              <span class="val">{{ r.rate }}%</span>
            </li>
          </ol>
        </section>
      </div>

      <section class="card">
        <h2>Heatmap ห้อง × กิจกรรม (ร้อยละการเข้าร่วม)</h2>
        <div class="legend small">
          <span>≤50%</span><span v-for="(c, i) in RAMP" :key="i" class="sw" :style="{ background: c }"></span><span>100%</span>
          <span class="muted">· ช่องว่าง = ไม่ใช่กลุ่มเป้าหมาย</span>
        </div>
        <div class="table-wrap heat">
          <table>
            <thead>
              <tr><th>ห้อง</th><th v-for="a in acts" :key="a.id" :title="a.name" class="act-h">{{ thaiDateShort(a.start) }}<br />{{ a.name.slice(0, 14) }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="c in classIds" :key="c">
                <th>{{ classLabel(c) }}</th>
                <td
                  v-for="a in acts"
                  :key="a.id"
                  class="cell"
                  :style="cellStyle(a.perClass[c])"
                  :title="a.perClass[c] ? `${classLabel(c)} · ${a.name}: เข้าร่วม ${a.perClass[c].a}/${a.perClass[c].e} (${rate(a.perClass[c])}%) ตรงเวลา ${a.perClass[c].o}` : 'ไม่ใช่กลุ่มเป้าหมาย'"
                >{{ a.perClass[c] ? rate(a.perClass[c]) : "" }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h2>ตารางสรุปรายห้อง</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ห้อง</th><th class="right">นักเรียน</th><th class="right">ผ่าน</th><th class="right">เสี่ยง</th><th class="right">ไม่ผ่าน</th><th class="right">อัตราเข้าร่วม</th></tr></thead>
            <tbody>
              <tr v-for="c in classIds" :key="c">
                <td>{{ classLabel(c) }}</td>
                <td class="right">{{ summary.byClass[c]?.students ?? 0 }}</td>
                <td class="right">{{ (summary.byClass[c]?.pass ?? 0) + (summary.byClass[c]?.pass_remedial ?? 0) }}</td>
                <td class="right">{{ summary.byClass[c]?.at_risk ?? 0 }}</td>
                <td class="right">{{ summary.byClass[c]?.fail ?? 0 }}</td>
                <td class="right">{{ classRate(c) }}%</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </main>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { doc, getDoc } from "firebase/firestore";
import { BarController, BarElement, CategoryScale, Chart, Legend, LinearScale, LineController, LineElement, PointElement, Tooltip } from "chart.js";
import { db } from "../../firebase";
import { allSemesters } from "../../lib/semester";
import { classLabel, classSort } from "../../lib/labels";
import { moduleOn } from "../../lib/modules";
import { dateKey, thaiDateShort, thaiDateTime } from "../../lib/time";

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, BarController, BarElement, Tooltip, Legend);

// สีชุดข้อมูล (categorical: น้ำเงิน, ส้ม) / สถานะ (ผ่าน เสี่ยง ไม่ผ่าน) / ไล่ระดับสีเดียวสำหรับ heatmap
const SERIES = ["#257de0", "#f47230"];
const STATUS = { pass: "#0aac23", risk: "#fbb315", fail: "#dc3c3d", progress: "#9c9c9c" };
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
const INK = "#1f1a24";
const INK2 = "#6b6475";
const GRID = "#ece7f2";

const semesters = ref([]);
const semesterId = ref("");
const summary = ref(null);
const today = ref(null);
const loading = ref(true);
const type = ref("");
const grade = ref("");
const classId = ref("");
const trendCanvas = ref(null);
const gradeCanvas = ref(null);
let trendChart = null;
let gradeChart = null;

const types = computed(() => [...new Set((summary.value?.activities ?? []).map((a) => a.type))].sort());
const allClasses = computed(() => Object.keys(summary.value?.byClass ?? {}).sort(classSort));
const classOptions = computed(() => allClasses.value.filter((c) => !grade.value || c.startsWith(`m${grade.value}-`)));
const classIds = computed(() => (classId.value ? [classId.value] : classOptions.value));
const acts = computed(() => (summary.value?.activities ?? []).filter((a) => !type.value || a.type === type.value));

const rate = (cell) => (cell && cell.e > 0 ? Math.round((cell.a / cell.e) * 100) : 0);
function sumCells(classes, activities) {
  const t = { e: 0, a: 0, o: 0 };
  for (const a of activities) for (const c of classes) {
    const x = a.perClass?.[c];
    if (x) {
      t.e += x.e;
      t.a += x.a;
      t.o += x.o;
    }
  }
  return t;
}
const classRate = (c) => {
  const t = sumCells([c], acts.value);
  return t.e ? Math.round((t.a / t.e) * 1000) / 10 : 0;
};

const kpi = computed(() => {
  const t = sumCells(classIds.value, acts.value);
  const k = { students: 0, pass: 0, risk: 0, fail: 0, progress: 0 };
  for (const c of classIds.value) {
    const x = summary.value?.byClass?.[c] ?? {};
    k.students += x.students ?? 0;
    k.pass += (x.pass ?? 0) + (x.pass_remedial ?? 0);
    k.risk += x.at_risk ?? 0;
    k.fail += x.fail ?? 0;
    k.progress += x.in_progress ?? 0;
  }
  return {
    ...k,
    expected: t.e,
    attended: t.a,
    participation: t.e ? Math.round((t.a / t.e) * 1000) / 10 : 0,
    onTime: t.a ? Math.round((t.o / t.a) * 1000) / 10 : 0,
  };
});

const ranking = computed(() =>
  classIds.value
    .map((c) => ({ classId: c, rate: classRate(c) }))
    .filter((r) => r.rate > 0)
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 10),
);

function cellStyle(cell) {
  if (!cell) return { background: "#ffffff" };
  // สเกล 50–100% (ต่ำกว่า 50% ใช้สีอ่อนสุด) เพื่อให้แยกความต่างของห้องที่เข้าร่วมสูงได้
  const r = rate(cell);
  const i = Math.max(0, Math.min(RAMP.length - 1, Math.floor(((r - 50) / 50) * RAMP.length)));
  return { background: RAMP[i], color: i >= 3 ? "#ffffff" : INK };
}

const weekly = computed(() => {
  const m = new Map();
  for (const a of acts.value) {
    const w = m.get(a.week) ?? [];
    w.push(a);
    m.set(a.week, w);
  }
  return [...m.entries()]
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([week, list]) => {
      const t = sumCells(classIds.value, list);
      return {
        label: `สัปดาห์ ${thaiDateShort(week)}`,
        participation: t.e ? Math.round((t.a / t.e) * 1000) / 10 : null,
        onTime: t.a ? Math.round((t.o / t.a) * 1000) / 10 : null,
      };
    });
});

const gradeData = computed(() => {
  const grades = grade.value ? [grade.value] : ["1", "2", "3", "4", "5", "6"];
  return grades.map((g) => {
    const list = classIds.value.filter((c) => c.startsWith(`m${g}-`));
    const x = { pass: 0, risk: 0, fail: 0, progress: 0, n: 0 };
    for (const c of list) {
      const b = summary.value?.byClass?.[c] ?? {};
      x.pass += (b.pass ?? 0) + (b.pass_remedial ?? 0);
      x.risk += b.at_risk ?? 0;
      x.fail += b.fail ?? 0;
      x.progress += b.in_progress ?? 0;
      x.n += b.students ?? 0;
    }
    const p = (v) => (x.n ? Math.round((v / x.n) * 1000) / 10 : 0);
    return { label: `ม.${g}`, pass: p(x.pass), risk: p(x.risk), fail: p(x.fail), progress: p(x.progress), counts: x };
  });
});

const baseOpts = {
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  font: { family: "Sarabun" },
  plugins: {
    legend: { position: "top", align: "start", labels: { color: INK, usePointStyle: true, boxWidth: 8, font: { family: "Sarabun", size: 13 } } },
    tooltip: { titleFont: { family: "Sarabun" }, bodyFont: { family: "Sarabun" } },
  },
};

function drawTrend() {
  if (!trendCanvas.value) return;
  trendChart?.destroy();
  const data = weekly.value;
  trendChart = new Chart(trendCanvas.value, {
    type: "line",
    data: {
      labels: data.map((d) => d.label),
      datasets: [
        { label: "อัตราเข้าร่วม (%)", data: data.map((d) => d.participation), borderColor: SERIES[0], backgroundColor: SERIES[0], borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, pointBorderColor: "#fff", pointBorderWidth: 2, spanGaps: true },
        { label: "อัตราตรงเวลา (%)", data: data.map((d) => d.onTime), borderColor: SERIES[1], backgroundColor: SERIES[1], borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, pointBorderColor: "#fff", pointBorderWidth: 2, spanGaps: true },
      ],
    },
    options: {
      ...baseOpts,
      interaction: { mode: "index", intersect: false },
      scales: {
        y: { min: 0, max: 100, ticks: { color: INK2, callback: (v) => `${v}%` }, grid: { color: GRID }, border: { display: false } },
        x: { ticks: { color: INK2, maxRotation: 0, autoSkip: true }, grid: { display: false } },
      },
      plugins: { ...baseOpts.plugins, tooltip: { ...baseOpts.plugins.tooltip, callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y ?? "-"}%` } } },
    },
  });
}

function drawGrades() {
  if (!gradeCanvas.value) return;
  gradeChart?.destroy();
  const data = gradeData.value;
  const ds = (label, key, color) => ({ label, data: data.map((d) => d[key]), backgroundColor: color, borderColor: "#ffffff", borderWidth: 2, borderRadius: 4, borderSkipped: false, barThickness: 22 });
  gradeChart = new Chart(gradeCanvas.value, {
    type: "bar",
    data: {
      labels: data.map((d) => d.label),
      datasets: [ds("ผ่าน", "pass", STATUS.pass), ds("เสี่ยง", "risk", STATUS.risk), ds("ไม่ผ่าน", "fail", STATUS.fail), ds("ยังไม่มีผล", "progress", STATUS.progress)],
    },
    options: {
      ...baseOpts,
      indexAxis: "y",
      scales: {
        x: { stacked: true, min: 0, max: 100, ticks: { color: INK2, callback: (v) => `${v}%` }, grid: { color: GRID }, border: { display: false } },
        y: { stacked: true, ticks: { color: INK }, grid: { display: false } },
      },
      plugins: {
        ...baseOpts.plugins,
        tooltip: {
          ...baseOpts.plugins.tooltip,
          callbacks: {
            label: (c) => {
              const d = data[c.dataIndex].counts;
              const key = ["pass", "risk", "fail", "progress"][c.datasetIndex];
              return `${c.dataset.label}: ${c.parsed.x}% (${d[key]} จาก ${d.n} คน)`;
            },
          },
        },
      },
    },
  });
}

async function load() {
  if (!semesterId.value) return;
  loading.value = true;
  const s = await getDoc(doc(db, `summaries/sem_${semesterId.value}`)).catch(() => null);
  summary.value = s?.exists() ? s.data() : null;
  const t = await getDoc(doc(db, `summaries/day_${dateKey()}`)).catch(() => null);
  today.value = t?.exists() ? t.data() : null;
  loading.value = false;
  await nextTick();
  drawTrend();
  drawGrades();
}

watch(semesterId, load);
watch([type, grade, classId], async () => {
  await nextTick();
  drawTrend();
  drawGrades();
});
watch(grade, () => (classId.value = ""));

onMounted(async () => {
  semesters.value = await allSemesters();
  semesterId.value = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  if (!semesterId.value) loading.value = false;
});
onBeforeUnmount(() => {
  trendChart?.destroy();
  gradeChart?.destroy();
});
</script>

<style scoped>
.dash-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin-bottom: 12px; }
.dash-head h1 { margin: 0; }
.dash-links { display: flex; flex-wrap: wrap; gap: 8px; }
.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
.tiles { margin-bottom: 14px; }
.chart-box { position: relative; height: 280px; }
.rank { margin: 0; padding-left: 24px; display: grid; gap: 6px; }
.rank li { display: grid; grid-template-columns: 70px 1fr 56px; gap: 8px; align-items: center; }
.rank .bar { height: 12px; background: var(--line); border-radius: 4px; overflow: hidden; }
.rank .bar span { display: block; height: 100%; background: #257de0; border-radius: 0 4px 4px 0; }
.rank .val { text-align: right; font-weight: 700; }
.legend { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; flex-wrap: wrap; }
.legend .sw { width: 22px; height: 12px; border-radius: 2px; display: inline-block; }
.heat table { font-size: 0.8rem; border-collapse: separate; border-spacing: 2px; }
.heat th, .heat td { border: 0; padding: 4px 6px; }
.heat .cell { text-align: center; min-width: 46px; border-radius: 4px; font-weight: 600; }
.heat .act-h { font-weight: 600; white-space: nowrap; font-size: 0.75rem; }
</style>
