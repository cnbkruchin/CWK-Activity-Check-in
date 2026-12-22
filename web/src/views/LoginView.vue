<template>
  <main class="container narrow login">
    <div class="center hero">
      <img :src="state.publicSettings.logoUrl || `${BASE}icons/icon-192.png`" alt="โลโก้โรงเรียน" width="88" height="88" />
      <h1>{{ state.publicSettings.schoolName }}</h1>
      <p class="muted">ระบบบันทึกการเข้าร่วมกิจกรรม งานกิจการนักเรียน</p>
    </div>

    <div v-if="state.user && !state.ready" class="card center"><div class="spinner dark"></div></div>

    <!-- Gmail ส่วนตัวที่ยังไม่ผูก -->
    <form v-else-if="state.kind === 'unlinked'" class="card stack" @submit.prevent="doLink">
      <h2>ผูก Gmail ส่วนตัวกับบัญชีนักเรียน</h2>
      <p class="small">
        อีเมล <strong>{{ state.unlinkedEmail }}</strong> ยังไม่อยู่ในระบบ หากเป็น Gmail ส่วนตัวของนักเรียน
        ยืนยันตัวตนด้วยรหัสประจำตัว + วันเกิด หรือเลขบัตรประชาชน เพื่อผูก (ผูกได้ 1 บัญชี)
      </p>
      <label class="field">รหัสประจำตัวนักเรียน
        <input v-model="sid" inputmode="numeric" autocomplete="username" maxlength="15" required />
      </label>
      <div class="seg" role="radiogroup" aria-label="ยืนยันตัวตนด้วย">
        <button type="button" role="radio" :aria-checked="method === 'birth'" :class="{ active: method === 'birth' }" @click="setMethod('birth')">วันเกิด</button>
        <button type="button" role="radio" :aria-checked="method === 'nid'" :class="{ active: method === 'nid' }" @click="setMethod('nid')">เลขบัตรประชาชน</button>
      </div>
      <div v-if="method === 'birth'" class="field"><span>วันเกิด</span><BirthDateInput v-model="birth" /></div>
      <label v-else class="field">เลขบัตรประจำตัวประชาชน 13 หลัก
        <input v-model="nid" type="password" inputmode="numeric" autocomplete="current-password" maxlength="20" placeholder="เช่น 1234567890123" required />
        <span v-if="nidHint" class="small err">{{ nidHint }}</span>
      </label>
      <p v-if="err" class="err">{{ err }}</p>
      <button class="btn primary block xl" :disabled="busy || !proofReady">ยืนยันและผูกบัญชี</button>
      <button class="btn ghost" type="button" @click="cancelLink">ใช้บัญชีอื่น</button>
      <p class="small muted">หากเป็นครู กรุณาติดต่อผู้ดูแลระบบเพื่อเพิ่มอีเมลนี้</p>
    </form>

    <template v-else>
      <div class="tabs" role="tablist">
        <button :class="{ active: tab === 'student' }" type="button" role="tab" @click="tab = 'student'">นักเรียน</button>
        <button :class="{ active: tab === 'teacher' }" type="button" role="tab" @click="tab = 'teacher'">ครู/บุคลากร</button>
      </div>

      <section v-if="tab === 'student'" class="card stack">
        <button class="btn primary block xl" type="button" :disabled="busy" @click="google">
          <span aria-hidden="true">G</span> เข้าสู่ระบบด้วย Google
        </button>
        <p class="small muted center">ใช้อีเมลโรงเรียน หรือ Gmail ส่วนตัวที่ผูกไว้แล้ว</p>
        <hr />
        <form class="stack" @submit.prevent="studentLoginSubmit">
          <h3>หรือใช้รหัสประจำตัวนักเรียน</h3>
          <label class="field">รหัสประจำตัวนักเรียน
            <input v-model="sid" inputmode="numeric" autocomplete="username" maxlength="15" required />
          </label>
          <div class="seg" role="radiogroup" aria-label="รหัสผ่าน">
            <button type="button" role="radio" :aria-checked="method === 'birth'" :class="{ active: method === 'birth' }" @click="setMethod('birth')">วันเกิด</button>
            <button type="button" role="radio" :aria-checked="method === 'nid'" :class="{ active: method === 'nid' }" @click="setMethod('nid')">เลขบัตรประชาชน</button>
          </div>
          <div v-if="method === 'birth'" class="field"><span>วันเกิด</span><BirthDateInput v-model="birth" /></div>
          <label v-else class="field">เลขบัตรประจำตัวประชาชน 13 หลัก (ใช้เป็นรหัสผ่าน)
            <input v-model="nid" type="password" inputmode="numeric" autocomplete="current-password" maxlength="20" placeholder="เช่น 1234567890123" required />
            <span v-if="nidHint" class="small err">{{ nidHint }}</span>
          </label>
          <button class="btn block" :disabled="busy || !sid || !proofReady">เข้าสู่ระบบ</button>
        </form>
      </section>

      <section v-else class="card stack">
        <button class="btn primary block xl" type="button" :disabled="busy" @click="google">
          <span aria-hidden="true">G</span> เข้าสู่ระบบด้วย Google
        </button>
        <hr />
        <form class="stack" @submit.prevent="teacherSubmit">
          <h3>หรือใช้อีเมล + รหัสผ่าน</h3>
          <label class="field">อีเมล
            <input v-model="email" type="email" autocomplete="username" required />
          </label>
          <label class="field">รหัสผ่าน
            <input v-model="password" type="password" autocomplete="current-password" required />
          </label>
          <button class="btn block" :disabled="busy">เข้าสู่ระบบ</button>
          <button class="btn ghost sm" type="button" :disabled="busy" @click="forgot">ลืมรหัสผ่าน</button>
        </form>
      </section>

      <p v-if="err || state.loginError" class="alert bad">{{ err || state.loginError }}</p>
      <p v-if="info" class="alert ok">{{ info }}</p>
      <p v-if="busy" class="center"><span class="spinner dark"></span></p>

      <InstallHint />
      <p class="center small"><RouterLink to="/kiosk">เปิดโหมด iPad ส่วนกลาง (kiosk)</RouterLink></p>
    </template>
  </main>
</template>

<script setup>
import { computed, ref } from "vue";
import BirthDateInput from "../components/BirthDateInput.vue";
import InstallHint from "../components/InstallHint.vue";
import { linkGmail, loginGoogle, loginStudent, loginTeacherEmail, resetPassword, signOut, state } from "../lib/state";
import { errorText } from "../lib/api";
import { toast } from "../lib/toast";
import { normalizeNationalId } from "../lib/nationalId";
import { arabicDigits } from "../lib/classes";
import { store } from "../lib/platform";

const BASE = import.meta.env.BASE_URL;
const tab = ref("student");
const sid = ref("");
const birth = ref("");
const nid = ref("");
// จำวิธีที่นักเรียนเลือกไว้ในเครื่องนี้ (วันเกิด / เลขบัตรประชาชน)
const METHOD_KEY = "cwk.login.method";
const method = ref(store.get(METHOD_KEY) === "nid" ? "nid" : "birth");
function setMethod(m) {
  method.value = m;
  err.value = "";
  store.set(METHOD_KEY, m);
}
const nidDigits = computed(() => arabicDigits(nid.value).replace(/[\s-]/g, ""));
const nidHint = computed(() => {
  const v = nidDigits.value;
  if (!v || v.length < 13) return "";
  return normalizeNationalId(v) ? "" : "เลขบัตรประชาชนไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง";
});
const proofReady = computed(() => (method.value === "birth" ? !!birth.value : !!normalizeNationalId(nidDigits.value)));
const proof = () => (method.value === "birth" ? { birthDate: birth.value } : { nationalId: nidDigits.value });
const email = ref("");
const password = ref("");
const busy = ref(false);
const err = ref("");
const info = ref("");

async function run(fn) {
  err.value = "";
  info.value = "";
  state.loginError = null;
  busy.value = true;
  try {
    await fn();
  } catch (e) {
    err.value = e?.message && /[\u0E00-\u0E7F]/.test(e.message) ? e.message : errorText(e);
  } finally {
    busy.value = false;
  }
}

const google = () => run(loginGoogle);
const studentLoginSubmit = () => run(() => loginStudent(sid.value, proof()));
const teacherSubmit = () => run(() => loginTeacherEmail(email.value, password.value));
const doLink = () => run(async () => toast(await linkGmail(sid.value, proof()), "ok"));
const cancelLink = () => run(() => signOut());
const forgot = () =>
  run(async () => {
    if (!email.value) throw new Error("กรุณากรอกอีเมลก่อนกด ลืมรหัสผ่าน");
    await resetPassword(email.value);
    info.value = "ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลแล้ว";
  });
</script>

<style scoped>
.login { padding-top: 28px; }
.hero img { border-radius: 20px; background: #fff; box-shadow: var(--shadow); object-fit: contain; }
.hero h1 { margin-top: 12px; }
hr { border: 0; border-top: 1px solid var(--line); width: 100%; }
.seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; border-radius: 12px; background: #ece7f2; }
.seg button { border: 0; background: transparent; padding: 9px 8px; border-radius: 9px; font: inherit; font-weight: 600; color: var(--ink); cursor: pointer; }
.seg button.active { background: var(--card, #fff); color: var(--primary); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); }
</style>
