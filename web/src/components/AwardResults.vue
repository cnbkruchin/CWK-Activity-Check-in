<template>
  <div v-if="loading" class="card"><div class="skeleton tall"></div></div>
  <section v-else-if="!board" class="card stack">
    <h2>ยังไม่ประกาศผลของภาคเรียนนี้</h2>
    <p class="muted">ฝ่ายกิจการนักเรียนประกาศผลหลังปิดภาคเรียนและอนุมัติรางวัลครบแล้ว ระบบจะแจ้งเตือนเมื่อประกาศ</p>
    <div v-if="earlier.length" class="row"><button v-for="s in earlier" :key="s.id" class="btn sm" type="button" @click="$emit('pick', s.id)">ดูผล {{ s.label }}</button></div>
  </section>
  <template v-else>
    <p class="alert ok"><strong>ขอแสดงความยินดีกับผู้ได้รับรางวัล {{ board.semesterLabel }}</strong><br /><span class="small">รวม {{ board.count.toLocaleString("th-TH") }} รางวัล · ประกาศเมื่อ {{ thaiDateTime(board.announcedAt) }}</span></p>
    <div class="cols">
      <section v-for="k in KINDS.filter((x) => board.winners[x]?.length)" :key="k" class="card">
        <h2><AppIcon name="trophy" /> {{ AWARD_LABEL[k] }}</h2>
        <ul>
          <li v-for="(w, i) in board.winners[k]" :key="i" :class="{ me: isMine(w) }">
            <span><strong>{{ w.name }}</strong><small v-if="note(k, w)" class="muted">{{ note(k, w) }}</small></span>
            <b>{{ scoreText(w.score) }}</b>
          </li>
        </ul>
      </section>
    </div>
  </template>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebase";
import AppIcon from "./AppIcon.vue";
import { AWARD_LABEL, KINDS, scoreText } from "../lib/awards";
import { classLabel } from "../lib/labels";
import { thaiDateTime } from "../lib/time";

const props = defineProps({ semesterId: { type: String, required: true }, semesters: { type: Array, default: () => [] }, mine: { type: Array, default: () => [] } });
defineEmits(["pick"]);
const boards = ref({});
const loading = ref(true);
const board = computed(() => boards.value[props.semesterId]);
const earlier = computed(() => props.semesters.filter((s) => boards.value[s.id]));
const isMine = (w) => [w.classId, ...(w.rooms ?? [])].some((c) => c && props.mine.includes(c));
const note = (k, w) => (k === "student" ? classLabel(w.classId) : k === "room" ? w.advisors.length && `ครูที่ปรึกษา ${w.advisors.join(", ")}` : k === "advisor" ? w.rooms.map(classLabel).join(", ") : w.department);

onMounted(async () => {
  // ระบบหลังบ้านรุ่นก่อนยังไม่มีประกาศผล
  const list = await Promise.all(props.semesters.slice(0, 6).map(async (s) => [s.id, (await getDoc(doc(db, `awardBoards/${s.id}`)).catch(() => null))?.data()]));
  boards.value = Object.fromEntries(list.filter(([, b]) => b?.winners));
  loading.value = false;
});
</script>

<style scoped>
h2 { display: flex; align-items: center; gap: 8px; }
h2 :deep(svg) { color: #8a5a00; }
ul { list-style: none; margin: 0; padding: 0; }
li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px; border-top: 1px solid var(--line); }
li span { display: grid; line-height: 1.35; }
.me { background: var(--info-bg); border-radius: 10px; }
</style>
