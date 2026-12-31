<template>
  <main class="container narrow login">
    <div class="center hero">
      <img :src="state.publicSettings.logoUrl || `${BASE}icons/icon-192.png`" alt="โลโก้โรงเรียน" width="68" height="68" />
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
      <div class="groups" role="radiogroup" aria-label="เข้าสู่ระบบในฐานะ">
        <button v-for="id in GROUP_IDS" :key="id" type="button" role="radio" :aria-checked="tab === id" :class="{ active: tab === id }" @click="pick(id)">
          <span class="ic"><AppIcon :name="GROUPS[id].icon" size="26" /></span>
          <strong>{{ GROUPS[id].label }}</strong>
        </button>
      </div>

      <section v-if="tab === 'student'" class="card stack">
        <header class="for"><h2>เข้าสู่ระบบสำหรับนักเรียน</h2><p class="small muted">{{ GROUPS.student.desc }}</p></header>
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
        <header class="for">
          <h2>เข้าสู่ระบบสำหรับ{{ GROUPS[tab].label }}</h2>
          <ul class="small muted"><li v-for="d in GROUPS[tab].duties" :key="d">{{ d }}</li></ul>
        </header>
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
        <p class="small muted">ผู้ที่ทำหลายหน้าที่ใช้บัญชีเดียวกัน แล้วสลับหน้าที่ได้ในเมนู</p>
      </section>

      <p v-if="err || state.loginError" class="alert bad">{{ err || state.loginError }}</p>
      <p v-if="info" class="alert ok">{{ info }}</p>
      <p v-if="busy" class="center"><span class="spinner dark"></span></p>

      <InstallHint />
      <p v-if="moduleOn('kiosk')" class="center small"><RouterLink to="/kiosk">เปิดโหมด iPad ส่วนกลาง (kiosk)</RouterLink></p>
    </template>
    <p class="center muted"><VersionLink /></p>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppIcon from "../components/AppIcon.vue";
import BirthDateInput from "../components/BirthDateInput.vue";
import InstallHint from "../components/InstallHint.vue";
import VersionLink from "../components/VersionLink.vue";
import { chooseGroup, linkGmail, loginGoogle, loginStudent, loginTeacherEmail, mailResetLink, signOut, state } from "../lib/state";
import { errorText } from "../lib/api";
import { moduleOn } from "../lib/modules";
import { toast } from "../lib/toast";
import { preloadPage, warm, whenIdle } from "../lib/prepare";
import { normalizeNationalId } from "../lib/nationalId";
import { arabicDigits } from "../lib/classes";
import { store } from "../lib/platform";
import { GROUP_IDS, GROUPS } from "../lib/groups";

const BASE = import.meta.env.BASE_URL;
// เลือกกลุ่มไว้ล่วงหน้าได้ด้วยลิงก์ /login?as=student | advisor | owner | affairs | executive | admin · เครื่องเดิมจำกลุ่มที่ใช้ครั้งล่าสุด
const LOGIN_GROUP_KEY = "cwk.login.group";
const asked = [useRoute().query.as, store.get(LOGIN_GROUP_KEY)].find((g) => typeof g === "string" && Object.hasOwn(GROUPS, g));
const tab = ref(asked ?? "student");
function pick(id) {
  tab.value = id;
  err.value = "";
  info.value = "";
  state.loginError = null;
}
// ระหว่างที่ผู้ใช้กรอกข้อมูล: ปลุกเซิร์ฟเวอร์ที่ใช้ตอนเข้าสู่ระบบ และโหลดหน้าแรกของกลุ่มที่เลือกไว้ก่อน
const router = useRouter();
function prepare() {
  warm(tab.value === "student" ? "studentLogin" : "resolveLogin", "registerSession");
  preloadPage(router, GROUPS[tab.value].home);
}
onMounted(() => whenIdle(prepare));
watch(tab, prepare);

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
const info = ref(useRoute().query.verified ? "ยืนยันอีเมลแล้ว กลับไปที่แอปในเครื่องที่ใช้งานอยู่ได้เลย" : "");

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

function remember() {
  store.set(LOGIN_GROUP_KEY, tab.value);
  chooseGroup(tab.value);
}
const google = () => run(() => (remember(), loginGoogle()));
const studentLoginSubmit = () => run(() => (remember(), loginStudent(sid.value, proof())));
const teacherSubmit = () => run(() => (remember(), loginTeacherEmail(email.value, password.value)));
const doLink = () => run(async () => toast(await linkGmail(sid.value, proof()), "ok"));
const cancelLink = () => run(() => signOut());
const forgot = () =>
  run(async () => {
    if (!email.value) throw new Error("กรุณากรอกอีเมลก่อนกด ลืมรหัสผ่าน");
    await mailResetLink(email.value);
    info.value = "ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลแล้ว";
  });
</script>

<style scoped>
.login { padding-top: 18px; }
.hero p { margin: 0; }
.groups { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 14px 0; }
.groups button { display: grid; justify-items: center; align-content: start; gap: 6px; padding: 12px 4px 10px; border: 2px solid var(--line); border-radius: var(--radius); background: #fff; color: var(--muted); font: inherit; font-size: 0.88rem; line-height: 1.3; cursor: pointer; touch-action: manipulation; }
.groups button:hover { border-color: color-mix(in srgb, var(--primary) 45%, var(--line)); }
.groups button:focus-visible { outline: 3px solid color-mix(in srgb, var(--primary) 35%, transparent); outline-offset: 2px; }
.groups button.active { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 7%, #fff); color: var(--primary); }
.groups .ic { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 50%; background: #f1edf6; }
.groups button.active .ic { background: var(--primary); color: #fff; }
.for { margin-bottom: 4px; }
.for h2, .for p { margin: 0; }
.for ul { margin: 4px 0 0; padding-left: 20px; }
.hero img { border-radius: 20px; background: #fff; box-shadow: var(--shadow); object-fit: contain; }
.hero h1 { margin: 8px 0 2px; }
hr { border: 0; border-top: 1px solid var(--line); width: 100%; }
.seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; border-radius: 12px; background: #ece7f2; }
.seg button { border: 0; background: transparent; padding: 9px 8px; border-radius: 9px; font: inherit; font-weight: 600; color: var(--ink); cursor: pointer; }
.seg button.active { background: var(--card, #fff); color: var(--primary); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); }
</style>
