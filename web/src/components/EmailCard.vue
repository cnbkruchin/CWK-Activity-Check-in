<template>
  <section id="email" class="card stack">
    <div class="row between">
      <h2>อีเมลของฉัน</h2>
      <EmailStatus :kind="myKind" :doc="myDoc" />
    </div>

    <ul class="mails">
      <li v-for="r in rows" :key="r.key">
        <span><small class="muted">{{ r.label }}</small><strong :class="{ muted: !r.address }">{{ r.address || "ยังไม่มี" }}</strong></span>
        <span v-if="r.address && ready" class="small" :class="r.verified ? 'ok-text' : settled ? 'muted' : 'err'">{{ r.verified ? "ยืนยันแล้ว" : "ยังไม่ยืนยัน" }}</span>
        <button v-if="r.address && !r.verified && ready && pending !== r.address" class="btn sm" :class="{ primary: !settled }" type="button" :disabled="busy" @click="send(r.address)">ยืนยันอีเมลนี้</button>
        <button v-if="r.key === 'personal' && r.address" class="btn sm" type="button" :disabled="busy" @click="unlink">ลบ</button>
      </li>
    </ul>

    <p v-if="!ready" class="small muted">{{ serverVersion === undefined ? "กำลังตรวจระบบ…" : "การเพิ่มและยืนยันอีเมลจะใช้ได้หลังผู้ดูแลระบบอัปเดตระบบหลังบ้าน" }}</p>
    <template v-else>
      <div v-if="pending" class="alert warn stack" role="status">
        <span><strong>ส่งลิงก์ไปที่ {{ pending }} แล้ว</strong><br />
          <span class="small">เปิดอีเมล กดลิงก์ยืนยัน แล้วกลับมาที่หน้านี้ ถ้าไม่พบให้ดูในจดหมายขยะ</span></span>
        <div class="row">
          <button class="btn sm primary" type="button" :disabled="busy" @click="check">กดลิงก์แล้ว ตรวจสอบ</button>
          <button class="btn sm" type="button" :disabled="busy" @click="send(pending)">ส่งอีกครั้ง</button>
          <button class="btn sm ghost" type="button" :disabled="busy" @click="cancel">ยกเลิก</button>
        </div>
      </div>
      <form class="stack" @submit.prevent="submit">
        <label class="field">{{ label }}
          <input v-model.trim="email" type="email" inputmode="email" autocomplete="email" maxlength="200" placeholder="name@example.com" required />
        </label>
        <p class="small muted">{{ myKind === "teacher" ? "อีเมลใหม่มีผลเมื่อกดลิงก์ยืนยันแล้ว จากนั้นใช้อีเมลใหม่เข้าสู่ระบบแทนอีเมลเดิม" : "อีเมลใหม่มีผลเมื่อกดลิงก์ยืนยันแล้ว ถ้าเป็น Gmail ใช้เข้าสู่ระบบด้วย Google ได้ด้วย" }}</p>
        <button class="btn" :disabled="busy || !email">{{ busy ? "กำลังส่ง…" : "ส่งลิงก์ยืนยัน" }}</button>
      </form>
      <p v-if="err" class="alert bad" role="alert">{{ err }}</p>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import EmailStatus from "./EmailStatus.vue";
import { cancelEmail, checkEmail, emailReady as ready, myDoc, myEmail, myKind, requestEmail } from "../lib/email";
import { serverVersion } from "../lib/version";
import { call, errorText } from "../lib/api";
import { confirmBox } from "../lib/dialog";
import { toast } from "../lib/toast";

const email = ref("");
const busy = ref(false);
const err = ref("");
const rows = computed(() => myEmail.value.rows);
const pending = computed(() => myEmail.value.pending);
/** มีอีเมลที่ยืนยันแล้วอย่างน้อย 1 อีเมล ที่เหลือไม่บังคับ */
const settled = computed(() => myEmail.value.status === "verified");
const label = computed(() => (myKind.value === "teacher" ? "เปลี่ยนอีเมล" : rows.value.find((r) => r.key === "personal")?.address ? "เปลี่ยนอีเมลส่วนตัว" : "เพิ่มอีเมลส่วนตัว"));

async function act(fn) {
  busy.value = true;
  err.value = "";
  try {
    return await fn();
  } catch (e) {
    err.value = /[\u0E00-\u0E7F]/.test(e?.message ?? "") ? e.message : errorText(e);
    return null;
  } finally {
    busy.value = false;
  }
}
const send = (address) =>
  act(async () => {
    if ((await requestEmail(address)) === "pending") toast(`ส่งลิงก์ไปที่ ${address} แล้ว`, "ok", 5000);
    return true;
  });
async function submit() {
  const next = email.value.toLowerCase();
  const now = rows.value.find((r) => r.key === "login")?.address;
  if (now && next !== now && !(await confirmBox(`จาก ${now}\nเป็น ${next}\nหลังกดลิงก์ยืนยัน เครื่องอื่นที่เปิดค้างไว้ต้องเข้าสู่ระบบใหม่ด้วยอีเมลใหม่`, { title: "เปลี่ยนอีเมลเข้าสู่ระบบ?", okText: "ส่งลิงก์ยืนยัน" }))) return;
  if (await send(next)) email.value = "";
}
const check = () =>
  act(async () => {
    if ((await checkEmail()) === "pending") throw new Error("ยังไม่พบการกดลิงก์ เปิดอีเมลแล้วกดลิงก์ยืนยันก่อน");
  });
const cancel = () => act(cancelEmail);
async function unlink() {
  if (!(await confirmBox("ครั้งต่อไปจะเข้าสู่ระบบด้วยอีเมลนี้ไม่ได้", { title: "ลบอีเมลส่วนตัว?", okText: "ลบ", danger: true }))) return;
  act(async () => toast((await call("unlinkPersonalEmail", {})).message ?? "ลบแล้ว", "ok"));
}

const route = useRoute();
onMounted(() => {
  if (route.hash === "#email") document.getElementById("email")?.scrollIntoView({ block: "center" });
});
</script>

<style scoped>
h2 { margin: 0; }
.mails { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.mails li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.mails li > span:first-child { flex: 1 1 200px; min-width: 0; display: grid; line-height: 1.4; }
.mails strong { overflow-wrap: anywhere; }
.mails .err { margin: 0; }
</style>
