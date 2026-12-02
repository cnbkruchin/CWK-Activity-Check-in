<template>
  <div v-if="!isStandalone && !dismissed" class="card install">
    <div class="row between">
      <h3>📲 เพิ่มแอปไปยังหน้าจอหลัก</h3>
      <button class="btn sm ghost" type="button" aria-label="ปิด" @click="dismiss">ปิด</button>
    </div>
    <template v-if="isIOS">
      <p class="small">สำหรับ iPhone/iPad (Safari): ช่วยให้เข้าสู่ระบบค้างไว้ รับแจ้งเตือนได้ และเปิดได้เร็วขึ้น</p>
      <ol class="small">
        <li>แตะปุ่ม <strong>แชร์</strong> (สี่เหลี่ยมมีลูกศรชี้ขึ้น) ที่แถบล่างของ Safari</li>
        <li>เลื่อนลงแล้วเลือก <strong>เพิ่มไปยังหน้าจอโฮม</strong></li>
        <li>แตะ <strong>เพิ่ม</strong> แล้วเปิดแอป “CWK เช็กอิน” จากหน้าจอโฮม</li>
      </ol>
    </template>
    <template v-else-if="isAndroid">
      <p class="small">สำหรับ Android (Chrome)</p>
      <button v-if="canInstall" class="btn primary" type="button" @click="install">ติดตั้งแอป</button>
      <ol v-else class="small">
        <li>แตะเมนู <strong>⋮</strong> มุมขวาบนของ Chrome</li>
        <li>เลือก <strong>เพิ่มลงในหน้าจอหลัก</strong> หรือ <strong>ติดตั้งแอป</strong></li>
      </ol>
    </template>
    <template v-else>
      <p class="small">บนคอมพิวเตอร์ (Chrome/Edge) คลิกไอคอนติดตั้งที่ช่องที่อยู่เว็บ</p>
      <button v-if="canInstall" class="btn primary" type="button" @click="install">ติดตั้งแอป</button>
    </template>
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref } from "vue";
import { canPromptInstall, isAndroid, isIOS, isStandalone, onInstallAvailable, promptInstall, store } from "../lib/platform";

const dismissed = ref(store.get("cwk.installHint") === "off");
const canInstall = ref(canPromptInstall());
const off = onInstallAvailable((v) => (canInstall.value = v));
onBeforeUnmount(off);

function dismiss() {
  dismissed.value = true;
  store.set("cwk.installHint", "off");
}
async function install() {
  if (await promptInstall()) dismiss();
}
</script>

<style scoped>
.install { border: 2px dashed var(--accent); }
.install ol { padding-left: 20px; margin: 6px 0 0; }
</style>
