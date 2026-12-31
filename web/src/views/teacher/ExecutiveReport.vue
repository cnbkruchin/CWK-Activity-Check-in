<template>
  <main class="exec">
    <section class="toolbar no-print">
      <div class="container row between">
        <div class="row">
          <label class="field inline">ภาคเรียน
            <select v-model="semesterId"><option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option></select>
          </label>
          <span v-if="summary" class="small muted">ข้อมูล ณ {{ thaiDateTime(summary.updatedAt) }}</span>
        </div>
        <div class="row">
          <button v-if="canProcess" class="btn" type="button" :disabled="busy" @click="processNow">{{ busy ? "กำลังประมวลผล…" : "ประมวลผลข้อมูลล่าสุด" }}</button>
          <RouterLink v-if="moduleOn('led')" class="btn" to="/led" target="_blank">เปิดจอ LED</RouterLink>
          <button class="btn primary" type="button" :disabled="!summary" @click="print">พิมพ์ / บันทึก PDF (A4)</button>
        </div>
      </div>
      <p class="container small muted">หน้านี้จัดรูปแบบสำหรับกระดาษ A4 — กด “พิมพ์ / บันทึก PDF” แล้วเลือก “บันทึกเป็น PDF” ได้ทันที (แนะนำเปิดตัวเลือก “กราฟิกพื้นหลัง”)</p>
    </section>

    <p v-if="loading && !summary" class="container muted">กำลังโหลด…</p>
    <p v-else-if="!summary" class="container alert info">
      ยังไม่มีข้อมูลสรุปของภาคเรียนนี้ — ระบบสรุปให้ทุกคืน หรือเมื่อปิดกิจกรรม<template v-if="canProcess"> หรือกด “ประมวลผลข้อมูลล่าสุด”</template>
    </p>

    <template v-else>
      <!-- หน้า 1: ภาพรวมและบทสรุปผู้บริหาร -->
      <article class="sheet">
        <header class="doc-head">
          <img v-if="logo" :src="logo" alt="" class="logo" />
          <div v-else class="logo ph" aria-hidden="true">{{ schoolInitial }}</div>
          <div>
            <div class="school">{{ school.schoolName }}</div>
            <h1>รายงานสรุปสารสนเทศการเข้าร่วมกิจกรรมนักเรียน</h1>
            <div class="sub">{{ semester?.label ?? semesterId }} · งานกิจการนักเรียน · ข้อมูล ณ {{ thaiDate(summary.updatedAt) }}</div>
          </div>
        </header>

        <div class="tiles">
          <div class="tile"><div class="tv">{{ k.students.toLocaleString() }}</div><div class="tl">นักเรียนทั้งหมด (คน)</div></div>
          <div class="tile"><div class="tv">{{ k.activities }}</div><div class="tl">กิจกรรมที่จัดแล้ว</div></div>
          <div class="tile hl"><div class="tv">{{ k.participation }}<small>%</small></div><div class="tl">อัตราการเข้าร่วม</div></div>
          <div class="tile"><div class="tv">{{ k.onTime }}<small>%</small></div><div class="tl">มาตรงเวลา</div></div>
          <div class="tile"><div class="tv ok">{{ k.passRate }}<small>%</small></div><div class="tl">ผ่านเกณฑ์ ({{ k.pass }} คน)</div></div>
          <div class="tile"><div class="tv bad">{{ k.follow }}</div><div class="tl">ต้องติดตาม (เสี่ยง/ไม่ผ่าน)</div></div>
        </div>

        <h2>สถานะผลการประเมินของนักเรียน</h2>
        <div class="stack-bar" role="img" :aria-label="statusAria">
          <template v-for="s in statusParts" :key="s.key">
            <span v-if="s.n > 0" class="seg" :style="{ flexGrow: s.n, background: s.color, color: s.key === 'risk' ? '#0b0b0b' : '#fff' }" :title="`${s.label} ${s.n} คน (${s.p}%)`">
              <template v-if="s.p >= 8">{{ s.p }}%</template>
            </span>
          </template>
        </div>
        <div class="legend">
          <span v-for="s in statusParts" :key="s.key"><i :style="{ background: s.color }"></i>{{ s.icon }} {{ s.label }} <strong>{{ s.n }}</strong> คน ({{ s.p }}%)</span>
        </div>

        <h2>บทสรุปสำหรับผู้บริหาร</h2>
        <ol class="findings">
          <li v-for="(t, i) in findings.findings" :key="i">{{ t }}</li>
        </ol>
        <h3>ข้อเสนอแนะ</h3>
        <ul class="findings">
          <li v-for="(t, i) in findings.suggestions" :key="i">{{ t }}</li>
        </ul>

        <h2>ผลรายระดับชั้น</h2>
        <table class="t">
          <thead>
            <tr><th>ระดับชั้น</th><th class="r">ห้อง</th><th class="r">นักเรียน</th><th class="r">ผ่าน</th><th class="r">ไม่มีผล</th><th class="r">เสี่ยง</th><th class="r">ไม่ผ่าน</th><th class="bar-col">อัตราการเข้าร่วม</th></tr>
          </thead>
          <tbody>
            <tr v-for="g in grades" :key="g.grade">
              <td><strong>{{ g.label }}</strong></td>
              <td class="r">{{ g.classes }}</td>
              <td class="r">{{ g.students }}</td>
              <td class="r">{{ g.pass }}</td>
              <td class="r">{{ g.progress }}</td>
              <td class="r">{{ g.risk }}</td>
              <td class="r">{{ g.fail }}</td>
              <td class="bar-col">
                <span class="hbar"><span class="fill" :style="{ width: `${g.rate}%` }"></span><span class="target" :style="{ left: `${TARGET}%` }"></span></span>
                <span class="hv">{{ g.rate }}%</span>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr><td>รวม</td><td class="r">{{ classes.length }}</td><td class="r">{{ k.students }}</td><td class="r">{{ k.pass }}</td><td class="r">{{ k.progress }}</td><td class="r">{{ k.risk }}</td><td class="r">{{ k.fail }}</td><td class="bar-col"><strong>{{ k.participation }}%</strong></td></tr>
          </tfoot>
        </table>
        <p class="note">เส้นประในแถบ = เป้าหมายร้อยละ {{ TARGET }} · อัตราการเข้าร่วม = จำนวนครั้งที่เช็กอิน ÷ จำนวนครั้งที่ต้องเข้าร่วม</p>
      </article>

      <!-- หน้า 2: กิจกรรมและแนวโน้ม -->
      <article class="sheet">
        <h2 class="first">แนวโน้มอัตราการเข้าร่วมรายสัปดาห์</h2>
        <svg v-if="trend.length" class="trend" :viewBox="`0 0 ${TW} ${TH}`" role="img" aria-label="กราฟเส้นอัตราการเข้าร่วมรายสัปดาห์">
          <g v-for="y in [0, 25, 50, 75, 100]" :key="y">
            <line :x1="PL" :x2="TW - PR" :y1="ty(y)" :y2="ty(y)" class="grid" />
            <text :x="PL - 6" :y="ty(y) + 4" class="axis" text-anchor="end">{{ y }}%</text>
          </g>
          <line :x1="PL" :x2="TW - PR" :y1="ty(TARGET)" :y2="ty(TARGET)" class="target-line" />
          <text :x="TW - PR" :y="ty(TARGET) + 14" class="axis" text-anchor="end">เป้าหมาย {{ TARGET }}%</text>
          <polyline :points="trend.map((p, i) => `${tx(i)},${ty(p.rate)}`).join(' ')" class="line" />
          <g v-for="(p, i) in trend" :key="p.week">
            <circle :cx="tx(i)" :cy="ty(p.rate)" r="4.5" class="dot"><title>สัปดาห์ {{ p.label }}: {{ p.rate }}% ({{ p.activities }} กิจกรรม)</title></circle>
            <text v-if="labelPoint(i)" :x="tx(i)" :y="ty(p.rate) - 10" class="val" text-anchor="middle">{{ p.rate }}%</text>
            <text v-if="showTick(i)" :x="tx(i)" :y="TH - 8" class="axis" text-anchor="middle">{{ p.label }}</text>
          </g>
        </svg>
        <p v-else class="muted">ยังไม่มีข้อมูล</p>

        <h2>กิจกรรมที่จัดแล้ว ({{ acts.length }} กิจกรรม)</h2>
        <table class="t compact">
          <thead>
            <tr><th>วันที่</th><th>กิจกรรม</th><th>ประเภท</th><th class="r">ชม.</th><th class="r">เป้าหมาย</th><th class="r">เข้าร่วม</th><th class="r">ร้อยละ</th><th class="r">ตรงเวลา</th></tr>
          </thead>
          <tbody>
            <tr v-for="a in acts" :key="a.id">
              <td class="nw">{{ thaiDateShort(a.start) }}</td>
              <td>{{ a.name }}<span v-if="a.isRemedial" class="tag">ซ่อม</span><span v-else-if="a.countsHours === false" class="tag">ไม่ใช้คิดชั่วโมง</span></td>
              <td>{{ a.type }}</td>
              <td class="r">{{ fmtNum(a.hours) }}</td>
              <td class="r">{{ a.expected }}</td>
              <td class="r">{{ a.attended }}</td>
              <td class="r" :class="{ low: a.rate < TARGET }">{{ a.rate }}%</td>
              <td class="r">{{ a.onTimeRate }}%</td>
            </tr>
          </tbody>
        </table>

        <div class="two">
          <section>
            <h2>ห้องที่เข้าร่วมสูงสุด</h2>
            <ol class="rank">
              <li v-for="c in topClasses" :key="c.id">
                <span class="rn">{{ c.label }}</span>
                <span class="hbar"><span class="fill" :style="{ width: `${c.rate}%` }"></span></span>
                <span class="hv">{{ c.rate }}%</span>
              </li>
            </ol>
          </section>
          <section>
            <h2>ห้องที่ควรติดตาม</h2>
            <ol class="rank">
              <li v-for="c in lowClasses" :key="c.id">
                <span class="rn">{{ c.label }}</span>
                <span class="hbar"><span class="fill warnfill" :style="{ width: `${c.rate}%` }"></span></span>
                <span class="hv">{{ c.rate }}%</span>
              </li>
            </ol>
            <p v-if="!lowClasses.length" class="muted small">ไม่มีห้องที่ต่ำกว่าเป้าหมาย</p>
          </section>
        </div>

        <template v-if="upcoming.length">
          <h2>กิจกรรมที่จะจัดต่อไป</h2>
          <table class="t compact">
            <thead><tr><th>วันที่</th><th>กิจกรรม</th><th>กลุ่มเป้าหมาย</th><th>ผู้รับผิดชอบ</th><th class="r">นักเรียน</th></tr></thead>
            <tbody>
              <tr v-for="a in upcoming" :key="a.id">
                <td class="nw">{{ thaiDateShort(a.start) }}</td>
                <td>{{ a.name }}<span v-if="a.status === 'draft'" class="tag">ร่าง</span></td>
                <td class="small wide-col">{{ a.targetLabel || (a.targets ?? []).length + " ห้อง" }}</td>
                <td class="small">{{ ownerNamesOf(a) }}</td>
                <td class="r">{{ a.targetCount ?? 0 }}</td>
              </tr>
            </tbody>
          </table>
        </template>
      </article>

      <!-- หน้า 3: รายห้อง + ลงนาม -->
      <article class="sheet">
        <h2 class="first">ผลรายห้อง</h2>
        <table class="t compact">
          <thead>
            <tr><th>ห้อง</th><th class="r">นักเรียน</th><th class="r">ผ่าน</th><th class="r">ไม่มีผล</th><th class="r">เสี่ยง</th><th class="r">ไม่ผ่าน</th><th class="r">เข้าร่วม</th><th class="r">ตรงเวลา</th><th class="r">คะแนนรวม</th></tr>
          </thead>
          <tbody>
            <tr v-for="c in classes" :key="c.id">
              <td><strong>{{ c.label }}</strong></td>
              <td class="r">{{ c.students }}</td>
              <td class="r">{{ c.pass }}</td>
              <td class="r">{{ c.progress }}</td>
              <td class="r">{{ c.risk }}</td>
              <td class="r">{{ c.fail }}</td>
              <td class="r" :class="{ low: c.expected && c.rate < TARGET }">{{ c.expected ? `${c.rate}%` : "-" }}</td>
              <td class="r">{{ c.attended ? `${c.onTimeRate}%` : "-" }}</td>
              <td class="r">{{ c.points.toLocaleString() }}</td>
            </tr>
          </tbody>
        </table>

        <div class="signs">
          <div v-for="(s, i) in signers" :key="i" class="sign">
            <div class="line-sig">ลงชื่อ ......................................................</div>
            <div class="nm">( <input v-model="s.name" class="inline-in" placeholder="ชื่อ-สกุล" @change="saveSigners" /> )</div>
            <div class="ps"><input v-model="s.position" class="inline-in" @change="saveSigners" /></div>
          </div>
        </div>
        <p class="foot">ออกรายงานโดยระบบเช็กอินกิจกรรม {{ school.schoolName }} · {{ thaiDateTime(Date.now()) }}</p>
      </article>
    </template>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { call, errorText } from "../../lib/api";
import { allSemesters } from "../../lib/semester";
import { moduleOn } from "../../lib/modules";
import { hasRole, ownerNamesOf, state } from "../../lib/state";
import { activityRows, classStats, executiveFindings, gradeStats, kpis, loadSemesterSummary, pct, statusColors, statusLabels, weeklyTrend } from "../../lib/insights";
import { fmtNum, thaiDate, thaiDateShort, thaiDateTime, toMs } from "../../lib/time";
import { toast } from "../../lib/toast";

const TARGET = 80;
const TW = 680;
const TH = 190;
const PL = 40;
const PR = 12;
const PT = 26;
const PB = 28;
const SIGN_KEY = "cwk.exec.signers";

const semesters = ref([]);
const semesterId = ref("");
const summary = ref(null);
const upcoming = ref([]);
const loading = ref(true);
const busy = ref(false);
const school = computed(() => state.publicSettings);
const logo = computed(() => (/^data:image\/|^https:\/\//.test(school.value.logoUrl ?? "") ? school.value.logoUrl : ""));
const schoolInitial = computed(() => (school.value.schoolShortName || school.value.schoolName || "ร").replace(/^โรงเรียน/, "").slice(0, 2));
const canProcess = computed(() => hasRole("affairs"));
const semester = computed(() => semesters.value.find((s) => s.id === semesterId.value));

const k = computed(() => kpis(summary.value));
const grades = computed(() => gradeStats(summary.value));
const classes = computed(() => classStats(summary.value));
const acts = computed(() => activityRows(summary.value));
const trend = computed(() => weeklyTrend(summary.value));
const findings = computed(() => executiveFindings(summary.value, { target: TARGET }));
const ranked = computed(() => classes.value.filter((c) => c.expected > 0).sort((a, b) => b.rate - a.rate));
const topClasses = computed(() => ranked.value.slice(0, 8));
const lowClasses = computed(() => ranked.value.filter((c) => c.rate < TARGET).slice(-8).reverse());

const statusParts = computed(() => {
  const n = k.value.students;
  return [
    { key: "pass", icon: "✓", n: k.value.pass },
    { key: "progress", icon: "…", n: k.value.progress },
    { key: "risk", icon: "!", n: k.value.risk },
    { key: "fail", icon: "✗", n: k.value.fail },
  ].map((s) => ({ ...s, label: statusLabels[s.key], color: statusColors[s.key], p: pct(s.n, n) }));
});
const statusAria = computed(() => statusParts.value.map((s) => `${s.label} ${s.n} คน`).join(", "));

// กราฟเส้น
const tx = (i) => (trend.value.length <= 1 ? (PL + TW - PR) / 2 : PL + 10 + (i * (TW - PL - PR - 20)) / (trend.value.length - 1));
const ty = (v) => PT + ((100 - v) * (TH - PT - PB)) / 100;
const showTick = (i) => {
  const n = trend.value.length;
  const step = Math.ceil(n / 8);
  return i % step === 0 || i === n - 1;
};
const labelPoint = (i) => {
  const t = trend.value;
  if (t.length <= 6) return true;
  const rates = t.map((p) => p.rate);
  return i === 0 || i === t.length - 1 || t[i].rate === Math.max(...rates) || t[i].rate === Math.min(...rates);
};

// ผู้ลงนาม (จำไว้ในเครื่องนี้)
const DEFAULT_SIGNERS = [
  { name: "", position: "หัวหน้างานกิจการนักเรียน" },
  { name: "", position: "รองผู้อำนวยการกลุ่มบริหารกิจการนักเรียน" },
  { name: "", position: `ผู้อำนวยการ${state.publicSettings.schoolName}` },
];
const signers = ref(readSigners());
function readSigners() {
  try {
    const v = JSON.parse(localStorage.getItem(SIGN_KEY) ?? "null");
    if (Array.isArray(v) && v.length === 3) return v;
  } catch {
    /* ไม่มีที่เก็บในเครื่อง */
  }
  return DEFAULT_SIGNERS.map((s) => ({ ...s }));
}
function saveSigners() {
  try {
    localStorage.setItem(SIGN_KEY, JSON.stringify(signers.value));
  } catch {
    /* ข้าม */
  }
}

async function load() {
  if (!semesterId.value) return;
  loading.value = true;
  try {
    summary.value = await loadSemesterSummary(semesterId.value);
    const snap = await getDocs(query(collection(db, "activities"), where("semesterId", "==", semesterId.value), orderBy("start", "desc"))).catch(() => null);
    const now = Date.now();
    upcoming.value = (snap?.docs ?? [])
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((a) => (a.status === "published" || a.status === "draft") && toMs(a.start) > now)
      .sort((a, b) => toMs(a.start) - toMs(b.start))
      .slice(0, 8);
  } finally {
    loading.value = false;
  }
}

async function processNow() {
  busy.value = true;
  try {
    const r = await call("processSemester", { semesterId: semesterId.value }, { timeout: 540_000 });
    toast(r.message ?? "ประมวลผลแล้ว", "ok");
    await load();
  } catch (e) {
    toast(errorText(e), "bad", 8000);
  } finally {
    busy.value = false;
  }
}

function print() {
  window.print();
}

onMounted(async () => {
  semesters.value = await allSemesters();
  semesterId.value = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  if (!semesterId.value) loading.value = false;
});
watch(semesterId, load);
</script>

<style scoped>
.exec { --ink: #1f1a24; --ink2: #5d5668; --rule: #e6e1ec; --blue: #257de0; --accent: var(--primary); padding-bottom: 24px; }
.toolbar { background: var(--card); border-bottom: 1px solid var(--line); padding: 10px 0 2px; margin-bottom: 16px; position: sticky; top: var(--header-h); z-index: 5; }
.toolbar .container { padding-block: 0; }
.toolbar p.container { margin-block: 6px; }
.toolbar .row { gap: 10px; flex-wrap: wrap; align-items: end; }
.field.inline { display: inline-flex; flex-direction: column; min-width: 200px; }

.sheet {
  width: 210mm; max-width: 100%; min-height: 297mm; margin: 0 auto 14px; background: #fff; color: var(--ink);
  padding: 14mm 14mm 12mm; box-shadow: 0 2px 14px rgba(40, 20, 60, 0.12); font-size: 10.5pt; line-height: 1.45;
}
.doc-head { display: flex; gap: 14px; align-items: center; border-bottom: 3px solid var(--accent); padding-bottom: 10px; margin-bottom: 12px; }
.logo { width: 64px; height: 64px; object-fit: contain; flex: none; }
.logo.ph { border-radius: 50%; background: var(--accent); color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 20pt; }
.school { font-weight: 700; font-size: 13pt; color: var(--accent); }
h1 { font-size: 16pt; margin: 0; line-height: 1.25; }
.sub { color: var(--ink2); font-size: 10pt; }
h2 { font-size: 12.5pt; margin: 14px 0 6px; padding-left: 8px; border-left: 4px solid var(--accent); }
h2.first { margin-top: 0; }
h3 { font-size: 11pt; margin: 8px 0 4px; }

.tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.tile { border: 1px solid var(--rule); border-radius: 10px; padding: 8px 8px 6px; text-align: center; background: #faf8fc; }
.tile.hl { background: #f1e9f9; border-color: #d9c6ec; }
.tv { font-size: 19pt; font-weight: 800; line-height: 1.1; font-variant-numeric: tabular-nums; }
.tv small { font-size: 11pt; font-weight: 700; }
.tv.ok { color: #127a26; }
.tv.bad { color: #b42b2c; }
.tl { font-size: 8.5pt; color: var(--ink2); }

.stack-bar { display: flex; gap: 2px; height: 26px; border-radius: 6px; overflow: hidden; background: #fff; }
.seg { display: grid; place-items: center; font-size: 9pt; font-weight: 700; min-width: 2px; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 9.5pt; margin-top: 5px; color: var(--ink); }
.legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }

.findings { margin: 0; padding-left: 20px; }
.findings li { margin: 2px 0; }

.t { width: 100%; border-collapse: collapse; font-size: 9.8pt; font-variant-numeric: tabular-nums; }
.t th { background: #f3eff7; text-align: left; font-weight: 700; padding: 4px 6px; border-bottom: 1.5px solid #cfc6da; }
.t td { padding: 3px 6px; border-bottom: 1px solid var(--rule); vertical-align: top; }
.t tfoot td { font-weight: 700; border-top: 1.5px solid #cfc6da; border-bottom: 0; }
.t.compact td { padding: 2px 6px; }
.t .r { text-align: right; }
.t .nw { white-space: nowrap; }
.t .low { color: #b42b2c; font-weight: 700; }
.t .wide-col { min-width: 10em; }
.t tr { break-inside: avoid; }
.bar-col { width: 34%; white-space: nowrap; }
.hbar { position: relative; display: inline-block; width: calc(100% - 52px); height: 11px; background: #eeeaf2; border-radius: 0 4px 4px 0; vertical-align: middle; }
.hbar .fill { position: absolute; left: 0; top: 0; bottom: 0; background: var(--blue); border-radius: 0 4px 4px 0; }
.hbar .fill.warnfill { background: #f18a59; }
.hbar .target { position: absolute; top: -3px; bottom: -3px; border-left: 1.5px dashed #1f1a24; }
.hv { display: inline-block; width: 48px; text-align: right; font-weight: 700; }
.tag { margin-left: 6px; font-size: 8pt; padding: 0 6px; border-radius: 6px; background: #fdf3dc; color: #7a520f; }
.note { font-size: 8.5pt; color: var(--ink2); margin: 4px 0 0; }

.trend { width: 100%; height: auto; display: block; }
.trend .grid { stroke: #ece7f2; stroke-width: 1; }
.trend .axis { fill: #6b6475; font-size: 10px; font-family: inherit; }
.trend .val { fill: #1f1a24; font-size: 10.5px; font-weight: 700; font-family: inherit; }
.trend .line { fill: none; stroke: var(--blue); stroke-width: 2; stroke-linejoin: round; }
.trend .dot { fill: var(--blue); stroke: #fff; stroke-width: 2; }
.trend .target-line { stroke: #1f1a24; stroke-width: 1; stroke-dasharray: 4 3; }

.two { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.rank { list-style: none; margin: 0; padding: 0; }
.rank li { display: flex; align-items: center; gap: 6px; font-size: 9.8pt; padding: 1px 0; }
.rank .rn { width: 52px; flex: none; font-weight: 600; }
.rank .hbar { flex: 1; width: auto; }

.signs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 36px; text-align: center; font-size: 10pt; break-inside: avoid; }
.line-sig { margin-bottom: 4px; }
.inline-in { border: 0; border-bottom: 1px dotted #bbb; font: inherit; text-align: center; width: 80%; background: transparent; color: inherit; padding: 0; }
.ps .inline-in { width: 100%; border-bottom-color: transparent; font-size: 9.5pt; }
.foot { margin-top: 18px; font-size: 8.5pt; color: var(--ink2); text-align: right; }

@media screen and (max-width: 820px) {
  .toolbar { position: static; }
  .sheet { padding: 16px 12px; min-height: 0; overflow-x: auto; }
  .tiles { grid-template-columns: repeat(2, 1fr); }
  .two, .signs { grid-template-columns: 1fr; }
}

@media print {
  /* ขอบกระดาษกำหนดที่ @page เพื่อให้หน้าที่ล้นต่อมีขอบเท่ากันทุกหน้า */
  @page { size: A4 portrait; margin: 12mm 13mm 13mm; }
  .exec { padding: 0; }
  :global(html), :global(body), :global(#app) { background: #fff !important; }
  .sheet { width: auto; max-width: none; min-height: 0; padding: 0; margin: 0; box-shadow: none; break-after: page; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .sheet:last-of-type { break-after: auto; }
  .inline-in { border-bottom-color: transparent; }
  .inline-in::placeholder { color: transparent; }
}
</style>
