<template>
  <main class="container narrow">
    <div class="card stack">
      <h1>⚠️ ไม่สามารถใช้งานบนเครื่องนี้ได้</h1>
      <p class="alert warn">{{ state.session.error || "เซสชันไม่ถูกต้อง" }}</p>

      <template v-if="sessions.length">
        <h3>เครื่องที่เข้าสู่ระบบอยู่</h3>
        <ul class="sessions">
          <li v-for="s in sessions" :key="s.sessionId" class="row between">
            <span>
              <strong>{{ s.label }}</strong><br />
              <small class="muted">{{ s.online ? "🟢 ออนไลน์อยู่" : `ใช้งานล่าสุด ${thaiDateTime(s.lastActive)}` }}</small>
            </span>
            <button v-if="canSignOutOthers" class="btn sm danger" type="button" :disabled="busy" @click="kick(s.sessionId)">ออกจากเครื่องนั้น</button>
          </li>
        </ul>
      </template>

      <template v-if="canRequestTransfer">
        <p class="small">
          บัญชีนักเรียนใช้ได้ 1 เครื่องเท่านั้น หากเปลี่ยนโทรศัพท์ใหม่หรือเครื่องเดิมเสีย กด “ขอย้ายเครื่อง”
          ระบบจะส่งคำขอถึงครูประจำชั้นให้อนุมัติ จากนั้นเข้าสู่ระบบบนเครื่องนี้ได้ทันที
        </p>
        <label class="field">เหตุผล
          <select v-model="reason">
            <option>เปลี่ยนโทรศัพท์เครื่องใหม่</option>
            <option>โทรศัพท์เดิมเสีย/หาย</option>
            <option>ล้างข้อมูลเบราว์เซอร์/ติดตั้งแอปใหม่</option>
            <option>อื่น ๆ</option>
          </select>
        </label>
        <button class="btn primary block xl" type="button" :disabled="busy || requested" @click="requestTransfer">
          {{ requested ? "ส่งคำขอแล้ว รอครูประจำชั้นอนุมัติ" : "ขอย้ายเครื่อง" }}
        </button>
      </template>

      <button class="btn block" type="button" :disabled="busy" @click="retry">ลองเข้าใช้งานอีกครั้ง</button>
      <button class="btn ghost block" type="button" @click="logout">ออกจากระบบ</button>
    </div>
  </main>
</template>

<script setup>
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { deviceId, retrySession, signOut, state } from "../lib/state";
import { call, errorText } from "../lib/api";
import { deviceLabel } from "../lib/platform";
import { thaiDateTime } from "../lib/time";
import { toast } from "../lib/toast";

const router = useRouter();
const busy = ref(false);
const requested = ref(false);
const reason = ref("เปลี่ยนโทรศัพท์เครื่องใหม่");
const details = computed(() => state.session.details ?? {});
const sessions = computed(() => details.value.sessions ?? []);
const canSignOutOthers = computed(() => details.value.canSignOutOthers === true);
const canRequestTransfer = computed(() => details.value.canRequestTransfer === true || state.kind === "student");

async function kick(sessionId) {
  busy.value = true;
  try {
    await call("endSession", { sessionId });
    await retrySession();
  } catch (e) {
    toast(errorText(e), "bad");
  } finally {
    busy.value = false;
  }
}

async function requestTransfer() {
  busy.value = true;
  try {
    const r = await call("requestDeviceTransfer", { deviceId: deviceId(), label: deviceLabel(), reason: reason.value });
    requested.value = true;
    toast(r.message, "ok", 6000);
  } catch (e) {
    toast(errorText(e), "bad");
  } finally {
    busy.value = false;
  }
}

async function retry() {
  busy.value = true;
  await retrySession();
  busy.value = false;
  if (state.session.status === "ok") router.replace("/");
}

async function logout() {
  await signOut();
  router.replace("/login");
}
</script>

<style scoped>
.sessions { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.sessions li { border: 1px solid var(--line); border-radius: 12px; padding: 10px; }
</style>
