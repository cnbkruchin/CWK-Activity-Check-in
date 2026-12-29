<template>
  <WorkList v-if="items.length" title="คำขอจัดกิจกรรมของฉัน" :items="items" />
</template>

<script setup>
// หน้าหลักของครู: คำขอที่ต้องแก้ไข และคำขอที่รอพิจารณา
import { computed, ref, watch } from "vue";
import WorkList from "./WorkList.vue";
import { isOpen, lastNote } from "../lib/activityRequest";
import { myRequests, requestsReady } from "../lib/requests";
import { state } from "../lib/state";
import { thaiDateShort } from "../lib/time";

const list = ref([]);
const items = computed(() =>
  list.value.map((r) => ({
    key: r.id,
    label: r.name,
    note: r.status === "returned" ? `ขอให้แก้ไข: ${lastNote(r)}` : `รอฝ่ายกิจการนักเรียนพิจารณา · จัดวันที่ ${thaiDateShort(r.start)}`,
    icon: r.status === "returned" ? "alert" : "calendar",
    tone: r.status === "returned" ? "warn" : "",
    to: r.status === "returned" ? `/t/requests/${r.id}/edit` : "/t/requests",
  })),
);
watch(
  requestsReady,
  async (ok) => {
    if (ok) list.value = (await myRequests().catch(() => [])).filter((r) => isOpen(r) && r.teacherId === state.claims.tid);
  },
  { immediate: true },
);
</script>
