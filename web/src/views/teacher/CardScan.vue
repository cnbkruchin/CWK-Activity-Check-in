<template>
  <main class="container narrow">
    <div class="row between">
      <RouterLink class="btn sm" :to="`/t/activities/${id}`">← กลับ</RouterLink>
      <div class="tabs">
        <button :class="{ active: kind === 'in' }" type="button" @click="kind = 'in'">เช็กอิน</button>
        <button :class="{ active: kind === 'out' }" type="button" @click="kind = 'out'">เช็กเอาต์</button>
      </div>
    </div>
    <h1>สแกนบัตรนักเรียน (รูปแบบ C)</h1>
    <QrScanner hint="เล็ง QR บนบัตรนักเรียน" @decode="onScan" />

    <section v-if="last" class="card result" :class="last.ok ? 'okc' : 'badc'">
      <div class="row">
        <img v-if="thumb" :src="thumb" alt="ภาพใบหน้าที่ลงทะเบียน" class="thumb" />
        <div>
          <strong class="big">{{ last.name || "-" }}</strong><br />
          <span v-if="last.classLabel">{{ last.classLabel }} เลขที่ {{ last.number }}</span>
          <p :class="last.ok ? 'ok-text' : 'err'">{{ last.message }}</p>
          <p v-if="last.ok" class="small muted">ตรวจดูว่าใบหน้าตรงกับนักเรียนที่ยื่นบัตร</p>
        </div>
      </div>
    </section>
    <ul class="small log">
      <li v-for="(x, i) in log" :key="i">{{ x }}</li>
    </ul>
  </main>
</template>

<script setup>
import { ref } from "vue";
import { useRoute } from "vue-router";
import { getDownloadURL, ref as sref } from "firebase/storage";
import { storage } from "../../lib/storage";
import QrScanner from "../../components/QrScanner.vue";
import { call, errorText } from "../../lib/api";
import { thaiTime } from "../../lib/time";
import { warm } from "../../lib/prepare";

const route = useRoute();
const id = route.params.id;
const kind = ref("in");
const last = ref(null);
const thumb = ref("");
const log = ref([]);
let busy = false;
warm("teacherCheckIn");

/** รูปตามมาทีหลัง ไม่ต้องรอรูปจึงสแกนคนถัดไปได้ */
async function showThumb(sid, shown) {
  const url = await getDownloadURL(sref(storage, `faces/${sid}/thumb.jpg`)).catch(() => "");
  if (last.value === shown) thumb.value = url;
}

async function onScan(text) {
  if (busy) return;
  busy = true;
  thumb.value = "";
  try {
    const r = await call("teacherCheckIn", { activityId: id, kind: kind.value, cardToken: text });
    last.value = { ok: true, name: r.student.name, classLabel: r.student.classLabel, number: r.student.number, message: r.message };
    log.value.unshift(`${thaiTime(Date.now())} ✔ ${r.student.name}: ${r.message}`);
    if (r.student.hasThumb) showThumb(r.student.studentId, last.value);
    navigator.vibrate?.(80);
  } catch (e) {
    last.value = { ok: false, message: errorText(e) };
    log.value.unshift(`${thaiTime(Date.now())} ✖ ${errorText(e)}`);
    navigator.vibrate?.([60, 60, 60]);
  } finally {
    setTimeout(() => (busy = false), 1200);
  }
}
</script>

<style scoped>
.result { margin-top: 12px; }
.okc { border: 3px solid var(--ok); }
.badc { border: 3px solid var(--bad); }
.thumb { width: 110px; height: 110px; border-radius: 12px; object-fit: cover; }
.log { max-height: 200px; overflow: auto; padding-left: 18px; }
</style>
