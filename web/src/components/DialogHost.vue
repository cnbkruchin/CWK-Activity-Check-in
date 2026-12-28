<template>
  <div v-if="d" :key="d.id" class="modal-back" @click.self="cancel" @keydown.esc.stop="cancel" @keydown.tab="trap">
    <form ref="box" class="modal dialog stack" role="alertdialog" aria-modal="true" :aria-labelledby="`dlg-t-${d.id}`" :aria-describedby="`dlg-m-${d.id}`" @submit.prevent="ok">
      <h2 :id="`dlg-t-${d.id}`">{{ d.title }}</h2>
      <p v-if="d.message" :id="`dlg-m-${d.id}`" class="message">{{ d.message }}</p>
      <template v-if="d.kind === 'form'">
        <label v-for="f in d.fields" :key="f.key" class="field">{{ f.label }}
          <textarea v-if="f.multiline" v-model="values[f.key]" rows="3" maxlength="500" :placeholder="f.placeholder"></textarea>
          <select v-else-if="f.options" v-model="values[f.key]"><option v-for="o in f.options" :key="o.value" :value="o.value">{{ o.label }}</option></select>
          <input v-else v-model="values[f.key]" :type="f.type ?? 'text'" :inputmode="f.inputmode" :placeholder="f.placeholder" autocomplete="off" maxlength="500" />
          <span v-if="f.hint" class="small muted">{{ f.hint }}</span>
          <span v-if="errors[f.key]" class="err small" role="alert">{{ errors[f.key] }}</span>
        </label>
      </template>
      <div class="actions">
        <button v-if="d.kind !== 'alert'" class="btn" type="button" @click="cancel">{{ d.cancelText }}</button>
        <button class="btn" :class="d.danger ? 'danger' : 'primary'" data-ok>{{ d.okText }}</button>
      </div>
    </form>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue";
import { closeDialog, dialogs } from "../lib/dialog";

const d = computed(() => dialogs[0]);
const box = ref(null);
const values = ref({});
const errors = ref({});
let before = null;

watch(
  () => d.value?.id,
  async (id, old) => {
    if (id && !old) before = document.activeElement;
    if (!id) {
      before?.focus?.();
      return;
    }
    values.value = Object.fromEntries((d.value.fields ?? []).map((f) => [f.key, String(f.value ?? "")]));
    errors.value = {};
    await nextTick();
    // รายการที่ลบหรือแก้กลับไม่ได้ ให้ปุ่มยกเลิกเป็นปุ่มแรกที่ถูกเลือก กันการกด Enter พลาด
    const el = box.value?.querySelector("input, textarea, select") ?? box.value?.querySelector(d.value.danger ? ".actions .btn" : "[data-ok]");
    el?.focus();
  },
  { immediate: true },
);

const cancel = () => closeDialog(d.value, { form: null, alert: true, confirm: false }[d.value.kind]);
function ok() {
  if (d.value.kind !== "form") return closeDialog(d.value, true);
  const out = Object.fromEntries(d.value.fields.map((f) => [f.key, f.type === "password" ? values.value[f.key] : String(values.value[f.key]).trim()]));
  errors.value = Object.fromEntries(d.value.fields.map((f) => [f.key, f.validate?.(out[f.key]) ?? ""]).filter(([, m]) => m));
  if (!Object.keys(errors.value).length) closeDialog(d.value, out);
}
function trap(e) {
  const list = [...box.value.querySelectorAll("input, textarea, select, button")];
  const edge = e.shiftKey ? list[0] : list.at(-1);
  if (document.activeElement !== edge) return;
  e.preventDefault();
  (e.shiftKey ? list.at(-1) : list[0]).focus();
}
</script>

<style scoped>
.dialog { width: min(94vw, 440px); gap: 12px; }
.dialog h2 { margin: 0; }
.message { margin: 0; white-space: pre-line; }
.actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
@media (max-width: 480px) { .actions .btn { flex: 1; } }
</style>
