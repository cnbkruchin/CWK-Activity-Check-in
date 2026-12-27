<template>
  <section v-if="others.length" class="card">
    <h2>หน้าที่อื่นของบัญชีนี้</h2>
    <ul>
      <li v-for="g in others" :key="g">
        <RouterLink :to="GROUPS[g].home">
          <span class="ic" :class="`duty-${g}`"><AppIcon :name="GROUPS[g].icon" size="20" /></span>
          <span class="tx"><strong>{{ GROUPS[g].label }}</strong><small class="muted">{{ GROUPS[g].desc }}</small></span>
          <AppIcon name="swap" size="18" class="go" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed } from "vue";
import AppIcon from "./AppIcon.vue";
import { GROUPS, groupsOf } from "../lib/groups";
import { state } from "../lib/state";

const others = computed(() => groupsOf(state.roles).filter((g) => g !== state.group));
</script>

<style scoped>
ul { list-style: none; margin: 0 -8px; padding: 0; }
a { display: flex; align-items: center; gap: 12px; min-height: 54px; padding: 8px; border-radius: 12px; color: inherit; text-decoration: none; }
a:hover { background: var(--bg); }
.ic { flex: none; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 11px; }
.tx { flex: 1; min-width: 0; display: grid; line-height: 1.35; }
.go { flex: none; color: var(--muted); }
</style>
