<template>
  <div class="alert warn note" role="status">
    <span>
      {{ text }}หลังผู้ดูแลระบบอัปเดตระบบหลังบ้านเป็นเวอร์ชัน {{ need }}
      <small>{{ serverVersion ? `ตอนนี้เป็นเวอร์ชัน ${serverVersion}` : "ตอนนี้เป็นเวอร์ชันก่อนหน้า" }} · อัปเดตเสร็จแล้วหน้านี้เปิดให้เอง</small>
    </span>
    <button class="btn sm" type="button" :disabled="busy" @click="recheck(0)">{{ busy ? "กำลังตรวจ…" : "ตรวจอีกครั้ง" }}</button>
  </div>
</template>

<script setup>
// แจ้งว่าหน้านี้ต้องรอระบบหลังบ้านรุ่นใหม่ และตรวจซ้ำเอง: ตอนเปิดหน้า ตอนกลับมาที่แท็บ และทุก 1 นาที
import { onBeforeUnmount, onMounted, ref } from "vue";
import { recheckBackend } from "../lib/backend";
import { serverVersion } from "../lib/version";

defineProps({ need: { type: String, required: true }, text: { type: String, default: "หน้านี้ใช้ได้" } });
const busy = ref(false);
async function recheck(maxAge) {
  busy.value = true;
  await recheckBackend({ maxAge });
  busy.value = false;
}
const seen = () => document.visibilityState === "visible" && recheck();
let timer = null;
onMounted(() => {
  seen();
  timer = setInterval(seen, 60_000);
  document.addEventListener("visibilitychange", seen);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  document.removeEventListener("visibilitychange", seen);
});
</script>

<style scoped>
.note { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px; }
.note span { flex: 1 1 240px; }
small { display: block; }
</style>
