<template>
  <main class="container narrow">
    <RouterLink v-if="!state.user" class="btn sm ghost" to="/login">‹ กลับหน้าเข้าสู่ระบบ</RouterLink>
    <h1>ตรวจสอบเกียรติบัตรดีเด่น</h1>
    <form class="card stack" @submit.prevent="submit">
      <label class="field">รหัสตรวจสอบใต้ QR บนเกียรติบัตร
        <input v-model="text" class="code" maxlength="20" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" />
      </label>
      <p v-if="bad" class="err">รหัสมี 12 ตัว เช่น 7K3M-9QXA-2BCD กรุณาตรวจอีกครั้ง</p>
      <button class="btn primary" :disabled="busy">{{ busy ? "กำลังตรวจ…" : "ตรวจสอบ" }}</button>
    </form>

    <p v-if="err" class="alert bad" role="alert">{{ err }}</p>
    <section v-else-if="r" class="card result" :class="r.found ? (r.valid ? 'ok' : 'off') : 'no'" aria-live="polite">
      <template v-if="r.found">
        <h2>{{ r.valid ? "✔ เกียรติบัตรฉบับจริง" : "✕ เกียรติบัตรนี้ถูกยกเลิกแล้ว" }}</h2>
        <p>{{ r.valid ? `ออกโดย${r.school}` : `${r.school}ยกเลิกเมื่อ ${thaiDate(r.revokedAt)} ใช้เป็นหลักฐานไม่ได้` }}</p>
        <dl>
          <dt>ผู้ได้รับ</dt><dd class="who">{{ who }}</dd>
          <template v-if="detail"><dt>{{ r.kind === "organizer" ? "ตำแหน่ง" : "รายละเอียด" }}</dt><dd>{{ detail }}</dd></template>
          <dt>รางวัล</dt><dd>{{ r.title }}</dd>
          <dt>ภาคเรียน</dt><dd>{{ r.semesterLabel }}</dd>
          <dt>เลขที่</dt><dd>{{ r.certNo }}</dd>
          <dt>วันที่มอบ</dt><dd>{{ thaiDate(`${r.date}T05:00:00Z`) }}</dd>
          <dt>รหัสตรวจสอบ</dt><dd class="mono">{{ codeText(r.code) }}</dd>
        </dl>
        <p v-if="r.valid" class="alert info small">เทียบชื่อ รางวัล และเลขที่ด้านบนกับใบที่ถืออยู่ ถ้าไม่ตรงกัน แสดงว่าใบนั้นถูกแก้ไข</p>
      </template>
      <template v-else>
        <h2>ไม่พบในทะเบียน</h2>
        <p>ไม่มีเกียรติบัตรดีเด่นของ{{ r.school }}ที่ใช้รหัสนี้ กรุณาตรวจว่าพิมพ์รหัสครบและถูกต้อง ถ้าถูกต้องแล้วยังไม่พบ เกียรติบัตรนั้นไม่ได้ออกจากระบบของโรงเรียน</p>
      </template>
    </section>
    <p class="small muted">ใช้ตรวจเกียรติบัตรรางวัลดีเด่นด้านกิจกรรมของโรงเรียน ทุกคนตรวจได้โดยไม่ต้องเข้าสู่ระบบ</p>
  </main>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { call, errorText } from "../lib/api";
import { codeText, readCode } from "../lib/certQr";
import { classLabelFull, formalName } from "../lib/labels";
import { state } from "../lib/state";
import { thaiDate } from "../lib/time";

const route = useRoute();
const router = useRouter();
const text = ref("");
const r = ref(null);
const err = ref("");
const bad = ref(false);
const busy = ref(false);
const who = computed(() => (r.value.kind === "room" ? `นักเรียนชั้น${classLabelFull(r.value.classId)}` : formalName(r.value.name))); // คำนำหน้าเต็มเหมือนบนเกียรติบัตร
const detail = computed(() => {
  const c = r.value;
  if (c.kind === "student") return `นักเรียนชั้น${classLabelFull(c.classId)}`;
  if (c.kind === "room") return c.advisors.length ? `ครูที่ปรึกษา ${c.advisors.join(" และ ")}` : "";
  if (c.kind === "advisor") return `ครูที่ปรึกษาชั้น${c.rooms.map(classLabelFull).join(" และ ")}`;
  return [c.position, c.department].filter(Boolean).join(" ");
});

async function check(code) {
  busy.value = true;
  err.value = "";
  r.value = null;
  try {
    r.value = await call("verifyCertificate", { code });
  } catch (e) {
    err.value = errorText(e);
  }
  busy.value = false;
}
function submit() {
  const code = readCode(text.value);
  bad.value = !code;
  if (!code) return;
  text.value = codeText(code);
  if (route.params.code === code) check(code);
  else router.replace({ name: "verify", params: { code } });
}
watch(
  () => route.params.code,
  (v) => {
    if (!v) return;
    const code = readCode(v);
    text.value = code ? codeText(code) : String(v);
    bad.value = !code;
    if (code) check(code);
  },
  { immediate: true },
);
</script>

<style scoped>
.code { font-size: 1.3rem; font-weight: 700; letter-spacing: 0.06em; text-align: center; text-transform: uppercase; }
.code::placeholder { font-weight: 400; color: #b7b0c0; }
.result { border-left: 8px solid var(--ok); }
.result.off, .result.no { border-left-color: var(--bad); }
.result h2 { color: var(--ok); }
.result.off h2, .result.no h2 { color: var(--bad); }
dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; margin: 0 0 12px; }
dt { color: var(--muted); }
dd { margin: 0; font-weight: 600; }
.who { font-size: 1.2rem; font-weight: 700; }
</style>
