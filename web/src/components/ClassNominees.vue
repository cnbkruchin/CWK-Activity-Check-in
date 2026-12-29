<template>
  <section class="card">
    <h2>นักเรียนดีเด่น ห้อง {{ classLabel(classId) }}</h2>
    <p v-if="!rows.length" class="muted">ยังไม่มีคะแนนของนักเรียนในห้องนี้</p>
    <template v-else>
      <p class="small muted">ให้ความเห็นต่อการเสนอชื่อได้ ฝ่ายกิจการนักเรียนเห็นก่อนอนุมัติ นักเรียนไม่เห็น</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th class="right">อันดับ</th><th>ชื่อ</th><th class="right">คะแนน</th><th v-for="[m, label] in metrics" :key="m" class="right part">{{ label }}</th><th>ความเห็นครูที่ปรึกษา</th></tr></thead>
          <tbody>
            <tr v-for="r in shown" :key="r.id">
              <td class="right">{{ r.classRank ?? "-" }}</td>
              <td class="who"><strong>{{ r.name }}</strong><div class="small muted">{{ rowNote("student", r).split(" · ").slice(1).join(" · ") }}</div><span v-if="r.proposed" class="badge info">ระบบเสนอ</span><span v-else-if="r.out" class="small muted">{{ OUT_LABEL[r.out] }}</span></td>
              <td class="right"><strong>{{ scoreText(r.score) }}</strong></td>
              <td v-for="[m] in metrics" :key="m" class="right part">{{ scoreText(r.parts[m]) }}</td>
              <td class="op">
                <span v-if="approved.has(r.id)" class="badge ok">อนุมัติรางวัลแล้ว</span>
                <template v-else>
                  <span class="ask" role="group" :aria-label="`ความเห็นต่อ ${r.name}`">
                    <button class="btn sm" :class="{ ok: opinions[r.id]?.opinion === 'support' }" type="button" :disabled="busy === r.id" :aria-pressed="opinions[r.id]?.opinion === 'support'" @click="give(r, 'support')">เห็นด้วย</button>
                    <button class="btn sm" :class="{ danger: opinions[r.id]?.opinion === 'object' }" type="button" :disabled="busy === r.id" :aria-pressed="opinions[r.id]?.opinion === 'object'" @click="give(r, 'object')">ไม่เห็นด้วย</button>
                  </span>
                  <div v-if="opinions[r.id]?.note" class="small">เหตุผล: {{ opinions[r.id].note }}</div>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <button v-if="rows.length > shown.length" class="btn sm ghost" type="button" @click="all = true">ดูทั้งห้อง {{ rows.length }} คน</button>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { call, errorText } from "../lib/api";
import { OUT_LABEL, rowNote, scoreText, usedMetrics } from "../lib/awards";
import { askReason } from "../lib/dialog";
import { classLabel } from "../lib/labels";
import { toast } from "../lib/toast";

const props = defineProps({ classId: { type: String, required: true }, rows: { type: Array, required: true }, semesterId: { type: String, required: true }, rules: { type: Object, required: true } });
const metrics = computed(() => usedMetrics(props.rules, "student"));
const opinions = reactive({});
const approved = ref(new Set());
const busy = ref("");
const all = ref(false);
const sorted = computed(() => [...props.rows].sort((a, b) => (a.classRank ?? Infinity) - (b.classRank ?? Infinity) || b.score - a.score));
const shown = computed(() => (all.value ? sorted.value : sorted.value.slice(0, 5)));

/** กดซ้ำ = ถอนความเห็น */
async function give(r, wanted) {
  const opinion = opinions[r.id]?.opinion === wanted ? "none" : wanted;
  const note = opinion === "object" ? await askReason(`${r.name}\nเหตุผลที่ไม่เห็นด้วยกับการเสนอชื่อ (ฝ่ายกิจการนักเรียนเห็น นักเรียนไม่เห็น)`, { title: "ไม่เห็นด้วยกับการเสนอชื่อ", okText: "บันทึก" }) : "";
  if (note === null) return;
  busy.value = r.id;
  try {
    await call("saveAwardOpinion", { semesterId: props.semesterId, studentId: r.id, opinion, note });
    if (opinion === "none") delete opinions[r.id];
    else opinions[r.id] = { opinion, note };
    toast(opinion === "none" ? "ถอนความเห็นแล้ว" : "บันทึกความเห็นแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = "";
}

onMounted(async () => {
  const mine = [where("classId", "==", props.classId)];
  const [ops, awards] = await Promise.all(["awardOpinions", "awards"].map((c) => getDocs(query(collection(db, c), ...mine)).catch(() => null)));
  ops?.forEach((d) => d.get("semesterId") === props.semesterId && (opinions[d.get("studentId")] = d.data()));
  approved.value = new Set((awards?.docs ?? []).filter((d) => d.get("semesterId") === props.semesterId && d.get("kind") === "student").map((d) => d.get("studentId")));
});
</script>

<style scoped>
.who { min-width: 170px; }
.ask { display: inline-flex; gap: 6px; }
.ask .btn { white-space: nowrap; }
/* มือถือ: ปุ่มให้ความเห็นอยู่ใต้ชื่อ ไม่ต้องเลื่อนตารางไปด้านข้าง (ร้อยละแต่ละข้ออยู่ใต้ชื่อแล้ว) */
@media (max-width: 720px) {
  thead, .part { display: none; }
  tr { display: grid; grid-template-columns: 2.2em 1fr auto; border-bottom: 1px solid var(--line); padding: 6px 0; }
  td { border: 0; padding: 4px 6px; }
  .op { grid-column: 2 / -1; }
}
</style>
