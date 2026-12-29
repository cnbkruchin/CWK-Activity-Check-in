<template>
  <component :is="to ? 'RouterLink' : 'span'" v-if="emailReady && doc" class="mail" :class="s.tone" :to="to || undefined">
    <b aria-hidden="true">{{ s.mark }}</b>{{ short ? s.short : s.text }}
  </component>
</template>

<script setup>
import { computed } from "vue";
import { emailReady } from "../lib/email";
import { EMAIL_STATUS, emailInfo } from "../lib/emailStatus";

/** สถานะยืนยันอีเมลเป็นตัวอักษรสี ใช้ข้างชื่อผู้ใช้และในรายชื่อ */
const props = defineProps({
  kind: { type: String, required: true },
  doc: { type: Object, default: null },
  /** กดแล้วไปหน้านี้ */
  to: { type: String, default: "" },
  short: Boolean,
});
const s = computed(() => EMAIL_STATUS[emailInfo(props.kind, props.doc).status]);
</script>

<style scoped>
.mail { display: inline-flex; align-items: center; gap: 5px; width: fit-content; max-width: 100%; padding: 2px 9px 2px 3px; border-radius: 999px; font-size: 0.78rem; font-weight: 700; line-height: 1.5; text-decoration: none; white-space: nowrap; }
.mail b { flex: none; display: grid; place-items: center; width: 17px; height: 17px; border-radius: 50%; color: #fff; font-size: 0.72rem; line-height: 1; }
.bad { background: #ffeaea; color: #b91c1c; }
.bad b { background: #c53030; }
.warn { background: #fff2d6; color: #8a4b00; }
.warn b { background: #b45f06; }
.ok { background: #e5f6ec; color: #14713c; }
.ok b { background: #1a7f47; }
a.mail:hover { text-decoration: underline; }
a.mail:focus-visible { outline: 3px solid var(--accent); outline-offset: 1px; }
</style>
