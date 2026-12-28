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
let active = true;
let last = "";
let lastAt = 0;

onMounted(async () => {
  try {
    const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import("html5-qrcode");
    if (!active) return;
    scanner = new Html5Qrcode(elId, { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false });
    await scanner.start(
      { facingMode: props.facing },
      {
        fps: 12,
        qrbox: (w, h) => {
          const s = Math.floor(Math.min(w, h) * 0.78);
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
  } catch {
    error.value = "เปิดกล้องไม่ได้ กรุณาอนุญาตให้ใช้กล้องแล้วลองใหม่";
    emit("error", error.value);
  }
});

onBeforeUnmount(async () => {
  active = false;
  try {
    if (scanner?.isScanning) await scanner.stop();
    scanner?.clear();
  } catch {
    /* ignore */
  }
});
</script>

<style scoped>
.qr-wrap { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.qr-reader { width: 100%; max-width: 420px; margin: 0 auto; border-radius: 16px; overflow: hidden; background: #000; min-height: 240px; }
</style>
