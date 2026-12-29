<template>
  <main class="container wide">
    <header class="page-head">
      <div>
        <h1>ทะเบียนคุมเกียรติบัตรดีเด่น</h1>
        <p class="muted small">ลงทะเบียนให้เองทุกใบที่อนุมัติ แก้หรือลบไม่ได้ ใบที่ยกเลิกยังอยู่ในทะเบียน</p>
      </div>
      <div class="row">
        <select v-if="years.length" v-model.number="year" class="year" aria-label="ปีการศึกษา"><option v-for="y in years" :key="y" :value="y">ปี {{ y }}</option></select>
        <button class="btn" type="button" :disabled="!shown.length || !!busy" @click="xlsx">Excel</button>
        <button class="btn" type="button" :disabled="!shown.length || !!busy" @click="pdf">{{ busy === "pdf" ? "กำลังสร้างไฟล์…" : "PDF" }}</button>
      </div>
    </header>

    <BackendNotice v-if="serverVersion !== undefined && !followUpReady" need="1.14.0" />
    <template v-else>
      <p v-if="busy === 'sync'" class="alert info">กำลังนำเกียรติบัตรที่ออกก่อนหน้านี้เข้าทะเบียน…</p>
      <p v-if="missing && !busy" class="alert warn">มีเกียรติบัตรที่ออกก่อนใช้ทะเบียน {{ missing }} ใบ ให้ฝ่ายกิจการนักเรียนเปิดหน้านี้ ระบบจะลงทะเบียนให้</p>
      <section class="card">
        <div class="row">
          <input v-model.trim="find" class="find" type="search" placeholder="ค้นหาเลขที่ ชื่อ ห้อง หรือรหัสตรวจสอบ" aria-label="ค้นหา" />
          <select v-model="kind" class="year" aria-label="ประเภท"><option value="">ทุกประเภท</option><option v-for="k in KINDS" :key="k" :value="k">{{ AWARD_LABEL[k] }}</option></select>
          <select v-model="status" class="year" aria-label="สถานะ"><option value="">ทุกสถานะ</option><option v-for="(v, k) in STATUS" :key="k" :value="k">{{ v }}</option></select>
        </div>
        <div v-if="loading" class="skeleton tall"></div>
        <template v-else>
          <p class="small muted">{{ countText(shown) }}</p>
          <p v-if="!shown.length" class="muted">{{ rows.length ? "ไม่พบรายการที่ค้นหา" : "ยังไม่มีเกียรติบัตรในทะเบียน รายการเพิ่มเองเมื่ออนุมัติรางวัล" }}</p>
          <div v-else class="table-wrap">
            <table>
              <thead><tr><th>เลขที่</th><th>ผู้รับ</th><th>รางวัล</th><th>วันที่มอบ</th><th>ผู้อนุมัติ</th><th>รหัสตรวจสอบ</th><th>สถานะ</th></tr></thead>
              <tbody>
                <tr v-for="r in shown.slice(0, limit)" :key="r.code">
                  <td class="nowrap"><strong>{{ r.certNo }}</strong></td>
                  <td class="who"><strong>{{ r.name }}</strong><div class="small muted">{{ awardNote(r) }}</div></td>
                  <td class="small">{{ r.title }}<div class="muted">{{ r.semesterLabel }}</div></td>
                  <td class="small nowrap">{{ thaiDateShort(`${r.date}T05:00:00Z`) }}</td>
                  <td class="small">{{ r.approvedByName }}</td>
                  <td class="nowrap"><RouterLink class="mono small" :to="`/verify/${r.code}`">{{ codeText(r.code) }}</RouterLink><div class="small muted">ออกไฟล์ {{ r.prints ?? 0 }} ครั้ง</div></td>
                  <td>
                    <span class="badge" :class="r.status === 'valid' ? 'ok' : 'bad'">{{ STATUS[r.status] }}</span>
                    <div v-if="r.status === 'revoked'" class="small">{{ thaiDateShort(r.revokedAt) }} โดย {{ r.revokedByName }}<br />{{ r.revokeReason }}</div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <button v-if="shown.length > limit" class="btn block" type="button" @click="limit += 200">แสดงเพิ่ม (อีก {{ (shown.length - limit).toLocaleString("th-TH") }} ใบ)</button>
        </template>
      </section>
    </template>
  </main>
</template>

<script setup>
import BackendNotice from "../../components/BackendNotice.vue";
import { computed, ref, shallowRef, watch } from "vue";
import { collection, getDocs } from "firebase/firestore";
import { db } from "../../firebase";
import { call, errorText } from "../../lib/api";
import { followUpReady } from "../../lib/awardFiles";
import { AWARD_LABEL, awardNote, KINDS } from "../../lib/awards";
import { codeText } from "../../lib/certQr";
import { COLUMNS, countText, filterRegister, registerSheet, STATUS } from "../../lib/register";
import { hasRole } from "../../lib/state";
import { thaiDateShort } from "../../lib/time";
import { toast } from "../../lib/toast";
import { serverVersion } from "../../lib/version";

const rows = shallowRef([]);
const missing = ref(0);
const loading = ref(true);
const busy = ref("");
const year = ref(null);
const find = ref("");
const kind = ref("");
const status = ref("");
const limit = ref(200);
const years = computed(() => [...new Set(rows.value.map((r) => r.year))].sort((a, b) => b - a));
const inYear = computed(() => rows.value.filter((r) => r.year === year.value));
const shown = computed(() => filterRegister(inYear.value, { find: find.value, kind: kind.value, status: status.value }));
watch([find, kind, status, year], () => (limit.value = 200));

const all = async (name) => (await getDocs(collection(db, name))).docs.map((d) => d.data());
async function read() {
  const [register, awards] = await Promise.all([all("certRegister"), all("awards")]);
  rows.value = register;
  missing.value = awards.filter((a) => !a.code).length;
  if (!years.value.includes(year.value)) year.value = years.value[0] ?? null;
}
async function load() {
  if (!followUpReady.value) return;
  try {
    await read();
    if (missing.value && hasRole("affairs")) {
      busy.value = "sync";
      const { added } = await call("syncCertRegister", {}, { timeout: 300_000 });
      await read();
      toast(`นำเกียรติบัตรที่ออกก่อนหน้านี้เข้าทะเบียนแล้ว ${added} ใบ`, "ok", 6000);
    }
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = "";
  loading.value = false;
}
watch(followUpReady, load, { immediate: true });

async function xlsx() {
  const { saveXlsx } = await import("../../lib/reports");
  await saveXlsx([registerSheet(shown.value, year.value)], `ทะเบียนคุมเกียรติบัตร-${year.value}.xlsx`).catch((e) => toast(errorText(e), "bad"));
}
async function pdf() {
  busy.value = "pdf";
  try {
    const { certRegisterPdf } = await import("../../lib/reports");
    await certRegisterPdf(shown.value, { year: year.value, columns: COLUMNS, summary: countText(shown.value) });
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = "";
}
</script>

<style scoped>
.wide { max-width: 1240px; }
.year { width: auto; }
.find { flex: 1 1 260px; width: auto; }
.nowrap { white-space: nowrap; }
.who { min-width: 170px; }
.row + p { margin-top: 12px; }
</style>
