<template>
  <main class="container">
    <h1>เครื่องที่เข้าสู่ระบบ</h1>
    <p class="small muted">เครื่องที่เข้าสู่ระบบอยู่ทั้งหมด (ไม่รวม iPad ส่วนกลาง) · ผู้ดูแลระบบบังคับออกได้ทุกเครื่อง</p>
    <section class="card">
      <input v-model="q" placeholder="ค้นหาชื่อ / รหัส / อุปกรณ์" />
      <p v-if="!loading" class="small">ออนไลน์อยู่ {{ onlineCount }} เครื่อง · ทั้งหมด {{ rows.length }} เครื่อง</p>
      <div v-if="loading" class="skeleton"></div>
      <p v-else-if="!shown.length" class="muted">{{ q ? "ไม่พบเครื่องที่ค้นหา" : "ยังไม่มีเครื่องที่เข้าสู่ระบบ" }}</p>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th>ผู้ใช้</th><th>อุปกรณ์</th><th>สถานะ</th><th>ใช้งานล่าสุด</th><th></th></tr></thead>
          <tbody>
            <tr v-for="r in shown" :key="`${r.uid}/${r.sessionId}`">
              <td>{{ r.name }}<br /><small class="muted mono">{{ r.uid }}</small></td>
              <td>{{ r.label }}</td>
              <td><span class="badge" :class="r.online ? 'ok' : ''">{{ r.online ? "ออนไลน์" : "ออฟไลน์" }}</span></td>
              <td>{{ thaiDateTime(r.lastActive) }}</td>
              <td class="row">
                <button class="btn sm" type="button" @click="kick(r, false)">ออกเครื่องนี้</button>
                <button class="btn sm danger" type="button" @click="kick(r, true)">ออกทุกเครื่อง</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { onValue, ref as dbRef } from "firebase/database";
import { rtdb } from "../../lib/rtdb";
import { call, errorText } from "../../lib/api";
import { loadTeachers } from "../../lib/data";
import { thaiDateTime } from "../../lib/time";
import { askReason } from "../../lib/dialog";
import { toast } from "../../lib/toast";

const rows = ref([]);
const q = ref("");
const loading = ref(true);
const names = {};
let off = () => {};

const shown = computed(() => rows.value.filter((r) => !q.value || `${r.name} ${r.uid} ${r.label}`.toLowerCase().includes(q.value.toLowerCase())));
const onlineCount = computed(() => rows.value.filter((r) => r.online).length);

async function kick(r, all) {
  const reason = await askReason(all ? `ทุกเครื่องของ ${r.name} จะออกจากระบบทันที` : `เครื่อง ${r.label} ของ ${r.name} จะออกจากระบบทันที`, { title: "บังคับออกจากระบบ", danger: true });
  if (!reason) return;
  try {
    await call("endSession", { uid: r.uid, sessionId: all ? undefined : r.sessionId, all, reason });
    toast("บังคับออกจากระบบแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

onMounted(async () => {
  const teachers = await loadTeachers().catch(() => []);
  for (const t of teachers) for (const uid of t.authUids ?? []) names[uid] = t.name;
  off = onValue(dbRef(rtdb, "presence"), (snap) => {
    const out = [];
    snap.forEach((u) => {
      u.forEach((s) => {
        const v = s.val();
        if (!v?.deviceId) return;
        const uid = u.key;
        out.push({ uid, sessionId: s.key, ...v, name: names[uid] ?? (uid.startsWith("stu_") ? `นักเรียน ${uid.slice(4)}` : uid) });
      });
    });
    rows.value = out.sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0));
    loading.value = false;
  }, (e) => {
    loading.value = false;
    toast(errorText(e), "bad");
  });
});
onBeforeUnmount(() => off());
</script>
