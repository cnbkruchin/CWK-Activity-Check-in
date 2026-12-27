<template>
  <section class="card">
    <h2>กิจกรรมวันนี้</h2>
    <div v-if="!list" class="skeleton" aria-label="กำลังโหลด"></div>
    <p v-else-if="!list.length" class="muted">ไม่มีกิจกรรมวันนี้</p>
    <ul v-else class="today">
      <li v-for="a in list" :key="a.id">
        <div class="time"><strong>{{ thaiTime(a.start) }}</strong><small>{{ thaiTime(a.end) }}</small></div>
        <div class="info">
          <RouterLink v-if="canOpen" :to="`/t/activities/${a.id}`"><strong>{{ a.name }}</strong></RouterLink>
          <strong v-else>{{ a.name }}</strong>
          <span class="small muted">{{ a.location?.name || "จุดกิจกรรม" }} · {{ ownerNamesOf(a) }} · เป้าหมาย {{ a.targetCount }} คน</span>
          <div v-if="canRun(a)" class="row">
            <RouterLink class="btn sm primary" :to="`/t/activities/${a.id}`">ติดตามสด</RouterLink>
            <RouterLink v-if="a.modes?.includes('A')" class="btn sm" :to="`/t/activities/${a.id}/qr`">จอ QR</RouterLink>
            <RouterLink v-if="a.modes?.includes('C')" class="btn sm" :to="`/t/activities/${a.id}/scan`">สแกนบัตร</RouterLink>
          </div>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed } from "vue";
import { hasRole, ownerNamesOf, ownsActivity } from "../lib/state";
import { thaiTime } from "../lib/time";

// list = null ระหว่างโหลด
defineProps({ list: { type: Array, default: null } });
const canOpen = computed(() => hasRole("activity_owner", "affairs", "admin", "executive"));
const canRun = (a) => hasRole("affairs", "admin") || (hasRole("activity_owner") && ownsActivity(a));
</script>

<style scoped>
.today { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
.today li { display: grid; grid-template-columns: auto 1fr; gap: 12px; padding: 10px 0; border-top: 1px solid var(--line); }
.today li:first-child { border-top: 0; padding-top: 0; }
.time { white-space: nowrap; min-width: 62px; display: grid; align-content: start; line-height: 1.3; }
.time small { color: var(--muted); }
.info { display: grid; gap: 6px; min-width: 0; }
</style>
