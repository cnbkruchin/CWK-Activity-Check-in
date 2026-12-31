<template>
  <div class="led" :class="{ 'hide-cursor': idle }" @mousemove="poke" @dblclick="toggleFullscreen">
    <header class="top">
      <div class="brand">
        <img v-if="logo" :src="logo" alt="" />
        <div>
          <div class="school">{{ school.schoolName }}</div>
          <div class="sys">ระบบเช็กอินกิจกรรมนักเรียน · {{ semesterLabel }}</div>
        </div>
      </div>
      <div class="clock">
        <div class="time">{{ clock.time }}</div>
        <div class="date">{{ clock.date }}</div>
      </div>
    </header>

    <main class="stage">
      <transition name="fade" mode="out-in">
        <!-- กิจกรรมวันนี้ (สด) -->
        <section v-if="scene === 'today'" key="today" class="scene">
          <h1>กิจกรรมวันนี้ <span class="live" v-if="liveActs.length">● สด</span></h1>
          <div v-if="liveActs.length" class="acts" :class="`n${Math.min(liveActs.length, 3)}`">
            <article v-for="a in liveActs.slice(0, 3)" :key="a.id" class="act">
              <div class="act-name">{{ a.name }}</div>
              <div class="act-meta">{{ hm(a.start) }}–{{ hm(a.end) }} น. · {{ a.location?.name || "จุดกิจกรรม" }}</div>
              <div class="big">
                <span class="n">{{ a.live.in.toLocaleString() }}</span>
                <span class="of">/ {{ a.expected.toLocaleString() }} คน</span>
              </div>
              <div class="meter" role="img" :aria-label="`เช็กอินแล้ว ${a.rate}%`">
                <span class="fill" :style="{ width: `${Math.min(100, a.rate)}%` }"></span>
              </div>
              <div class="act-stats">
                <span class="pct">{{ a.rate }}%</span>
                <span><i class="dot good"></i>ตรงเวลา {{ a.live.onTime }}</span>
                <span><i class="dot warn"></i>สาย {{ a.live.late }}</span>
                <span><i class="dot neutral"></i>เช็กเอาต์ {{ a.live.out }}</span>
              </div>
              <div v-if="a.grades.length > 1" class="grade-mini">
                <div v-for="g in a.grades" :key="g.grade" class="gm">
                  <span class="gl">ม.{{ g.grade }}</span>
                  <span class="gbar"><span :style="{ width: `${g.rate}%` }"></span></span>
                  <span class="gv">{{ g.rate }}%</span>
                </div>
              </div>
            </article>
          </div>
          <div v-else class="empty">
            <div class="empty-t">วันนี้ไม่มีกิจกรรม</div>
            <div v-if="upcoming[0]" class="next">
              กิจกรรมถัดไป: <strong>{{ upcoming[0].name }}</strong><br />
              {{ thaiDate(upcoming[0].start) }} เวลา {{ hm(upcoming[0].start) }} น. · อีก {{ countdown(upcoming[0].start) }}
            </div>
          </div>
        </section>

        <!-- ภาพรวมภาคเรียน -->
        <section v-else-if="scene === 'overview'" key="overview" class="scene">
          <h1>ภาพรวมภาคเรียน</h1>
          <div class="kpis">
            <div class="kpi"><div class="kv blue">{{ k.participation }}<small>%</small></div><div class="kl">อัตราการเข้าร่วม</div></div>
            <div class="kpi"><div class="kv">{{ k.onTime }}<small>%</small></div><div class="kl">มาตรงเวลา</div></div>
            <div class="kpi"><div class="kv good">{{ k.pass.toLocaleString() }}</div><div class="kl">ผ่านเกณฑ์แล้ว ({{ k.passRate }}%)</div></div>
            <div class="kpi"><div class="kv">{{ k.activities }}</div><div class="kl">กิจกรรมที่จัดแล้ว</div></div>
          </div>
          <div class="status-bar" role="img" :aria-label="statusParts.map((s) => `${s.label} ${s.n} คน`).join(', ')">
            <template v-for="s in statusParts" :key="s.key">
              <span v-if="s.n" class="seg" :style="{ flexGrow: s.n, background: s.color, color: s.key === 'risk' ? '#0b0b0b' : '#fff' }">{{ s.p >= 7 ? `${s.p}%` : "" }}</span>
            </template>
          </div>
          <div class="status-legend">
            <span v-for="s in statusParts" :key="s.key"><i :style="{ background: s.color }"></i>{{ s.icon }} {{ s.label }} {{ s.n.toLocaleString() }}</span>
          </div>
        </section>

        <!-- รายระดับชั้น -->
        <section v-else-if="scene === 'grades'" key="grades" class="scene">
          <h1>อัตราการเข้าร่วมรายระดับชั้น</h1>
          <div class="bars">
            <div v-for="g in grades" :key="g.grade" class="brow">
              <span class="bl">{{ g.label }}</span>
              <span class="bt"><span class="bf" :style="{ width: `${g.rate}%` }"></span><span class="tg" :style="{ left: `${TARGET}%` }"></span></span>
              <span class="bv">{{ g.rate }}%</span>
            </div>
          </div>
          <p class="hint">เส้นประ = เป้าหมาย {{ TARGET }}%</p>
        </section>

        <!-- คะแนนห้องแบบเรียลไทม์ แข่งกันในระดับชั้น -->
        <section v-else-if="scene === 'top'" key="top" class="scene">
          <h1>🏆 คะแนนห้องดีเด่นด้านกิจกรรม <span v-if="board.running.length" class="live">● สด</span></h1>
          <div class="race" :class="`n${race.length}`">
            <article v-for="g in race" :key="g.grade">
              <h2>ม.{{ g.grade }}</h2>
              <ol>
                <li v-for="r in g.rows" :key="r.id" :class="`r${r.gradeRank}`">
                  <span class="medal">{{ ["🥇", "🥈", "🥉"][r.gradeRank - 1] ?? r.gradeRank }}</span>
                  <span class="cl">{{ r.name }}</span>
                  <span class="mv" :class="{ up: r.move > 0 }">{{ r.move ? `${r.move > 0 ? "▲" : "▼"}${Math.abs(r.move)}` : "" }}</span>
                  <span class="lv">{{ scoreText(r.score) }}</span>
                </li>
              </ol>
            </article>
          </div>
          <p class="hint">คะแนนเต็ม 100 · ดูคะแนนห้องของตนเองได้ในแอป เมนู “ประกวด”</p>
        </section>

        <!-- กิจกรรมที่จะมาถึง -->
        <section v-else-if="scene === 'upcoming'" key="upcoming" class="scene">
          <h1>กิจกรรมที่จะมาถึง</h1>
          <ul class="up">
            <li v-for="a in upcoming" :key="a.id">
              <span class="ud"><span class="dd">{{ dayNum(a.start) }}</span><span class="mm">{{ monthShort(a.start) }}</span></span>
              <span class="ui">
                <span class="un">{{ a.name }}</span>
                <span class="um">{{ thaiWeekday(a.start) }} {{ hm(a.start) }} น. · {{ a.location?.name || "จุดกิจกรรม" }} · {{ a.targetLabel || `${(a.targets ?? []).length} ห้อง` }}</span>
              </span>
            </li>
          </ul>
          <p v-if="!upcoming.length" class="empty-t">ยังไม่มีกิจกรรมที่กำหนดไว้</p>
        </section>
      </transition>
    </main>

    <footer class="bottom">
      <div class="dots">
        <span v-for="s in scenes" :key="s" :class="{ on: s === scene }"></span>
      </div>
      <div class="ticker"><span :style="{ animationDuration: `${Math.max(20, tickerText.length / 6)}s` }">{{ tickerText }}</span></div>
      <button v-if="!isFullscreen" class="fs" type="button" @click="toggleFullscreen">เต็มจอ</button>
    </footer>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { activeSemester } from "../lib/semester";
import { state } from "../lib/state";
import { scoreText } from "../lib/awards";
import { useRoomBoard } from "../lib/liveBoard";
import { moduleOn } from "../lib/modules";
import { gradeStats, kpis, pct, statusColors, statusLabels } from "../lib/insights";
import { dateKey, hm, serverNow, thaiDate, thaiWeekday, toMs } from "../lib/time";

/**
 * จอแสดงผล LED / ทีวีหน้าอาคาร: เปลี่ยนหน้าอัตโนมัติ ข้อมูลสด ไม่ต้องกดอะไร
 * พารามิเตอร์: ?s=15 (วินาทีต่อหน้า) · ?scene=today (ตรึงหน้าเดียว) · ?msg=ข้อความวิ่ง
 * ดับเบิลคลิก = เต็มจอ · ลูกศรซ้าย/ขวา = เปลี่ยนหน้า
 */
const TARGET = 80;
const route = useRoute();
const seconds = Math.min(120, Math.max(5, Number(route.query.s) || 15));
const pinned = typeof route.query.scene === "string" ? route.query.scene : "";
const customMsg = typeof route.query.msg === "string" ? route.query.msg.slice(0, 300) : "";

const school = computed(() => state.publicSettings);
const logo = computed(() => (/^data:image\/|^https:\/\//.test(school.value.logoUrl ?? "") ? school.value.logoUrl : ""));
const semester = ref(null);
const semesterLabel = computed(() => semester.value?.label ?? "");
const summary = ref(null);
const todayActs = ref([]);
const live = reactive({});
const upcoming = ref([]);
const now = ref(serverNow());
const scene = ref(pinned || "today");
const idle = ref(false);
const isFullscreen = ref(false);

const k = computed(() => kpis(summary.value));
const grades = computed(() => gradeStats(summary.value));
const { board: liveBoard } = useRoomBoard(() => semester.value?.id);
const board = computed(() => liveBoard.value ?? { rows: [], running: [] });
const race = computed(() => {
  if (!moduleOn("contest")) return [];
  const grades = [...new Set(board.value.rows.map((r) => r.grade))].sort();
  const top = grades.length > 3 ? 3 : 6;
  return grades.map((grade) => ({ grade, rows: board.value.rows.filter((r) => r.grade === grade && r.gradeRank).slice(0, top) })).filter((g) => g.rows.length);
});
const leaders = computed(() => race.value.map((g) => g.rows[0]).filter((r) => r.score > 0));
const statusParts = computed(() =>
  [
    { key: "pass", icon: "✓", n: k.value.pass },
    { key: "progress", icon: "…", n: k.value.progress },
    { key: "risk", icon: "!", n: k.value.risk },
    { key: "fail", icon: "✗", n: k.value.fail },
  ].map((s) => ({ ...s, label: statusLabels[s.key], color: statusColors[s.key], p: pct(s.n, k.value.students) })),
);

const liveActs = computed(() =>
  todayActs.value.map((a) => {
    const l = live[a.id] ?? { in: 0, onTime: 0, late: 0, out: 0, byGrade: {} };
    const expected = a.targetCount ?? 0;
    const gradeTotals = a.gradeTotals ?? {};
    const grades = Object.keys({ ...gradeTotals, ...l.byGrade })
      .map(Number)
      .filter(Boolean)
      .sort((x, y) => x - y)
      .map((g) => ({ grade: g, rate: pct(l.byGrade[g] ?? 0, gradeTotals[g] ?? 0) }));
    return { ...a, live: l, expected, rate: pct(l.in, expected), grades };
  }),
);

const scenes = computed(() => {
  if (pinned) return [pinned];
  const list = ["today", "overview", "grades", "top", "upcoming"];
  return list.filter((s) => (s === "grades" ? grades.value.length > 0 : s === "top" ? race.value.length > 0 : s === "overview" ? !!summary.value : true));
});

const tickerText = computed(() => {
  const parts = [];
  if (customMsg) parts.push(customMsg);
  for (const a of liveActs.value) parts.push(`${a.name}: เช็กอินแล้ว ${a.live.in}/${a.expected} คน (${a.rate}%)`);
  if (leaders.value.length) parts.push(`คะแนนห้องนำในแต่ละชั้น ${leaders.value.map((r) => `${r.name} (${scoreText(r.score)})`).join(" · ")}`);
  if (upcoming.value[0]) parts.push(`กิจกรรมถัดไป ${upcoming.value[0].name} ${thaiDate(upcoming.value[0].start)} ${hm(upcoming.value[0].start)} น.`);
  if (summary.value) parts.push(`ภาคเรียนนี้ อัตราการเข้าร่วม ${k.value.participation}% ผ่านเกณฑ์แล้ว ${k.value.pass} คน`);
  return parts.join("   ✦   ") || school.value.schoolName;
});

const clock = computed(() => {
  const d = new Date(now.value);
  return {
    time: new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(d),
    date: new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(d),
  };
});
const dayNum = (v) => new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", day: "numeric" }).format(new Date(toMs(v)));
const monthShort = (v) => new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", month: "short" }).format(new Date(toMs(v)));
function countdown(v) {
  const ms = toMs(v) - now.value;
  if (ms <= 0) return "กำลังเริ่ม";
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `${d} วัน ${h} ชม.` : h > 0 ? `${h} ชม. ${m} นาที` : `${m} นาที`;
}

// ---------- ข้อมูลสด ----------
const unsubs = [];
const actUnsubs = new Map();

function watchAttendance(a) {
  if (actUnsubs.has(a.id)) return;
  const off = onSnapshot(collection(db, `activities/${a.id}/attendance`), (snap) => {
    const l = { in: 0, onTime: 0, late: 0, out: 0, byGrade: {} };
    snap.forEach((d) => {
      const x = d.data();
      if (!x.checkInAt) return;
      l.in++;
      if (x.onTime === true) l.onTime++;
      else l.late++;
      if (x.checkOutAt) l.out++;
      const g = Number(String(x.classId ?? "").slice(1, 2));
      if (g) l.byGrade[g] = (l.byGrade[g] ?? 0) + 1;
    });
    live[a.id] = l;
  });
  actUnsubs.set(a.id, off);
}

async function loadToday() {
  const key = dateKey(serverNow());
  const start = new Date(`${key}T00:00:00+07:00`);
  const end = new Date(start.getTime() + 86_400_000);
  const snap = await getDocs(query(collection(db, "activities"), where("status", "in", ["published", "closed"]), where("start", ">=", start), where("start", "<", end))).catch(() => null);
  const list = (snap?.docs ?? []).map((d) => ({ id: d.id, ...d.data() })).sort((x, y) => toMs(x.start) - toMs(y.start));
  // จำนวนนักเรียนเป้าหมายรายระดับชั้น (จากเอกสารห้อง)
  const classes = await getDocs(collection(db, "classes")).catch(() => null);
  const counts = {};
  classes?.forEach((d) => (counts[d.id] = d.get("studentCount") ?? 0));
  for (const a of list) {
    const gt = {};
    for (const c of a.targets ?? []) {
      const g = Number(c.slice(1, 2));
      gt[g] = (gt[g] ?? 0) + (counts[c] ?? 0);
    }
    a.gradeTotals = gt;
  }
  todayActs.value = list;
  for (const [id, off] of actUnsubs) {
    if (!list.some((a) => a.id === id)) {
      off();
      actUnsubs.delete(id);
    }
  }
  list.slice(0, 3).forEach(watchAttendance);
}

async function loadUpcoming() {
  const snap = await getDocs(query(collection(db, "activities"), where("status", "==", "published"), where("start", ">=", new Date(serverNow())), orderBy("start", "asc"), limit(6))).catch(() => null);
  upcoming.value = (snap?.docs ?? []).map((d) => ({ id: d.id, ...d.data() }));
}

let tick = null;
let rotate = null;
let refresh = null;
let idleTimer = null;
let wakeLock = null;
let lastDay = dateKey(serverNow());

function next(step = 1) {
  const list = scenes.value;
  if (list.length <= 1) return;
  const i = list.indexOf(scene.value);
  scene.value = list[(i + step + list.length) % list.length];
}
function scheduleRotate() {
  clearTimeout(rotate);
  if (pinned) return;
  // หน้ากิจกรรมสดแสดงนานเป็น 2 เท่าเมื่อมีกิจกรรมวันนี้
  const ms = seconds * 1000 * (scene.value === "today" && liveActs.value.length ? 2 : 1);
  rotate = setTimeout(() => {
    next();
    scheduleRotate();
  }, ms);
}
function onKey(e) {
  if (e.key === "ArrowRight") next(1);
  else if (e.key === "ArrowLeft") next(-1);
  else if (e.key === "f") toggleFullscreen();
  scheduleRotate();
}
function poke() {
  idle.value = false;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => (idle.value = true), 3000);
}
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    /* เบราว์เซอร์ไม่อนุญาต */
  }
}
function onFsChange() {
  isFullscreen.value = !!document.fullscreenElement;
}
async function keepAwake() {
  try {
    if ("wakeLock" in navigator && document.visibilityState === "visible") wakeLock = await navigator.wakeLock.request("screen");
  } catch {
    /* ไม่รองรับ */
  }
}

watch(scenes, (list) => {
  if (!list.includes(scene.value)) scene.value = list[0];
});

onMounted(async () => {
  document.addEventListener("keydown", onKey);
  document.addEventListener("fullscreenchange", onFsChange);
  document.addEventListener("visibilitychange", keepAwake);
  keepAwake();
  poke();
  tick = setInterval(() => {
    now.value = serverNow();
    const d = dateKey(now.value);
    if (d !== lastDay) {
      lastDay = d;
      loadToday();
      loadUpcoming();
    }
  }, 1000);
  semester.value = await activeSemester().catch(() => null);
  if (semester.value?.id) {
    unsubs.push(onSnapshot(doc(db, `summaries/sem_${semester.value.id}`), (s) => (summary.value = s.exists() ? s.data() : null), () => {}));
  }
  await Promise.all([loadToday(), loadUpcoming()]);
  refresh = setInterval(() => {
    loadToday();
    loadUpcoming();
  }, 5 * 60_000);
  scheduleRotate();
});

onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKey);
  document.removeEventListener("fullscreenchange", onFsChange);
  document.removeEventListener("visibilitychange", keepAwake);
  clearInterval(tick);
  clearInterval(refresh);
  clearTimeout(rotate);
  clearTimeout(idleTimer);
  unsubs.forEach((f) => f());
  actUnsubs.forEach((f) => f());
  wakeLock?.release?.().catch(() => {});
});
</script>

<style scoped>
.led {
  --bg: #0e0a14; --panel: #1a1424; --line: #2e2540; --ink: #f6f3fa; --ink2: #b9b0c6; --gold: #f5c518;
  --blue: #338ced; --good: #0aac23; --warn: #fbb315; --bad: #dc3c3d; --neutral: #9c9c9c;
  position: fixed; inset: 0; background: radial-gradient(ellipse at top, #241634 0%, var(--bg) 60%); color: var(--ink);
  display: grid; grid-template-rows: auto 1fr auto; overflow: hidden;
  font-size: clamp(14px, 1.45vw, 44px); line-height: 1.3; font-variant-numeric: tabular-nums;
}
.led.hide-cursor { cursor: none; }
.top { display: flex; justify-content: space-between; align-items: center; padding: 1.2vh 2.2vw; border-bottom: 2px solid var(--line); background: rgba(91, 42, 134, 0.35); }
.brand { display: flex; align-items: center; gap: 1vw; }
.brand img { height: 7vh; width: auto; }
.school { font-weight: 800; font-size: 1.6em; color: var(--gold); }
.sys { color: var(--ink2); font-size: 0.9em; }
.clock { text-align: right; }
.time { font-size: 2.6em; font-weight: 800; letter-spacing: 0.02em; line-height: 1; }
.date { color: var(--ink2); font-size: 0.95em; }

.stage { padding: 2vh 2.2vw; min-height: 0; }
.scene { height: 100%; display: flex; flex-direction: column; gap: 2vh; }
h1 { margin: 0; font-size: 2.1em; color: var(--gold); }
.live { color: var(--bad); font-size: 0.55em; vertical-align: middle; animation: blink 1.4s infinite; }
@keyframes blink { 50% { opacity: 0.35; } }

.acts { display: grid; gap: 1.6vw; flex: 1; min-height: 0; }
.acts.n1 { grid-template-columns: 1fr; }
.acts.n2 { grid-template-columns: 1fr 1fr; }
.acts.n3 { grid-template-columns: 1fr 1fr 1fr; }
.act { background: var(--panel); border: 1px solid var(--line); border-radius: 1.2vw; padding: 2vh 1.6vw; display: flex; flex-direction: column; gap: 1.2vh; min-width: 0; }
.act-name { font-size: 1.6em; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.act-meta { color: var(--ink2); }
.big { display: flex; align-items: baseline; gap: 0.6vw; }
.big .n { font-size: 4.6em; font-weight: 900; line-height: 1; }
.acts.n1 .big .n { font-size: 7em; }
.big .of { font-size: 1.3em; color: var(--ink2); }
.meter { height: 2.6vh; background: #2a2236; border-radius: 0 999px 999px 0; overflow: hidden; }
.meter .fill { display: block; height: 100%; background: var(--blue); border-radius: 0 999px 999px 0; transition: width 0.8s ease; }
.act-stats { display: flex; flex-wrap: wrap; gap: 0.6vh 1.6vw; align-items: center; }
.act-stats .pct { font-size: 1.8em; font-weight: 800; color: var(--blue); }
.dot { display: inline-block; width: 0.7em; height: 0.7em; border-radius: 50%; margin-right: 0.4em; }
.dot.good { background: var(--good); } .dot.warn { background: var(--warn); } .dot.neutral { background: var(--neutral); }
.grade-mini { display: grid; gap: 0.6vh; margin-top: auto; }
.gm { display: grid; grid-template-columns: 3em 1fr 3.6em; align-items: center; gap: 0.6vw; font-size: 0.9em; }
.gbar { height: 1.2vh; background: #2a2236; border-radius: 0 6px 6px 0; overflow: hidden; }
.gbar span { display: block; height: 100%; background: var(--blue); border-radius: 0 6px 6px 0; }
.gv { text-align: right; }

.empty { flex: 1; display: grid; place-content: center; text-align: center; gap: 3vh; }
.empty-t { font-size: 2.4em; font-weight: 800; color: var(--ink2); }
.next { font-size: 1.4em; }
.next strong { color: var(--gold); }

.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1.4vw; }
.kpi { background: var(--panel); border: 1px solid var(--line); border-radius: 1.2vw; padding: 3vh 1vw; text-align: center; }
.kv { font-size: 5em; font-weight: 900; line-height: 1; }
.kv small { font-size: 0.45em; }
.kv.blue { color: var(--blue); } .kv.good { color: var(--good); }
.kl { color: var(--ink2); margin-top: 1vh; font-size: 1.1em; }
.status-bar { display: flex; gap: 3px; height: 6vh; border-radius: 1vh; overflow: hidden; margin-top: 2vh; }
.status-bar .seg { display: grid; place-items: center; font-weight: 800; font-size: 1.1em; }
.status-legend { display: flex; flex-wrap: wrap; gap: 1vh 2.4vw; font-size: 1.15em; }
.status-legend i { display: inline-block; width: 0.9em; height: 0.9em; border-radius: 3px; margin-right: 0.4em; vertical-align: -0.1em; }

.bars { display: grid; gap: 2.2vh; flex: 1; align-content: center; }
.brow { display: grid; grid-template-columns: 4em 1fr 4.6em; align-items: center; gap: 1.2vw; font-size: 1.5em; }
.bl { font-weight: 800; }
.bt { position: relative; height: 5vh; background: #2a2236; border-radius: 0 1vh 1vh 0; }
.bf { position: absolute; inset: 0 auto 0 0; background: var(--blue); border-radius: 0 1vh 1vh 0; transition: width 0.8s ease; }
.tg { position: absolute; top: -0.8vh; bottom: -0.8vh; border-left: 3px dashed var(--ink); opacity: 0.8; }
.bv { text-align: right; font-weight: 800; }
.hint { color: var(--ink2); margin: 0; }

.race { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.6vh 1.4vw; flex: 1; min-height: 0; }
.race.n1 { grid-template-columns: 1fr; }
.race.n2, .race.n4 { grid-template-columns: 1fr 1fr; }
.race article { display: grid; grid-template-rows: auto 1fr; gap: 0.6vh; min-width: 0; background: var(--panel); border: 1px solid var(--line); border-radius: 1vw; padding: 1.2vh 1.2vw; }
.race h2 { margin: 0; font-size: 1.3em; color: var(--gold); }
.race ol { list-style: none; margin: 0; padding: 0; display: grid; align-content: space-evenly; }
.race li { display: grid; grid-template-columns: 1.8em 1fr auto 3.6em; align-items: center; gap: 0.6vw; font-size: 1.35em; }
.race.n1 li { font-size: 2.2em; }
.medal { font-size: 1.1em; text-align: center; font-weight: 800; color: var(--ink2); }
.cl { font-weight: 800; }
.mv { color: var(--bad); font-size: 0.75em; font-weight: 800; }
.mv.up { color: var(--good); }
.lv { text-align: right; font-weight: 800; }

.up { list-style: none; margin: 0; padding: 0; display: grid; gap: 1.6vh; }
.up li { display: flex; gap: 1.4vw; align-items: center; background: var(--panel); border: 1px solid var(--line); border-radius: 1vw; padding: 1.2vh 1.2vw; }
.ud { display: grid; text-align: center; background: var(--gold); color: #1d1300; border-radius: 0.8vw; width: 4.4em; padding: 0.4vh 0; flex: none; }
.dd { font-size: 1.9em; font-weight: 900; line-height: 1.05; }
.mm { font-weight: 700; }
.ui { display: grid; min-width: 0; }
.un { font-size: 1.4em; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.um { color: var(--ink2); }

.bottom { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 1.4vw; padding: 1vh 2.2vw; border-top: 2px solid var(--line); background: rgba(0, 0, 0, 0.35); }
.dots { display: flex; gap: 0.5vw; }
.dots span { width: 0.7em; height: 0.7em; border-radius: 50%; background: var(--line); }
.dots span.on { background: var(--gold); }
.ticker { overflow: hidden; white-space: nowrap; mask-image: linear-gradient(90deg, transparent, #000 4%, #000 96%, transparent); }
.ticker span { display: inline-block; padding-left: 100%; animation: marquee linear infinite; font-size: 1.1em; }
@keyframes marquee { to { transform: translateX(-100%); } }
.fs { background: var(--primary, #5b2a86); color: #fff; border: 0; border-radius: 999px; padding: 0.4em 1.2em; font: inherit; font-size: 0.85em; cursor: pointer; }

.fade-enter-active, .fade-leave-active { transition: opacity 0.5s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

@media (prefers-reduced-motion: reduce) {
  .ticker span { animation: none; padding-left: 0; }
  .live { animation: none; }
}
@media (max-aspect-ratio: 4/3) {
  .acts.n2, .acts.n3, .kpis { grid-template-columns: 1fr 1fr; }
  .race { grid-template-columns: 1fr 1fr; }
}
</style>
