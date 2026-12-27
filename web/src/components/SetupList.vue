<template>
  <section v-if="items && missing.length" class="card setup">
    <div class="row between">
      <h2>{{ title }} <small class="muted">เหลือ {{ missing.length }} จาก {{ items.length }} รายการ</small></h2>
      <button class="btn sm ghost" type="button" @click="snooze">ซ่อน 7 วัน</button>
    </div>
    <ul>
      <li v-for="s in missing" :key="s.label">
        <span><strong>{{ s.label }}</strong><small class="muted">{{ s.note }}</small></span>
        <RouterLink class="btn sm" :to="s.to">ไปตั้งค่า</RouterLink>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { store } from "../lib/platform";

const props = defineProps({
  title: { type: String, required: true },
  /** ชื่อที่ใช้จำว่าครบแล้วหรือซ่อนไว้ (ไม่ตรวจซ้ำ 7 วัน) */
  name: { type: String, required: true },
  /** คืน [{ label, note, to, done }] */
  load: { type: Function, required: true },
});
const KEY = `cwk.setup.${props.name}`;
const items = ref(null);
const missing = computed(() => (items.value ?? []).filter((s) => !s.done));

function snooze() {
  store.set(KEY, String(Date.now()));
  items.value = null;
}
onMounted(async () => {
  if (Date.now() - Number(store.get(KEY) ?? 0) < 7 * 86_400_000) return;
  const list = await props.load().catch(() => null);
  if (list?.every((s) => s.done)) store.set(KEY, String(Date.now()));
  items.value = list;
});
</script>

<style scoped>
.setup { border: 1px solid #f2dca6; background: #fffaf0; }
h2 { margin: 0; }
h2 small { font-size: 0.88rem; font-weight: 500; }
ul { list-style: none; margin: 0; padding: 0; display: grid; }
li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 0; border-top: 1px solid #f2e6c8; }
li span { display: grid; line-height: 1.35; }
.btn { flex: none; }
</style>
