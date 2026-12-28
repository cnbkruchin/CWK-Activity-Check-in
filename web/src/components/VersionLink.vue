<template>
  <RouterLink class="version" to="/about" title="ดูประวัติการปรับปรุงระบบ">เวอร์ชัน {{ RELEASE.version }}</RouterLink>
</template>

<script setup>
import { RELEASE } from "../lib/version";
</script>

<style scoped>
.version { display: inline-block; padding: 6px 10px; color: inherit; font-size: 0.8rem; line-height: 1.4; text-decoration: none; }
.version:hover { text-decoration: underline; }
</style>
