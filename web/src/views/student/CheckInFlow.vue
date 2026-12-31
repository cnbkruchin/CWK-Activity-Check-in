<template>
  <main class="container narrow flow">
    <header class="row between">
      <RouterLink class="btn sm" to="/s">← กลับ</RouterLink>
      <strong>{{ kind === "in" ? "เช็กอิน" : "เช็กเอาต์" }}</strong>
      <span class="small muted">{{ modeLabel }}</span>
    </header>

    <div v-if="activity" class="card small">
      <strong>{{ activity.name }}</strong><br />
      <span class="muted">📍 {{ activity.location?.name || "จุดกิจกรรม" }} · รัศมี {{ ctx?.radiusM ?? activity.radiusM }} ม.</span>
      <div class="gps" :class="gpsClass">
        <template v-if="gpsError">⚠️ {{ gpsError }}</template>
        <template v-else-if="pos">
          📡 GPS ±{{ Math.round(pos.accuracy) }} ม. · ห่างจุดกิจกรรม {{ Math.round(distance) }} ม.
          <span v-if="pos.accuracy > maxAcc"> (รอให้แม่นยำ ≤ {{ maxAcc }} ม.)</span>
        </template>
        <template v-else>📡 กำลังหาตำแหน่ง GPS…</template>
      </div>
    </div>

    <section v-if="step === 'loading'" class="card center"><div class="spinner dark"></div></section>

    <section v-else-if="step === 'qr'" class="card stack">
      <h2 class="center">1. สแกน QR บนจอหน้างาน</h2>
      <QrScanner hint="เล็ง QR บนจอของครูให้อยู่ในกรอบ" @decode="onQr" />
      <button v-if="allowB" class="btn ghost" type="button" @click="step = 'code'">สแกน QR ไม่ได้? พิมพ์รหัสประจำตัวแทน</button>
    </section>

    <section v-else-if="step === 'code'" class="card stack">
      <h2 class="center">1. พิมพ์รหัสประจำตัว</h2>
      <input v-model="typed" class="code-input" inputmode="numeric" maxlength="15" placeholder="รหัสประจำตัวนักเรียน" />
      <button class="btn primary xl block" type="button" :disabled="!typed" @click="mode = 'B'; step = 'face'">ต่อไป</button>
      <button v-if="allowA" class="btn ghost" type="button" @click="mode = 'A'; step = 'qr'">กลับไปสแกน QR</button>
    </section>

    <section v-else-if="step === 'face'" class="card stack">
      <h2 class="center">2. สแกนใบหน้า</h2>
      <FaceCapture mode="verify" @done="onFace" />
    </section>

    <section v-else-if="step === 'submit'" class="card result-screen">
      <div class="spinner dark"></div>
      <p class="msg">{{ submitText }}</p>
    </section>

    <section v-else-if="step === 'done'" class="card result-screen success">
      <div class="icon">✅</div>
      <p class="msg">{{ message }}</p>
      <RouterLink class="btn primary xl block" to="/s">เสร็จสิ้น</RouterLink>
    </section>

    <section v-else-if="step === 'error'" class="card result-screen failed">
      <div class="icon">❌</div>
      <p class="msg">{{ message }}</p>
      <button class="btn primary xl block" type="button" @click="retry">ลองใหม่</button>
      <RouterLink v-if="showCardHint" class="btn block" to="/s/profile#card">แสดงบัตร QR ให้ครูสแกน</RouterLink>
      <RouterLink class="btn ghost block" to="/s">กลับหน้าหลัก</RouterLink>
    </section>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { doc, getDoc, getDocFromCache } from "firebase/firestore";
import { db } from "../../firebase";
import QrScanner from "../../components/QrScanner.vue";
import FaceCapture from "../../components/FaceCapture.vue";
import { call, errorText } from "../../lib/api";
import { deviceId, sessionId, state } from "../../lib/state";
import { prepareFace } from "../../lib/face";
import { modesOf } from "../../lib/modules";
import { warm, whenIdle } from "../../lib/prepare";
import { geoErrorText, haversineM, watchBestPosition } from "../../lib/geo";
import { setServerOffset } from "../../lib/time";

const route = useRoute();
const id = route.params.id;
const kind = route.query.kind === "out" ? "out" : "in";
const activity = ref(null);
const ctx = ref(null);
const step = ref("loading");
const mode = ref("A");
const qrToken = ref(typeof route.query.t === "string" ? route.query.t : "");
const typed = ref("");
const pos = ref(null);
const gpsError = ref("");
const message = ref("");
const submitText = ref("กำลังบันทึก…");
const showCardHint = ref(false);
let face = null;
let stopGps = () => {};

const modes = computed(() => ctx.value?.modes ?? modesOf(activity.value));
const allowA = computed(() => modes.value.includes("A"));
const allowB = computed(() => modes.value.includes("B"));
const maxAcc = computed(() => ctx.value?.maxAccuracyM ?? 30);
const modeLabel = computed(() => (mode.value === "A" ? "QR + ใบหน้า + GPS" : "รหัส + ใบหน้า + GPS"));
const distance = computed(() => (pos.value && activity.value ? haversineM(pos.value, activity.value.location) : 0));
const gpsClass = computed(() => {
  if (gpsError.value) return "bad";
  if (!pos.value) return "";
  return pos.value.accuracy <= maxAcc.value && distance.value <= (ctx.value?.radiusM ?? activity.value?.radiusM ?? 30) ? "ok" : "warn";
});

function fail(msg, cardHint = false) {
  message.value = msg;
  showCardHint.value = cardHint;
  step.value = "error";
}

function firstStep() {
  if (qrToken.value && allowA.value) {
    mode.value = "A";
    step.value = "face";
  } else if (allowA.value) {
    mode.value = "A";
    step.value = "qr";
  } else if (allowB.value) {
    mode.value = "B";
    step.value = "code";
  } else {
    fail("กิจกรรมนี้ไม่ได้เปิดให้เช็กอินด้วยมือถือ กรุณาเช็กอินที่ iPad หรือให้ครูสแกนบัตร", true);
  }
}

/** ใช้มือถือเช็กอินกิจกรรมนี้ได้จากข้อมูลที่มีในเครื่อง (เซิร์ฟเวอร์ตรวจซ้ำเสมอ) */
const looksReady = () => state.student?.faceStatus === "approved" && (allowA.value || allowB.value);
/** ยังไม่ได้ส่งผลหรือแจ้งผล จึงเปลี่ยนหน้าจอตามที่เซิร์ฟเวอร์ตอบได้ */
const early = () => ["loading", "qr", "code", "face"].includes(step.value);

/** ข้อมูลกิจกรรมที่หน้าหลักเพิ่งอ่านไว้ ใช้เปิดกล้องได้ทันที */
async function loadActivityDoc() {
  const at = doc(db, `activities/${id}`);
  const a = await getDocFromCache(at).catch(() => getDoc(at));
  if (a.exists()) activity.value = { id: a.id, ...a.data(), ...activity.value };
  if (step.value === "loading" && looksReady()) firstStep();
}

let checked = Promise.resolve();
function init() {
  warm(kind === "in" ? "checkIn" : "checkOut");
  checked = askServer();
  return checked;
}

async function askServer() {
  stopGps();
  stopGps = watchBestPosition(
    (p) => {
      pos.value = p;
      gpsError.value = "";
    },
    (e) => (gpsError.value = geoErrorText(e)),
  );
  const local = loadActivityDoc().catch(() => undefined);
  try {
    const sent = Date.now();
    const c = await call("getCheckInContext", { activityId: id });
    setServerOffset(c.serverNow, sent);
    await local;
    if (activity.value) activity.value = { ...activity.value, location: c.location };
    ctx.value = c;
    if (!early()) return;
    if (kind === "in" && c.checkedInAt) return fail("คุณเช็กอินกิจกรรมนี้ไปแล้ว");
    if (kind === "out" && c.checkedOutAt) return fail("คุณเช็กเอาต์กิจกรรมนี้ไปแล้ว");
    if (kind === "out" && !c.checkedInAt) return fail("ยังไม่ได้เช็กอินกิจกรรมนี้ กรุณาเช็กอินก่อน");
    if (!c.modes.some((m) => m === "A" || m === "B")) return fail("กิจกรรมนี้เช็กอินด้วยมือถือไม่ได้ กรุณาแสดงบัตร QR ให้ครูสแกน", c.modes.includes("C"));
    if (c.faceStatus !== "approved") {
      return fail("ใบหน้าของคุณยังไม่ได้รับอนุมัติ (หรือไม่ได้ยินยอม) กรุณาให้ครูสแกนบัตร QR (รูปแบบ C) หรือเช็กอินที่ iPad ส่วนกลาง", true);
    }
    const when = kind === "in" ? c.inState : c.outState;
    if (kind === "in" && (when === "not_open" || when === "closed")) return fail(when === "closed" ? "ปิดเช็กอินแล้ว" : "ยังไม่ถึงเวลาเช็กอิน");
    if (kind === "out" && when !== "open") return fail(when === "closed" ? "ปิดเช็กเอาต์แล้ว" : "ยังไม่ถึงเวลาเช็กเอาต์");
    // เปิดกล้องไปก่อนแล้ว: เปลี่ยนขั้นตอนเฉพาะเมื่อรูปแบบที่เปิดอยู่ใช้ไม่ได้
    if (step.value === "loading" || (step.value === "qr" && !allowA.value) || (step.value === "code" && !allowB.value)) firstStep();
  } catch (e) {
    if (early()) fail(errorText(e));
  }
}

function onQr(text) {
  qrToken.value = text;
  step.value = "face";
}

async function waitForGps(ms = 15_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (pos.value && pos.value.accuracy <= maxAcc.value) return;
    if (gpsError.value) return;
    submitText.value = "กำลังรอสัญญาณ GPS ที่แม่นยำ…";
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function onFace(res) {
  face = res;
  step.value = "submit";
  await checked; // เกณฑ์ GPS ของโรงเรียนมาจากเซิร์ฟเวอร์
  await waitForGps();
  if (!pos.value) return fail(gpsError.value || "ไม่สามารถระบุตำแหน่ง GPS ได้ กรุณาเปิด GPS แล้วลองใหม่");
  submitText.value = "กำลังบันทึก…";
  try {
    const r = await call(kind === "in" ? "checkIn" : "checkOut", {
      activityId: id,
      mode: mode.value,
      qrToken: mode.value === "A" ? qrToken.value : undefined,
      typedStudentId: mode.value === "B" ? typed.value.trim() : undefined,
      lat: pos.value.lat,
      lng: pos.value.lng,
      accuracy: pos.value.accuracy,
      descriptor: face.descriptor,
      liveness: face.liveness,
      deviceId: deviceId(),
      sessionId: sessionId(),
    });
    message.value = r.message;
    step.value = "done";
    if (navigator.vibrate) navigator.vibrate(120);
  } catch (e) {
    fail(errorText(e), ["face_not_approved", "use_card"].includes(e?.details?.code));
    if (/QR/.test(message.value)) qrToken.value = "";
  }
}

function retry() {
  const prev = message.value;
  message.value = "";
  if (!ctx.value) {
    step.value = "loading";
    init();
    return;
  }
  if (face && /GPS|ห่าง/.test(prev)) onFace(face);
  else if (mode.value === "A" && !qrToken.value) step.value = "qr";
  else firstStep();
}

onMounted(() => {
  init();
  // โหลดโมเดลใบหน้าระหว่างที่นักเรียนสแกน QR (~6.8 MB ครั้งแรก)
  if (state.student?.faceStatus === "approved") whenIdle(prepareFace);
});
onBeforeUnmount(() => stopGps());
</script>

<style scoped>
.flow header { margin-bottom: 12px; }
.gps { margin-top: 8px; padding: 8px 10px; border-radius: 10px; background: #f1eef5; }
.gps.ok { background: var(--ok-bg); color: var(--ok); }
.gps.warn { background: var(--warn-bg); color: var(--warn); }
.gps.bad { background: var(--bad-bg); color: var(--bad); }
.code-input { font-size: 1.6rem; text-align: center; letter-spacing: 0.15em; }
.success { border: 3px solid var(--ok); }
.failed { border: 3px solid var(--bad); }
</style>
