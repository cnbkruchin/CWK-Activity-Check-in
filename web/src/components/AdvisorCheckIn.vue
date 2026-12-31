<template>
  <div v-if="rooms.length && contestReady" class="box">
    <p v-if="me" class="ok-text small">✔ เช็กอินอยู่ร่วมกิจกรรมแล้ว {{ thaiTime(me.at) }}<span v-if="me.by !== 'self'" class="muted"> · บันทึกโดย {{ me.byName }}</span></p>
    <template v-else-if="followUpReady">
      <button v-if="now >= t.checkInOpen && now <= t.end" class="btn sm primary" type="button" :disabled="busy" @click="checkIn">{{ busy ? "กำลังตรวจตำแหน่ง…" : "เช็กอินครูที่ปรึกษา" }}</button>
      <p class="small muted">{{ now < t.checkInOpen ? `ครูที่ปรึกษาเช็กอินได้ตั้งแต่ ${thaiTime(t.checkInOpen)}` : now <= t.end ? "กดเมื่ออยู่ที่จุดกิจกรรม เพื่อบันทึกว่าอยู่ร่วมกิจกรรมกับนักเรียน" : "ไม่ได้เช็กอินครูที่ปรึกษา ถ้าอยู่ร่วมกิจกรรม ให้ครูผู้รับผิดชอบกิจกรรมบันทึกให้" }}</p>
    </template>
    <details v-if="now >= t.checkInOpen && students" class="small">
      <summary>{{ missing.length ? `นักเรียนยังไม่มา ${missing.length} คน จาก ${students.length} คน` : `นักเรียนมาครบ ${students.length} คน` }}</summary>
      <p v-for="g in byRoom" :key="g.c"><strong>{{ classLabel(g.c) }}</strong> {{ g.list.map((s) => `${s.number}. ${s.fullName}`).join(" · ") }}</p>
    </details>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { call, errorText } from "../lib/api";
import { contestReady, followUpReady } from "../lib/awardFiles";
import { studentsOfClasses } from "../lib/data";
import { currentPosition, geoErrorText } from "../lib/geo";
import { classLabel } from "../lib/labels";
import { myClasses, state } from "../lib/state";
import { serverNow, thaiTime, toMs } from "../lib/time";
import { toast } from "../lib/toast";
import { windowTimes } from "../lib/windows";

const props = defineProps({ activity: { type: Object, required: true } });
const rooms = computed(() => myClasses().filter((c) => props.activity.targets?.includes(c)));
const t = computed(() => ({ ...windowTimes(props.activity, state.settings?.windows), end: toMs(props.activity.end) }));
const people = shallowRef({});
const students = shallowRef(null);
const came = shallowRef(new Set());
const now = ref(serverNow());
const busy = ref(false);
const me = computed(() => people.value[state.claims.tid]);
const missing = computed(() => (students.value ?? []).filter((s) => !came.value.has(s.studentId)));
const byRoom = computed(() => rooms.value.map((c) => ({ c, list: missing.value.filter((s) => s.classId === c) })).filter((g) => g.list.length));

async function checkIn() {
  busy.value = true;
  try {
    const p = await currentPosition().catch((e) => Promise.reject(new Error(geoErrorText(e))));
    await call("advisorCheckIn", { activityId: props.activity.id, lat: p.lat, lng: p.lng, accuracy: p.accuracy });
    toast("เช็กอินครูที่ปรึกษาแล้ว ขอบคุณที่อยู่ร่วมกิจกรรมกับนักเรียน", "ok", 6000);
  } catch (e) {
    toast(errorText(e), "bad", 8000);
  }
  busy.value = false;
}

const offs = [];
onMounted(() => {
  const tick = setInterval(() => (now.value = serverNow()), 15_000);
  offs.push(() => clearInterval(tick));
  if (!rooms.value.length) return;
  offs.push(onSnapshot(doc(db, `advisorPresence/${props.activity.id}`), (s) => (people.value = s.data({ serverTimestamps: "estimate" })?.people ?? {}), () => undefined));
  studentsOfClasses(rooms.value).then((list) => (students.value = list), () => undefined);
  offs.push(onSnapshot(query(collection(db, `activities/${props.activity.id}/attendance`), where("classId", "in", rooms.value.slice(0, 30))), (s) => (came.value = new Set(s.docs.filter((d) => d.get("checkInAt")).map((d) => d.id))), () => undefined));
});
onBeforeUnmount(() => offs.forEach((f) => f()));
</script>

<style scoped>
.box { display: grid; gap: 4px; justify-items: start; padding: 8px 10px; border-radius: 10px; background: var(--bg); }
.box p { margin: 0; }
summary { cursor: pointer; font-weight: 600; color: var(--primary); }
details p { padding-top: 6px; }
</style>
