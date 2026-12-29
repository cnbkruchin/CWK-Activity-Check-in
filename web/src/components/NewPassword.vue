<template>
  <div class="modal-back">
    <form class="modal stack" role="dialog" aria-modal="true" aria-labelledby="np-title" @submit.prevent="save">
      <h2 id="np-title">ตั้งรหัสผ่านใหม่</h2>
      <p class="small">คุณเข้าสู่ระบบด้วยรหัสผ่านชั่วคราว กรุณาตั้งรหัสผ่านของคุณเองก่อนใช้งานต่อ</p>
      <!-- ให้โปรแกรมจำรหัสผ่านของเครื่องบันทึกคู่กับอีเมลได้ถูกบัญชี -->
      <input :value="state.user?.email" type="email" autocomplete="username" hidden readonly />
      <label v-if="askCurrent" class="field">รหัสผ่านชั่วคราว (ในใบแจ้ง)
        <input v-model="current" type="password" autocomplete="current-password" required />
      </label>
      <label class="field">รหัสผ่านใหม่ (อย่างน้อย {{ MIN }} ตัว)
        <input v-model="password" :type="show ? 'text' : 'password'" autocomplete="new-password" :minlength="MIN" maxlength="64" required autofocus />
      </label>
      <label class="field">รหัสผ่านใหม่อีกครั้ง
        <input v-model="again" :type="show ? 'text' : 'password'" autocomplete="new-password" maxlength="64" required />
      </label>
      <label class="check"><input v-model="show" type="checkbox" /> แสดงรหัสผ่าน</label>
      <p v-if="err" class="alert bad" role="alert">{{ err }}</p>
      <button class="btn primary block" :disabled="busy">{{ busy ? "กำลังบันทึก…" : "บันทึกรหัสผ่านใหม่" }}</button>
      <button class="btn ghost sm" type="button" :disabled="busy" @click="$emit('logout')">ออกจากระบบ</button>
    </form>
  </div>
</template>

<script setup>
import { ref } from "vue";
import { errorText } from "../lib/api";
import { setOwnPassword, state } from "../lib/state";
import { toast } from "../lib/toast";

defineEmits(["logout"]);
const MIN = 8;
const password = ref("");
const again = ref("");
const current = ref("");
const askCurrent = ref(false);
const show = ref(false);
const busy = ref(false);
const err = ref("");

const TEXT = {
  "auth/wrong-password": "รหัสผ่านชั่วคราวไม่ถูกต้อง",
  "auth/invalid-credential": "รหัสผ่านชั่วคราวไม่ถูกต้อง",
  "auth/weak-password": "รหัสผ่านนี้เดาง่ายเกินไป กรุณาตั้งใหม่",
  "auth/password-does-not-meet-requirements": "รหัสผ่านนี้ไม่ตรงตามเงื่อนไข กรุณาใช้ทั้งตัวอักษรและตัวเลข",
  "auth/too-many-requests": "ลองหลายครั้งเกินไป กรุณารอสักครู่",
};

async function save() {
  err.value = "";
  if (password.value.length < MIN) return (err.value = `รหัสผ่านต้องมีอย่างน้อย ${MIN} ตัว`);
  if (password.value !== again.value) return (err.value = "รหัสผ่านทั้งสองช่องไม่ตรงกัน");
  busy.value = true;
  try {
    await setOwnPassword(password.value, askCurrent.value ? current.value : "");
    toast("ตั้งรหัสผ่านใหม่แล้ว ครั้งต่อไปใช้รหัสนี้เข้าสู่ระบบ", "ok", 6000);
  } catch (e) {
    if (e?.code === "auth/requires-recent-login") {
      askCurrent.value = true;
      err.value = "เข้าสู่ระบบไว้นานแล้ว กรุณากรอกรหัสผ่านชั่วคราวอีกครั้งเพื่อยืนยัน";
    } else err.value = TEXT[e?.code] ?? errorText(e);
  } finally {
    busy.value = false;
  }
}
</script>
