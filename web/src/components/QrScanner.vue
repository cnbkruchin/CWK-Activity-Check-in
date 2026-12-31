<template>
  <div class="qr-wrap">
    <div :id="elId" class="qr-reader"></div>
    <p v-if="error" class="err">{{ error }}</p>
    <p v-else class="muted center">{{ hint }}</p>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue";

const props = defineProps({
  facing: { type: String, default: "environment" },
  hint: { type: String, default: "เล็ง QR ให้อยู่ในกรอบ" },
});
const emit = defineEmits(["decode", "error"]);
const elId = `qr-${Math.random().toString(36).slice(2)}`;
const error = ref("");
let scanner = null;
let starting = null;
let active = true;
let last = "";
let lastAt = 0;

onMounted(async () => {
  try {
    const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import("html5-qrcode");
    if (!active) return;
    scanner = new Html5Qrcode(elId, { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false });
    starting = scanner.start(
      { facingMode: props.facing },
      {
        fps: 12,
        qrbox: (w, h) => {
          const s = Math.max(50, Math.floor(Math.min(w, h) * 0.78)); // ขนาดเป็น 0 ได้ถ้าออกจากหน้าไปแล้ว ตัวสแกนรับต่ำสุด 50
          return { width: s, height: s };
        },
      },
      (text) => {
        // กันการอ่านซ้ำรหัสเดิมภายใน 2 วินาที
        if (!active || (text === last && Date.now() - lastAt < 2000)) return;
        last = text;
        lastAt = Date.now();
        emit("decode", text);
      },
      () => undefined,
    );
    await starting;
  } catch {
    if (!active) return;
    error.value = "เปิดกล้องไม่ได้ กรุณาอนุญาตให้ใช้กล้องแล้วลองใหม่";
    emit("error", error.value);
  }
});

const OPEN = 2; // Html5QrcodeScannerState.SCANNING: กล้องเปิดแล้ว (isScanning ช้ากว่านี้ รอจนภาพแรกขึ้น)
onBeforeUnmount(async () => {
  active = false;
  try {
    // ออกจากหน้าระหว่างที่กล้องกำลังเปิด ต้องรอให้เปิดเสร็จก่อนจึงปิดได้ ไม่เช่นนั้นกล้องจะค้างเปิดอยู่
    if (scanner && scanner.getState() < OPEN) await starting;
    await scanner?.stop();
    scanner?.clear();
  } catch {
    /* ยังไม่ได้เปิดกล้อง หรือปิดไปแล้ว */
  }
});
</script>

<style scoped>
.qr-wrap { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.qr-reader { width: 100%; max-width: 420px; margin: 0 auto; border-radius: 16px; overflow: hidden; background: #000; min-height: 240px; }
</style>
