<template>
  <main class="container narrow">
    <h1>ตั้งค่าระบบ</h1>
    <p class="small muted">ทุกค่าแก้ได้ที่นี่โดยไม่ต้องแก้โค้ด · การเปลี่ยนแปลงทุกครั้งบันทึกในประวัติการใช้งานระบบ</p>
    <form v-if="s" class="stack" @submit.prevent="save">
      <section class="card stack">
        <h2>โรงเรียน</h2>
        <label class="field">ชื่อโรงเรียน<input v-model="s.schoolName" required /></label>
        <div class="grid-2">
          <label class="field">ชื่อย่อ<input v-model="s.schoolShortName" /></label>
          <label class="field">สีธีม<input v-model="s.themeColor" type="color" /></label>
        </div>
        <label class="field">ที่อยู่<input v-model="s.schoolAddress" /></label>
        <div class="row">
          <img v-if="s.logoUrl" :src="s.logoUrl" alt="โลโก้" width="64" height="64" class="logo" />
          <label class="field">โลโก้ (PNG/JPG ระบบย่อเป็น 256 px)<input type="file" accept="image/png,image/jpeg" @change="onLogo" /></label>
          <button v-if="s.logoUrl" class="btn sm" type="button" @click="s.logoUrl = ''">ลบโลโก้</button>
        </div>
      </section>

      <section class="card stack">
        <h2>การเช็กอิน</h2>
        <div class="grid-3">
          <label class="field">รอบหมุน QR (วินาที)<input v-model.number="s.qr.rotationSec" type="number" min="10" max="120" /></label>
          <label class="field">ผ่อนผันหลังหมดรอบ (วินาที)<input v-model.number="s.qr.graceSec" type="number" min="0" max="120" /></label>
          <label v-if="moduleOn('face')" class="field">เกณฑ์ใบหน้า (Euclidean)<input v-model.number="s.face.threshold" type="number" min="0.3" max="0.7" step="0.01" /></label>
          <label v-if="moduleOn('face') && moduleOn('kiosk')" class="field">เกณฑ์ใบหน้า iPad 1:N<input v-model.number="s.face.kioskThreshold" type="number" min="0.3" max="0.7" step="0.01" /></label>
          <label class="field">รัศมีเริ่มต้น (ม.)<input v-model.number="s.gps.defaultRadiusM" type="number" min="20" max="50" /></label>
          <label class="field">ความแม่นยำ GPS สูงสุด (ม.)<input v-model.number="s.gps.maxAccuracyM" type="number" min="5" max="100" /></label>
        </div>
        <h3>ช่วงเวลาเริ่มต้น (นาที)</h3>
        <div class="grid-3">
          <label class="field">เปิดเช็กอินก่อนเริ่ม<input v-model.number="s.windows.openBeforeMin" type="number" min="0" max="240" /></label>
          <label class="field">ตรงเวลาถึง +<input v-model.number="s.windows.onTimeMin" type="number" min="0" max="120" /></label>
          <label class="field">สายถึง + (ปิดเช็กอิน)<input v-model.number="s.windows.lateUntilMin" type="number" min="0" max="240" /></label>
          <label class="field">เปิดเช็กเอาต์ก่อนจบ<input v-model.number="s.windows.checkoutBeforeEndMin" type="number" min="0" max="240" /></label>
          <label class="field">ปิดเช็กเอาต์หลังจบ<input v-model.number="s.windows.checkoutAfterEndMin" type="number" min="0" max="240" /></label>
          <label class="field">ผ่านกิจกรรมเมื่ออยู่ร่วมอย่างน้อย (%)<input v-model.number="s.presence.minPercent" type="number" min="1" max="100" /></label>
        </div>
        <label class="check"><input v-model="s.presence.checkoutWindowCountsAsEnd" type="checkbox" /> เช็กเอาต์ในช่วงเวลาเช็กเอาต์ ถือว่าอยู่จนจบกิจกรรม</label>
      </section>

      <section v-if="moduleOn('requests')" class="card stack">
        <h2>ครูขอจัดกิจกรรม</h2>
        <div class="grid-3">
          <label class="field">ส่งคำขอล่วงหน้าอย่างน้อย (วันทำการ)<input v-model.number="s.requestLeadDays" type="number" min="0" max="30" required /></label>
        </div>
        <p class="small muted">ส่งช้ากว่านี้ยังส่งได้ แต่ครูต้องบอกเหตุผล · 0 = ไม่กำหนด</p>
      </section>

      <section class="card stack">
        <h2>เกณฑ์และคะแนน</h2>
        <div class="grid-3">
          <label v-for="g in 6" :key="g" class="field">ชั่วโมงเริ่มต้น ม.{{ g }}<input v-model.number="s.hoursByGrade[g]" type="number" min="0" max="200" step="0.5" /></label>
          <label class="field">เกณฑ์ผ่านปลายภาค (% ของชั่วโมงอบรม)<input v-model.number="s.passPercent" type="number" min="1" max="100" /></label>
          <label class="field">คะแนนต่อกิจกรรม<input v-model.number="s.points.perActivity" type="number" min="0" max="100" /></label>
        </div>
        <div class="grid-2">
          <fieldset>
            <legend><label class="check"><input v-model="s.points.onTimeBonus.enabled" type="checkbox" /> โบนัสตรงเวลา</label></legend>
            <label class="field">คะแนน<input v-model.number="s.points.onTimeBonus.points" type="number" min="0" max="50" /></label>
          </fieldset>
          <fieldset>
            <legend><label class="check"><input v-model="s.points.streakBonus.enabled" type="checkbox" /> โบนัสตรงเวลาต่อเนื่อง</label></legend>
            <label class="field">ทุก N ครั้ง<input v-model.number="s.points.streakBonus.streak" type="number" min="2" max="50" /></label>
            <label class="field">คะแนน<input v-model.number="s.points.streakBonus.points" type="number" min="0" max="50" /></label>
          </fieldset>
        </div>
      </section>

      <section class="card stack">
        <h2>อุปกรณ์</h2>
        <div class="grid-3">
          <label v-for="r in ['student', ...TEACHER_ROLES]" :key="r" class="field">{{ ROLE_LABEL[r] }}<input v-model.number="s.maxDevicesByRole[r]" type="number" min="1" max="10" /></label>
          <label class="field">session หมดอายุ (วัน)<input v-model.number="s.sessionTtlDays" type="number" min="1" max="90" /></label>
          <label v-if="moduleOn('kiosk')" class="field">maxKiosks<input v-model.number="s.maxKiosks" type="number" min="0" max="100" /></label>
        </div>
        <h3 v-if="moduleOn('kiosk')">iPad ส่วนกลาง</h3>
        <div v-if="moduleOn('kiosk')" class="grid-3">
          <label class="field">ความเร็วใบหน้า (คน/นาที)<input v-model.number="s.kiosk.rateFacePerMin" type="number" min="1" max="60" step="0.5" /></label>
          <label class="field">ความเร็ว QR (คน/นาที)<input v-model.number="s.kiosk.rateQrPerMin" type="number" min="1" max="60" step="0.5" /></label>
          <label class="field">kioskShare เริ่มต้น (%)<input v-model.number="s.kiosk.defaultSharePercent" type="number" min="1" max="100" /></label>
          <label class="field">เครื่องสำรอง (spare)<input v-model.number="s.kiosk.spare" type="number" min="0" max="5" /></label>
          <label class="field">ใช้ค่าเฉลี่ยจริงเมื่อครบ (กิจกรรม)<input v-model.number="s.kiosk.historyMinActivities" type="number" min="1" max="50" /></label>
          <label class="field">อัตราการใช้งานเครื่อง<input v-model.number="s.kiosk.utilization" type="number" min="0.1" max="1" step="0.05" /></label>
        </div>
      </section>

      <section v-if="moduleOn('behaviorExport')" class="card stack">
        <h2>ส่งออกคะแนนพฤติกรรม (การจับคู่คอลัมน์)</h2>
        <div class="grid-2">
          <label v-for="(label, k) in exportLabels" :key="k" class="field">{{ label }}<input v-model="s.behaviorExport.columns[k]" maxlength="60" /></label>
          <label class="field">ชื่อชีต<input v-model="s.behaviorExport.sheetName" maxlength="31" /></label>
        </div>
      </section>

      <section v-if="moduleOn('face')" class="card stack">
        <h2>ข้อความความยินยอม (PDPA)</h2>
        <p class="small muted">ใช้ทั้งหน้าความยินยอมในแอปและ<RouterLink v-if="canSwitchTo('affairs')" to="/t/consent-letter">หนังสือขออนุญาตผู้ปกครอง</RouterLink><template v-else>หนังสือขออนุญาตผู้ปกครอง (ฝ่ายกิจการนักเรียนดูแล)</template> · แต่ละรายการขึ้นต้นด้วยเลขและจุด เช่น “1. วัตถุประสงค์: …”</p>
        <label class="field">เวอร์ชัน (เปลี่ยนแล้วนักเรียนต้องยินยอมใหม่)<input v-model="s.consent.version" maxlength="20" /></label>
        <label class="field">หัวข้อ<input v-model="s.consent.title" maxlength="200" /></label>
        <label class="field">ข้อความ<textarea v-model="s.consent.text" rows="12"></textarea></label>
      </section>

      <p v-if="MODULE_IDS.some((m) => !moduleOn(m))" class="small muted">ไม่แสดงค่าของโมดูลที่ปิดอยู่ ค่าที่ตั้งไว้ยังอยู่ครบ · <RouterLink to="/t/admin/modules">โมดูลที่เปิดใช้</RouterLink></p>
      <button class="btn primary xl block" :disabled="busy">บันทึกการตั้งค่า</button>
    </form>
  </main>
</template>

<script setup>
import { onMounted, ref } from "vue";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../../firebase";
import { call, errorText } from "../../lib/api";
import { canSwitchTo, state } from "../../lib/state";
import { ROLE_LABEL, TEACHER_ROLES } from "../../lib/labels";
import { MODULE_IDS } from "../../lib/moduleList";
import { moduleOn } from "../../lib/modules";
import { toast } from "../../lib/toast";

const DEFAULTS = {
  schoolName: "โรงเรียนจุนวิทยาคม", schoolShortName: "", schoolAddress: "", logoUrl: "", logoPath: "", themeColor: "#5b2a86",
  qr: { rotationSec: 20, graceSec: 40 }, face: { threshold: 0.5, kioskThreshold: 0.45 }, gps: { maxAccuracyM: 30, defaultRadiusM: 30 },
  windows: { openBeforeMin: 30, onTimeMin: 10, lateUntilMin: 30, checkoutBeforeEndMin: 15, checkoutAfterEndMin: 30 },
  presence: { minPercent: 80, checkoutWindowCountsAsEnd: true }, hoursByGrade: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 },
  passPercent: 80, riskMarginHours: 1, requestLeadDays: 3,
  points: { perActivity: 5, onTimeBonus: { enabled: false, points: 1 }, streakBonus: { enabled: false, streak: 3, points: 3 } },
  maxDevicesByRole: { student: 1, homeroom: 2, activity_owner: 2, affairs: 3, executive: 3, admin: 3 }, sessionTtlDays: 7, maxKiosks: 10,
  kiosk: { rateFacePerMin: 8, rateQrPerMin: 12, defaultSharePercent: 10, spare: 1, historyMinActivities: 5, utilization: 0.8 },
  behaviorExport: { columns: { studentId: "รหัสนักเรียน", fullName: "ชื่อ-สกุล", classLabel: "ชั้น", number: "เลขที่", points: "คะแนน", detail: "รายการ", dateRange: "ช่วงวันที่" }, sheetName: "คะแนนพฤติกรรม" },
  consent: { version: "1.0", title: "", text: "" },
};
const exportLabels = { studentId: "รหัสนักเรียน", fullName: "ชื่อ-สกุล", classLabel: "ชั้น", number: "เลขที่", points: "คะแนน", detail: "รายการ", dateRange: "ช่วงวันที่" };

const s = ref(null);
const busy = ref(false);

function merge(base, v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v ?? base;
  const out = { ...base };
  for (const [k, x] of Object.entries(v)) out[k] = base?.[k] && typeof base[k] === "object" && !Array.isArray(base[k]) ? merge(base[k], x) : x;
  return out;
}

async function onLogo(ev) {
  const file = ev.target.files?.[0];
  if (!file) return;
  const img = new Image();
  img.src = URL.createObjectURL(file);
  await img.decode();
  const size = 256;
  const c = document.createElement("canvas");
  const scale = Math.min(size / img.width, size / img.height, 1);
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  s.value.logoUrl = c.toDataURL("image/png");
  URL.revokeObjectURL(img.src);
}

async function save() {
  busy.value = true;
  try {
    const r = await call("saveSettings", { settings: s.value });
    Object.assign(state.publicSettings, { schoolName: s.value.schoolName, logoUrl: s.value.logoUrl, themeColor: s.value.themeColor });
    toast(r.consentChanged ? "บันทึกแล้ว — นักเรียนทุกคนจะถูกขอความยินยอมใหม่" : "บันทึกการตั้งค่าแล้ว", "ok", 6000);
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = false;
}

onMounted(async () => {
  const snap = await getDoc(doc(db, "settings/app"));
  s.value = merge(structuredClone(DEFAULTS), snap.exists() ? snap.data() : {});
});
</script>

<style scoped>
.logo { border-radius: 12px; border: 1px solid var(--line); object-fit: contain; }
fieldset legend .check { font-weight: 700; }
</style>
