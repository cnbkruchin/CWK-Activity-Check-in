<template>
  <main class="qr-screen" :class="kind">
    <header class="row between">
      <RouterLink class="btn sm" :to="`/t/activities/${id}`">← กลับ</RouterLink>
      <div class="tabs">
        <button :class="{ active: kind === 'in' }" type="button" @click="kind = 'in'">เช็กอิน</button>
        <button :class="{ active: kind === 'out' }" type="button" @click="kind = 'out'">เช็กเอาต์</button>
      </div>
      <button class="btn sm" type="button" @click="fullscreen">⛶ เต็มจอ</button>
    </header>
    <h1 class="center">{{ activity?.name }}</h1>
    <p class="center big">{{ kind === "in" ? "สแกนเพื่อเช็กอิน" : "สแกนเพื่อเช็กเอาต์" }}</p>
    <div class="qr-box">
      <canvas ref="canvas"></canvas>
      <div class="bar"><span :style="{ width: `${(remaining / rotation) * 100}%` }"></span></div>
    </div>
    <p v-if="err" class="err center">{{ err }}</p>
    <p class="center muted">QR เปลี่ยนทุก {{ rotation }} วินาที · ภาพถ่ายหน้าจอใช้ไม่ได้เมื่อหมดเวลา</p>
    <p class="center stat">เช็กอิน {{ counts.in }} · เช็กเอาต์ {{ counts.out }}</p>
  </main>
</template>

<script setup>
import { onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import QRCode from "qrcode";
import { collection, doc, getDoc, onSnapshot } from "firebase/firestore";
import { db } from "../../firebase";
import { call, errorText } from "../../lib/api";
import { serverNow, setServerOffset } from "../../lib/time";
import { windowTimes } from "../../lib/windows";
import { state } from "../../lib/state";

const route = useRoute();
const id = route.params.id;
const canvas = ref(null);
const activity = ref(null);
const kind = ref("in");
const rotation = ref(20);
const remaining = ref(20);
const err = ref("");
const counts = reactive({ in: 0, out: 0 });
let nextAt = 0;
let fetchTimer = null;
let tick = null;
let wakeLock = null;
let unsub = () => {};
let alive = true;

async function refresh() {
  clearTimeout(fetchTimer);
  if (!alive) return;
  try {
    const sent = Date.now();
    const r = await call("getQrToken", { activityId: id, kind: kind.value });
    setServerOffset(r.serverNow, sent);
    rotation.value = r.rotationSec;
    nextAt = r.nextAt;
    err.value = "";
    await QRCode.toCanvas(canvas.value, r.url, { width: Math.min(window.innerWidth * 0.8, window.innerHeight * 0.62, 640), margin: 2, errorCorrectionLevel: "M" });
    fetchTimer = setTimeout(refresh, Math.max(1000, nextAt - serverNow() + 150));
  } catch (e) {
    err.value = errorText(e);
    fetchTimer = setTimeout(refresh, 5000);
  }
}

async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request("screen");
  } catch {
    /* ไม่รองรับ */
  }
}

function fullscreen() {
  document.documentElement.requestFullscreen?.().catch(() => undefined);
}

watch(kind, refresh);

onMounted(async () => {
  const snap = await getDoc(doc(db, `activities/${id}`));
  activity.value = snap.exists() ? snap.data() : null;
  if (activity.value) {
    const t = windowTimes(activity.value, state.settings?.windows);
    if (serverNow() >= t.checkOutOpen) kind.value = "out";
  }
  refresh();
  keepAwake();
  document.addEventListener("visibilitychange", onVisible);
  tick = setInterval(() => (remaining.value = Math.max(0, Math.round((nextAt - serverNow()) / 1000))), 250);
  unsub = onSnapshot(collection(db, `activities/${id}/attendance`), (s) => {
    let i = 0;
    let o = 0;
    s.forEach((d) => {
      if (d.get("checkInAt")) i++;
      if (d.get("checkOutAt")) o++;
    });
    counts.in = i;
    counts.out = o;
  });
});

function onVisible() {
  if (document.visibilityState === "visible") {
    keepAwake();
    refresh();
  }
}

onBeforeUnmount(() => {
  alive = false;
  clearTimeout(fetchTimer);
  clearInterval(tick);
  unsub();
  wakeLock?.release?.();
  document.removeEventListener("visibilitychange", onVisible);
});
</script>

<style scoped>
.qr-screen { min-height: 100dvh; background: #fff; padding: 16px; display: grid; align-content: start; gap: 8px; }
.qr-screen.out { background: #f1fbf4; }
.qr-box { display: grid; justify-items: center; gap: 8px; }
.qr-box canvas { max-width: 100%; height: auto !important; }
.bar { width: min(80vw, 640px); height: 10px; background: #eee; border-radius: 999px; overflow: hidden; }
.bar span { display: block; height: 100%; background: var(--primary); transition: width 0.25s linear; }
.stat { font-size: 1.4rem; font-weight: 700; }
h1 { font-size: 2rem; margin: 0; }
</style>
