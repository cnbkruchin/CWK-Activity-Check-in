<template>
  <!-- ภาพตัวอย่างหน้ากระดาษ ใช้ตำแหน่งชุดเดียวกับไฟล์ PDF (lib/paper.js) -->
  <svg ref="svg" class="paper" :viewBox="`0 0 ${page.w} ${page.h}`" role="img" :aria-label="label" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#ffffff" />
    <template v-for="(it, i) in page.items" :key="i">
      <text v-if="it.k === 'text'" :x="it.x" :y="it.y" :font-size="it.size" :font-weight="it.bold ? 700 : 400" :fill="it.color" :font-family="FONT" xml:space="preserve">{{ it.t }}</text>
      <image v-else-if="it.k === 'image'" :x="it.x" :y="it.y" :width="it.w" :height="it.h" :href="it.src" preserveAspectRatio="none" />
      <image v-else-if="it.k === 'svg'" :x="it.x" :y="it.y" :width="it.w" :height="it.h" :href="svgUrl(it.svg)" preserveAspectRatio="none" />
      <rect v-else-if="it.k === 'rect'" :x="it.x" :y="it.y" :width="it.w" :height="it.h" fill="none" :stroke="it.stroke ?? '#000'" :stroke-width="it.lw ?? 0.8" />
      <line v-else :x1="it.x" :y1="it.y" :x2="it.x2" :y2="it.y" :stroke="it.color ?? '#000'" :stroke-width="it.lw ?? 0.6" :stroke-dasharray="it.dash?.join(' ')" />
    </template>
    <slot></slot>
  </svg>
</template>

<script setup>
import { ref } from "vue";
import { PAPER_FONT } from "../lib/paper";

defineProps({ page: { type: Object, required: true }, label: { type: String, default: "ตัวอย่างหน้ากระดาษ" } });

const FONT = `"${PAPER_FONT}", "Sarabun", sans-serif`;
const svg = ref(null);
const urls = new Map();
function svgUrl(s) {
  if (!urls.has(s)) urls.set(s, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`);
  return urls.get(s);
}

/** ตำแหน่งนิ้ว/เมาส์บนจอ → พอยท์บนกระดาษ */
function toPoint(ev) {
  const r = svg.value.getBoundingClientRect();
  const vb = svg.value.viewBox.baseVal;
  return { x: ((ev.clientX - r.left) / r.width) * vb.width, y: ((ev.clientY - r.top) / r.height) * vb.height };
}
defineExpose({ toPoint });
</script>

<style scoped>
.paper { display: block; width: 100%; height: auto; background: #fff; border: 1px solid var(--line); border-radius: 4px; box-shadow: var(--shadow); }
</style>
