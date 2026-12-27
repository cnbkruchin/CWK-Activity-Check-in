<template>
  <main class="container wide">
    <h1>หนังสือขออนุญาตผู้ปกครอง</h1>
    <p class="muted small">ขออนุญาตจัดเก็บข้อมูลใบหน้าของนักเรียน · หน้า 1 บันทึกข้อความ · หน้า 2 แบบแสดงความยินยอมให้ผู้ปกครองลงนามส่งคืน</p>

    <div v-if="letter" class="cols">
      <div class="preview">
        <template v-if="pages.length">
          <div class="tabs">
            <button v-for="(p, i) in pages" :key="i" type="button" :class="{ active: i === pageNo }" @click="pageNo = i">{{ i === pages.length - 1 ? "แบบแสดงความยินยอม" : `บันทึกข้อความ${pages.length > 2 ? ` หน้า ${i + 1}` : ""}` }}</button>
          </div>
          <PaperPreview :page="pages[Math.min(pageNo, pages.length - 1)]" label="ตัวอย่างหนังสือขออนุญาตผู้ปกครอง">
            <g v-if="!garuda && pageNo === 0">
              <rect :x="KRUT.x" :y="KRUT.y" :width="KRUT.h * 0.92" :height="KRUT.h" fill="#fff4e0" stroke="#b7791f" stroke-width="0.8" stroke-dasharray="3 2" />
              <text :x="KRUT.x + KRUT.h * 0.46" :y="KRUT.y + KRUT.h * 0.58" font-size="10" text-anchor="middle" fill="#8a5a10">ตราครุฑ</text>
            </g>
          </PaperPreview>
          <p class="small muted">ภาพนี้ตรงกับไฟล์ PDF ที่พิมพ์</p>
        </template>
        <p v-else-if="err" class="alert bad">{{ err }}</p>
        <p v-else class="center"><span class="spinner dark"></span></p>
      </div>

      <div>
        <section class="card stack">
          <h2>พิมพ์หนังสือ</h2>
          <label class="field">ห้อง
            <select v-model="classId"><option value="">ฟอร์มเปล่า (กรอกชื่อด้วยมือ)</option><option v-for="c in classIds" :key="c" :value="c">{{ classLabel(c) }}</option></select>
          </label>
          <template v-if="classId">
            <label class="check"><input v-model="onlyMissing" type="checkbox" /> เฉพาะนักเรียนที่ยังไม่ได้ให้ความยินยอมในระบบ</label>
            <label v-if="targets.length" class="field">ดูตัวอย่างของ
              <select v-model="studentId"><option v-for="s in targets" :key="s.studentId" :value="s.studentId">{{ s.number }}. {{ s.fullName }}</option></select>
            </label>
            <p v-else-if="!loading" class="alert ok small">{{ students.length ? "นักเรียนห้องนี้ให้ความยินยอมครบแล้ว" : "ห้องนี้ยังไม่มีนักเรียน" }}</p>
          </template>
          <button class="btn primary block" type="button" :disabled="busy || !pages.length || dirty || (!!classId && !targets.length)" @click="print">
            {{ busy ? "กำลังสร้าง PDF…" : loading ? "กำลังโหลดรายชื่อ…" : classId ? `ดาวน์โหลด PDF ${targets.length} คน` : "ดาวน์โหลดฟอร์มเปล่า (PDF)" }}
          </button>
          <p v-if="!garuda" class="alert warn small">ยังไม่มีตราครุฑ หนังสือที่พิมพ์จะเว้นช่องว่างไว้ {{ canEdit ? "อัปโหลดได้ในส่วน “ข้อความในหนังสือ” ด้านล่าง (ครั้งเดียว)" : "กรุณาแจ้งฝ่ายกิจการนักเรียนให้อัปโหลด" }}</p>
          <p v-if="dirty" class="small warn-text">บันทึกข้อความที่แก้ไขก่อนพิมพ์</p>
          <p class="small muted">แนะนำพิมพ์หน้า-หลังในแผ่นเดียว ชื่อ ชั้น เลขที่ และรหัสนักเรียนเติมให้อัตโนมัติ</p>
        </section>

        <form v-if="canEdit" class="card stack" @submit.prevent="save">
          <h2>ข้อความในหนังสือ</h2>
          <div class="row emblem">
            <img v-if="garuda" :src="garuda.src" alt="ตราครุฑที่ใช้อยู่" height="56" />
            <label class="btn" :class="{ disabled: busy }">{{ garuda ? "เปลี่ยนตราครุฑ" : "อัปโหลดตราครุฑ" }} (PNG/JPG/SVG)
              <input class="file" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" @change="onEmblem" />
            </label>
            <span class="small muted">ระบบตัดขอบขาวและจัดความสูง 1.5 ซม. ตามแบบให้</span>
          </div>
          <label class="field">ส่วนราชการ<input v-model="letter.department" maxlength="150" required /></label>
          <div class="grid-2">
            <label class="field">โทร.<input v-model="letter.phone" maxlength="60" placeholder="เว้นว่างได้" /></label>
            <label class="field">ที่ (เลขที่หนังสือ)<input v-model="letter.docNo" maxlength="60" placeholder="เว้นว่างไว้เขียนเอง" /></label>
          </div>
          <label class="field">วันที่ในหนังสือ (เว้นว่าง = วันที่พิมพ์)<input v-model="letter.date" type="date" /></label>
          <label class="field">เรื่อง<textarea v-model="letter.subject" rows="2" maxlength="200" required></textarea></label>
          <label class="field">ย่อหน้าเปิด<textarea v-model="letter.opening" rows="7" maxlength="2000" required></textarea></label>
          <p class="small muted">
            รายการวัตถุประสงค์ ข้อมูลที่เก็บ ระยะเวลา ผู้เข้าถึง และสิทธิ์ ใช้ข้อความเดียวกับหน้าความยินยอมในแอป
            <RouterLink v-if="canSwitchTo('admin')" to="/t/admin/settings">แก้ไขที่หน้าตั้งค่า</RouterLink><template v-else>(ผู้ดูแลระบบแก้ได้ที่หน้าตั้งค่า)</template>
          </p>
          <label class="field">ย่อหน้าปิด<textarea v-model="letter.closing" rows="4" maxlength="1000" required></textarea></label>
          <label class="field">ชื่อผู้ลงนาม<input v-model="letter.signerName" maxlength="120" placeholder="เช่น นายสมชาย ใจดี (เว้นว่าง = เส้นประ)" /></label>
          <label class="field">ตำแหน่งผู้ลงนาม<textarea v-model="letter.signerPosition" rows="2" maxlength="200" required></textarea></label>
          <fieldset class="stack">
            <legend>ลายเซ็นผู้ลงนาม</legend>
            <div class="row emblem">
              <img v-if="signature" :src="signature.src" alt="ลายเซ็นที่ใช้อยู่" class="sign" />
              <label class="btn" :class="{ disabled: busy }">{{ signature ? "เปลี่ยนลายเซ็น" : "อัปโหลดลายเซ็น" }} (JPG/PNG)
                <input class="file" type="file" accept="image/png,image/jpeg,image/webp" @change="onSignature" />
              </label>
              <button v-if="signature" class="btn ghost sm" type="button" :disabled="busy" @click="setSignature(null)">เอาออก</button>
            </div>
            <p v-if="signature && !letter.signerName.trim()" class="alert warn small">กรอกชื่อผู้ลงนามให้ตรงกับลายเซ็นก่อนบันทึก</p>
            <p v-else-if="signerChanged" class="alert warn small">เปลี่ยนชื่อผู้ลงนามแล้ว แต่ยังใช้ลายเซ็นเดิม หากเป็นคนละคนให้เปลี่ยนหรือเอาลายเซ็นออก</p>
            <p class="small muted">เซ็นด้วยปากกาสีเข้มบนกระดาษขาวแล้วถ่ายรูปหรือสแกน ระบบลบพื้นหลังและจัดขนาดให้ · ใช้ได้เมื่อเจ้าของลายเซ็นอนุญาต · ฉบับที่นักเรียนพิมพ์เองจากแอปไม่มีลายเซ็น เพื่อไม่ให้นำภาพลายเซ็นไปใช้ต่อ</p>
          </fieldset>
          <label class="check"><input v-model="letter.thaiDigits" type="checkbox" /> ใช้เลขไทย (๑ ๒ ๓)</label>
          <button class="btn primary block" :disabled="busy || !dirty">{{ dirty ? "บันทึกข้อความ" : "บันทึกแล้ว" }}</button>
          <button class="btn sm" type="button" :disabled="busy" @click="resetText">ใช้ข้อความมาตรฐาน</button>
        </form>
      </div>
    </div>
    <p v-else-if="err" class="alert bad">{{ err }}</p>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import PaperPreview from "../../components/PaperPreview.vue";
import { buildConsentLetter, DEFAULT_LETTER, KRUT } from "../../lib/consentLetter";
import { loadConsentLetter, readEmblem, readSignature } from "../../lib/paperAssets";
import { loadPaperFont } from "../../lib/paper";
import { loadClasses, studentsOfClasses } from "../../lib/data";
import { call, errorText } from "../../lib/api";
import { classLabel } from "../../lib/labels";
import { canSwitchTo, hasRole, state } from "../../lib/state";
import { confirmBox } from "../../lib/dialog";
import { toast } from "../../lib/toast";

const canEdit = computed(() => hasRole("affairs"));
const letter = ref(null);
const saved = ref("");
const measure = shallowRef(null);
const garuda = shallowRef(null); // { src, w, h }
const newGaruda = ref(false); // เลือกไฟล์ใหม่แล้วยังไม่บันทึก
const signature = shallowRef(null); // { src, w, h }
const savedSignature = ref(""); // ภาพที่บันทึกไว้บนเซิร์ฟเวอร์ ("" = ไม่มี)
const newSignature = computed(() => (signature.value?.src ?? "") !== savedSignature.value);
const signerChanged = computed(() => !!signature.value && !newSignature.value && letter.value.signerName.trim() !== JSON.parse(saved.value).signerName.trim());
const classes = ref([]);
const classId = ref("");
const students = ref([]);
const studentId = ref("");
const onlyMissing = ref(false);
const pageNo = ref(0);
const loading = ref(false);
const busy = ref(false);
const err = ref("");

const consent = computed(() => state.settings?.consent ?? { version: "1.0", text: "" });
const classIds = computed(() => (canEdit.value ? classes.value.map((c) => c.id) : state.teacher?.homeroomClasses ?? []));
const consented = (s) => !!s.consent && !s.consent.declined && !s.consent.withdrawnAt && s.consent.version === consent.value.version;
const targets = computed(() => students.value.filter((s) => !onlyMissing.value || !consented(s)));
const dirty = computed(() => !!letter.value && (newGaruda.value || newSignature.value || JSON.stringify(letter.value) !== saved.value));
const build = (student) =>
  buildConsentLetter({ letter: letter.value, consent: consent.value, student, schoolName: state.publicSettings.schoolName, date: letter.value.date || Date.now() }, { measure: measure.value, garuda: garuda.value, signature: signature.value });
const pages = computed(() => (letter.value && measure.value ? build(classId.value ? targets.value.find((s) => s.studentId === studentId.value) ?? targets.value[0] ?? null : null) : []));

watch(targets, (list) => {
  if (!list.some((s) => s.studentId === studentId.value)) studentId.value = list[0]?.studentId ?? "";
});
watch(classId, async (c) => {
  students.value = [];
  if (!c) return;
  loading.value = true;
  try {
    const list = await studentsOfClasses([c]);
    if (classId.value === c) students.value = list;
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loading.value = false;
});

async function save() {
  busy.value = true;
  try {
    const sign = signature.value?.src ?? "";
    const r = await call("saveConsentLetter", { letter: letter.value, ...(newGaruda.value ? { garuda: garuda.value.src } : {}), ...(newSignature.value ? { signature: sign } : {}) });
    newGaruda.value = false;
    saved.value = JSON.stringify(letter.value);
    // เซิร์ฟเวอร์รุ่นก่อนไม่รู้จักลายเซ็นและไม่ตอบกลับค่านี้ → ห้ามแจ้งว่าบันทึกแล้ว
    if (newSignature.value && r.signature !== !!sign) toast("บันทึกข้อความแล้ว แต่ยังบันทึกลายเซ็นไม่ได้ ผู้ดูแลระบบต้องรันคำสั่งติดตั้งบน Cloud Shell เพื่ออัปเดตเซิร์ฟเวอร์ก่อน", "warn", 12_000);
    else {
      savedSignature.value = sign;
      toast("บันทึกหนังสือแล้ว", "ok");
    }
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = false;
}

async function onEmblem(ev) {
  const file = ev.target.files?.[0];
  ev.target.value = "";
  if (!file) return;
  try {
    garuda.value = await readEmblem(file);
    newGaruda.value = true;
    pageNo.value = 0;
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
}

/** แสดงหน้าที่มีลายเซ็น (หน้าสุดท้ายของบันทึกข้อความ) */
function setSignature(img) {
  signature.value = img;
  pageNo.value = Math.max(0, pages.value.length - 2);
}
async function onSignature(ev) {
  const file = ev.target.files?.[0];
  ev.target.value = "";
  if (!file) return;
  try {
    setSignature(await readSignature(file));
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
}

async function resetText() {
  if (await confirmBox("เรื่อง ย่อหน้าเปิด และย่อหน้าปิด จะกลับเป็นข้อความมาตรฐาน", { title: "ใช้ข้อความมาตรฐาน?", okText: "เปลี่ยน" })) {
    const { subject, opening, closing } = DEFAULT_LETTER;
    Object.assign(letter.value, { subject, opening, closing });
  }
}

async function print() {
  busy.value = true;
  try {
    const { papersPdf } = await import("../../lib/reports");
    const list = classId.value ? targets.value.flatMap(build) : build(null);
    await papersPdf(list, `หนังสือขออนุญาตผู้ปกครอง${classId.value ? `-${classLabel(classId.value).replace("/", "-")}` : ""}.pdf`);
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = false;
}

const beforeUnload = (e) => dirty.value && e.preventDefault();
onBeforeRouteLeave(() => !dirty.value || confirmBox("ข้อความที่แก้ไขยังไม่ได้บันทึก", { title: "ออกโดยไม่บันทึก?", okText: "ทิ้งการแก้ไข", danger: true }));
onMounted(async () => {
  window.addEventListener("beforeunload", beforeUnload);
  try {
    const [doc, font, list] = await Promise.all([loadConsentLetter(), loadPaperFont(), canEdit.value ? loadClasses() : []]);
    [letter.value, garuda.value, signature.value, measure.value, classes.value] = [doc.letter, doc.garuda, doc.signature, font, list];
    savedSignature.value = doc.signature?.src ?? "";
    saved.value = JSON.stringify(letter.value);
  } catch (e) {
    err.value = errorText(e);
  }
});
onBeforeUnmount(() => window.removeEventListener("beforeunload", beforeUnload));
</script>

<style scoped>
.wide { max-width: 1240px; }
.cols { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 960px) {
  .cols { grid-template-columns: minmax(0, 1.3fr) minmax(360px, 1fr); align-items: start; }
  .preview { position: sticky; top: calc(var(--header-h, 100px) + 12px); }
}
.emblem img { background: #fff; border: 1px solid var(--line); border-radius: 6px; padding: 4px; }
.emblem .sign { height: 64px; max-width: 220px; object-fit: contain; }
.file { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; opacity: 0; }
.btn.disabled { opacity: 0.55; pointer-events: none; }
.btn:focus-within { outline: 3px solid color-mix(in srgb, var(--primary) 35%, transparent); }
.warn-text { color: var(--warn); font-weight: 600; }
</style>
