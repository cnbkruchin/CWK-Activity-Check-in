<template>
  <aside v-if="!isStandalone && !dismissed" class="card install no-print">
    <div class="line">
      <AppIcon name="device" size="22" />
      <span><strong>เพิ่มแอปไปยังหน้าจอหลัก</strong><small class="muted">เปิดเร็วขึ้น และรับการแจ้งเตือนได้</small></span>
      <button v-if="canInstall" class="btn sm primary" type="button" @click="install">ติดตั้ง</button>
      <button v-else class="btn sm" type="button" :aria-expanded="more" @click="more = !more">{{ more ? "ซ่อน" : "ดูวิธี" }}</button>
      <button class="x" type="button" aria-label="ปิดคำแนะนำนี้" @click="dismiss"><AppIcon name="close" size="18" /></button>
    </div>
    <ol v-if="more && isIOS" class="small">
      <li>แตะปุ่ม <strong>แชร์</strong> (สี่เหลี่ยมมีลูกศรชี้ขึ้น) ที่แถบล่างของ Safari</li>
      <li>เลื่อนลงแล้วเลือก <strong>เพิ่มไปยังหน้าจอโฮม</strong></li>
      <li>แตะ <strong>เพิ่ม</strong> แล้วเปิดแอป “CWK เช็กอิน” จากหน้าจอโฮม</li>
    </ol>
    <ol v-else-if="more && isAndroid" class="small">
      <li>แตะเมนู <strong>⋮</strong> มุมขวาบนของ Chrome</li>
      <li>เลือก <strong>เพิ่มลงในหน้าจอหลัก</strong> หรือ <strong>ติดตั้งแอป</strong></li>
    </ol>
    <p v-else-if="more" class="small">บนคอมพิวเตอร์ (Chrome/Edge) คลิกไอคอนติดตั้งที่ช่องที่อยู่เว็บ</p>
  </aside>
</template>

<script setup>
import { onBeforeUnmount, ref } from "vue";
import AppIcon from "./AppIcon.vue";
import { canPromptInstall, isAndroid, isIOS, isStandalone, onInstallAvailable, promptInstall, store } from "../lib/platform";

const dismissed = ref(store.get("cwk.installHint") === "off");
const canInstall = ref(canPromptInstall());
const more = ref(false);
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
.install { padding: 10px 12px; color: var(--ink); }
.line { display: flex; align-items: center; gap: 10px; }
.line .icon { flex: none; color: var(--primary); }
.line span { flex: 1; min-width: 0; display: grid; line-height: 1.35; }
.x { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 10px; background: none; cursor: pointer; }
.x .icon { color: var(--muted); }
.install ol { padding-left: 22px; margin: 8px 0 0; }
</style>
