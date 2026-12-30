<template>
  <main class="container">
    <header class="page-head">
      <div>
        <h1>ขึ้นปีการศึกษาใหม่</h1>
        <p v-if="plan && showPlan" class="muted small">ปีการศึกษา {{ plan.from }} → {{ plan.to }} · แก้แผนได้เรื่อย ๆ ข้อมูลจริงยังไม่เปลี่ยนจนกว่าจะกดเริ่มใช้</p>
      </div>
      <button v-if="showPlan && changed && !running" class="btn sm ghost" type="button" :disabled="busy" @click="reset">ล้างแผน เริ่มใหม่</button>
    </header>

    <BackendNotice v-if="serverVersion !== undefined && !schoolYearReady" need="1.17.0" />
    <p v-if="error" class="alert bad">{{ error }} <button class="btn sm" type="button" @click="load">ลองใหม่</button></p>
    <div v-if="!plan && !error && schoolYearReady" class="card"><div class="skeleton tall"></div></div>

    <template v-if="plan">
      <!-- กำลังดำเนินการ หรือหยุดกลางทาง -->
      <section v-if="running" class="card stack" role="status">
        <h2>{{ undoing ? "กำลังย้อนกลับ" : `กำลังขึ้นปีการศึกษา ${plan.to}` }}</h2>
        <div class="progress"><span :style="{ width: `${percent}%` }"></span></div>
        <p v-if="stopped" class="alert warn">หยุดกลางทางที่ {{ percent }}% ข้อมูลไม่เสียหาย กด “ทำต่อ” เพื่อทำส่วนที่เหลือ</p>
        <p v-else class="small muted">{{ percent }}% · อาจใช้เวลาหลายนาทีตามจำนวนนักเรียน ปิดหน้านี้ได้ ระบบทำงานต่อที่เซิร์ฟเวอร์</p>
        <button v-if="stopped" class="btn primary" type="button" @click="undoing ? undo(plan.from) : start(true)">ทำต่อ</button>
      </section>

      <!-- ขึ้นปีการศึกษาไปแล้ว -->
      <section v-else-if="plan.last" class="card stack done">
        <h2>ใช้ปีการศึกษา {{ plan.last.to }} แล้ว</h2>
        <p class="small">{{ thaiDateTime(plan.last.at) }} โดย {{ plan.last.by }}<template v-if="plan.last.counts"> · {{ countText(plan.last.counts) }}</template></p>
        <div class="row">
          <button v-if="plan.last.undo" class="btn sm" type="button" :disabled="busy" @click="undo(plan.last.from)">ย้อนกลับเป็นปีการศึกษา {{ plan.last.from }}</button>
          <span v-else class="small muted">ย้อนกลับไม่ได้แล้ว ({{ plan.last.undoNote }})</span>
          <button v-if="!showPlan" class="btn sm ghost" type="button" @click="opened = true">เตรียมปีการศึกษา {{ plan.to }}</button>
        </div>
        <p v-if="plan.last.undo" class="small muted">ย้อนกลับได้ภายใน 30 วัน และก่อนมีกิจกรรมหรือคะแนนของปีใหม่</p>
      </section>

      <template v-if="showPlan && !running">
        <section class="card stack">
          <h2>ตรวจก่อนเริ่มใช้</h2>
          <ul class="checks">
            <li v-for="c in plan.checks.block" :key="c.text" class="block"><AppIcon name="alert" size="18" /><span><strong>ต้องทำก่อน:</strong> {{ c.text }}<small v-if="HOW[c.code]" class="muted">{{ HOW[c.code] }}</small></span><button v-if="GO[c.code]" class="btn sm" type="button" @click="go(c.code)">ไปแก้</button></li>
            <li v-for="c in plan.checks.warn" :key="c.text" class="warn"><AppIcon name="alert" size="18" /><span>{{ c.text }}</span><button v-if="GO[c.code]" class="btn sm" type="button" @click="go(c.code)">ไปดู</button></li>
            <li v-if="!plan.checks.block.length && !plan.checks.warn.length" class="fine"><AppIcon name="check" size="18" /><span>พร้อมเริ่มใช้</span></li>
          </ul>
          <div class="nums">
            <button v-for="k in numbers" :key="k.id" type="button" :disabled="!k.n || k.id === 'entrants' || k.id === 'up'" @click="students?.show({ kind: k.id }); scrollTo('students')"><b>{{ k.n.toLocaleString("th-TH") }}</b><small>{{ k.label }}</small></button>
          </div>
        </section>

        <YearStudents ref="students" :plan="plan" :busy="busy" @move="move" />
        <YearRoster :plan="plan" @decide="decide" @changed="load" />
        <YearAdvisors :plan="plan" :busy="busy" @set="setAdvisors" />

        <form class="card stack" @submit.prevent="start(false)">
          <h2>เริ่มใช้ปีการศึกษา {{ plan.to }}</h2>
          <p v-if="plan.firstTerm" class="small">ใช้ {{ plan.firstTerm.label }} ที่สร้างไว้แล้ว ({{ thaiDate(plan.firstTerm.startDate) }} – {{ thaiDate(plan.firstTerm.endDate) }})</p>
          <div v-else class="grid-2">
            <label class="field">วันเปิดภาคเรียนที่ 1/{{ plan.to }}<input v-model="term.startDate" type="date" required /></label>
            <label class="field">วันปิดภาคเรียนที่ 1/{{ plan.to }}<input v-model="term.endDate" type="date" required :min="term.startDate" /></label>
          </div>
          <ul class="small how">
            <li>ผล คะแนน เกียรติบัตร และรายงานของปีการศึกษา {{ plan.from }} อยู่ครบ ดูย้อนหลังได้</li>
            <li>นักเรียนที่จบเข้าดูผลและดาวน์โหลดเกียรติบัตรของตนได้อีก 1 ปี ระบบลบข้อมูลใบหน้าทันที</li>
            <li>นักเรียนที่เรียนต่อใช้บัญชี เครื่อง และใบหน้าเดิม ห้องเปลี่ยนให้เองโดยไม่ต้องเข้าสู่ระบบใหม่</li>
          </ul>
          <button class="btn primary" :disabled="busy || plan.checks.block.length > 0">เริ่มใช้ปีการศึกษา {{ plan.to }}</button>
          <p v-if="plan.checks.block.length" class="small muted">ทำรายการ “ต้องทำก่อน” ด้านบนให้ครบก่อน</p>
        </form>
      </template>
    </template>
  </main>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from "vue";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../../firebase";
import AppIcon from "../../components/AppIcon.vue";
import BackendNotice from "../../components/BackendNotice.vue";
import YearAdvisors from "../../components/year/YearAdvisors.vue";
import YearRoster from "../../components/year/YearRoster.vue";
import YearStudents from "../../components/year/YearStudents.vue";
import { call, errorText } from "../../lib/api";
import { askForm, askReason, confirmBox } from "../../lib/dialog";
import { applyMove, countKinds, KINDS, moveOf } from "../../lib/schoolYear";
import { clearSemesterCache } from "../../lib/semester";
import { schoolYearReady } from "../../lib/studentRecord";
import { serverNow, thaiDate, thaiDateTime, toMs } from "../../lib/time";
import { toast } from "../../lib/toast";
import { serverVersion } from "../../lib/version";

const HOW = { semester: "ฝ่ายกิจการฯ ทำที่หน้าผลการประเมิน กด “ประมวลผลปลายภาค (ปิดภาค)”", activities: "ปิดหรือยกเลิกกิจกรรมเหล่านี้ก่อน" };
const GO = { same: "same", advisors: "advisors", wait: "students", m1: "roster", m4: "roster" };

const plan = ref(null);
const error = ref("");
const busy = ref(false);
const opened = ref(false);
const students = ref(null);
const term = reactive({ startDate: "", endDate: "" });
/** เอกสารแผนแบบสด ใช้แสดงความคืบหน้าระหว่างขึ้นปี */
const live = ref(null);
const now = ref(serverNow());

const status = computed(() => live.value?.status ?? plan.value?.status ?? "draft");
const undoing = computed(() => status.value === "undoing");
const running = computed(() => status.value === "applying" || undoing.value);
const stopped = computed(() => running.value && !busy.value && (live.value ? (live.value.lockUntil ?? 0) < now.value : !plan.value?.busy));
const percent = computed(() => {
  const p = live.value?.progress ?? plan.value?.progress;
  if (!p?.total) return 0;
  return Math.round((p.done / p.total) * 100);
});
const changed = computed(() => plan.value && (plan.value.entrants.length > 0 || plan.value.advisorsSet.length > 0 || plan.value.students.some((s) => s.set)));
const showPlan = computed(() => !plan.value?.last || opened.value || changed.value);
const numbers = computed(() => {
  const n = countKinds(plan.value.students);
  return [...Object.entries(KINDS).map(([id, k]) => ({ id, label: k.label, n: n[id] ?? 0 })), { id: "entrants", label: "นักเรียนใหม่", n: plan.value.entrants.length }].filter((k) => k.n || ["up", "repeat", "entrants"].includes(k.id));
});
const countText = (c) => [["up", "เลื่อนชั้น"], ["repeat", "ซ้ำชั้น"], ["grad", "จบ ม.6"], ["grad3", "จบ ม.3"], ["out", "ย้ายออก"], ["entrants", "นักเรียนใหม่"]].filter(([k]) => c[k]).map(([k, label]) => `${label} ${c[k].toLocaleString("th-TH")} คน`).join(" · ");

const named = (x) => ({ ...x, name: `${x.p}${x.f} ${x.l}`.trim() });
let loads = 0;
async function load() {
  clearTimeout(timer);
  const run = ++loads;
  try {
    const r = await call("schoolYearPlan", { op: "get" }, { timeout: 300_000 });
    if (run !== loads) return; // มีการแก้หลังจากนี้ รอผลรอบใหม่
    r.students = r.students.map(named);
    r.entrants = r.entrants.map(named);
    follow(r.from);
    plan.value = r;
    error.value = "";
    const ce = r.to - 543;
    if (!term.startDate) Object.assign(term, r.term ?? { startDate: `${ce}-05-16`, endDate: `${ce}-10-11` });
  } catch (e) {
    if (run === loads) error.value = errorText(e);
  }
}
let timer = null;
/** หลังแก้แผน: หน้าจอเปลี่ยนทันที แล้วโหลดเลขที่และผลตรวจจากเซิร์ฟเวอร์เมื่อหยุดแก้สักครู่ */
function refreshSoon() {
  loads++;
  clearTimeout(timer);
  timer = setTimeout(load, 1500);
}

let stop = null;
let following = null;
function follow(from) {
  if (from === following) return;
  following = from;
  stop?.();
  live.value = null;
  stop = onSnapshot(
    doc(db, `yearPlans/${from}`),
    (s) => {
      const before = live.value?.status;
      live.value = s.exists() ? { status: s.get("status"), progress: s.get("progress"), lockUntil: s.get("lockUntil") } : null;
      now.value = serverNow();
      // เสร็จแล้ว (ปิดหน้านี้ไประหว่างทาง หรือผู้ดูแลระบบคนอื่นเป็นผู้กด)
      if (before && before !== live.value?.status && !busy.value) load();
    },
    () => undefined,
  );
}
const tick = setInterval(() => running.value && (now.value = serverNow()), 5000);
onBeforeUnmount(() => {
  stop?.();
  clearInterval(tick);
  clearTimeout(timer);
});
watch(schoolYearReady, (v) => v && !plan.value && load(), { immediate: true });

async function save(op, data, local) {
  busy.value = true;
  try {
    await call("schoolYearPlan", { op, from: plan.value.from, ...data }, { timeout: 120_000 });
    local?.();
    refreshSoon();
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = false;
}

function move({ ids, target }) {
  const set = new Set(ids);
  save("moves", { set: ids.map((id) => moveOf(id, target)) }, () => {
    plan.value.students = plan.value.students.map((s) => (set.has(s.id) ? applyMove(s, target) : s));
    toast(`บันทึกแล้ว ${ids.length} คน`, "ok");
  });
}
const setAdvisors = (set) => save("advisors", { set }, () => Object.assign(plan.value.advisors, set));
const decide = ({ id, decision }) =>
  save("entrant", { id, decision }, () => {
    plan.value.entrants = decision === "new" ? plan.value.entrants.map((e) => (e.id === id ? { ...e, same: null } : e)) : plan.value.entrants.filter((e) => e.id !== id);
  });
async function reset() {
  if (!(await confirmBox("รายการที่แก้ไว้ รายชื่อนักเรียนใหม่ และครูที่ปรึกษาในแผนจะหายทั้งหมด ข้อมูลจริงไม่เปลี่ยน", { title: "ล้างแผน?", okText: "ล้างแผน", danger: true }))) return;
  await save("reset", {});
  load();
}

const scrollTo = (id) => nextTick(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
function go(code) {
  if (code === "wait") students.value?.show({ kind: "wait" });
  scrollTo(GO[code]);
}

async function run(data, done) {
  busy.value = true;
  follow(data.from); // ย้อนกลับ: แผนของปีก่อนหน้า
  try {
    const r = await call("startSchoolYear", data, { timeout: 540_000 });
    clearSemesterCache();
    toast(done(r), "ok", 8000);
    opened.value = false;
    term.startDate = "";
  } catch (e) {
    // เซิร์ฟเวอร์อาจยังทำงานอยู่ ความคืบหน้าดูได้จากแผนแบบสด
    if (e.code !== "functions/deadline-exceeded") toast(errorText(e), "bad", 8000);
  }
  busy.value = false;
  now.value = serverNow();
  await load();
}

async function start(resume) {
  const p = plan.value;
  if (!resume) {
    clearTimeout(timer);
    await load(); // ตรวจซ้ำจากข้อมูลล่าสุดก่อนยืนยัน
    if (error.value || plan.value.checks.block.length) return;
    const warn = plan.value.checks.warn.map((c) => `· ${c.text}`);
    const v = await askForm(
      [countText(plan.value.counts), ...(warn.length ? ["", "โปรดตรวจอีกครั้ง:", ...warn] : []), "", `พิมพ์ ${p.to} เพื่อยืนยัน`].join("\n"),
      [{ key: "year", label: "ปีการศึกษาใหม่", inputmode: "numeric", placeholder: String(p.to), validate: (x) => (x.trim() === String(p.to) ? "" : `กรุณาพิมพ์ ${p.to}`) }],
      { title: `เริ่มใช้ปีการศึกษา ${p.to}?`, okText: "เริ่มใช้", danger: true },
    );
    if (!v) return;
  }
  await run({ from: p.from, term: { ...term } }, (r) => `ใช้ปีการศึกษา ${r.to} แล้ว`);
}

async function undo(from) {
  const reason = running.value ? "ทำต่อจากที่ค้าง" : await askReason(`นักเรียนทุกคนกลับไปอยู่ห้องเดิมของปีการศึกษา ${from}\nรายชื่อนักเรียนใหม่ยังอยู่ในแผน แก้แล้วเริ่มใช้ใหม่ได้`, { title: "ย้อนกลับ?", okText: "ย้อนกลับ", danger: true });
  if (!reason) return;
  await run({ from, undo: true, reason }, () => `กลับเป็นปีการศึกษา ${from} แล้ว`);
}
const lastAt = computed(() => toMs(plan.value?.last?.at));
watch(lastAt, () => (opened.value = false));
</script>

<style scoped>
.stack > p { margin: 0; }
.checks { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.checks li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 8px 12px; border-radius: 10px; }
.checks li > span { flex: 1 1 220px; }
.checks small { display: block; }
.checks .block { background: var(--bad-bg); }
.checks .block svg { color: var(--bad); }
.checks .warn { background: var(--warn-bg); }
.checks .warn svg { color: var(--warn); }
.checks .fine { background: var(--ok-bg); font-weight: 600; }
.checks .fine svg { color: var(--ok); }
.nums { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); }
.nums button { display: grid; gap: 2px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: #fff; font: inherit; color: inherit; text-align: left; cursor: pointer; align-content: start; }
.nums button:disabled { cursor: default; }
.nums button:not(:disabled):hover { border-color: var(--primary); }
.nums b { font-size: 1.4rem; line-height: 1.1; }
.nums small { color: var(--muted); }
.how { margin: 0; padding-left: 20px; }
.done { border-left: 5px solid var(--ok); }
</style>
