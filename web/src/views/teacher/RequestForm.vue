<template>
  <main class="container narrow">
    <h1>{{ id ? "แก้ไขคำขอจัดกิจกรรม" : "ขอจัดกิจกรรม" }}</h1>
    <BackendNotice v-if="serverVersion !== undefined && !requestsReady" need="1.16.0" />
    <div v-else-if="!ready" class="card"><div class="skeleton tall"></div></div>
    <form v-else class="stack" @submit.prevent="save">
      <p v-if="returned" class="alert warn"><strong>ฝ่ายกิจการนักเรียนขอให้แก้ไข</strong><br />{{ returned }}</p>

      <section class="card stack">
        <label class="field">ชื่อกิจกรรม<input v-model.trim="f.name" required maxlength="150" /></label>
        <label class="field">วัตถุประสงค์<textarea v-model.trim="f.objective" required minlength="5" maxlength="1500" rows="3" placeholder="เช่น เพื่อส่งเสริมนิสัยรักการอ่านของนักเรียนชั้น ม.1"></textarea></label>
        <div class="grid-3">
          <label class="field">วันที่<input v-model="f.date" type="date" required :min="dateKey()" /></label>
          <label class="field">เวลาเริ่ม<input v-model="f.startTime" type="time" required /></label>
          <label class="field">เวลาจบ<input v-model="f.endTime" type="time" required /></label>
        </div>
        <label class="field">สถานที่<input v-model.trim="f.locationName" required maxlength="120" placeholder="เช่น หอประชุม" /></label>
      </section>

      <section class="card stack">
        <h2>นักเรียนที่เข้าร่วม</h2>
        <TargetPicker v-model="f.spec" :classes="classes" :groups="shownGroups" />
        <div class="alert" :class="isEmptySpec(f.spec) || check?.unknownStudents.length ? 'warn' : 'info'">
          <template v-if="isEmptySpec(f.spec)">ยังไม่ได้เลือกนักเรียน</template>
          <template v-else>
            <strong>{{ describeSpec(f.spec, groupNames) }}</strong>
            <template v-if="check"> · {{ check.targetCount.toLocaleString("th-TH") }} คน<br v-if="check.unknownStudents.length" /><span v-if="check.unknownStudents.length" class="small">ไม่พบรหัสนักเรียน: {{ check.unknownStudents.join(", ") }}</span></template>
            <template v-else-if="checking"> · กำลังนับ…</template>
          </template>
        </div>
      </section>

      <section class="card stack">
        <h2>ครูผู้ร่วมจัด</h2>
        <div v-if="f.coTeachers.length" class="people">
          <span v-for="tid in f.coTeachers" :key="tid" class="chip person">{{ nameOf(tid) }}<button type="button" class="x" :aria-label="`นำ ${nameOf(tid)} ออก`" @click="f.coTeachers = f.coTeachers.filter((x) => x !== tid)">×</button></span>
        </div>
        <label v-if="f.coTeachers.length < 9" class="field">เพิ่มครู (ถ้ามี)
          <select :value="''" @change="addTeacher($event.target.value); $event.target.value = ''">
            <option value="">— เลือกครู —</option>
            <option v-for="t in choices" :key="t.id" :value="t.id">{{ t.name }}{{ t.department ? ` · ${t.department}` : "" }}</option>
          </select>
        </label>
        <p class="small muted">คุณและครูผู้ร่วมจัดจะเปิดจอ QR ดูรายชื่อ และปิดกิจกรรมนี้ได้เมื่อเปิดระบบแล้ว</p>
      </section>

      <section class="card stack">
        <h2>สิ่งที่ขอให้เตรียม</h2>
        <label v-for="(label, k) in needOptions" :key="k" class="check"><input v-model="f.needs" type="checkbox" :value="k" /> {{ label }}</label>
        <label class="field">อื่น ๆ (ถ้ามี)<input v-model.trim="f.needsNote" maxlength="500" placeholder="เช่น เครื่องเสียง เก้าอี้ 100 ตัว" /></label>
      </section>

      <section class="card stack">
        <h2>เอกสารแนบ <span class="small muted">(ถ้ามี)</span></h2>
        <ul v-if="f.files.length" class="files">
          <li v-for="(x, i) in f.files" :key="x.path ?? x.name + i"><span>📎 {{ x.name }}</span><button class="btn ghost sm" type="button" @click="f.files.splice(i, 1)">เอาออก</button></li>
        </ul>
        <label v-if="f.files.length < MAX_FILES" class="btn attach">แนบไฟล์<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" multiple @change="onFiles" /></label>
        <p class="small muted">โครงการหรือบันทึกข้อความที่ลงนามแล้ว · PDF หรือรูปถ่าย ไม่เกิน {{ MAX_FILES }} ไฟล์ ไฟล์ละไม่เกิน {{ MAX_FILE_MB }} MB</p>
      </section>

      <section class="card stack">
        <h2>ตรวจก่อนส่ง</h2>
        <p v-if="!input" class="small muted">เลือกวันเวลาและนักเรียนให้ครบ ระบบจะตรวจเวลาที่ทับกับกิจกรรมอื่นให้</p>
        <p v-else-if="checking && !check" class="small muted">กำลังตรวจ…</p>
        <RequestCheck :check="check" :err="checkErr" :day="f.date" />
        <p v-if="late" class="alert warn"><strong>ส่งล่วงหน้า {{ check.leadDays }} วันทำการ</strong> กำหนดไว้อย่างน้อย {{ check.minLeadDays }} วันทำการ</p>
        <label v-if="needReason || f.exceptionReason" class="field">เหตุผล{{ needReason ? "" : " (ถ้ามี)" }}<textarea v-model.trim="f.exceptionReason" rows="2" :required="needReason" minlength="3" maxlength="500" placeholder="บอกเหตุผลที่ต้องจัดเวลานี้"></textarea></label>
        <p v-if="err" class="alert bad">{{ err }}</p>
        <button class="btn primary xl block" :disabled="busy">{{ busy ? "กำลังส่ง…" : saved && saved.status === "pending" ? "บันทึกการแก้ไข" : saved ? "ส่งคำขอใหม่" : "ส่งคำขอ" }}</button>
        <RouterLink class="btn ghost block" to="/t/requests">ยกเลิก</RouterLink>
      </section>
    </form>
  </main>
</template>

<script setup>
import { computed, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ref as sref, uploadBytes } from "firebase/storage";
import BackendNotice from "../../components/BackendNotice.vue";
import RequestCheck from "../../components/RequestCheck.vue";
import TargetPicker from "../../components/TargetPicker.vue";
import { formOfSaved, isOpen, lastNote, MAX_FILE_MB, MAX_FILES, NEEDS } from "../../lib/activityRequest";
import { call, errorText } from "../../lib/api";
import { loadClasses, loadTeachers } from "../../lib/data";
import { moduleOn } from "../../lib/modules";
import { loadRequest, requestsReady, useRequestCheck } from "../../lib/requests";
import { state } from "../../lib/state";
import { storage } from "../../lib/storage";
import { describeSpec, emptySpec, isEmptySpec, loadGroups } from "../../lib/targets";
import { bangkokIso, dateKey, toMs } from "../../lib/time";
import { toast } from "../../lib/toast";
import { serverVersion } from "../../lib/version";

const router = useRouter();
const id = useRoute().params.id ?? "";
const classes = ref([]);
const groups = ref([]);
const teachers = ref([]);
const saved = ref(null); // คำขอเดิมที่กำลังแก้
const ready = ref(false);
const busy = ref(false);
const err = ref("");
const f = reactive({ name: "", objective: "", date: "", startTime: "09:00", endTime: "12:00", locationName: "", spec: emptySpec(), coTeachers: [], needs: [moduleOn("face") ? "qr" : "cards"], needsNote: "", exceptionReason: "", files: [] });

/** สิ่งที่ขอได้ตามโมดูลที่เปิดอยู่ */
const needOptions = computed(() => Object.fromEntries(Object.entries(NEEDS).filter(([k]) => moduleOn({ qr: "face", ipad: "kiosk" }[k]))));
const needs = computed(() => f.needs.filter((k) => k in needOptions.value));
const shownGroups = computed(() => (moduleOn("groups") ? groups.value : groups.value.filter((g) => f.spec.groups.includes(g.id))));
const returned = computed(() => (saved.value?.status === "returned" ? lastNote(saved.value) : ""));
const nameOf = (tid) => teachers.value.find((t) => t.id === tid)?.name ?? saved.value?.coTeacherNames?.[saved.value.coTeachers.indexOf(tid)] ?? tid;
const choices = computed(() => teachers.value.filter((t) => t.active && t.id !== state.claims.tid && !f.coTeachers.includes(t.id)));
const groupNames = computed(() => ({ ...(saved.value?.targetGroupNames ?? {}), ...Object.fromEntries(groups.value.map((g) => [g.id, g.name])) }));
const addTeacher = (tid) => tid && f.coTeachers.push(tid);

const times = computed(() => (f.date && f.startTime && f.endTime && f.endTime > f.startTime ? { start: bangkokIso(f.date, f.startTime), end: bangkokIso(f.date, f.endTime) } : null));
const input = computed(() => times.value && !isEmptySpec(f.spec) ? { ...(id ? { id } : {}), ...times.value, targetSpec: f.spec, locationName: f.locationName, ipad: needs.value.includes("ipad") } : null);
const { check, checking, checkErr } = useRequestCheck(() => input.value);
// คำขอที่ส่งทันไว้แล้วและไม่ได้เลื่อนวัน ไม่นับว่าส่งช้า (ตรงกับที่เซิร์ฟเวอร์ตรวจ)
const late = computed(() => !!check.value?.late && !(saved.value && !saved.value.late && toMs(saved.value.start) === Date.parse(times.value?.start)));
const needReason = computed(() => late.value || !!check.value?.clashes.length);

function onFiles(ev) {
  const picked = [...(ev.target.files ?? [])];
  ev.target.value = "";
  const big = picked.filter((x) => x.size >= MAX_FILE_MB * 1024 * 1024);
  if (big.length) toast(`ไฟล์ใหญ่เกิน ${MAX_FILE_MB} MB: ${big.map((x) => x.name).join(", ")}`, "warn", 6000);
  const ok = picked.filter((x) => !big.includes(x));
  const room = MAX_FILES - f.files.length;
  if (ok.length > room) toast(`แนบได้ไม่เกิน ${MAX_FILES} ไฟล์`, "warn");
  f.files.push(...ok.slice(0, room).map((file) => ({ name: file.name.slice(0, 150), file })));
}

/** อัปโหลดไฟล์ที่เพิ่มใหม่ (อัปโหลดแล้วจำไว้ ส่งซ้ำไม่ต้องอัปโหลดใหม่) */
async function upload() {
  for (const [i, x] of f.files.entries()) {
    if (x.path) continue;
    const ext = (x.name.split(".").pop() || "dat").replace(/[^A-Za-z0-9]/g, "").slice(0, 5) || "dat";
    const path = `requestUploads/${state.claims.tid}/${Date.now()}-${i}.${ext}`;
    await uploadBytes(sref(storage, path), x.file, { contentType: x.file.type });
    x.path = path;
  }
  return f.files.map(({ path, name }) => ({ path, name }));
}

async function save() {
  err.value = "";
  if (isEmptySpec(f.spec)) err.value = "กรุณาเลือกนักเรียนที่เข้าร่วม";
  else if (!times.value) err.value = "เวลาจบต้องหลังเวลาเริ่ม";
  if (err.value) return;
  busy.value = true;
  try {
    const { name, objective, locationName, spec, coTeachers, needsNote, exceptionReason } = f;
    const files = await upload();
    await call("saveActivityRequest", { ...(id ? { id } : {}), ...times.value, name, objective, locationName, targetSpec: spec, coTeachers, needs: needs.value, needsNote, exceptionReason, files });
    toast(saved.value?.status === "pending" ? "บันทึกคำขอแล้ว" : "ส่งคำขอให้ฝ่ายกิจการนักเรียนแล้ว", "ok", 5000);
    router.replace("/t/requests");
  } catch (e) {
    err.value = errorText(e);
  }
  busy.value = false;
}

watch(
  requestsReady,
  async (ok) => {
    if (!ok || ready.value) return;
    try {
      [classes.value, groups.value, teachers.value] = await Promise.all([loadClasses(), loadGroups().catch(() => []), loadTeachers()]);
      if (id) {
        const r = await loadRequest(id).catch(() => null);
        if (!r || r.teacherId !== state.claims.tid || !isOpen(r)) {
          toast("แก้ไขคำขอนี้ไม่ได้แล้ว", "warn");
          router.replace("/t/requests");
          return;
        }
        saved.value = r;
        Object.assign(f, formOfSaved(r));
      }
      ready.value = true;
    } catch (e) {
      toast(errorText(e), "bad");
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.card p, .card .alert { margin: 0; }
.people { display: flex; flex-wrap: wrap; gap: 6px; }
.person { display: inline-flex; align-items: center; gap: 6px; }
.x { border: 0; background: none; cursor: pointer; color: var(--muted); font-size: 1rem; padding: 0 0 0 2px; }
.files { list-style: none; margin: 0; padding: 0; }
.files li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 4px 0; }
.files span { min-width: 0; overflow-wrap: anywhere; }
.attach { position: relative; justify-self: start; }
.attach input { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; opacity: 0; }
.attach:focus-within { outline: 3px solid color-mix(in srgb, var(--primary) 35%, transparent); }
</style>
