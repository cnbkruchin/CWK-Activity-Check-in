<template>
  <main class="container">
    <h1>ประวัติการใช้งานระบบ</h1>
    <section class="card row">
      <label class="field">การกระทำ
        <select v-model="action">
          <option value="">ทั้งหมด</option>
          <option v-for="(v, k) in ACTIONS" :key="k" :value="k">{{ v }}</option>
        </select>
      </label>
      <button class="btn" type="button" @click="load(true)">โหลดใหม่</button>
    </section>
    <section class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>เวลา</th><th>ผู้ทำ</th><th>การกระทำ</th><th>เป้าหมาย</th><th>เหตุผล</th><th>รายละเอียด</th></tr></thead>
          <tbody>
            <tr v-for="l in logs" :key="l.id">
              <td class="small">{{ thaiDateTime(l.at) }}</td>
              <td>{{ l.actorName }}</td>
              <td>{{ ACTIONS[l.action] ?? l.action }}</td>
              <td class="small mono">{{ l.target }}</td>
              <td>{{ l.reason }}</td>
              <td><details v-if="l.before || l.after"><summary class="small">ดู</summary><pre class="small">{{ JSON.stringify({ before: l.before, after: l.after }, null, 1) }}</pre></details></td>
            </tr>
          </tbody>
        </table>
      </div>
      <button v-if="more" class="btn" type="button" @click="load(false)">โหลดเพิ่ม</button>
    </section>
  </main>
</template>

<script setup>
import { onMounted, ref, watch } from "vue";
import { collection, getDocs, limit, orderBy, query, startAfter, where } from "firebase/firestore";
import { db } from "../../firebase";
import { AUDIT_LABEL as ACTIONS } from "../../lib/audit";
import { thaiDateTime } from "../../lib/time";

const action = ref("");
const logs = ref([]);
const more = ref(false);
let last = null;

async function load(reset) {
  if (reset) {
    logs.value = [];
    last = null;
  }
  const parts = [collection(db, "auditLogs")];
  if (action.value) parts.push(where("action", "==", action.value));
  parts.push(orderBy("at", "desc"));
  if (last) parts.push(startAfter(last));
  parts.push(limit(100));
  const snap = await getDocs(query(...parts));
  logs.value.push(...snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  last = snap.docs[snap.docs.length - 1] ?? null;
  more.value = snap.size === 100;
}

watch(action, () => load(true));
onMounted(() => load(true));
</script>

<style scoped>
pre { white-space: pre-wrap; max-width: 360px; max-height: 240px; overflow: auto; background: #faf8fc; padding: 6px; border-radius: 8px; }
</style>
