<template>
  <main class="container wide">
    <div class="row between">
      <h1>ออกแบบเกียรติบัตร</h1>
      <RouterLink class="btn sm" to="/t/reports?tab=cert">พิมพ์เกียรติบัตรผู้ผ่าน</RouterLink>
    </div>

    <section class="card row">
      <label class="field grow">แบบที่บันทึกไว้
        <select :value="id" :disabled="busy" @change="pick($event.target.value)">
          <option v-if="!id" value="">{{ templates.length ? "แบบใหม่ (ยังไม่บันทึก)" : "แบบมาตรฐาน (ยังไม่บันทึก)" }}</option>
          <option v-for="t in templates" :key="t.id" :value="t.id">{{ t.name }}{{ isAwardTemplate(t) ? " (รางวัล)" : t.isDefault ? " (แบบหลัก)" : "" }}</option>
        </select>
      </label>
      <button class="btn sm" type="button" :disabled="busy" @click="createNew()">+ แบบใหม่</button>
      <button class="btn sm" type="button" :disabled="busy" @click="createNew(true)">+ แบบรางวัล</button>
      <button v-if="id" class="btn sm" type="button" :disabled="busy" @click="duplicate">ทำสำเนา</button>
      <button v-if="id" class="btn sm danger" type="button" :disabled="busy" @click="remove">ลบแบบนี้</button>
    </section>

    <div v-if="tpl" class="cols">
      <div class="preview">
        <PaperPreview v-if="page" ref="paper" :page="page" :class="{ portrait: tpl.orientation === 'portrait' }" label="ตัวอย่างเกียรติบัตร">
          <line v-if="snapped" :x1="page.w / 2" y1="0" :x2="page.w / 2" :y2="page.h" stroke="#2b6cb0" stroke-width="0.8" stroke-dasharray="4 3" />
          <g v-for="b in tpl.blocks.filter((x) => page.boxes[x.id])" :key="b.id">
            <rect
              class="hit" :class="{ on: b.id === selected }"
              :x="page.boxes[b.id].x" :y="page.boxes[b.id].y" :width="page.boxes[b.id].w" :height="page.boxes[b.id].h"
              tabindex="0" role="button" :aria-label="`${blockName(b)} ลากหรือกดลูกศรเพื่อย้าย`"
              @pointerdown="dragStart($event, b, 'move')" @pointermove="dragMove" @pointerup="dragEnd" @pointercancel="dragEnd"
              @focus="selected = b.id" @keydown="nudge($event, b)"
            />
            <circle
              v-if="b.id === selected" class="handle" :cx="page.boxes[b.id].x + page.boxes[b.id].w" :cy="page.boxes[b.id].y + page.boxes[b.id].h / 2" r="8"
              @pointerdown="dragStart($event, b, 'width')" @pointermove="dragMove" @pointerup="dragEnd" @pointercancel="dragEnd"
            />
          </g>
        </PaperPreview>
        <p v-else-if="err" class="alert bad">{{ err }}</p>
        <p v-else class="center"><span class="spinner dark"></span></p>
        <p class="small muted">แตะข้อความบนภาพเพื่อเลือก แล้วลากไปวาง · ลากจุดด้านขวาเพื่อปรับความกว้าง · ภาพนี้ตรงกับไฟล์ PDF ที่พิมพ์</p>
        <label class="check"><input v-model="longName" type="checkbox" /> ลองดูกับชื่อที่ยาวมาก</label>
      </div>

      <div>
        <section class="card stack">
          <h2>ภาพฟอร์ม</h2>
          <div class="forms">
            <button v-for="(label, key) in BACKGROUNDS" :key="key" type="button" class="form" :class="{ on: tpl.background.kind === 'builtin' && tpl.background.key === key }" @click="useBuiltin(key)">
              <img :src="thumb(key)" alt="" /><span>{{ label }}</span>
            </button>
            <button v-if="image" type="button" class="form" :class="{ on: tpl.background.kind === 'image' }" @click="tpl.background.kind = 'image'">
              <img :src="image.src" alt="" /><span>ภาพของโรงเรียน</span>
            </button>
          </div>
          <label class="btn" :class="{ disabled: busy }">{{ image ? "เปลี่ยนภาพฟอร์ม" : "อัปโหลดภาพฟอร์มของโรงเรียน" }} (JPG/PNG)
            <input class="file" type="file" accept="image/png,image/jpeg,image/webp" @change="onFile" />
          </label>
          <p v-if="tpl.background.kind === 'image'" class="small muted">ถ้าภาพมีข้อความหรือโลโก้อยู่แล้ว ให้ปิดรายการที่ซ้ำด้านล่าง</p>
          <p v-if="image?.lowRes && tpl.background.kind === 'image'" class="alert warn small">ภาพมีความละเอียดต่ำ พิมพ์แล้วอาจไม่คมชัด ควรกว้างอย่างน้อย 1,600 พิกเซล</p>
          <label v-if="tpl.background.kind === 'image' && ratioDiffers" class="field">ภาพมีสัดส่วนไม่ตรงกับ A4
            <select v-model="tpl.background.fit"><option value="stretch">ขยายให้เต็มหน้า</option><option value="contain">คงสัดส่วนเดิม (มีขอบขาว)</option></select>
          </label>
          <label class="field">แนวกระดาษ
            <select :value="tpl.orientation" @change="rotate($event.target.value)"><option value="landscape">แนวนอน</option><option value="portrait">แนวตั้ง</option></select>
          </label>
        </section>

        <section class="card stack">
          <h2>ข้อความบนเกียรติบัตร</h2>
          <ul class="blocks">
            <li v-for="b in tpl.blocks" :key="b.id" :class="{ on: b.id === selected }">
              <input v-model="b.visible" type="checkbox" :disabled="b.kind === 'qr'" :aria-label="`แสดง ${blockName(b)}`" />
              <button type="button" @click="selected = b.id">{{ blockName(b) }}<span v-if="b.kind === 'logo' && assets && !assets.logo" class="small muted"> (ยังไม่ได้ตั้ง)</span></button>
            </li>
          </ul>
          <div class="row">
            <button class="btn sm" type="button" :disabled="tpl.blocks.length >= 20" @click="addBlock">+ เพิ่มข้อความ</button>
            <label v-if="signsReady" class="btn sm" :class="{ disabled: busy || tpl.blocks.length >= 20 || signCount >= 3 }">+ เพิ่มลายเซ็น
              <input class="file" type="file" accept="image/png,image/jpeg,image/webp" @change="addSign" />
            </label>
            <button v-if="award && followUpReady && !tpl.blocks.some((b) => b.kind === 'qr')" class="btn sm" type="button" :disabled="tpl.blocks.length >= 20 || !page" @click="placeQr">ย้าย QR ตรวจสอบ</button>
          </div>
          <p v-if="award && followUpReady" class="small muted">เกียรติบัตรดีเด่นทุกใบมี QR และรหัสตรวจสอบ ระบบหาที่ว่างวางให้เอง หรือกำหนดตำแหน่งเองก็ได้</p>
          <p v-if="signCount" class="small muted">ภาพลายเซ็นเก็บแยกจากแบบ อ่านได้เฉพาะฝ่ายกิจการนักเรียนและผู้ดูแลระบบ ผู้รับรางวัลเห็นบนเกียรติบัตรของตนเท่านั้น</p>

          <fieldset v-if="sel" class="stack">
            <legend>{{ { logo: "โลโก้โรงเรียน", sign: "ภาพลายเซ็น", qr: "QR ตรวจสอบ" }[sel.kind] ?? "แก้ไขข้อความที่เลือก" }}</legend>
            <p v-if="sel.kind === 'logo'" class="small muted">{{ assets?.logo ? "ใช้โลโก้จากหน้าตั้งค่าระบบ" : "ยังไม่ได้ตั้งโลโก้ ผู้ดูแลระบบเพิ่มได้ที่หน้าตั้งค่าระบบ" }}</p>
            <p v-else-if="sel.kind === 'qr'" class="small muted">ลากไปวางบนพื้นที่ว่าง · ไม่ควรเล็กกว่า 2 ซม. เพราะสแกนจากกระดาษได้ยาก · ลบแล้วระบบวางให้อัตโนมัติเหมือนเดิม</p>
            <template v-else-if="sel.kind === 'sign'">
              <p class="small muted">ลากวางเหนือเส้นลงนาม · ลากจุดด้านขวาเพื่อปรับขนาด</p>
              <label class="btn sm" :class="{ disabled: busy }">เปลี่ยนภาพลายเซ็น
                <input class="file" type="file" accept="image/png,image/jpeg,image/webp" @change="changeSign($event, sel.id)" />
              </label>
              <p v-if="!signs[sel.id]" class="alert warn small">ยังไม่มีภาพลายเซ็น กรุณาเลือกภาพก่อนบันทึก</p>
            </template>
            <template v-else>
              <textarea ref="textarea" v-model="sel.text" rows="3" maxlength="600" aria-label="ข้อความ"></textarea>
              <div class="vars">
                <span class="small muted">แทรกข้อมูล{{ award ? "ผู้รับรางวัล" : "นักเรียน" }}:</span>
                <button v-for="(tip, k) in variables" :key="k" type="button" class="chip" :title="tip" @click="insert(k)">{{ k }}</button>
              </div>
              <div class="grid-3">
                <label class="field">ขนาดตัวอักษร<input v-model.number="sel.size" type="number" min="6" max="120" /></label>
                <label class="field">สี<input v-model="sel.color" type="color" /></label>
                <label class="field">จัดแนว<select v-model="sel.align"><option value="left">ซ้าย</option><option value="center">กลาง</option><option value="right">ขวา</option></select></label>
              </div>
              <label class="check"><input v-model="sel.bold" type="checkbox" /> ตัวหนา</label>
              <label class="check"><input v-model="sel.fit" type="checkbox" /> ย่อให้พอดีบรรทัดเดียวเมื่อข้อความยาว</label>
            </template>
            <div class="row">
              <button class="btn sm" type="button" @click="centre(sel)">วางกลางหน้า</button>
              <button v-if="sel.kind !== 'logo' && tpl.blocks.length > 1" class="btn sm danger" type="button" @click="removeBlock">{{ { sign: "ลบลายเซ็นนี้", qr: "ให้ระบบวางให้" }[sel.kind] ?? "ลบข้อความนี้" }}</button>
            </div>
          </fieldset>
          <p v-if="unknown" class="alert warn small">ใช้ {{ unknown }} กับแบบนี้ไม่ได้ จะพิมพ์ออกมาตามนั้น กรุณาใช้ปุ่มแทรกข้อมูลด้านบน</p>
          <p v-if="award" class="alert info small">แบบนี้ใช้พิมพ์รางวัล เลือกใช้ได้ตอนอนุมัติที่หน้า “คะแนนห้องและรางวัล”</p>
          <label class="check"><input v-model="tpl.thaiDigits" type="checkbox" /> ใช้เลขไทย (๑ ๒ ๓)</label>
        </section>

        <section class="card stack">
          <h2>บันทึกแบบ</h2>
          <label class="field">ชื่อแบบ<input v-model="tpl.name" maxlength="80" /></label>
          <label v-if="!award" class="check"><input v-model="makeDefault" type="checkbox" :disabled="savedDefault" /> ใช้เป็นแบบหลักเมื่อพิมพ์เกียรติบัตร</label>
          <button class="btn primary block" type="button" :disabled="busy || !assets || !dirty" @click="save">{{ busy ? "กำลังบันทึก…" : dirty ? "บันทึกแบบเกียรติบัตร" : "บันทึกแล้ว" }}</button>
          <button class="btn block" type="button" :disabled="busy || !page" @click="testPdf">ดาวน์โหลด PDF ตัวอย่าง 1 ใบ</button>
        </section>
      </div>
    </div>
  </main>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import PaperPreview from "../../components/PaperPreview.vue";
import { awardData, awardTemplate, BACKGROUNDS, buildCertificate, builtinForm, certificateData, defaultTemplate, isAwardTemplate, rotateTemplate, sampleAward, sampleResult, unknownVariables, variablesOf } from "../../lib/certificate";
import { certificateAssets, loadTemplates, readFormImage, readSignature } from "../../lib/paperAssets";
import { awardsReady as signsReady, followUpReady, qrOf } from "../../lib/awardFiles";
import { A4 } from "../../lib/paper";
import { activeSemester } from "../../lib/semester";
import { call, errorText } from "../../lib/api";
import { state } from "../../lib/state";
import { dateKey } from "../../lib/time";
import { confirmBox } from "../../lib/dialog";
import { toast } from "../../lib/toast";

const NAMES = { logo: "โลโก้โรงเรียน", school: "ชื่อโรงเรียน", lead: "คำขึ้นต้น", name: "ชื่อนักเรียน", class: "ชั้นเรียน", body: "ข้อความผลงาน", date: "วันที่มอบ", sign1: "ผู้ลงนามคนที่ 1", sign2: "ผู้ลงนามคนที่ 2", award: "ชื่อรางวัล", certno: "เลขที่เกียรติบัตร" };
const AWARD_NAMES = { name: "ชื่อผู้รับรางวัล", class: "ชั้นหรือตำแหน่ง", body: "ข้อความท้ายรางวัล" };

const templates = ref([]);
const id = ref("");
const tpl = ref(null);
const image = shallowRef(null); // ภาพฟอร์มของโรงเรียน { src, w, h, lowRes }
const newImage = ref(false); // เปลี่ยนภาพแล้วยังไม่บันทึก
const signs = shallowRef({}); // ภาพลายเซ็น { รหัสรายการ: { src, w, h } }
const newSigns = ref([]); // รหัสรายการที่เปลี่ยนภาพแล้วยังไม่บันทึก
const assets = shallowRef(null);
const selected = ref("name");
const longName = ref(false);
const makeDefault = ref(true);
const semester = ref(null);
const saved = ref("");
const busy = ref(false);
const err = ref("");
const paper = ref(null);
const textarea = ref(null);
const snapped = ref(false);

const savedDefault = computed(() => !!templates.value.find((t) => t.id === id.value)?.isDefault || !templates.value.length);
const snapshot = () => JSON.stringify([tpl.value, makeDefault.value, newImage.value, newSigns.value]);
const dirty = computed(() => !!tpl.value && (!id.value || snapshot() !== saved.value));
const touched = computed(() => !!tpl.value && snapshot() !== saved.value);
const sel = computed(() => tpl.value?.blocks.find((b) => b.id === selected.value));
const unknown = computed(() => (tpl.value ? unknownVariables(tpl.value).map((u) => `{${u}}`).join(" ") : ""));
const award = computed(() => !!tpl.value && isAwardTemplate(tpl.value));
const variables = computed(() => (tpl.value ? variablesOf(tpl.value) : {}));
const signCount = computed(() => tpl.value?.blocks.filter((b) => b.kind === "sign").length ?? 0);
const data = computed(() => award.value ? awardData({ ...sampleAward(longName.value), semesterLabel: semester.value?.label ?? sampleAward().semesterLabel, date: dateKey() }, state.publicSettings.schoolName) : certificateData(sampleResult(longName.value), semester.value ?? { label: "ภาคเรียนที่ 2 ปีการศึกษา 2569" }, Date.now(), state.publicSettings.schoolName));
const page = computed(() => (tpl.value && assets.value ? buildCertificate(drawable.value, data.value, { ...assets.value, image: image.value, signs: signs.value, qr: award.value && followUpReady.value ? qrOf("TEST00000000", null) : null }) : null));
// ระหว่างพิมพ์ตัวเลขในช่อง ค่าอาจว่างชั่วคราว
const drawable = computed(() => ({ ...tpl.value, blocks: tpl.value.blocks.map((b) => ({ ...b, size: Math.min(120, Math.max(6, Number(b.size) || 6)) })) }));
const ratioDiffers = computed(() => {
  if (!image.value) return false;
  const p = A4[tpl.value.orientation];
  return Math.abs(image.value.w / image.value.h / (p.w / p.h) - 1) > 0.02;
});

const blockName = (b) => (b.kind === "qr" ? "QR ตรวจสอบ" : b.kind === "sign" ? `ภาพลายเซ็น ${tpl.value.blocks.filter((x) => x.kind === "sign").indexOf(b) + 1}` : null) ?? (award.value ? AWARD_NAMES[b.id] : undefined) ?? NAMES[b.id] ?? (b.text.split("\n")[0].slice(0, 40) || "ข้อความ");
const thumbs = {};
const thumb = (key) => (thumbs[`${key}${tpl.value.orientation}`] ??= `data:image/svg+xml;charset=utf-8,${encodeURIComponent(builtinForm(key, tpl.value.orientation))}`);
const leaveOk = async () => !touched.value || confirmBox("การแก้ไขแบบเกียรติบัตรยังไม่ได้บันทึก", { title: "ออกโดยไม่บันทึก?", okText: "ทิ้งการแก้ไข", danger: true });

function open(t, { templateId = "", img = null, isNewImage = false, sign = {}, newSign = [] } = {}) {
  id.value = templateId;
  const { name, orientation, background, thaiDigits, blocks } = JSON.parse(JSON.stringify(t));
  tpl.value = { name, orientation, background, thaiDigits, blocks };
  image.value = img;
  newImage.value = isNewImage;
  signs.value = { ...sign };
  newSigns.value = newSign;
  makeDefault.value = templateId ? !!t.isDefault : !templates.value.length && !isAwardTemplate(tpl.value);
  selected.value = blocks.find((b) => b.id === "name")?.id ?? blocks[0].id;
  saved.value = snapshot();
}

async function show(templateId) {
  const t = templates.value.find((x) => x.id === templateId);
  err.value = "";
  busy.value = true;
  try {
    const a = await certificateAssets(t ?? defaultTemplate());
    assets.value = a;
    open(t ?? defaultTemplate(), { templateId: t?.id ?? "", img: a.image, sign: a.signs });
  } catch (e) {
    // ภาพฟอร์มหาย: ยังเปิดแบบให้แก้และอัปโหลดภาพใหม่ได้
    if (t) {
      assets.value = await certificateAssets(defaultTemplate()).catch(() => null);
      open(t, { templateId: t.id });
    }
    if (!assets.value) err.value = errorText(e);
    toast(errorText(e), "bad", 6000);
  }
  busy.value = false;
}

const pick = async (v) => {
  if (await leaveOk()) await show(v);
  else await reload(id.value, false);
};
/** ตั้งค่า select กลับเป็นแบบเดิมเมื่อผู้ใช้ยกเลิก */
async function reload(keep, fetchList = true) {
  if (fetchList) templates.value = await loadTemplates();
  const cur = keep;
  id.value = "\u0000";
  await nextTick();
  id.value = cur;
}

const uniqueName = (base) => {
  let n = 2;
  let name = base;
  while (templates.value.some((t) => t.name === name)) name = `${base} (${n++})`;
  return name;
};
async function createNew(forAward = false) {
  if (await leaveOk()) open({ ...(forAward ? awardTemplate() : defaultTemplate()), name: uniqueName(forAward ? "แบบรางวัล" : "แบบใหม่") });
}
async function duplicate() {
  if (await leaveOk()) open({ ...tpl.value, name: uniqueName(`${tpl.value.name} สำเนา`) }, { img: image.value, isNewImage: !!image.value, sign: signs.value, newSign: Object.keys(signs.value) });
}

async function remove() {
  if (!(await confirmBox(`แบบ “${tpl.value.name}” จะถูกลบ\nเกียรติบัตรที่ดาวน์โหลดไปแล้วไม่ได้รับผลกระทบ`, { title: "ลบแบบเกียรติบัตร?", okText: "ลบ", danger: true }))) return;
  busy.value = true;
  try {
    await call("deleteCertificateTemplate", { id: id.value });
    toast("ลบแล้ว", "ok");
    templates.value = await loadTemplates();
    await show(templates.value[0]?.id ?? "");
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = false;
}

async function save() {
  const missing = tpl.value.blocks.find((b) => b.kind === "sign" && !signs.value[b.id]);
  if (missing) {
    selected.value = missing.id;
    return toast("ยังไม่ได้เลือกภาพลายเซ็น กรุณาเลือกภาพ หรือลบรายการลายเซ็นนั้น", "bad");
  }
  const sendSigns = newSigns.value.filter((k) => tpl.value.blocks.some((b) => b.id === k));
  busy.value = true;
  try {
    const useImage = tpl.value.background.kind === "image";
    const r = await call("saveCertificateTemplate", {
      ...(id.value ? { id: id.value } : {}),
      template: tpl.value,
      isDefault: makeDefault.value,
      ...(useImage && newImage.value ? { image: image.value.src } : {}),
      ...(sendSigns.length ? { signs: Object.fromEntries(sendSigns.map((k) => [k, signs.value[k].src])) } : {}),
    });
    id.value = r.id;
    makeDefault.value = r.isDefault;
    newImage.value = !!image.value && !useImage; // เปลี่ยนไปใช้ฟอร์มสำเร็จรูปแล้ว ภาพเดิมถูกลบจากระบบ
    newSigns.value = [];
    saved.value = snapshot();
    templates.value = await loadTemplates();
    toast("บันทึกแบบเกียรติบัตรแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = false;
}

async function testPdf() {
  busy.value = true;
  try {
    const { papersPdf } = await import("../../lib/reports");
    await papersPdf([page.value], `ตัวอย่างเกียรติบัตร-${tpl.value.name}.pdf`);
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = false;
}

// ---------------- ภาพฟอร์ม ----------------

const useBuiltin = (key) => (tpl.value.background = { ...tpl.value.background, kind: "builtin", key });

async function onFile(ev) {
  const file = ev.target.files?.[0];
  ev.target.value = "";
  if (!file) return;
  busy.value = true;
  try {
    const img = await readFormImage(file);
    image.value = img;
    newImage.value = true;
    rotate(img.w >= img.h ? "landscape" : "portrait");
    tpl.value.background = { kind: "image", key: "", fit: "stretch" };
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  busy.value = false;
}
const rotate = (o) => (tpl.value = rotateTemplate(tpl.value, o));

// ---------------- ข้อความ ----------------

function insert(k) {
  const el = textarea.value;
  const at = el?.selectionStart ?? sel.value.text.length;
  sel.value.text = `${sel.value.text.slice(0, at)}{${k}}${sel.value.text.slice(el?.selectionEnd ?? at)}`;
  nextTick(() => {
    el?.focus();
    el?.setSelectionRange(at + k.length + 2, at + k.length + 2);
  });
}
function addBlock() {
  const p = A4[tpl.value.orientation];
  const newId = `t${Date.now().toString(36)}`;
  tpl.value.blocks.push({ id: newId, kind: "text", text: "ข้อความใหม่", x: p.w / 4, y: p.h / 2, w: p.w / 2, size: 20, bold: false, fit: false, color: "#2b2233", align: "center", visible: true });
  selected.value = newId;
}
async function pickSign(ev) {
  const file = ev.target.files?.[0];
  ev.target.value = "";
  if (!file) return null;
  busy.value = true;
  try {
    return await readSignature(file);
  } catch (e) {
    toast(errorText(e), "bad", 7000);
    return null;
  } finally {
    busy.value = false;
  }
}
function setSign(k, img) {
  signs.value = { ...signs.value, [k]: img };
  if (!newSigns.value.includes(k)) newSigns.value.push(k);
}
async function addSign(ev) {
  const img = await pickSign(ev);
  if (!img) return;
  const p = A4[tpl.value.orientation];
  const newId = `g${Date.now().toString(36)}`;
  // วางเหนือเส้นลงนามที่ยังไม่มีลายเซ็นก่อน
  const line = tpl.value.blocks.filter((b) => /^sign\d$/.test(b.id) && b.visible)[signCount.value];
  const w = Math.round(Math.min(130, (46 * img.w) / img.h));
  const h = (w * img.h) / img.w;
  const at = line ? { x: line.x + (line.w - w) / 2, y: line.y - h + 14 } : { x: (p.w - w) / 2, y: p.h * 0.7 };
  tpl.value.blocks.push({ id: newId, kind: "sign", text: "", x: Math.round(at.x), y: Math.round(at.y), w, size: 20, bold: false, fit: false, color: "#2b2233", align: "center", visible: true });
  setSign(newId, img);
  selected.value = newId;
}
async function changeSign(ev, k) {
  const img = await pickSign(ev);
  if (img) setSign(k, img);
}
/** เริ่มจากตำแหน่งที่ระบบวางให้ แล้วลากต่อได้ */
function placeQr() {
  const { x, y, w } = page.value.boxes.qr;
  tpl.value.blocks.push({ id: "qr", kind: "qr", text: "", x: Math.round(x), y: Math.round(y), w, size: 20, bold: false, fit: false, color: "#2b2233", align: "center", visible: true });
  selected.value = "qr";
}
function removeBlock() {
  tpl.value.blocks = tpl.value.blocks.filter((b) => b.id !== selected.value);
  selected.value = tpl.value.blocks[0].id;
}
const centre = (b) => (b.x = (A4[tpl.value.orientation].w - b.w) / 2);

/** ย้ายโดยไม่ให้หลุดขอบกระดาษ */
function place(b, x, y) {
  const p = A4[tpl.value.orientation];
  const h = page.value?.boxes[b.id]?.h ?? b.size;
  b.x = Math.round(Math.min(Math.max(0, x), p.w - b.w) * 10) / 10;
  b.y = Math.round(Math.min(Math.max(0, y), Math.max(0, p.h - h)) * 10) / 10;
}

let drag = null;
function dragStart(ev, b, mode) {
  if (ev.button) return;
  selected.value = b.id;
  ev.target.setPointerCapture(ev.pointerId);
  const at = paper.value.toPoint(ev);
  drag = { b, mode, dx: at.x - b.x, dy: at.y - b.y, dw: at.x - b.x - b.w };
}
function dragMove(ev) {
  if (!drag) return;
  const { b, mode } = drag;
  const at = paper.value.toPoint(ev);
  const p = A4[tpl.value.orientation];
  if (mode === "width") {
    b.w = Math.round(Math.min(Math.max(30, at.x - b.x - drag.dw), p.w - b.x) * 10) / 10;
    return;
  }
  let x = at.x - drag.dx;
  // ดูดเข้ากึ่งกลางหน้าเมื่อใกล้
  snapped.value = Math.abs(x + b.w / 2 - p.w / 2) < 6;
  if (snapped.value) x = (p.w - b.w) / 2;
  place(b, x, at.y - drag.dy);
}
function dragEnd() {
  drag = null;
  snapped.value = false;
}
function nudge(ev, b) {
  const step = ev.shiftKey ? 10 : 1;
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
  if (!d) return;
  ev.preventDefault();
  place(b, b.x + d[0], b.y + d[1]);
}

const beforeUnload = (e) => touched.value && e.preventDefault();
onBeforeRouteLeave(() => leaveOk());
onMounted(async () => {
  window.addEventListener("beforeunload", beforeUnload);
  activeSemester().then((s) => (semester.value = s)).catch(() => undefined);
  try {
    templates.value = await loadTemplates();
  } catch (e) {
    toast(errorText(e), "bad");
  }
  await show(templates.value[0]?.id ?? "");
});
onBeforeUnmount(() => window.removeEventListener("beforeunload", beforeUnload));
</script>

<style scoped>
.wide { max-width: 1320px; }
.grow { flex: 1 1 240px; }
.cols { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 960px) {
  .cols { grid-template-columns: minmax(0, 1.7fr) minmax(340px, 1fr); align-items: start; }
  .preview { position: sticky; top: calc(var(--header-h, 100px) + 12px); }
}
.portrait { max-width: 560px; margin: 0 auto; }
.hit { fill: transparent; stroke: transparent; cursor: move; touch-action: none; outline: none; }
.hit:hover { stroke: rgba(43, 108, 176, 0.5); stroke-dasharray: 4 3; }
.hit.on { stroke: #2b6cb0; stroke-width: 1.2; }
.handle { fill: #fff; stroke: #2b6cb0; stroke-width: 2; cursor: ew-resize; touch-action: none; }
.forms { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; }
.form { border: 2px solid var(--line); border-radius: 10px; background: #fff; padding: 5px; font: inherit; font-size: 0.85rem; cursor: pointer; display: grid; gap: 2px; justify-items: center; }
.form.on { border-color: var(--primary); font-weight: 700; }
.form img { width: 100%; height: 64px; object-fit: contain; }
.file { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; opacity: 0; }
.btn.disabled { opacity: 0.55; pointer-events: none; }
.btn:focus-within { outline: 3px solid color-mix(in srgb, var(--primary) 35%, transparent); }
.blocks { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 10px; }
.blocks li { display: flex; align-items: center; gap: 10px; padding: 2px 10px; border-bottom: 1px solid var(--line); }
.blocks li:last-child { border-bottom: 0; }
.blocks li.on { background: var(--info-bg); }
.blocks button { flex: 1; min-height: 40px; text-align: left; border: 0; background: none; font: inherit; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vars { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.vars .chip { border: 0; font: inherit; font-size: 0.85rem; cursor: pointer; min-height: 32px; }
</style>
