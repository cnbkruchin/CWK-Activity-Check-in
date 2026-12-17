<template>
  <div class="bd">
    <select v-model="day" aria-label="วันที่" required>
      <option value="" disabled>วัน</option>
      <option v-for="d in 31" :key="d" :value="d">{{ d }}</option>
    </select>
    <select v-model="month" aria-label="เดือน" required>
      <option value="" disabled>เดือน</option>
      <option v-for="(m, i) in BE_MONTHS" :key="m" :value="i + 1">{{ m }}</option>
    </select>
    <select v-model="year" aria-label="ปี พ.ศ." required>
      <option value="" disabled>ปี พ.ศ.</option>
      <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
    </select>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { BE_MONTHS } from "../lib/time";

const model = defineModel({ type: String, default: "" });
const day = ref("");
const month = ref("");
const year = ref("");
const thisBE = new Date().getFullYear() + 543;
const years = computed(() => Array.from({ length: 30 }, (_, i) => thisBE - 8 - i));

// ส่งค่าเป็น YYYY-MM-DD (ค.ศ.) ให้เซิร์ฟเวอร์
watch([day, month, year], () => {
  if (day.value && month.value && year.value) {
    const y = Number(year.value) - 543;
    model.value = `${y}-${String(month.value).padStart(2, "0")}-${String(day.value).padStart(2, "0")}`;
  } else {
    model.value = "";
  }
});
</script>

<style scoped>
.bd { display: grid; grid-template-columns: 1fr 1.6fr 1.2fr; gap: 8px; }
</style>
