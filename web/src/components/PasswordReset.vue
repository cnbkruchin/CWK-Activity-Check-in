<template>
  <section class="card stack">
    <template v-if="!rows.length">
      <div class="row">
        <input v-model="q" placeholder="ค้นหาชื่อ/อีเมล/ห้อง เช่น ม.1/3" style="flex: 1; min-width: 180px" aria-label="ค้นหาครู" />
        <select v-model="grade" style="max-width: 150px" aria-label="กรองตามระดับชั้น">
          <option value="">ทุกระดับชั้น</option>
          <option v-for="g in grades" :key="g" :value="g">ม.{{ g }}</option>
        </select>
        <select v-model="scope" style="max-width: 170px" aria-label="กรองตามหน้าที่" @change="grade = ''">
          <option value="homeroom">ครูที่ปรึกษา</option>
          <option value="all">ครูทุกคน</option>
        </select>
      </div>

      <div class="table-wrap pick">
        <table>
          <thead>
            <tr>
              <th><input type="checkbox" :checked="allPicked" :indeterminate.prop="!allPicked && shown.some((t) => picked.has(t.id))" :disabled="!selectable.length" aria-label="เลือกทั้งหมดที่แสดง" @change="toggleAll" /></th>
              <th>ชื่อ</th><th>ห้องที่ปรึกษา</th><th>อีเมลที่ลงทะเบียน</th><th>รีเซ็ตล่าสุด</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="t in shown" :key="t.id" :class="{ on: picked.has(t.id) }">
              <td><input :id="`pw-${t.id}`" type="checkbox" :checked="picked.has(t.id)" :disabled="t.id === me" @change="toggle(t.id)" /></td>
              <td><label :for="`pw-${t.id}`">{{ t.name }}</label><div v-if="t.id === me" class="small muted">บัญชีของคุณ ใช้ “ลืมรหัสผ่าน” ในหน้าเข้าสู่ระบบ</div></td>
              <td class="small">{{ (t.homeroomClasses ?? []).map(classLabel).join(", ") || "-" }}</td>
              <td class="small">{{ t.email }}<br /><EmailStatus kind="teacher" :doc="t" short /></td>
              <td class="small">
                <template v-if="t.passwordReset?.at">{{ thaiDateShort(t.passwordReset.at) }}<br /><span v-if="t.passwordReset.temp" class="badge warn">ยังไม่ตั้งรหัสใหม่</span></template>
                <template v-else>-</template>
              </td>
            </tr>
            <tr v-if="!shown.length"><td colspan="5"><div v-if="loading" class="skeleton"></div><span v-else class="muted">ไม่พบครูตามที่เลือก</span></td></tr>
          </tbody>
        </table>
      </div>

      <fieldset class="stack">
        <legend>วิธีแจ้งครู</legend>
        <label class="check"><input v-model="email" type="checkbox" /> ส่งอีเมลลิงก์ตั้งรหัสผ่านใหม่</label>
        <p class="small muted hint">ส่งไปที่อีเมลที่ลงทะเบียนไว้ ครูกดลิงก์แล้วตั้งรหัสผ่านเอง ลิงก์มีอายุจำกัดและใช้ได้ครั้งเดียว ถ้าไม่พบให้ดูในจดหมายขยะ</p>
        <label class="check"><input v-model="temp" type="checkbox" /> ออกรหัสผ่านชั่วคราว พิมพ์ในใบแจ้ง PDF</label>
        <p class="small muted hint">รหัสเดิมใช้ไม่ได้ทันที และครูถูกออกจากระบบทุกเครื่อง เข้าด้วยรหัสชั่วคราวแล้วระบบให้ตั้งรหัสใหม่ก่อนใช้งาน</p>
      </fieldset>
      <button class="btn primary" type="button" :disabled="busy || !picked.size || (!email && !temp)" @click="run">
        {{ busy ? `กำลังรีเซ็ต ${done}/${picked.size} คน…` : `รีเซ็ตรหัสผ่าน ${picked.size} คน` }}
      </button>
      <div v-if="busy" class="progress"><span :style="{ width: `${(done / picked.size) * 100}%` }"></span></div>
    </template>

    <template v-else>
      <div class="alert" :class="problems.length ? 'warn' : 'ok'" role="status">
        <strong>รีเซ็ตแล้ว {{ rows.filter((r) => r.ok).length }} จาก {{ rows.length }} คน</strong>
        · ส่งอีเมลแล้ว {{ rows.filter((r) => r.mail === "sent").length }}
        <template v-if="slips"> · ออกรหัสชั่วคราว {{ slips }}</template>
        <div v-if="slips" class="small">รหัสชั่วคราวอยู่ในไฟล์ PDF เท่านั้น ระบบไม่เก็บไว้ ออกจากหน้านี้แล้วเรียกดูอีกไม่ได้</div>
      </div>
      <div class="row">
        <button class="btn primary" type="button" :disabled="printing" @click="pdf">{{ printing ? "กำลังสร้าง PDF…" : saved ? "ดาวน์โหลด PDF อีกครั้ง" : "ดาวน์โหลด PDF" }}</button>
        <button class="btn ghost" type="button" @click="finish">เสร็จแล้ว</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>ชื่อ</th><th>ห้องที่ปรึกษา</th><th>อีเมล</th><th>ส่งอีเมล</th><th>รหัสชั่วคราว</th></tr></thead>
          <tbody>
            <tr v-for="r in sortedRows" :key="r.id">
              <td>{{ r.name }}</td>
              <td class="small">{{ (r.homeroomClasses ?? []).map(classLabel).join(", ") || "-" }}</td>
              <td class="small">{{ r.email }}</td>
              <td><span class="badge" :class="r.mail === 'sent' ? 'ok' : r.error ? 'bad' : ''">{{ mailText(r) }}</span></td>
              <td class="small">{{ r.password ? "อยู่ใน PDF" : "-" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import EmailStatus from "./EmailStatus.vue";
import { errorText } from "../lib/api";
import { confirmBox } from "../lib/dialog";
import { classLabel, classSort } from "../lib/labels";
import { mailText, resetPasswords } from "../lib/passwordReset";
import { state } from "../lib/state";
import { thaiDateShort } from "../lib/time";
import { toast } from "../lib/toast";

const props = defineProps({ teachers: { type: Array, required: true }, loading: Boolean });
const emit = defineEmits(["done"]);

const me = state.claims.tid;
const q = ref("");
const grade = ref("");
const scope = ref("homeroom");
const picked = ref(new Set());
const email = ref(true);
const temp = ref(true);
const busy = ref(false);
const done = ref(0);
const rows = ref([]);
const finishedAt = ref(0);
const printing = ref(false);
const saved = ref(false);

const gradeOf = (c) => c.slice(1, 2);
const byRoom = (a, b) => {
  const [x, y] = [a.homeroomClasses?.[0], b.homeroomClasses?.[0]];
  return (x && y ? classSort(x, y) : x ? -1 : y ? 1 : 0) || String(a.name).localeCompare(String(b.name), "th");
};
const candidates = computed(() => props.teachers.filter((t) => t.active !== false && (scope.value === "all" || t.roles?.includes("homeroom"))).sort(byRoom));
const grades = computed(() => [...new Set(candidates.value.flatMap((t) => (t.homeroomClasses ?? []).map(gradeOf)))].sort());
const shown = computed(() => {
  const s = q.value.trim().toLowerCase();
  return candidates.value.filter(
    (t) =>
      (!grade.value || t.homeroomClasses?.some((c) => gradeOf(c) === grade.value)) &&
      (!s || `${t.name} ${t.email} ${(t.homeroomClasses ?? []).map(classLabel).join(" ")}`.toLowerCase().includes(s)),
  );
});
const selectable = computed(() => shown.value.filter((t) => t.id !== me));
const allPicked = computed(() => selectable.value.length > 0 && selectable.value.every((t) => picked.value.has(t.id)));
const sortedRows = computed(() => [...rows.value].sort(byRoom));
const problems = computed(() => rows.value.filter((r) => !r.ok || r.mail === "failed"));
const slips = computed(() => rows.value.filter((r) => r.password).length);

function toggle(id) {
  if (!picked.value.delete(id)) picked.value.add(id);
}
function toggleAll() {
  const add = !allPicked.value;
  selectable.value.forEach((t) => (add ? picked.value.add(t.id) : picked.value.delete(t.id)));
}

async function run() {
  // เรียงตามห้อง ใบแจ้งใน PDF จะได้แจกตามห้องได้ · รวมคนที่เลือกไว้แล้วแต่ถูกกรองออกจากตาราง
  const list = props.teachers.filter((t) => picked.value.has(t.id)).sort(byRoom);
  const what = [email.value && "ส่งอีเมลลิงก์ตั้งรหัสผ่านใหม่", temp.value && "เปลี่ยนเป็นรหัสชั่วคราวทันที รหัสเดิมใช้ไม่ได้ และออกจากระบบทุกเครื่อง"].filter(Boolean).join("\n");
  if (!(await confirmBox(`${list.slice(0, 5).map((t) => t.name).join(", ")}${list.length > 5 ? ` และอีก ${list.length - 5} คน` : ""}\n${what}`, { title: `รีเซ็ตรหัสผ่าน ${list.length} คน?`, okText: "รีเซ็ต", danger: true }))) return;
  busy.value = true;
  done.value = 0;
  const out = await resetPasswords(list, { email: email.value, tempPassword: temp.value }, (r) => (done.value = r.length));
  finishedAt.value = Date.now();
  saved.value = false;
  rows.value = out;
  picked.value = new Set();
  busy.value = false;
  emit("done");
  if (out.some((r) => r.ok)) await pdf();
}

async function pdf() {
  printing.value = true;
  try {
    const { passwordResetPdf } = await import("../lib/reports");
    await passwordResetPdf(sortedRows.value, { by: state.teacher?.name ?? "ผู้ดูแลระบบ", at: finishedAt.value });
    saved.value = true;
  } catch (e) {
    toast(`สร้าง PDF ไม่สำเร็จ: ${errorText(e)} กด “ดาวน์โหลด PDF” เพื่อลองใหม่`, "bad", 8000);
  }
  printing.value = false;
}

/** รหัสชั่วคราวเรียกดูซ้ำไม่ได้ ถามก่อนทิ้ง */
const mayLeave = async () => {
  if (busy.value) return confirmBox("กำลังรีเซ็ตรหัสผ่านอยู่ ถ้าออกตอนนี้จะไม่ได้ไฟล์ PDF", { title: "ออกจากหน้านี้?", okText: "ออก", danger: true });
  return !slips.value || confirmBox(saved.value ? "ตรวจว่าได้ไฟล์ PDF แล้ว ระบบไม่เก็บรหัสชั่วคราวไว้" : "ยังไม่ได้ดาวน์โหลด PDF รหัสชั่วคราวจะหายไป ต้องรีเซ็ตใหม่", { title: "ปิดผลการรีเซ็ต?", okText: "ปิด", danger: !saved.value });
};
async function finish() {
  if (!(await mayLeave())) return;
  rows.value = [];
  emit("done"); // ครูบางคนอาจตั้งรหัสใหม่ไปแล้วระหว่างนี้
}
onBeforeRouteLeave(mayLeave);
const beforeUnload = (e) => {
  if (busy.value || (slips.value && !saved.value)) e.preventDefault();
};
onMounted(() => window.addEventListener("beforeunload", beforeUnload));
onBeforeUnmount(() => window.removeEventListener("beforeunload", beforeUnload));
</script>

<style scoped>
.pick { max-height: 460px; overflow: auto; }
.pick thead th { position: sticky; top: 0; z-index: 1; }
.pick td label { cursor: pointer; }
.pick tr.on { background: color-mix(in srgb, var(--primary) 7%, #fff); }
.hint { margin: -6px 0 0 34px; }
</style>
