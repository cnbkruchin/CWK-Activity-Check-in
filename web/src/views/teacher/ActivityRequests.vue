<template>
  <main class="container narrow">
    <header class="page-head">
      <div>
        <h1>ขอจัดกิจกรรม</h1>
        <p class="muted small">ส่งคำขอให้ฝ่ายกิจการนักเรียนเปิดระบบเช็กอินให้</p>
      </div>
      <RouterLink v-if="requestsReady" class="btn primary" to="/t/requests/new"><AppIcon name="plus" size="18" />ขอจัดกิจกรรมใหม่</RouterLink>
    </header>

    <BackendNotice v-if="serverVersion !== undefined && !requestsReady" need="1.16.0" />
    <div v-else-if="loading" class="card"><div class="skeleton tall"></div></div>
    <section v-else-if="!list.length" class="card stack">
      <h2>ยังไม่มีคำขอ</h2>
      <ol class="how">
        <li>กรอกคำขอ: ชื่อกิจกรรม วันเวลา สถานที่ และนักเรียนที่เข้าร่วม</li>
        <li>พิมพ์บันทึกข้อความที่ระบบสร้างให้ เสนอผู้อำนวยการลงนาม</li>
        <li>ฝ่ายกิจการนักเรียนเปิดระบบให้ แล้วคุณเปิดจอ QR และจัดกิจกรรมได้เลย</li>
      </ol>
      <div><RouterLink class="btn primary" to="/t/requests/new">ขอจัดกิจกรรม</RouterLink></div>
    </section>

    <RequestCard v-for="r in list" v-else :key="r.id" :r="r" :activity="activities[r.activityId]" :show-owner="!isMine(r)">
      <p v-if="r.status === 'pending' && isMine(r)" class="alert info small">พิมพ์บันทึกข้อความเสนอผู้อำนวยการลงนาม แล้วส่งให้ฝ่ายกิจการนักเรียน หรือถ่ายรูปแนบในคำขอ (กดแก้ไข)</p>
      <div class="row">
        <RouterLink v-if="activities[r.activityId]" class="btn sm primary" :to="`/t/activities/${r.activityId}`">ไปที่กิจกรรม</RouterLink>
        <RouterLink v-if="isMine(r) && isOpen(r)" class="btn sm" :class="{ primary: r.status === 'returned' }" :to="`/t/requests/${r.id}/edit`">{{ r.status === "returned" ? "แก้ไขแล้วส่งใหม่" : "แก้ไข" }}</RouterLink>
        <button v-if="r.status === 'pending' || r.status === 'approved'" class="btn sm" type="button" :disabled="!!busy" @click="memo(r)">{{ busy === `memo${r.id}` ? "กำลังสร้าง PDF…" : "บันทึกข้อความ (PDF)" }}</button>
        <button v-if="isMine(r) && isOpen(r)" class="btn sm ghost" type="button" :disabled="!!busy" @click="withdraw(r)">ถอนคำขอ</button>
      </div>
    </RequestCard>
  </main>
</template>

<script setup>
import { ref, watch } from "vue";
import BackendNotice from "../../components/BackendNotice.vue";
import AppIcon from "../../components/AppIcon.vue";
import RequestCard from "../../components/RequestCard.vue";
import { isOpen } from "../../lib/activityRequest";
import { call, errorText } from "../../lib/api";
import { confirmBox } from "../../lib/dialog";
import { activitiesByIds, downloadMemo, myRequests, requestsReady } from "../../lib/requests";
import { state } from "../../lib/state";
import { toast } from "../../lib/toast";
import { serverVersion } from "../../lib/version";

const list = ref([]);
const activities = ref({});
const loading = ref(true);
const busy = ref("");
const isMine = (r) => r.teacherId === state.claims.tid;

async function load() {
  if (!requestsReady.value) return;
  try {
    list.value = await myRequests();
    activities.value = await activitiesByIds(list.value.map((r) => r.activityId).filter(Boolean));
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loading.value = false;
}
watch(requestsReady, load, { immediate: true });

async function memo(r) {
  busy.value = `memo${r.id}`;
  try {
    if (!(await downloadMemo(r))) toast("ยังไม่มีตราครุฑในระบบ บันทึกข้อความเว้นช่องไว้ให้ แจ้งฝ่ายกิจการนักเรียนอัปโหลดที่หน้าหนังสือขออนุญาตผู้ปกครอง", "warn", 8000);
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = "";
}

async function withdraw(r) {
  if (!(await confirmBox(r.name, { title: "ถอนคำขอนี้?", okText: "ถอนคำขอ", cancelText: "ไม่ถอน", danger: true }))) return;
  busy.value = r.id;
  try {
    await call("withdrawActivityRequest", { id: r.id });
    toast("ถอนคำขอแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad");
  }
  await load();
  busy.value = "";
}
</script>

<style scoped>
.how { margin: 0; padding-left: 22px; display: grid; gap: 6px; }
</style>
