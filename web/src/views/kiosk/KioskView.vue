<template>
  <main class="kiosk">
    <!-- มีผู้ใช้ทั่วไปเข้าสู่ระบบอยู่ -->
    <section v-if="phase === 'occupied'" class="panel center stack">
      <h1>โหมด iPad ส่วนกลาง</h1>
      <p>เครื่องนี้เข้าสู่ระบบด้วยบัญชีผู้ใช้อยู่ ต้องออกจากระบบก่อนจับคู่เป็น iPad ส่วนกลาง</p>
      <button class="btn danger xl" type="button" @click="logoutUser">ออกจากระบบและตั้งเป็น iPad ส่วนกลาง</button>
      <RouterLink class="btn ghost" to="/">กลับ</RouterLink>
    </section>

    <!-- จับคู่เครื่อง -->
    <section v-else-if="phase === 'pair'" class="panel stack">
      <h1>จับคู่ iPad ส่วนกลาง</h1>
      <p>ให้ฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบเปิดเมนู <strong>iPad ส่วนกลาง</strong> แล้วกด <strong>สร้างเครื่อง</strong> (เครื่องใหม่) หรือ <strong>ออกรหัสจับคู่ใหม่ / ใช้เครื่องเดิมอีกครั้ง</strong> (เครื่องเดิม) จากนั้นสแกน QR หรือพิมพ์รหัส 8 ตัว</p>
      <p class="small muted">ทุกครั้งที่จับคู่ต้องใช้รหัสที่ออกใหม่ล่าสุด รหัสใช้ได้ครั้งเดียวภายใน 15 นาที และรหัสเก่าจะใช้ไม่ได้ทันทีเมื่อมีการออกรหัสใหม่</p>
      <QrScanner facing="user" hint="สแกน QR จับคู่จากหน้า iPad ส่วนกลาง" @decode="onPairQr" />
      <form class="row" @submit.prevent="pair(code)">
        <input v-model="code" maxlength="8" placeholder="รหัสจับคู่" class="mono" style="max-width: 220px; text-transform: uppercase" />
        <button class="btn primary" :disabled="busy">จับคู่</button>
      </form>
      <p v-if="msg" class="err">{{ msg }}</p>
      <RouterLink class="btn ghost" to="/login">กลับหน้าเข้าสู่ระบบ</RouterLink>
      <p class="small muted center">เวอร์ชัน {{ RELEASE.version }}</p>
    </section>

    <!-- เลือกกิจกรรม -->
    <section v-else-if="phase === 'select'" class="panel stack">
      <div class="row between">
        <h1>{{ cfg?.name }} · เลือกกิจกรรม</h1>
        <span class="badge" :class="online ? 'ok' : 'bad'">{{ online ? "ออนไลน์" : "ออฟไลน์" }}</span>
      </div>
      <p v-if="msg" class="alert warn">{{ msg }}</p>
      <article v-for="a in activities" :key="a.id" class="card row between">
        <span><strong>{{ a.name }}</strong><br /><small class="muted">{{ thaiTime(a.start) }}–{{ thaiTime(a.end) }} · {{ a.location?.name }} · {{ (a.assignedKiosks ?? []).includes(cfg?.kioskId) ? "จองเครื่องนี้แล้ว" : "ไม่ได้จองเครื่องนี้" }}</small></span>
        <button class="btn primary" type="button" @click="chosen = a">เปิด</button>
      </article>
      <p v-if="!activities.length" class="muted">วันนี้ไม่มีกิจกรรมที่เปิดใช้ iPad</p>
      <form v-if="chosen" class="card stack" @submit.prevent="openActivity">
        <h2>{{ chosen.name }}</h2>
        <label class="field">PIN ของกิจกรรม (จากครูผู้รับผิดชอบ)<input v-model="pin" type="password" inputmode="numeric" maxlength="8" required autocomplete="off" /></label>
        <button class="btn primary xl" :disabled="busy">เปิดกิจกรรมบนเครื่องนี้</button>
        <p class="small muted">เครื่องจะบันทึกพิกัดจุดตั้งครั้งแรก และโหลดข้อมูลใบหน้าของกลุ่มเป้าหมายที่ยินยอมแล้ว (เข้ารหัสในเครื่อง ลบเมื่อปิดกิจกรรม)</p>
      </form>
      <details class="small">
        <summary>วิธีล็อกหน้าจอด้วย Guided Access (iPad)</summary>
        <ol>
          <li>การตั้งค่า › การช่วยการเข้าถึง › การเข้าถึงที่ได้รับการชี้แนะ (Guided Access) › เปิด และตั้งรหัส</li>
          <li>เปิดแอปนี้ (จากหน้าจอโฮม) แล้วกดปุ่มด้านข้าง/ปุ่มโฮม 3 ครั้ง › เริ่ม</li>
          <li>ออกจาก Guided Access: กดปุ่ม 3 ครั้งแล้วใส่รหัส · ออกจากโหมด kiosk ในแอปต้องใช้ PIN ของเครื่อง</li>
        </ol>
      </details>
      <div class="row between small muted">
        <span>จับคู่ครั้งที่ {{ cfg?.pairGen ?? "-" }} · เวอร์ชัน {{ RELEASE.version }}</span>
        <button class="btn ghost sm" type="button" :disabled="busy" @click="repair">จับคู่ใหม่ (ใช้รหัสใหม่)</button>
      </div>
    </section>

    <!-- หน้างาน -->
    <section v-else-if="phase === 'run'" class="run">
      <header class="run-head">
        <div>
          <strong>{{ pkg.activity.name }}</strong>
          <small> · {{ cfg?.name }}</small>
        </div>
        <div class="row">
          <div class="tabs">
            <button :class="{ active: kind === 'in' }" type="button" @click="manualKind = 'in'">เช็กอิน</button>
            <button :class="{ active: kind === 'out' }" type="button" @click="manualKind = 'out'">เช็กเอาต์</button>
          </div>
          <span class="badge" :class="online ? 'ok' : 'bad'">{{ online ? "ออนไลน์" : "ออฟไลน์" }}</span>
          <span class="badge info">คิว {{ queueCount }}</span>
          <span class="badge">{{ rate }} คน/นาที</span>
          <button class="btn sm" type="button" @click="exitKiosk">ออก</button>
        </div>
      </header>

      <div class="stage">
        <div class="cam-wrap">
          <video v-show="view === 'face' || view === 'confirm' || view === 'code'" ref="video" class="mirror" autoplay muted playsinline></video>
          <QrScanner v-if="view === 'card'" facing="user" hint="ยื่น QR บนบัตรนักเรียนให้กล้องอ่าน" @decode="onCard" />
          <div v-if="view === 'face'" class="overlay-msg">{{ faceMsg }}</div>
        </div>

        <aside class="side">
          <div v-if="view === 'confirm' && candidate" class="confirm card stack center">
            <img v-if="candidate.thumb" :src="candidate.thumb" alt="ภาพที่ลงทะเบียน" class="thumb" />
            <div class="big">{{ candidate.name }}</div>
            <div>{{ candidate.classLabel }} เลขที่ {{ candidate.number }}</div>
            <div class="muted small">{{ candidate.method === "card" ? "ครู/ผู้ดูแลเทียบใบหน้ากับภาพก่อนยืนยัน" : `ความคล้าย ${(1 - candidate.dist).toFixed(2)}` }}</div>
            <button class="btn ok xl block" type="button" @click="confirm">{{ candidate.method === "card" ? "ยืนยัน (ตรวจหน้าแล้ว)" : "ใช่ฉัน" }}</button>
            <button class="btn block" type="button" @click="reject">ไม่ใช่</button>
          </div>

          <div v-else-if="view === 'code'" class="card stack">
            <h3>พิมพ์รหัสนักเรียน</h3>
            <input v-model="typed" class="code" readonly />
            <div class="keypad">
              <button v-for="n in ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'ลบ', '0', 'ตกลง']" :key="n" class="btn xl" type="button" @click="key(n)">{{ n }}</button>
            </div>
            <button class="btn ghost" type="button" @click="toFace">ยกเลิก</button>
          </div>

          <div v-else class="stack">
            <div v-if="last" class="card result" :class="last.ok ? 'okc' : 'badc'">
              <div class="big">{{ last.ok ? "✅" : "❌" }} {{ last.title }}</div>
              <div>{{ last.text }}</div>
            </div>
            <p class="state">{{ windowText }}</p>
            <button class="btn xl block" type="button" @click="view = 'code'">⌨️ พิมพ์รหัสนักเรียน</button>
            <button class="btn xl block" type="button" @click="view = view === 'card' ? 'face' : 'card'">{{ view === "card" ? "🙂 กลับไปสแกนใบหน้า" : "🪪 สแกนบัตร QR" }}</button>
            <ul v-if="failed.length" class="small fails">
              <li v-for="f in failed.slice(0, 5)" :key="f.id">{{ f.message }}</li>
            </ul>
          </div>
        </aside>
      </div>
    </section>

    <section v-else class="panel center"><div class="spinner dark"></div><p>{{ msg || "กำลังเตรียมเครื่อง…" }}</p></section>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { signInWithCustomToken, signOut as fbSignOut } from "firebase/auth";
import { collection, doc, getDocs, onSnapshot, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { RELEASE } from "../../lib/version";
import { getDownloadURL, ref as sref } from "firebase/storage";
import { auth, db } from "../../firebase";
import { storage } from "../../lib/storage";
import QrScanner from "../../components/QrScanner.vue";
import { alertBox, askText, confirmBox } from "../../lib/dialog";
import { call, errorText } from "../../lib/api";
import { warm, whenIdle } from "../../lib/prepare";
import { moduleOn } from "../../lib/modules";
import { signOut, state, whenReady } from "../../lib/state";
import { deviceLabel, uuid } from "../../lib/platform";
import { currentPosition } from "../../lib/geo";
import { dateKey, serverNow, setServerOffset, thaiTime } from "../../lib/time";
import { checkInState, checkOutState } from "../../lib/windows";
import { Liveness, CHALLENGE_TEXT, detectAll, detectWithDescriptor, euclidean, fromBase64, isFrontal, loadFaceModels, openCamera, prepareFace, randomChallenge, stopCamera, toBase64 } from "../../lib/face";
import * as K from "../../lib/kioskdb";

const route = useRoute();
const phase = ref("boot");
const msg = ref("");
const busy = ref(false);
const code = ref("");
const cfg = ref(null);
const activities = ref([]);
const chosen = ref(null);
const pin = ref("");
const pkg = ref(null);
const online = ref(navigator.onLine);
const video = ref(null);
const view = ref("face");
const faceMsg = ref("ยืนหน้ากล้อง");
const candidate = ref(null);
const typed = ref("");
const last = ref(null);
const queueCount = ref(0);
const failed = ref([]);
const manualKind = ref(null);
const now = ref(serverNow());
const done = new Set();
const recent = [];

let stream = null;
let loopTimer = null;
let syncTimer = null;
let beatTimer = null;
let clock = null;
let unsubs = [];
let stopActivity = () => {};
let gallery = [];
let liveness = null;
let lastDescriptor = null;
let wakeLock = null;
let processed = 0;
let alive = true;

const times = computed(() => pkg.value?.activity?.times);
const autoKind = computed(() => {
  if (!times.value) return "in";
  if (checkOutState(now.value, times.value) === "open") return "out";
  return "in";
});
const kind = computed(() => manualKind.value ?? autoKind.value);
const windowText = computed(() => {
  if (!times.value) return "";
  if (kind.value === "in") {
    const s = checkInState(now.value, times.value);
    return { not_open: `ยังไม่เปิดเช็กอิน (เปิด ${thaiTime(times.value.checkInOpen)})`, on_time: "เช็กอิน: ตรงเวลา", late: "เช็กอิน: สาย", closed: "ปิดเช็กอินแล้ว" }[s];
  }
  const s = checkOutState(now.value, times.value);
  return { not_open: `ยังไม่เปิดเช็กเอาต์ (เปิด ${thaiTime(times.value.checkOutOpen)})`, open: "เช็กเอาต์", closed: "ปิดเช็กเอาต์แล้ว" }[s];
});
const rate = computed(() => {
  const cut = now.value - 5 * 60_000;
  return Math.round((recent.filter((t) => t > cut).length / 5) * 10) / 10;
});

// ---------- จับคู่ ----------
function onPairQr(text) {
  const m = String(text).match(/pair=([A-Z0-9]{8})/i) ?? String(text).match(/^([A-Z0-9]{8})$/i);
  if (m) pair(m[1]);
}

async function pair(c) {
  if (busy.value) return;
  busy.value = true;
  msg.value = "";
  try {
    await K.newSigningKey();
    const r = await call("kioskPair", { code: String(c).toUpperCase(), publicKeyJwk: await K.publicJwk(), deviceLabel: deviceLabel() });
    await K.kvSet("config", { kioskId: r.kioskId, name: r.name, exitPin: r.exitPin, pairGen: r.pairGen ?? 0 });
    code.value = "";
    await signInWithCustomToken(auth, r.token);
    await start();
  } catch (e) {
    msg.value = errorText(e);
  }
  busy.value = false;
}

/** ล้างการจับคู่ในเครื่อง (ข้อมูลใบหน้า กุญแจ การตั้งค่า) แล้วกลับไปหน้าจับคู่ */
async function resetDevice(message) {
  unsubs.splice(0).forEach((u) => u());
  clearInterval(syncTimer);
  clearInterval(beatTimer);
  stopCamera(stream);
  stream = null;
  clearTimeout(loopTimer);
  pkg.value = null;
  gallery = [];
  await K.resetAll();
  await fbSignOut(auth).catch(() => undefined);
  cfg.value = null;
  msg.value = message;
  phase.value = "pair";
}

const askPin = (title) => askText("", { title, label: "PIN ของเครื่อง", type: "password", inputmode: "numeric" });

/** ใช้เครื่องเดิมจับคู่ใหม่ (ต้องใส่ PIN ของเครื่อง และต้องส่งรายการที่ค้างให้ครบก่อน) */
async function repair() {
  const p = await askPin("จับคู่เครื่องใหม่");
  if (p === null) return;
  if (!(await K.verifyExitPin(p, cfg.value?.exitPin))) {
    await alertBox("PIN ไม่ถูกต้อง");
    return;
  }
  const pending = (await K.queueAll()).length;
  if (pending) {
    await alertBox(`ยังมีรายการเช็กอินรอส่ง ${pending} รายการ กรุณาเชื่อมต่ออินเทอร์เน็ตให้ส่งครบก่อนจับคู่ใหม่`);
    return;
  }
  if (!(await confirmBox("ต้องใช้รหัสจับคู่ใหม่จากฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบ", { title: "ล้างการจับคู่ของเครื่องนี้?", okText: "ล้างการจับคู่", danger: true }))) return;
  await resetDevice("ล้างการจับคู่แล้ว ให้ฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบกด “ออกรหัสจับคู่ใหม่” แล้วสแกน QR หรือพิมพ์รหัส");
}

async function logoutUser() {
  await signOut();
  phase.value = "pair";
}

// ---------- เลือกกิจกรรม ----------
async function loadActivities() {
  const key = dateKey();
  const s = new Date(`${key}T00:00:00+07:00`);
  const e = new Date(s.getTime() + 86_400_000);
  const snap = await getDocs(query(collection(db, "activities"), where("status", "==", "published"), where("start", ">=", s), where("start", "<", e)));
  activities.value = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((a) => a.modes?.includes("D"));
}

async function openActivity() {
  busy.value = true;
  msg.value = "";
  try {
    let p = {};
    try {
      p = await currentPosition();
    } catch {
      /* บันทึกพิกัดไม่ได้ก็ยังเปิดได้ */
    }
    const sent = Date.now();
    const r = await call("kioskOpenActivity", { activityId: chosen.value.id, pin: pin.value, lat: p.lat, lng: p.lng, accuracy: p.accuracy }, { timeout: 120_000 });
    setServerOffset(r.serverNow, sent);
    await K.savePackage(r);
    pin.value = "";
    chosen.value = null;
    warm("kioskSubmit");
    await enterRun(r);
  } catch (e) {
    msg.value = errorText(e);
  }
  busy.value = false;
}

// ---------- หน้างาน ----------
async function enterRun(p) {
  let clearedAt = p.serverNow ?? 0;
  pkg.value = p;
  gallery = [];
  for (const s of p.students) for (const d of s.d) gallery.push({ sid: s.sid, vec: fromBase64(d) });
  phase.value = "run";
  view.value = p.activity.kioskMethod === "qr" ? "card" : "face";
  try {
    wakeLock = await navigator.wakeLock?.request("screen");
  } catch {
    /* ไม่รองรับ */
  }
  stopActivity(); // กิจกรรมก่อนหน้าถูกปิดหรือลบภายหลัง ต้องไม่ทำให้กิจกรรมนี้หลุด
  unsubs.push(
    (stopActivity = onSnapshot(doc(db, `activities/${p.activity.id}`), (snap) => {
      if (!snap.exists()) {
        // ออฟไลน์และไม่มีข้อมูลในเครื่อง ไม่ได้แปลว่าถูกลบ
        if (!snap.metadata.fromCache) leaveRun("กิจกรรมนี้ถูกลบแล้ว ลบข้อมูลใบหน้าออกจากเครื่องเรียบร้อย");
        return;
      }
      // ล้างผลการเช็กอินแล้ว: ให้คนที่เคยเช็กอินที่เครื่องนี้เช็กอินใหม่ได้
      const cleared = snap.get("attendanceClearedAt")?.toMillis() ?? 0;
      if (cleared > clearedAt) {
        clearedAt = cleared;
        done.clear();
      }
      const st = snap.get("status");
      if (st === "closed" || st === "cancelled") leaveRun("กิจกรรมถูกปิดแล้ว ลบข้อมูลใบหน้าออกจากเครื่องเรียบร้อย");
    })),
  );
  await loadFaceModels();
  const opened = await openCamera(video.value, "user");
  if (!alive || phase.value !== "run") return stopCamera(opened); // ออกไปแล้วระหว่างเปิดกล้อง
  stream = opened;
  faceLoop();
}

async function leaveRun(message) {
  stopActivity();
  stopCamera(stream);
  stream = null;
  clearTimeout(loopTimer);
  await K.clearPackage();
  pkg.value = null;
  gallery = [];
  done.clear();
  msg.value = message ?? "";
  phase.value = "select";
  await loadActivities().catch(() => undefined);
}

async function exitKiosk() {
  const p = await askPin("ออกจากโหมด iPad ส่วนกลาง");
  if (p === null) return;
  if (!(await K.verifyExitPin(p, cfg.value?.exitPin))) {
    await alertBox("PIN ไม่ถูกต้อง");
    return;
  }
  await leaveRun("ออกจากกิจกรรมแล้ว");
}

function schedule(ms = 120) {
  clearTimeout(loopTimer);
  if (alive) loopTimer = setTimeout(faceLoop, ms);
}

function bestMatch(vec) {
  const best = new Map();
  for (const g of gallery) {
    const d = euclidean(vec, g.vec);
    if (!best.has(g.sid) || d < best.get(g.sid)) best.set(g.sid, d);
  }
  return [...best.entries()].sort((a, b) => a[1] - b[1]);
}

async function faceLoop() {
  if (phase.value !== "run" || view.value !== "face") return schedule(400);
  const v = video.value;
  if (!v || v.readyState < 2) return schedule(200);
  try {
    const all = await detectAll(v);
    if (all.length !== 1) {
      faceMsg.value = all.length ? "ทีละ 1 คน" : "ยืนหน้ากล้อง มองตรง";
      liveness = null;
      return schedule(150);
    }
    const f = all[0];
    if (!liveness) {
      if (!isFrontal(f.landmarks)) {
        faceMsg.value = "มองตรงที่กล้อง";
        return schedule();
      }
      liveness = new Liveness(randomChallenge());
      faceMsg.value = CHALLENGE_TEXT[liveness.challenge];
      return schedule();
    }
    if (!liveness.update(f.landmarks)) return schedule(60);
    if (!isFrontal(f.landmarks)) {
      faceMsg.value = "มองตรงที่กล้องอีกครั้ง";
      return schedule(80);
    }
    const d = await detectWithDescriptor(v);
    liveness = null;
    if (!d) return schedule();
    const vec = Array.from(d.descriptor);
    lastDescriptor = vec;
    const ranked = bestMatch(vec);
    const [top, second] = ranked;
    const limit = pkg.value.thresholds.oneToMany;
    if (!top || top[1] > limit || (second && second[1] - top[1] < 0.04 && second[1] <= limit)) {
      show(false, "ไม่พบใบหน้าในรายชื่อ", "กดพิมพ์รหัสนักเรียน หรือสแกนบัตร QR");
      return schedule(1500);
    }
    await propose(top[0], "face", { dist: top[1], descriptor: vec });
  } catch (e) {
    console.warn(e);
    schedule(500);
  }
}

async function propose(sid, method, extra = {}) {
  const s = pkg.value.students.find((x) => x.sid === sid);
  if (!s) {
    show(false, "ไม่อยู่ในกลุ่มเป้าหมาย", "นักเรียนคนนี้ไม่อยู่ในรายชื่อของกิจกรรม");
    return toFace(1500);
  }
  if (done.has(`${sid}:${kind.value}`)) {
    show(true, s.name, kind.value === "in" ? "เช็กอินไปแล้ว" : "เช็กเอาต์ไปแล้ว");
    return toFace(1500);
  }
  candidate.value = { ...s, method, dist: extra.dist ?? 0, descriptor: extra.descriptor, cardToken: extra.cardToken, thumb: "" };
  view.value = "confirm";
  getDownloadURL(sref(storage, `faces/${sid}/thumb.jpg`))
    .then((u) => candidate.value && candidate.value.sid === sid && (candidate.value.thumb = u))
    .catch(() => undefined);
  clearTimeout(confirmTimer);
  confirmTimer = setTimeout(() => view.value === "confirm" && reject(), 10_000);
}
let confirmTimer = null;

function toFace(ms = 0) {
  setTimeout(() => {
    candidate.value = null;
    typed.value = "";
    view.value = pkg.value?.activity.kioskMethod === "qr" ? "card" : "face";
    schedule(200);
  }, ms);
}

function reject() {
  clearTimeout(confirmTimer);
  const wasFace = candidate.value?.method === "face";
  candidate.value = null;
  if (wasFace) view.value = "code";
  else toFace();
}

async function confirm() {
  clearTimeout(confirmTimer);
  const c = candidate.value;
  if (!c) return;
  const item = {
    id: uuid(),
    activityId: pkg.value.activity.id,
    studentId: c.sid,
    kind: kind.value,
    method: c.method,
    descriptor: c.descriptor ? toBase64(c.descriptor) : "",
    cardToken: c.cardToken ?? "",
    at: Math.round(serverNow()),
    offline: !navigator.onLine,
  };
  done.add(`${c.sid}:${item.kind}`);
  recent.push(Date.now());
  processed++;
  show(true, c.name, item.kind === "in" ? "บันทึกเช็กอินแล้ว" : "บันทึกเช็กเอาต์แล้ว");
  toFace(1200);
  await submitItem(item);
}

async function submitItem(item) {
  if (!item.offline) {
    try {
      const signed = await K.signItem(item);
      const r = await call("kioskSubmit", { items: [signed] }, { timeout: 20_000 });
      handleResults(r.results);
      return;
    } catch (e) {
      if (e?.code && !["functions/unavailable", "functions/deadline-exceeded", "functions/internal", "unknown"].includes(e.code)) {
        handleResults([{ id: item.id, ok: false, message: errorText(e) }]);
        return;
      }
      item.offline = true; // ส่งไม่สำเร็จเพราะเครือข่าย: เก็บเข้าคิวพร้อมเวลาที่บันทึก
    }
  }
  await K.queuePut(await K.signItem(item));
  queueCount.value = (await K.queueAll()).length;
}

function handleResults(results) {
  for (const r of results) {
    if (!r.ok && r.code !== "already-exists") {
      failed.value.unshift({ id: r.id, message: r.message });
      show(false, "บันทึกไม่สำเร็จ", r.message);
    }
  }
}

async function sync() {
  if (!navigator.onLine) return;
  const items = await K.queueAll();
  queueCount.value = items.length;
  if (!items.length) return;
  try {
    const r = await call("kioskSubmit", { items: items.slice(0, 50) }, { timeout: 60_000 });
    for (const x of r.results) {
      const retry = !x.ok && ["unavailable", "internal", "error", "deadline-exceeded"].includes(x.code);
      if (!retry) await K.queueDel(x.id);
    }
    handleResults(r.results);
    queueCount.value = (await K.queueAll()).length;
  } catch {
    /* ลองใหม่รอบถัดไป */
  }
}

async function heartbeat() {
  if (!navigator.onLine || !cfg.value) return;
  try {
    await updateDoc(doc(db, `kiosks/${cfg.value.kioskId}`), {
      stats: { lastSeen: serverTimestamp(), activityId: pkg.value?.activity?.id ?? null, queue: queueCount.value, processed, ratePerMin: rate.value, online: true, mode: kind.value },
    });
  } catch {
    /* ignore */
  }
}

function show(ok, title, text) {
  last.value = { ok, title, text };
  navigator.vibrate?.(ok ? 80 : [60, 60, 60]);
}

function key(n) {
  if (n === "ลบ") typed.value = typed.value.slice(0, -1);
  else if (n === "ตกลง") codeEntered();
  else if (typed.value.length < 15) typed.value += n;
}

async function codeEntered() {
  const sid = typed.value.trim();
  const s = pkg.value.students.find((x) => x.sid === sid);
  if (!s) {
    show(false, "ไม่พบรหัสนี้", "ตรวจรหัสอีกครั้ง หรือไม่อยู่ในกลุ่มเป้าหมาย");
    typed.value = "";
    return;
  }
  if (!s.d.length) {
    show(false, s.name, "ไม่ได้ลงทะเบียนใบหน้า กรุณาสแกนบัตร QR");
    view.value = "card";
    return;
  }
  // เทียบ 1:1 กับใบหน้าล่าสุดที่กล้องจับได้
  let vec = lastDescriptor;
  try {
    const d = await detectWithDescriptor(video.value);
    if (d) vec = Array.from(d.descriptor);
  } catch {
    /* ใช้ค่าล่าสุด */
  }
  if (!vec) {
    show(false, "ไม่พบใบหน้า", "ยืนหน้ากล้องแล้วกดตกลงอีกครั้ง");
    return;
  }
  const dist = Math.min(...s.d.map((b) => euclidean(vec, fromBase64(b))));
  if (dist > pkg.value.thresholds.oneToOne) {
    show(false, "ใบหน้าไม่ตรงกับรหัส", "กรุณาสแกนบัตร QR ให้ครูตรวจ");
    typed.value = "";
    return;
  }
  await propose(sid, "face_code", { dist, descriptor: vec });
}

function onCard(text) {
  const m = String(text).match(/C1\.([0-9A-Za-z]{3,15})\.[A-Za-z0-9_-]+/);
  if (!m) {
    show(false, "QR ไม่ถูกต้อง", "ไม่ใช่บัตรนักเรียนของระบบ");
    return;
  }
  propose(m[1], "card", { cardToken: m[0] });
}

// ---------- เริ่มต้น ----------
async function start() {
  cfg.value = await K.kvGet("config");
  phase.value = "select";
  unsubs.push(
    onSnapshot(doc(db, `kiosks/${cfg.value.kioskId}`), async (snap) => {
      if (!cfg.value || !snap.exists()) return;
      const gen = snap.get("pairGen") ?? 0;
      const mine = cfg.value.pairGen ?? 0;
      // ข้อมูลเก่าจากแคชในเครื่อง (ก่อนการจับคู่ครั้งนี้) — ไม่ใช่สัญญาณให้ล้างเครื่อง
      if (gen < mine) return;
      if (gen > mine) {
        // มีการจับคู่ด้วยรหัสใหม่ (บนเครื่องอื่นหรือการตั้งค่าใหม่) — การจับคู่ของเครื่องนี้สิ้นสุดแล้ว
        await resetDevice("เครื่องนี้ถูกจับคู่ใหม่ด้วยรหัสอื่นแล้ว หากจะใช้เครื่องนี้ต่อ ให้ฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบออกรหัสจับคู่ใหม่");
      } else if (snap.get("status") === "revoked") {
        await resetDevice("เครื่องนี้ถูกยกเลิกแล้ว หากจะใช้เครื่องเดิมต่อ ให้ฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบกด “ใช้เครื่องเดิมอีกครั้ง” เพื่อออกรหัสใหม่");
      }
    }),
  );
  syncTimer = setInterval(sync, 5000);
  beatTimer = setInterval(heartbeat, 30_000);
  heartbeat();
  try {
    const saved = await K.loadPackage();
    if (saved) await enterRun(saved);
    else {
      await loadActivities();
      if (moduleOn("face")) whenIdle(prepareFace);
    }
  } catch (e) {
    // ถ้าเครื่องถูกล้างการจับคู่ระหว่างโหลด ข้อความจาก resetDevice สำคัญกว่าข้อผิดพลาดของการโหลด
    if (cfg.value) throw e;
  }
}

const setOnline = () => (online.value = navigator.onLine);
onMounted(async () => {
  window.addEventListener("online", setOnline);
  window.addEventListener("offline", setOnline);
  clock = setInterval(() => (now.value = serverNow()), 1000);
  await whenReady();
  queueCount.value = (await K.queueAll()).length;
  if (state.user && state.kind !== "kiosk") {
    phase.value = "occupied";
    return;
  }
  const cfgSaved = await K.kvGet("config");
  if (state.kind === "kiosk" && cfgSaved) {
    await start();
  } else {
    phase.value = "pair";
    const c = route.query.pair;
    if (typeof c === "string" && /^[A-Z0-9]{8}$/i.test(c)) pair(c);
  }
});

onBeforeUnmount(() => {
  alive = false;
  stopCamera(stream);
  clearTimeout(loopTimer);
  clearInterval(syncTimer);
  clearInterval(beatTimer);
  clearInterval(clock);
  unsubs.forEach((u) => u());
  wakeLock?.release?.();
  window.removeEventListener("online", setOnline);
  window.removeEventListener("offline", setOnline);
});
</script>

<style scoped>
.kiosk { min-height: 100dvh; background: #f4f1f8; }
.panel { max-width: 720px; margin: 0 auto; padding: 24px 16px; }
.run { display: grid; grid-template-rows: auto 1fr; min-height: 100dvh; }
.run-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 16px; background: var(--primary); color: #fff; }
/* แถบหัวเป็นสีเดียวกับปุ่มที่เลือก จึงกลับสีให้เห็นชัดว่าอยู่ช่วงเช็กอินหรือเช็กเอาต์ */
.run-head .tabs button { background: rgba(255, 255, 255, 0.16); color: #fff; }
.run-head .tabs button.active { background: #fff; color: var(--primary); }
.run-head .tabs { margin: 0; }
.stage { display: grid; grid-template-columns: 1.4fr 1fr; gap: 16px; padding: 16px; }
@media (max-width: 800px) { .stage { grid-template-columns: 1fr; } }
.cam-wrap { position: relative; background: #000; border-radius: 20px; overflow: hidden; min-height: 360px; display: grid; place-items: center; }
.cam-wrap :deep(.muted) { color: #e4dfea; }
.cam-wrap video { width: 100%; height: 100%; object-fit: cover; }
.mirror { transform: scaleX(-1); }
.overlay-msg { position: absolute; bottom: 16px; left: 16px; right: 16px; background: rgba(0, 0, 0, 0.6); color: #fff; text-align: center; padding: 12px; border-radius: 14px; font-size: 1.6rem; font-weight: 700; }
.side { display: grid; align-content: start; gap: 12px; }
.thumb { width: 180px; height: 180px; object-fit: cover; border-radius: 16px; margin: 0 auto; }
.code { font-size: 2rem; text-align: center; letter-spacing: 0.2em; }
.keypad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.result { padding: 16px; }
.okc { border: 4px solid var(--ok); }
.badc { border: 4px solid var(--bad); }
.state { font-size: 1.3rem; font-weight: 700; text-align: center; }
.fails { color: var(--bad); padding-left: 18px; }
</style>
