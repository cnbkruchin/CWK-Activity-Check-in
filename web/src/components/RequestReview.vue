<template>
  <p class="row between small top">
    <span class="muted">เปิดระบบให้แล้ว ครูผู้ขอและครูผู้ร่วมจัดจัดการกิจกรรมนั้นได้ทันที</span>
    <RouterLink to="/t/request-register">ทะเบียนคำขอทั้งหมด</RouterLink>
  </p>
  <p v-if="!list.length" class="muted">ไม่มีคำขอจัดกิจกรรมค้าง</p>
  <RequestCard v-for="r in list" :key="r.id" :r="r" show-owner full>
    <p v-if="!checks[r.id] && !errors[r.id]" class="small muted">กำลังตรวจเวลาที่ทับกับกิจกรรมอื่น…</p>
    <RequestCheck :check="checks[r.id]" :err="errors[r.id]" :day="dateKey(r.start)" />
    <p v-if="toMs(r.start) < serverNow()" class="alert bad small">เลยวันเวลาที่ขอไว้แล้ว ส่งกลับให้ครูเลือกวันใหม่ หรือเปลี่ยนวันตอนเปิดระบบ</p>
    <label class="check ok"><input v-model="approved[r.id]" type="checkbox" /> ผู้อำนวยการอนุญาตแล้ว (ในบันทึกข้อความ)</label>
    <button class="btn ok block" type="button" :disabled="!approved[r.id] || !!busy" @click="open(r)">เปิดระบบให้</button>
    <div class="grid-2">
      <button class="btn" type="button" :disabled="!!busy" @click="decide(r, 'return')">ส่งกลับให้แก้ไข</button>
      <button class="btn danger" type="button" :disabled="!!busy" @click="decide(r, 'reject')">ไม่อนุมัติ</button>
    </div>
    <div><button class="btn sm ghost" type="button" :disabled="!!busy" @click="memo(r)">{{ busy === r.id ? "กำลังสร้าง PDF…" : "บันทึกข้อความ (PDF)" }}</button></div>
  </RequestCard>
</template>

<script setup>
import { reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import RequestCard from "./RequestCard.vue";
import RequestCheck from "./RequestCheck.vue";
import { call, errorText } from "../lib/api";
import { askReason } from "../lib/dialog";
import { downloadMemo } from "../lib/requests";
import { dateKey, serverNow, toMs } from "../lib/time";
import { toast } from "../lib/toast";

const props = defineProps({ list: { type: Array, required: true } });
const emit = defineEmits(["changed"]);
const router = useRouter();
const checks = reactive({});
const errors = reactive({});
const approved = reactive({});
const busy = ref("");

// ตรวจกับข้อมูลล่าสุดทุกครั้งที่รายการเปลี่ยน (คำขออื่นหรือกิจกรรมใหม่อาจทำให้เวลาทับกัน)
watch(
  () => props.list,
  async (list) => {
    for (const r of list) {
      const iso = (v) => new Date(toMs(v)).toISOString();
      try {
        checks[r.id] = await call("checkActivityRequest", { id: r.id, start: iso(r.start), end: iso(r.end), targetSpec: r.targetSpec, locationName: r.locationName, ipad: r.needs.includes("ipad") });
      } catch (e) {
        errors[r.id] = errorText(e);
      }
    }
  },
  { immediate: true },
);

const open = (r) => router.push({ path: "/t/activities/new", query: { request: r.id }, state: { directorApproved: true } });

async function decide(r, decision) {
  const back = decision === "return";
  const note = await askReason("ครูจะเห็นข้อความนี้", { title: back ? "ให้แก้ไขเรื่องใด" : "เหตุผลที่ไม่อนุมัติ", okText: back ? "ส่งกลับ" : "ไม่อนุมัติ", danger: !back });
  if (!note) return;
  busy.value = "decide";
  try {
    await call("reviewActivityRequest", { id: r.id, rev: r.rev, decision, note });
    toast(back ? "ส่งกลับให้ครูแก้ไขแล้ว" : "บันทึกผลพิจารณาแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = "";
  emit("changed");
}

async function memo(r) {
  busy.value = r.id;
  try {
    if (!(await downloadMemo(r))) toast("ยังไม่มีตราครุฑ อัปโหลดได้ที่หน้าหนังสือขออนุญาตผู้ปกครอง", "warn", 7000);
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = "";
}
</script>

<style scoped>
.top { gap: 4px 16px; }
.check.ok { font-weight: 600; }
</style>
