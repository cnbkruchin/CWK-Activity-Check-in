<template><span v-if="move" class="move" :class="{ up: move > 0 }" :aria-label="`${move > 0 ? 'ขึ้น' : 'ลง'} ${Math.abs(move)} อันดับ`">{{ move > 0 ? "▲" : "▼" }}{{ Math.abs(move) }}</span></template>

<script setup>
defineProps({ move: { type: Number, default: 0 } });
</script>

<style scoped>
.move { font-size: 0.85em; font-weight: 700; color: var(--bad); white-space: nowrap; }
.up { color: var(--ok); }
</style>
