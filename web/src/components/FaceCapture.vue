<template>
  <div class="face-capture">
    <p class="instruction" aria-live="polite">{{ instruction }}</p>
    <div class="cam" :class="{ ok: stepOk }">
      <video ref="video" class="mirror" autoplay muted playsinline></video>
      <div class="oval"></div>
      <div v-if="loadingModels" class="cam-overlay">
        <div class="spinner"></div>
        <p>กำลังโหลดโมเดลใบหน้า…<br /><small>ครั้งแรกประมาณ 7 MB หลังจากนั้นใช้ได้ทันที</small></p>
      </div>
    </div>
    <div v-if="mode === 'enroll'" class="steps">
      <span v-for="s in enrollSteps" :key="s.key" class="chip" :class="{ done: captured[s.key] }">{{ s.label }}</span>
    </div>
    <p v-if="error" class="err">{{ error }}</p>
    <button v-if="error" class="btn" type="button" @click="restart">ลองใหม่</button>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import {
  CHALLENGE_TEXT,
  Liveness,
  cropThumbnail,
  detectAll,
  detectWithDescriptor,
  euclidean,
  isFrontal,
  loadFaceModels,
  openCamera,
  randomChallenge,
  stopCamera,
  yawRatio,
} from "../lib/face";

const props = defineProps({
  /** verify = เช็กอิน, enroll = ลงทะเบียน 3 มุม */
  mode: { type: String, default: "verify" },
});
const emit = defineEmits(["done", "error"]);

const video = ref(null);
const loadingModels = ref(true);
const error = ref("");
const instruction = ref("กำลังเปิดกล้อง…");
const stepOk = ref(false);
const captured = reactive({});
const enrollSteps = [
  { key: "front", label: "หน้าตรง" },
  { key: "left", label: "หันซ้าย" },
  { key: "right", label: "หันขวา" },
];

let stream = null;
let timer = null;
let alive = true;
let phase = "position";
let liveness = null;
let challengeStarted = 0;
let failures = 0;
let firstDescriptor = null;
let thumbnail = null;
const descriptors = [];

const busy = computed(() => loadingModels.value);
defineExpose({ busy });

function schedule(fn, ms = 60) {
  if (!alive) return;
  timer = setTimeout(fn, ms);
}

async function start() {
  error.value = "";
  phase = props.mode === "enroll" ? "blink" : "position";
  liveness = props.mode === "enroll" ? new Liveness("blink") : null;
  firstDescriptor = null;
  descriptors.length = 0;
  Object.keys(captured).forEach((k) => delete captured[k]);
  try {
    // ออกจากหน้าระหว่างโหลดโมเดลหรือเปิดกล้อง ต้องปิดกล้องด้วย
    const camera = openCamera(video.value, "user").then((s) => (alive ? (stream = s) : stopCamera(s)));
    await Promise.all([loadFaceModels(), camera]);
    if (!alive) return;
    loadingModels.value = false;
    instruction.value = props.mode === "enroll" ? `ยืนยันว่าเป็นคนจริง: ${CHALLENGE_TEXT.blink}` : "วางใบหน้าให้อยู่ในกรอบ มองตรงที่กล้อง";
    loop();
  } catch (e) {
    if (!alive) return;
    stopCamera(stream);
    loadingModels.value = false;
    error.value = e.message ?? "เปิดกล้องไม่ได้";
    emit("error", error.value);
  }
}

async function loop() {
  if (!alive) return;
  const v = video.value;
  if (!v || v.readyState < 2) return schedule(loop, 150);
  try {
    if (props.mode === "enroll") await enrollTick(v);
    else await verifyTick(v);
  } catch (e) {
    console.warn(e);
  }
  if (alive && phase !== "finished") schedule(loop);
}

async function singleFace(v) {
  const all = await detectAll(v);
  if (all.length === 0) {
    instruction.value = "ไม่พบใบหน้า กรุณาวางใบหน้าให้อยู่ในกรอบและมีแสงสว่างเพียงพอ";
    stepOk.value = false;
    return null;
  }
  if (all.length > 1) {
    instruction.value = "พบใบหน้ามากกว่า 1 คน กรุณาให้มีเพียงคุณคนเดียวในกล้อง";
    stepOk.value = false;
    return null;
  }
  const f = all[0];
  if (f.detection.box.width < v.videoWidth * 0.22) {
    instruction.value = "ขยับเข้าใกล้กล้องอีกนิด";
    stepOk.value = false;
    return null;
  }
  return f;
}

async function verifyTick(v) {
  const f = await singleFace(v);
  if (!f) return;
  if (phase === "position") {
    if (!isFrontal(f.landmarks)) {
      instruction.value = "มองตรงที่กล้อง";
      return;
    }
    const d = await detectWithDescriptor(v);
    if (!d) return;
    firstDescriptor = Array.from(d.descriptor);
    liveness = new Liveness(randomChallenge());
    challengeStarted = Date.now();
    phase = "challenge";
    stepOk.value = true;
    instruction.value = CHALLENGE_TEXT[liveness.challenge];
  } else if (phase === "challenge") {
    if (liveness.update(f.landmarks)) {
      phase = "return";
      instruction.value = "ดีมาก! มองตรงที่กล้องอีกครั้ง";
    } else if (Date.now() - challengeStarted > 10_000) {
      failures++;
      if (failures >= 3) {
        phase = "finished";
        error.value = "ตรวจสอบความมีชีวิตไม่ผ่าน กรุณาลองใหม่ในที่มีแสงสว่างเพียงพอ";
        emit("error", error.value);
        return;
      }
      liveness = new Liveness(randomChallenge(liveness.challenge));
      challengeStarted = Date.now();
      instruction.value = `ลองใหม่: ${CHALLENGE_TEXT[liveness.challenge]}`;
    }
  } else if (phase === "return") {
    if (!isFrontal(f.landmarks)) return;
    const d = await detectWithDescriptor(v);
    if (!d) return;
    const second = Array.from(d.descriptor);
    if (euclidean(firstDescriptor, second) > 0.45) {
      phase = "position";
      instruction.value = "ใบหน้าเปลี่ยนระหว่างตรวจสอบ กรุณาเริ่มใหม่";
      return;
    }
    phase = "finished";
    instruction.value = "ตรวจสอบใบหน้าเรียบร้อย";
    finish({ descriptor: second, liveness: { passed: true, challenge: liveness.challenge } });
  }
}

async function enrollTick(v) {
  const f = await singleFace(v);
  if (!f) return;
  if (phase === "blink") {
    if (liveness.update(f.landmarks)) {
      phase = "front";
      instruction.value = "ขั้นที่ 1/3: มองตรงที่กล้อง";
    }
    return;
  }
  const r = yawRatio(f.landmarks);
  const want = { front: r > 0.42 && r < 0.58, left: r > 0.62, right: r < 0.38 }[phase];
  if (!want) {
    stepOk.value = false;
    instruction.value = { front: "ขั้นที่ 1/3: มองตรงที่กล้อง", left: "ขั้นที่ 2/3: หันหน้าไปทางซ้ายเล็กน้อย", right: "ขั้นที่ 3/3: หันหน้าไปทางขวาเล็กน้อย" }[phase];
    return;
  }
  stepOk.value = true;
  const d = await detectWithDescriptor(v);
  if (!d) return;
  const vec = Array.from(d.descriptor);
  if (phase !== "front" && euclidean(vec, descriptors[0].v) > 0.6) {
    instruction.value = "ใบหน้าไม่ตรงกับมุมแรก กรุณาให้มีเพียงคุณคนเดียวในกล้อง";
    return;
  }
  descriptors.push({ angle: phase, v: vec });
  captured[phase] = true;
  if (phase === "front") {
    thumbnail = cropThumbnail(v, d.detection.box);
    phase = "left";
    instruction.value = "ขั้นที่ 2/3: หันหน้าไปทางซ้ายเล็กน้อย";
  } else if (phase === "left") {
    phase = "right";
    instruction.value = "ขั้นที่ 3/3: หันหน้าไปทางขวาเล็กน้อย";
  } else {
    phase = "finished";
    instruction.value = "ถ่ายใบหน้าครบ 3 มุมแล้ว";
    finish({ descriptors: [...descriptors], thumbnail, liveness: { passed: true, challenge: "blink" } });
  }
}

function finish(result) {
  stopCamera(stream);
  stream = null;
  emit("done", result);
}

function restart() {
  failures = 0;
  stopCamera(stream);
  stream = null;
  start();
}

onMounted(start);
onBeforeUnmount(() => {
  alive = false;
  clearTimeout(timer);
  stopCamera(stream);
});
</script>

<style scoped>
.face-capture { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; justify-items: center; }
/* จำกัดตามความสูงจอ เพื่อให้เห็นคำสั่งและภาพทั้งกรอบโดยไม่ต้องเลื่อน */
.cam { position: relative; width: min(100%, 380px, 37dvh); aspect-ratio: 3 / 4; border-radius: 20px; overflow: hidden; background: #111; border: 4px solid #ddd; transition: border-color 0.2s; }
.cam.ok { border-color: var(--ok); }
.cam video { width: 100%; height: 100%; object-fit: cover; }
.mirror { transform: scaleX(-1); }
.oval { position: absolute; inset: 12% 16%; border: 3px dashed rgba(255, 255, 255, 0.7); border-radius: 50%; pointer-events: none; }
.cam-overlay { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; color: #fff; background: rgba(0, 0, 0, 0.6); padding: 16px; gap: 10px; }
.instruction { font-size: 1.25rem; font-weight: 600; text-align: center; min-height: 2.6em; margin: 0; align-content: center; }
.steps { display: flex; gap: 8px; }
.chip.done { background: var(--ok); color: #fff; }
</style>
