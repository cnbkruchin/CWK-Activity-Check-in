<template>
  <main class="container narrow">
    <div class="card center stack">
      <p v-if="msg" class="alert warn">{{ msg }}</p>
      <template v-else><div class="spinner dark"></div><p>กำลังเปิดหน้าเช็กอิน…</p></template>
      <RouterLink class="btn" to="/">กลับหน้าหลัก</RouterLink>
    </div>
  </main>
</template>

<script setup>
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { state } from "../lib/state";

// เปิดจากการสแกน QR ด้วยกล้องโทรศัพท์ (URL .../q/<token>) → พาไปหน้าเช็กอินพร้อมโทเค็น
const route = useRoute();
const router = useRouter();
const msg = ref("");

onMounted(() => {
  const token = String(route.params.token ?? "");
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== "A1") {
    msg.value = "QR นี้ไม่ใช่ QR เช็กอินกิจกรรม";
    return;
  }
  if (state.kind !== "student") {
    msg.value = "QR นี้สำหรับนักเรียนเช็กอิน/เช็กเอาต์";
    return;
  }
  router.replace({ path: `/s/checkin/${parts[1]}`, query: { kind: parts[2], t: token } });
});
</script>
