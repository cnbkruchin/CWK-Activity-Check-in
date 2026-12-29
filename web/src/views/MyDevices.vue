<template>
  <main class="container narrow">
    <h1>บัญชีของฉัน</h1>
    <section v-if="state.teacher" class="card">
      <strong>{{ state.teacher.name }}</strong>
      <div class="small muted">{{ [state.teacher.position, state.teacher.department].filter(Boolean).join(" · ") }}</div>
    </section>
    <MyAwards v-if="state.teacher" />
    <EmailCard v-if="state.teacher" />
    <section class="card">
      <h2>เครื่องที่ใช้งาน</h2>
      <p class="small muted">บัญชีนี้ใช้งานพร้อมกันได้ {{ max }} เครื่อง เครื่องที่ไม่ได้ใช้งานเกิน {{ ttl }} วันจะออกจากระบบอัตโนมัติ</p>
      <ul class="list">
        <li v-for="s in sessions" :key="s.id" class="row between">
          <span>
            <strong>{{ s.label }}</strong> <span v-if="s.id === current" class="badge info">เครื่องนี้</span><br />
            <small class="muted">{{ s.online ? "🟢 ออนไลน์" : `ใช้งานล่าสุด ${thaiDateTime(s.lastActive)}` }} · เข้าสู่ระบบ {{ thaiDateTime(s.createdAt) }}</small>
          </span>
          <button v-if="s.id !== current" class="btn sm danger" type="button" @click="kick(s.id)">ออกจากระบบ</button>
        </li>
      </ul>
    </section>
    <section class="card stack">
      <h2>การแจ้งเตือน</h2>
      <button class="btn" type="button" @click="push">เปิดการแจ้งเตือนบนเครื่องนี้</button>
    </section>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { onValue, ref as dbRef } from "firebase/database";
import EmailCard from "../components/EmailCard.vue";
import MyAwards from "../components/MyAwards.vue";
import { rtdb } from "../lib/rtdb";
import { sessionId, state } from "../lib/state";
import { call, errorText } from "../lib/api";
import { thaiDateTime } from "../lib/time";
import { toast } from "../lib/toast";
import { enablePush } from "../lib/push";

const sessions = ref([]);
const current = sessionId();
const ttl = computed(() => state.settings?.sessionTtlDays ?? 7);
const max = computed(() => {
  if (state.teacher?.maxDevices) return state.teacher.maxDevices;
  const m = state.settings?.maxDevicesByRole ?? {};
  return Math.max(1, ...state.roles.map((r) => m[r] ?? 0));
});
let off = () => {};

onMounted(() => {
  off = onValue(dbRef(rtdb, `presence/${state.user.uid}`), (snap) => {
    const v = snap.val() ?? {};
    sessions.value = Object.entries(v)
      .filter(([, s]) => s?.deviceId)
      .map(([id, s]) => ({ id, ...s }))
      .sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0));
  });
});
onBeforeUnmount(() => off());

async function kick(id) {
  try {
    await call("endSession", { sessionId: id });
    toast("ออกจากระบบเครื่องนั้นแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function push() {
  try {
    await enablePush();
    toast("เปิดการแจ้งเตือนแล้ว", "ok");
  } catch (e) {
    toast(e.message, "bad");
  }
}
</script>

<style scoped>
.list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.list li { border: 1px solid var(--line); border-radius: 12px; padding: 10px; }
</style>
