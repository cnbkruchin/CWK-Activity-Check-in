<template>
  <section class="card">
    <h2>{{ title }}</h2>
    <div v-if="loading" class="skeleton" aria-label="กำลังโหลด"></div>
    <p v-else-if="!shown.length" class="done"><AppIcon name="check" size="22" />{{ emptyText }}</p>
    <ul v-else>
      <li v-for="i in shown" :key="i.key ?? i.label">
        <RouterLink :to="i.to">
          <span class="ic" :class="i.tone"><AppIcon :name="i.icon" size="20" /></span>
          <span class="tx"><strong>{{ i.label }}</strong><small v-if="i.note" class="muted">{{ i.note }}</small></span>
          <b v-if="i.count != null">{{ i.count.toLocaleString("th-TH") }}</b>
          <AppIcon name="right" size="18" class="go" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed } from "vue";
import AppIcon from "./AppIcon.vue";

const props = defineProps({
  title: { type: String, required: true },
  /** [{ label, note, count, icon, to, tone }] รายการที่ count เป็น 0 จะไม่แสดง */
  items: { type: Array, default: () => [] },
  loading: Boolean,
  emptyText: { type: String, default: "ไม่มีงานค้าง" },
});
const shown = computed(() => props.items.filter((i) => i.count === undefined || i.count > 0));
</script>

<style scoped>
ul { list-style: none; margin: 0 -8px; padding: 0; }
li a { display: flex; align-items: center; gap: 12px; min-height: 54px; padding: 8px; border-radius: 12px; color: inherit; text-decoration: none; }
li a:hover { background: var(--bg); }
.ic { flex: none; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 11px; background: var(--info-bg); color: var(--info); }
.ic.warn { background: var(--warn-bg); color: var(--warn); }
.ic.bad { background: var(--bad-bg); color: var(--bad); }
.ic.ok { background: var(--ok-bg); color: var(--ok); }
.tx { flex: 1; min-width: 0; display: grid; line-height: 1.35; }
b { font-size: 1.15rem; }
.go { flex: none; color: var(--muted); }
.done { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--ok); font-weight: 600; }
</style>
