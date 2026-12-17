<template>
  <main class="container narrow">
    <h1>{{ id ? "แก้ไขกิจกรรม" : "สร้างกิจกรรม" }}</h1>
    <form class="stack" @submit.prevent="save">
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
        <div class="grid-3">
          <label class="field">ชั่วโมงที่ได้<input v-model.number="f.hours" type="number" min="0.25" max="24" step="0.25" required /></label>
          <label class="field">คะแนน (เว้นว่าง = ค่ากลาง {{ defaultPoints }})<input v-model="f.points" type="number" min="0" max="100" step="1" /></label>
          <label class="field">ครูผู้รับผิดชอบ
            <select v-model="f.owner" required>
              <option v-for="t in owners" :key="t.id" :value="t.id">{{ t.name }}</option>
            </select>
          </label>
        </div>
      </section>

      <section class="card stack">
        <h2>จุดกิจกรรม</h2>
        <label class="field">ชื่อสถานที่<input v-model="f.locationName" maxlength="120" placeholder="เช่น หอประชุม, สนามฟุตบอล" /></label>
        <MapPicker :lat="f.lat" :lng="f.lng" :radius="f.radiusM" @update="(p) => ((f.lat = p.lat), (f.lng = p.lng))" />
        <label class="field">รัศมีที่อนุญาต: {{ f.radiusM }} ม.<input v-model.number="f.radiusM" type="range" min="20" max="50" step="1" /></label>
      </section>

      <section class="card stack">
        <h2>กลุ่มเป้าหมาย</h2>
        <div v-for="g in 6" :key="g" class="grade">
          <label class="check"><input type="checkbox" :checked="gradeAll(g)" :indeterminate.prop="gradeSome(g)" @change="toggleGrade(g, $event.target.checked)" /> <strong>ม.{{ g }}</strong></label>
          <div class="rooms">
            <label v-for="c in classesOf(g)" :key="c.id" class="check"><input v-model="f.targets" type="checkbox" :value="c.id" /> {{ c.label ?? classLabel(c.id) }}</label>
          </div>
        </div>
        <label class="check"><input v-model="f.isRemedial" type="checkbox" /> กิจกรรมซ่อม (สำหรับนักเรียนที่ไม่ผ่าน)</label>
        <label v-if="f.isRemedial" class="field">รหัสนักเรียนรายบุคคล (คั่นด้วยเว้นวรรค/ขึ้นบรรทัด)
          <textarea v-model="f.targetStudentsText" placeholder="เช่น 12345 12346"></textarea>
        </label>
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
        <p v-if="err" class="err">{{ err }}</p>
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
import { call, errorText } from "../../lib/api";
import { state } from "../../lib/state";
import { allSemesters } from "../../lib/semester";
import { loadClasses, loadTeachers } from "../../lib/data";
import { ACTIVITY_TYPES, classLabel, MODE_LABEL } from "../../lib/labels";
import { bangkokIso, dateKey, splitBangkok } from "../../lib/time";
import { DEFAULT_WINDOWS } from "../../lib/windows";
import { toast } from "../../lib/toast";

const route = useRoute();
const router = useRouter();
const id = route.params.id ?? "";
const semesters = ref([]);
const classes = ref([]);
const owners = ref([]);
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
  owner: state.claims.tid,
  locationName: "",
  lat: null,
  lng: null,
  radiusM: state.settings?.gps?.defaultRadiusM ?? 30,
  targets: [],
  isRemedial: false,
  targetStudentsText: "",
  modes: ["A", "C"],
  windows: { ...DEFAULT_WINDOWS, ...(state.settings?.windows ?? {}) },
  noPhones: false,
  kioskMethod: "face",
  kioskShare: "",
  kioskSpare: "",
  kioskCountOverride: "",
  status: "draft",
});

const classesOf = (g) => classes.value.filter((c) => Number(c.gradeLevel) === g);
const gradeAll = (g) => classesOf(g).length > 0 && classesOf(g).every((c) => f.targets.includes(c.id));
const gradeSome = (g) => !gradeAll(g) && classesOf(g).some((c) => f.targets.includes(c.id));
function toggleGrade(g, on) {
  const ids = classesOf(g).map((c) => c.id);
  f.targets = on ? [...new Set([...f.targets, ...ids])] : f.targets.filter((x) => !ids.includes(x));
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
    targets: f.targets,
    targetStudents: f.isRemedial ? f.targetStudentsText.split(/[\s,]+/).filter(Boolean) : [],
    owner: f.owner,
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
  () => [f.date, f.startTime, f.endTime, f.targets.length, f.targetStudentsText, f.modes.join(), JSON.stringify(f.windows), f.noPhones, f.kioskMethod, f.kioskShare, f.kioskSpare, f.kioskCountOverride],
  () => {
    clearTimeout(timer);
    if (!f.modes.includes("D")) return;
    timer = setTimeout(preview, 600);
  },
);

async function preview() {
  planErr.value = "";
  if (!f.semesterId || f.lat == null || (!f.targets.length && !f.targetStudentsText.trim()) || !f.owner) {
    planErr.value = "กรอกวันเวลา จุดกิจกรรม กลุ่มเป้าหมาย และครูผู้รับผิดชอบ เพื่อคำนวณจำนวน iPad";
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

async function save() {
  err.value = "";
  if (f.lat == null) {
    err.value = "กรุณาปักหมุดจุดกิจกรรมบนแผนที่";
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

onMounted(async () => {
  [semesters.value, classes.value, owners.value] = await Promise.all([allSemesters(), loadClasses(), loadTeachers()]);
  owners.value = owners.value.filter((t) => t.active && t.roles?.some((r) => ["activity_owner", "affairs", "admin"].includes(r)));
  f.semesterId = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  if (id) {
    const snap = await getDoc(doc(db, `activities/${id}`));
    if (!snap.exists()) return;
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
      owner: a.owner,
      locationName: a.location?.name ?? "",
      lat: a.location?.lat ?? null,
      lng: a.location?.lng ?? null,
      radiusM: a.radiusM,
      targets: a.targets ?? [],
      isRemedial: !!a.isRemedial,
      targetStudentsText: (a.targetStudents ?? []).join(" "),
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
});
</script>

<style scoped>
.grade { border-bottom: 1px dashed var(--line); padding-bottom: 6px; }
.rooms { display: flex; flex-wrap: wrap; gap: 4px 14px; padding-left: 30px; }
details summary { cursor: pointer; font-weight: 600; margin: 6px 0; }
</style>
