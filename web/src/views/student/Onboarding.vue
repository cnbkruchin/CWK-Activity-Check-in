<template>
  <main class="container narrow">
    <section v-if="step === 'consent'" class="card stack">
      <h1>{{ consent.title }}</h1>
      <p class="small muted">ฉบับที่ {{ consent.version }}</p>
      <div class="consent-text">{{ consent.text }}</div>
      <button class="btn sm" type="button" @click="printForm">🖨 พิมพ์แบบฟอร์มให้ผู้ปกครองลงนาม (PDF)</button>
      <label class="check"><input v-model="agree" type="checkbox" /> ข้าพเจ้าได้อ่านและยินยอมให้เก็บข้อมูลใบหน้าเพื่อยืนยันการเข้าร่วมกิจกรรม</label>
      <label class="check"><input v-model="guardian" type="checkbox" /> ผู้ปกครองของข้าพเจ้าได้ลงนามในแบบยินยอมแล้ว</label>
      <p v-if="err" class="err">{{ err }}</p>
      <button class="btn primary xl block" type="button" :disabled="busy || !agree || !guardian" @click="submit(true)">ยินยอม และถ่ายใบหน้า</button>
      <button class="btn block" type="button" :disabled="busy" @click="submit(false)">ไม่ยินยอม (ใช้บัตร QR แทน)</button>
    </section>

    <section v-else-if="step === 'face'" class="card stack">
      <h1>ถ่ายใบหน้า 3 มุม</h1>
      <p class="small muted">ระบบจะตรวจว่าเป็นคนจริง (กะพริบตา) แล้วถ่ายหน้าตรง หันซ้าย หันขวา ข้อมูลจะถูกแปลงเป็นตัวเลขบนเครื่องนี้ ส่งเฉพาะตัวเลขและภาพย่อ 1 ภาพให้ครูตรวจ</p>
      <FaceCapture v-if="!uploading" mode="enroll" @done="onFace" />
      <div v-else class="center"><div class="spinner dark"></div><p>กำลังส่งข้อมูล…</p></div>
      <p v-if="err" class="err">{{ err }}</p>
    </section>

    <section v-else class="card result-screen">
      <div class="icon">{{ declined ? "🪪" : "✅" }}</div>
      <p class="msg">{{ doneMessage }}</p>
      <RouterLink class="btn primary xl block" to="/s">กลับหน้าหลัก</RouterLink>
    </section>
  </main>
</template>

<script setup>
import { computed, ref } from "vue";
import FaceCapture from "../../components/FaceCapture.vue";
import { prepareFace } from "../../lib/face";
import { whenIdle } from "../../lib/prepare";
import { call, errorText } from "../../lib/api";
import { deviceId, state } from "../../lib/state";
import { toast } from "../../lib/toast";

const consent = computed(() => state.settings?.consent ?? { version: "1.0", title: "หนังสือขอความยินยอม", text: "" });
const step = ref("consent");
const agree = ref(false);
const guardian = ref(false);
const busy = ref(false);
const uploading = ref(false);
const err = ref("");
const declined = ref(false);
const doneMessage = ref("");

// ถ้ายินยอมฉบับล่าสุดแล้วแต่ยังไม่มีใบหน้า ข้ามไปถ่ายใบหน้าเลย
const c = state.student?.consent;
if (c && !c.declined && !c.withdrawnAt && c.version === consent.value.version && state.student?.faceStatus !== "approved" && state.student?.faceStatus !== "pending") {
  step.value = "face";
}
// โหลดโมเดลใบหน้าระหว่างที่นักเรียนอ่านหนังสือยินยอม
whenIdle(prepareFace);

async function submit(yes) {
  busy.value = true;
  err.value = "";
  try {
    const r = await call("submitConsent", { version: consent.value.version, agree: yes, guardianConfirmed: guardian.value, deviceId: deviceId() });
    if (yes) {
      step.value = "face";
    } else {
      declined.value = true;
      doneMessage.value = r.message;
      step.value = "done";
    }
  } catch (e) {
    err.value = errorText(e);
  } finally {
    busy.value = false;
  }
}

async function onFace(res) {
  uploading.value = true;
  err.value = "";
  try {
    const r = await call("enrollFace", { descriptors: res.descriptors, thumbnail: res.thumbnail, liveness: res.liveness });
    doneMessage.value = r.message;
    step.value = "done";
  } catch (e) {
    err.value = errorText(e);
    uploading.value = false;
  }
}

async function printForm() {
  try {
    const { guardianConsentPdf } = await import("../../lib/reports");
    await guardianConsentPdf(state.student);
  } catch (e) {
    toast(errorText(e), "bad");
  }
}
</script>

<style scoped>
.consent-text { white-space: pre-wrap; background: #faf8fc; border: 1px solid var(--line); border-radius: 12px; padding: 12px; max-height: 50dvh; overflow: auto; font-size: 0.98rem; }
</style>
