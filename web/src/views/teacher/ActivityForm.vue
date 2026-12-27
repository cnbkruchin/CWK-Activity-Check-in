<template>
  <main class="container narrow">
    <h1>{{ id ? "แก้ไขกิจกรรม" : "สร้างกิจกรรม" }}</h1>
    <div v-if="!ready" class="card"><div class="skeleton tall"></div></div>
    <form v-show="ready" class="stack" @submit.prevent="save">
      <section class="card stack">
        <label class="field">ชื่อกิจกรรม<input v-model="f.name" required maxlength="150" /></label>
        <div class="grid-2">
          <label class="field">ประเภท
            <input v-model="f.type" list="act-types" required maxlength="60" />
            <datalist id="act-types"><option v-for="t in ACTIVITY_TYPES" :key="t" :value="t" /></datalist>
          </label>
          <label class="field">ภาคเรียน
            <select v-model="f.semesterId" required>
              <option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option>
            </select>
          </label>
        </div>
        <label class="field">รายละเอียด<textarea v-model="f.description" maxlength="2000"></textarea></label>
        <div class="grid-3">
          <label class="field">วันที่<input v-model="f.date" type="date" required /></label>
          <label class="field">เวลาเริ่ม<input v-model="f.startTime" type="time" required /></label>
          <label class="field">เวลาจบ<input v-model="f.endTime" type="time" required /></label>
        </div>
        <div class="grid-2">
          <label class="field">ชั่วโมงที่ได้<input v-model.number="f.hours" type="number" min="0.25" max="24" step="0.25" required /></label>
          <label class="field">คะแนน (เว้นว่าง = ค่ากลาง {{ defaultPoints }})<input v-model="f.points" type="number" min="0" max="100" step="1" /></label>
        </div>
      </section>

      <section class="card stack">
        <h2>ครูผู้รับผิดชอบ <span class="small muted">({{ f.owners.length }} คน · เพิ่มได้หลายคน)</span></h2>
        <div class="owners">
          <span v-for="(oid, i) in f.owners" :key="oid" class="chip owner">
            <span v-if="i === 0" class="badge info">หลัก</span>
            {{ teacherName(oid) }}
            <button type="button" class="x" :aria-label="`นำ ${teacherName(oid)} ออก`" @click="f.owners = f.owners.filter((x) => x !== oid)">×</button>
          </span>
          <span v-if="!f.owners.length" class="small err">ยังไม่ได้เลือกครูผู้รับผิดชอบ</span>
        </div>
        <label class="field">เพิ่มครูผู้รับผิดชอบ
          <select :value="''" @change="addOwner($event.target.value); $event.target.value = ''">
            <option value="">— เลือกครู —</option>
            <option v-for="t in ownerChoices" :key="t.id" :value="t.id">{{ t.name }}{{ t.department ? ` · ${t.department}` : "" }}</option>
          </select>
        </label>
        <p class="small muted">ครูผู้รับผิดชอบทุกคนเปิดจอ QR สแกนบัตร ดูรายชื่อ และปิดกิจกรรมได้ (รายชื่อนี้แสดงเฉพาะครูที่มีบทบาท “ครูผู้รับผิดชอบกิจกรรม”)</p>
      </section>

      <section class="card stack">
        <h2>จุดกิจกรรม</h2>
        <label class="field">ชื่อสถานที่<input v-model="f.locationName" maxlength="120" placeholder="เช่น หอประชุม, สนามฟุตบอล" /></label>
        <MapPicker :lat="f.lat" :lng="f.lng" :radius="f.radiusM" @update="(p) => ((f.lat = p.lat), (f.lng = p.lng))" />
        <label class="field">รัศมีที่อนุญาต: {{ f.radiusM }} ม.<input v-model.number="f.radiusM" type="range" min="20" max="50" step="1" /></label>
      </section>

      <section class="card stack">
        <h2>กลุ่มเป้าหมาย (ใครต้องเข้า)</h2>
        <TargetPicker v-model="f.spec" :classes="classes" :groups="groups" />
        <div class="alert" :class="targetSummaryClass">
          <template v-if="isEmptySpec(f.spec)">ยังไม่ได้เลือกกลุ่มเป้าหมาย</template>
          <template v-else>
            <strong>{{ describeSpec(f.spec, groupNames) }}</strong><br />
            <span v-if="previewing" class="small">กำลังนับจำนวนนักเรียน…</span>
            <span v-else-if="targetPreview" class="small">
              รวม <strong>{{ targetPreview.targetCount }}</strong> คน ({{ targetPreview.classCount }} ห้อง<template v-if="targetPreview.individualCount"> + รายบุคคล {{ targetPreview.individualCount }} คน</template>)
              <template v-if="targetPreview.targetCount === 0"> · ยังไม่มีนักเรียนในกลุ่มนี้ บันทึกเป็นฉบับร่างได้ และระบบจะเติมห้องให้อัตโนมัติเมื่อนำเข้านักเรียน</template>
              <template v-if="targetPreview.unknownStudents?.length"><br />ไม่พบรหัสนักเรียน: {{ targetPreview.unknownStudents.join(", ") }}</template>
            </span>
            <span v-else-if="previewErr" class="small">{{ previewErr }}</span>
          </template>
        </div>
        <label class="check"><input v-model="f.isRemedial" type="checkbox" /> กิจกรรมซ่อม (สำหรับนักเรียนที่ไม่ผ่าน — เลือกนักเรียนแบบรายบุคคลด้านบน)</label>
      </section>

      <section class="card stack">
        <h2>รูปแบบการเช็กอิน</h2>
        <label v-for="(v, k) in modeOptions" :key="k" class="check"><input v-model="f.modes" type="checkbox" :value="k" /> {{ v }}</label>
        <details>
          <summary>ช่วงเวลา (ค่าเริ่มต้นจากหน้าตั้งค่า)</summary>
          <div class="grid-3">
            <label class="field">เปิดเช็กอินก่อนเริ่ม (นาที)<input v-model.number="f.windows.openBeforeMin" type="number" min="0" max="240" /></label>
            <label class="field">ตรงเวลาถึง +นาที<input v-model.number="f.windows.onTimeMin" type="number" min="0" max="120" /></label>
            <label class="field">สายได้ถึง +นาที<input v-model.number="f.windows.lateUntilMin" type="number" min="0" max="240" /></label>
            <label class="field">เปิดเช็กเอาต์ก่อนจบ (นาที)<input v-model.number="f.windows.checkoutBeforeEndMin" type="number" min="0" max="240" /></label>
            <label class="field">ปิดเช็กเอาต์หลังจบ (นาที)<input v-model.number="f.windows.checkoutAfterEndMin" type="number" min="0" max="240" /></label>
          </div>
        </details>
      </section>

      <section v-if="f.modes.includes('D')" class="card stack">
        <h2>iPad ส่วนกลาง</h2>
        <label class="check"><input v-model="f.noPhones" type="checkbox" /> กิจกรรมนี้ห้ามนำมือถือ (ทุกคนใช้ iPad = 100%)</label>
        <div class="grid-3">
          <label class="field">วิธีบน iPad
            <select v-model="f.kioskMethod"><option value="face">สแกนใบหน้า (1:N)</option><option value="qr">QR บนบัตร</option></select>
          </label>
          <label class="field">สัดส่วนผู้ใช้ iPad % (ว่าง = อัตโนมัติ)<input v-model="f.kioskShare" type="number" min="1" max="100" :disabled="f.noPhones" /></label>
          <label class="field">เครื่องสำรอง (ว่าง = ค่ากลาง)<input v-model="f.kioskSpare" type="number" min="0" max="5" /></label>
          <label class="field">กำหนดจำนวนเครื่องเอง (ว่าง = ตามสูตร)<input v-model="f.kioskCountOverride" type="number" min="0" max="50" /></label>
        </div>
        <div v-if="plan" class="alert" :class="plan.shortage ? 'bad' : 'info'">
          <strong>{{ plan.message }}</strong><br />
          <span class="small">
            N = ceil(U / (R × T × {{ utilization }})) + spare · U = {{ targetCount }} × {{ plan.sharePercent }}% = {{ plan.users }} คน ({{ shareSourceText[plan.shareSource] }}) ·
            R = {{ plan.rate }} คน/นาที · T เช็กอิน {{ plan.checkInMinutes }} นาที → {{ plan.nCheckIn }} เครื่อง,
            T เช็กเอาต์ {{ plan.checkOutMinutes }} นาที → {{ plan.nCheckOut }} เครื่อง · สำรอง {{ plan.spare }} · รวม {{ plan.total }} เครื่อง
            <template v-if="assigned.length"> · จอง: {{ assigned.join(", ") }}</template>
          </span>
        </div>
        <p v-else-if="planErr" class="err">{{ planErr }}</p>
      </section>

      <section class="card stack">
        <label class="field">สถานะ
          <select v-model="f.status"><option value="draft">ฉบับร่าง (ยังไม่แสดงให้นักเรียน)</option><option value="published">เผยแพร่</option></select>
        </label>
        <p v-if="err" class="alert bad">{{ err }}</p>
        <button class="btn primary xl block" :disabled="busy">บันทึกกิจกรรม</button>
        <RouterLink class="btn ghost block" :to="id ? `/t/activities/${id}` : '/t/activities'">ยกเลิก</RouterLink>
      </section>
    </form>
  </main>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../../firebase";
import MapPicker from "../../components/MapPicker.vue";
import TargetPicker from "../../components/TargetPicker.vue";
import { call, errorText } from "../../lib/api";
import { state } from "../../lib/state";
import { allSemesters } from "../../lib/semester";
import { loadClasses, loadTeachers } from "../../lib/data";
import { ACTIVITY_TYPES, MODE_LABEL } from "../../lib/labels";
import { describeSpec, emptySpec, isEmptySpec, loadGroups, specOfActivity, useTargetPreview } from "../../lib/targets";
import { bangkokIso, dateKey, splitBangkok } from "../../lib/time";
import { DEFAULT_WINDOWS } from "../../lib/windows";
import { toast } from "../../lib/toast";

const route = useRoute();
const router = useRouter();
const id = route.params.id ?? "";
const semesters = ref([]);
const classes = ref([]);
const owners = ref([]);
const teachers = ref([]);
const groups = ref([]);
const busy = ref(false);
const err = ref("");
const plan = ref(null);
const planErr = ref("");
const assigned = ref([]);
const targetCount = ref(0);
const modeOptions = { A: MODE_LABEL.A, B: MODE_LABEL.B, C: MODE_LABEL.C, D: MODE_LABEL.D };
const shareSourceText = { no_phones: "ห้ามนำมือถือ", override: "กำหนดเอง", history: "ค่าเฉลี่ยจริง", default: "ค่าเริ่มต้น" };
const defaultPoints = computed(() => state.settings?.points?.perActivity ?? 5);
const utilization = computed(() => state.settings?.kiosk?.utilization ?? 0.8);

const f = reactive({
  name: "",
  type: "อบรมคุณธรรม",
  description: "",
  semesterId: "",
  date: dateKey(),
  startTime: "08:30",
  endTime: "11:30",
  hours: 3,
  points: "",
  owners: state.claims.tid ? [state.claims.tid] : [],
  locationName: "",
  lat: null,
  lng: null,
  radiusM: state.settings?.gps?.defaultRadiusM ?? 30,
  spec: emptySpec(),
  isRemedial: false,
  modes: ["A", "C"],
  windows: { ...DEFAULT_WINDOWS, ...(state.settings?.windows ?? {}) },
  noPhones: false,
  kioskMethod: "face",
  kioskShare: "",
  kioskSpare: "",
  kioskCountOverride: "",
  status: "draft",
});

const { preview: targetPreview, previewing, previewErr } = useTargetPreview(() => f.spec);
const groupNames = computed(() => Object.fromEntries(groups.value.map((g) => [g.id, g.name])));
const targetSummaryClass = computed(() => {
  if (isEmptySpec(f.spec) || previewErr.value || targetPreview.value?.unknownStudents?.length) return "warn";
  return targetPreview.value && targetPreview.value.targetCount === 0 ? "warn" : "info";
});
const teacherName = (id) => teachers.value.find((t) => t.id === id)?.name ?? id;
const ownerChoices = computed(() => owners.value.filter((t) => !f.owners.includes(t.id)));
function addOwner(id) {
  if (id && !f.owners.includes(id)) f.owners = [...f.owners, id];
}

const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

function payload(dryRun = false) {
  return {
    id: id || undefined,
    dryRun,
    name: f.name,
    type: f.type,
    description: f.description,
    semesterId: f.semesterId,
    start: bangkokIso(f.date, f.startTime),
    end: bangkokIso(f.date, f.endTime),
    location: { lat: f.lat, lng: f.lng, name: f.locationName },
    radiusM: f.radiusM,
    modes: f.modes,
    hours: f.hours,
    points: num(f.points),
    targetSpec: f.spec,
    owners: f.owners,
    windows: f.windows,
    noPhones: f.noPhones,
    kioskMethod: f.kioskMethod,
    kioskShare: num(f.kioskShare),
    kioskSpare: num(f.kioskSpare),
    kioskCountOverride: num(f.kioskCountOverride),
    isRemedial: f.isRemedial,
    status: f.status,
  };
}

let timer = null;
watch(
  () => [f.date, f.startTime, f.endTime, JSON.stringify(f.spec), f.owners.join(), f.modes.join(), JSON.stringify(f.windows), f.noPhones, f.kioskMethod, f.kioskShare, f.kioskSpare, f.kioskCountOverride],
  () => {
    clearTimeout(timer);
    if (!f.modes.includes("D")) return;
    timer = setTimeout(preview, 600);
  },
);

async function preview() {
  planErr.value = "";
  const missing = missingParts();
  if (missing.length) {
    planErr.value = `ยังขาด: ${missing.join(", ")} — กรอกให้ครบเพื่อคำนวณจำนวน iPad`;
    plan.value = null;
    return;
  }
  try {
    const r = await call("upsertActivity", payload(true));
    plan.value = r.plan;
    assigned.value = r.assigned;
    targetCount.value = r.targetCount;
  } catch (e) {
    plan.value = null;
    planErr.value = errorText(e);
  }
}

function missingParts() {
  const m = [];
  if (!f.semesterId) m.push("ภาคเรียน");
  if (f.lat == null) m.push("จุดกิจกรรม (ปักหมุดบนแผนที่)");
  if (isEmptySpec(f.spec)) m.push("กลุ่มเป้าหมาย");
  if (!f.owners.length) m.push("ครูผู้รับผิดชอบ");
  return m;
}

async function save() {
  err.value = "";
  const missing = missingParts();
  if (missing.length) {
    err.value = `กรุณากรอกให้ครบ: ${missing.join(", ")}`;
    return;
  }
  busy.value = true;
  try {
    const r = await call("upsertActivity", payload(false));
    if (r.plan?.shortage) toast(r.plan.message, "warn", 9000);
    toast("บันทึกกิจกรรมแล้ว", "ok");
    router.replace(`/t/activities/${r.id}`);
  } catch (e) {
    err.value = errorText(e);
  } finally {
    busy.value = false;
  }
}

const ready = ref(false); // แก้ไขกิจกรรม: แสดงฟอร์มเมื่อค่าเดิมมาครบแล้ว กันการบันทึกทับด้วยค่าเริ่มต้น
onMounted(async () => {
  [semesters.value, classes.value, teachers.value, groups.value] = await Promise.all([allSemesters(), loadClasses(), loadTeachers(), loadGroups().catch(() => [])]);
  owners.value = teachers.value.filter((t) => t.active && t.roles?.some((r) => ["activity_owner", "affairs", "admin"].includes(r)));
  if (!id) f.owners = f.owners.filter((o) => owners.value.some((t) => t.id === o));
  f.semesterId = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  if (id) {
    const snap = await getDoc(doc(db, `activities/${id}`));
    if (!snap.exists()) {
      toast("ไม่พบกิจกรรมนี้", "warn");
      router.replace("/t/activities");
      return;
    }
    const a = snap.data();
    const s = splitBangkok(a.start);
    Object.assign(f, {
      name: a.name,
      type: a.type,
      description: a.description ?? "",
      semesterId: a.semesterId,
      date: s.date,
      startTime: s.time,
      endTime: splitBangkok(a.end).time,
      hours: a.hours,
      points: a.points ?? "",
      owners: a.owners?.length ? [...a.owners] : a.owner ? [a.owner] : [],
      locationName: a.location?.name ?? "",
      lat: a.location?.lat ?? null,
      lng: a.location?.lng ?? null,
      radiusM: a.radiusM,
      spec: specOfActivity(a),
      isRemedial: !!a.isRemedial,
      modes: a.modes ?? [],
      windows: { ...f.windows, ...(a.windows ?? {}) },
      noPhones: !!a.noPhones,
      kioskMethod: a.kioskMethod ?? "face",
      kioskShare: a.kioskShare ?? "",
      kioskSpare: a.kioskSpare ?? "",
      kioskCountOverride: a.kioskCountOverride ?? "",
      status: a.status === "published" ? "published" : "draft",
    });
    plan.value = a.kioskPlan ?? null;
    assigned.value = a.assignedKiosks ?? [];
    targetCount.value = a.targetCount ?? 0;
  }
  ready.value = true;
});
</script>

<style scoped>
.owners { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.chip.owner { display: inline-flex; align-items: center; gap: 6px; }
.chip .x { border: 0; background: none; cursor: pointer; color: var(--muted); font-size: 1rem; padding: 0 0 0 2px; }
details summary { cursor: pointer; font-weight: 600; margin: 6px 0; }
</style>
