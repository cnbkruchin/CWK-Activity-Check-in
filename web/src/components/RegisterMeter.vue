<template>
  <div class="reg">
    <div class="meter" role="img" :aria-label="REG_STATES.map((k) => `${REG_LABEL[k]} ${totals[k]} คน`).join(' ')">
      <span v-for="k in REG_STATES.filter((x) => totals[x] > 0)" :key="k" :class="k" :style="{ flexGrow: totals[k] }"></span>
    </div>
    <ul v-if="legend">
      <li v-for="k in REG_STATES" :key="k"><i :class="k"></i>{{ REG_LABEL[k] }} <b>{{ totals[k].toLocaleString("th-TH") }}</b></li>
    </ul>
  </div>
</template>

<script setup>
import { REG_LABEL, REG_STATES } from "../lib/registration";

defineProps({ totals: { type: Object, required: true }, legend: Boolean });
</script>

<style scoped>
.meter { display: flex; gap: 2px; height: 12px; border-radius: 6px; overflow: hidden; background: var(--line); }
.meter span { min-width: 4px; }
.approved { background: #0aac23; }
.pending { background: #fbb315; }
.rejected { background: #dc3c3d; }
.none { background: #9c9c9c; }
.declined { background: #8fb4dd; }
ul { list-style: none; display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 8px 0 0; padding: 0; font-size: 0.88rem; }
li { display: flex; align-items: center; gap: 6px; }
i { width: 10px; height: 10px; border-radius: 3px; flex: none; }
</style>
