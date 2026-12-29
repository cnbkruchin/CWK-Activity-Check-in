<template>
  <section v-if="list.length" class="card">
    <h2>ครูที่ปรึกษาที่อยู่ร่วมกิจกรรม <span class="muted">({{ list.filter((t) => people[t.id]).length }}/{{ list.length }})</span></h2>
    <p class="small muted">ครูที่ปรึกษากดเช็กอินเองที่จุดกิจกรรม<template v-if="canManage"> ถ้า GPS ใช้ไม่ได้ ครูผู้รับผิดชอบบันทึกให้ได้</template> · ใช้คิดคะแนนครูที่ปรึกษาดีเด่น</p>
    <ul>
      <li v-for="t in list" :key="t.id">
        <span><strong>{{ t.name }}</strong><small class="muted">{{ t.rooms.map(classLabel).join(", ") }}</small></span>
        <span class="state">
          <span class="badge" :class="{ ok: people[t.id] }">{{ people[t.id] ? `อยู่ร่วม ${thaiTime(people[t.id].at)}` : "ยังไม่บันทึก" }}</span>
          <small v-if="people[t.id]" class="muted">{{ people[t.id].by === "self" ? "เช็กอินเอง" : `บันทึกโดย ${people[t.id].byName}` }}</small>
        </span>
        <button v-if="canManage && started && t.id !== state.claims.tid" class="btn sm" type="button" :disabled="busy === t.id" @click="set(t, !people[t.id])">{{ people[t.id] ? "ยกเลิก" : "อยู่ร่วม" }}</button>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { call, errorText } from "../lib/api";
import { loadTeachers } from "../lib/data";
import { confirmBox } from "../lib/dialog";
import { classLabel, classSort } from "../lib/labels";
import { state } from "../lib/state";
import { serverNow, thaiTime, toMs } from "../lib/time";
import { toast } from "../lib/toast";

const props = defineProps({ activity: { type: Object, required: true }, canManage: Boolean });
const teachers = shallowRef([]);
const people = shallowRef({});
const busy = ref("");
const started = computed(() => toMs(props.activity.start) <= serverNow());
const list = computed(() =>
  teachers.value
    .map((t) => ({ id: t.id, name: t.name, rooms: (t.homeroomClasses ?? []).filter((c) => props.activity.targets?.includes(c)).sort(classSort) }))
    .filter((t) => t.rooms.length)
    .sort((a, b) => classSort(a.rooms[0], b.rooms[0])),
);

async function set(t, present) {
  if (!present && !(await confirmBox(`${t.name}\nจะไม่นับว่าอยู่ร่วมกิจกรรมนี้`, { title: "ยกเลิกการอยู่ร่วม?", okText: "ยกเลิกการอยู่ร่วม", cancelText: "ไม่ยกเลิก", danger: true }))) return;
  busy.value = t.id;
  try {
    await call("setAdvisorPresence", { activityId: props.activity.id, teacherId: t.id, present });
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = "";
}

let off = () => {};
onMounted(() => {
  off = onSnapshot(doc(db, `advisorPresence/${props.activity.id}`), (s) => (people.value = s.data({ serverTimestamps: "estimate" })?.people ?? {}), () => undefined);
  loadTeachers().then((x) => (teachers.value = x), () => undefined);
});
onBeforeUnmount(() => off());
</script>

<style scoped>
ul { list-style: none; margin: 0; padding: 0; max-height: 420px; overflow: auto; }
li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 8px 0; border-top: 1px solid var(--line); }
li > span:first-child { flex: 1 1 200px; display: grid; line-height: 1.35; }
.state { display: grid; justify-items: end; gap: 2px; }
</style>
