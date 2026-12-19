<template>
  <main class="container">
    <h1>นักเรียน</h1>

    <section class="card stack">
      <h2>นำเข้าจาก Excel</h2>
      <p class="small">
        คอลัมน์ (แถวแรกเป็นหัวตาราง): <strong>รหัสนักเรียน, เลขบัตรประจำตัวประชาชน, คำนำหน้า, ชื่อ, นามสกุล, ชั้น (1–6), ห้อง, เลขที่, วันเกิด (วว/ดด/ปปปป พ.ศ.), อีเมลโรงเรียน</strong>
        — นำเข้าซ้ำได้ ระบบจะอัปเดตข้อมูลเดิม (ไม่ลบการผูกเครื่อง/ใบหน้า)
      </p>
      <p class="small muted">
        <strong>เลขบัตรประจำตัวประชาชน</strong> (ไม่บังคับ) ใช้เป็นรหัสผ่านทางเลือกให้นักเรียนเข้าสู่ระบบด้วย “รหัสนักเรียน + เลขบัตรประชาชน”
        · ระบบตรวจหลักตรวจสอบ 13 หลัก และ<strong>ไม่เก็บเลขจริง</strong> (เก็บเฉพาะค่าแฮชที่ถอดกลับไม่ได้) · เว้นว่าง = คงค่าเดิม
        · นักเรียนที่ไม่มีเลขประจำตัวประชาชนใช้รหัส G ได้ · ตั้งรูปแบบเซลล์เป็น “ข้อความ” ใน Excel เพื่อไม่ให้เลข 0 นำหน้าหาย
      </p>
      <div class="row">
        <button class="btn sm" type="button" @click="template">ดาวน์โหลดไฟล์ตัวอย่าง</button>
        <input type="file" accept=".xlsx,.xls,.csv" @change="readFile" />
      </div>
      <template v-if="rows.length">
        <p>อ่านได้ {{ rows.length }} แถว ({{ classesInFile }} ห้อง) · มีเลขบัตรประชาชน {{ nidStats.ok }} คน<template v-if="nidStats.bad"> · <strong class="bad-text">เลขบัตรไม่ถูกต้อง {{ nidStats.bad }} แถว</strong> (แถวเหล่านี้จะไม่ถูกนำเข้า: {{ nidStats.badRows.slice(0, 10).join(", ") }}{{ nidStats.bad > 10 ? " …" : "" }})</template></p>
        <div class="table-wrap preview">
          <table>
            <thead><tr><th>แถว</th><th>รหัส</th><th>เลขบัตร ปชช.</th><th>ชื่อ</th><th>ชั้น/ห้อง</th><th>เลขที่</th><th>วันเกิด</th><th>อีเมล</th></tr></thead>
            <tbody>
              <tr v-for="r in rows.slice(0, 8)" :key="r.row">
                <td>{{ r.row }}</td><td>{{ r.studentId }}</td>
                <td class="nowrap"><span v-if="r.nidState === 'ok'">{{ r.nidMasked }}</span><span v-else-if="r.nidState === 'bad'" class="badge bad">ไม่ถูกต้อง</span><span v-else class="muted">—</span></td>
                <td>{{ r.prefix }}{{ r.firstName }} {{ r.lastName }}</td><td>ม.{{ r.gradeLevel }}/{{ r.room }}</td><td>{{ r.number }}</td><td>{{ r.birthDate }}</td><td>{{ r.schoolEmail }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <button class="btn primary" type="button" :disabled="busy" @click="upload">นำเข้า {{ rows.length }} คน</button>
        <div v-if="busy || progress" class="progress"><span :style="{ width: `${progress}%` }"></span></div>
      </template>
      <div v-if="report" class="alert" :class="report.errors.length ? 'warn' : 'ok'">
        เพิ่มใหม่ {{ report.created }} · อัปเดต {{ report.updated }} · ตั้งเลขบัตรประชาชน {{ report.nationalIds }} คน · ผิดพลาด {{ report.errors.length }}
        <ul v-if="report.errors.length" class="small"><li v-for="(e, i) in report.errors.slice(0, 50)" :key="i">แถว {{ e.row }}: {{ e.message }}</li></ul>
      </div>
    </section>

    <section class="card stack">
      <h2>รายชื่อและสถานะ</h2>
      <div class="row">
        <select v-model="classId" style="max-width: 200px">
          <option value="">เลือกห้อง</option>
          <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.label }} ({{ c.studentCount ?? 0 }})</option>
        </select>
        <label class="check"><input v-model="showInactive" type="checkbox" /> แสดงผู้ที่ไม่ใช้งาน</label>
        <button class="btn sm" type="button" :disabled="!classId" @click="printCards">พิมพ์บัตร QR ห้องนี้</button>
      </div>
      <div v-if="selected.length" class="row">
        <span>เลือก {{ selected.length }} คน:</span>
        <button class="btn sm" type="button" @click="setStatus('graduated')">จบการศึกษา</button>
        <button class="btn sm" type="button" @click="setStatus('transferred')">ย้ายออก</button>
        <button class="btn sm" type="button" @click="setStatus('suspended')">ระงับ</button>
        <button class="btn sm" type="button" @click="setStatus('active')">ใช้งาน</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th><input type="checkbox" :checked="allSelected" @change="toggleAll($event.target.checked)" /></th><th>เลขที่</th><th>รหัส</th><th>ชื่อ</th><th>สถานะ</th><th>ใบหน้า</th><th title="ใช้รหัสนักเรียน + เลขบัตรประชาชนเข้าสู่ระบบได้">เลขบัตร ปชช.</th><th>อีเมล</th></tr></thead>
          <tbody>
            <tr v-for="s in students" :key="s.studentId">
              <td><input v-model="selected" type="checkbox" :value="s.studentId" /></td>
              <td>{{ s.number }}</td><td>{{ s.studentId }}</td><td>{{ s.fullName }}</td>
              <td><span class="badge" :class="s.status === 'active' ? 'ok' : ''">{{ STATUS[s.status] }}</span></td>
              <td>{{ FACE_STATUS_LABEL[s.faceStatus] }}</td>
              <td><span v-if="s.hasNationalId" class="badge ok">✓ มีแล้ว</span><span v-else class="muted small">ยังไม่มี</span></td>
              <td class="small">{{ s.schoolEmail }}<br />{{ s.personalEmail }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { call, errorText } from "../../lib/api";
import { loadClasses, studentsOfClasses } from "../../lib/data";
import { classLabel, FACE_STATUS_LABEL } from "../../lib/labels";
import { askReason, toast } from "../../lib/toast";
import { isBlankNationalId, maskNationalId, normalizeNationalId } from "../../lib/nationalId";

const STATUS = { active: "ใช้งาน", graduated: "จบการศึกษา", transferred: "ย้ายออก", suspended: "ระงับ" };
const HEADERS = {
  studentId: ["รหัสนักเรียน", "รหัสประจำตัว", "รหัส", "studentid", "student_id"],
  nationalId: ["เลขบัตรประจำตัวประชาชน", "เลขประจำตัวประชาชน", "เลขบัตรประชาชน", "บัตรประชาชน", "เลขบัตร", "citizenid", "nationalid", "idcard", "id_card"],
  prefix: ["คำนำหน้า", "คำนำหน้าชื่อ", "prefix"],
  firstName: ["ชื่อ", "firstname", "first_name"],
  lastName: ["นามสกุล", "สกุล", "lastname", "last_name"],
  gradeLevel: ["ชั้น", "ระดับชั้น", "grade"],
  room: ["ห้อง", "room"],
  number: ["เลขที่", "number", "no"],
  birthDate: ["วันเกิด", "วันเดือนปีเกิด", "birthdate", "dob"],
  schoolEmail: ["อีเมลโรงเรียน", "อีเมล", "email", "schoolemail"],
};

const rows = ref([]);
const busy = ref(false);
const progress = ref(0);
const report = ref(null);
const classes = ref([]);
const classId = ref("");
const students = ref([]);
const selected = ref([]);
const showInactive = ref(false);
const classesInFile = computed(() => new Set(rows.value.map((r) => `${r.gradeLevel}-${r.room}`)).size);
const nidStats = computed(() => {
  const bad = rows.value.filter((r) => r.nidState === "bad");
  return { ok: rows.value.filter((r) => r.nidState === "ok").length, bad: bad.length, badRows: bad.map((r) => r.row) };
});
const allSelected = computed(() => students.value.length > 0 && selected.value.length === students.value.length);

const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, "");

async function readFile(ev) {
  const file = ev.target.files?.[0];
  if (!file) return;
  report.value = null;
  try {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
    const headerIdx = aoa.findIndex((r) => r.some((c) => HEADERS.studentId.map(norm).includes(norm(c))));
    if (headerIdx < 0) throw new Error("ไม่พบหัวตาราง “รหัสนักเรียน” ในไฟล์");
    const head = aoa[headerIdx].map(norm);
    const col = Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, head.findIndex((h) => names.map(norm).includes(h))]));
    const OPTIONAL = ["schoolEmail", "prefix", "nationalId"];
    const missing = Object.entries(col).filter(([k, i]) => i < 0 && !OPTIONAL.includes(k)).map(([k]) => HEADERS[k][0]);
    if (missing.length) throw new Error(`ไม่พบคอลัมน์: ${missing.join(", ")}`);
    rows.value = aoa
      .slice(headerIdx + 1)
      .map((r, i) => ({
        row: headerIdx + i + 2,
        studentId: String(r[col.studentId] ?? "").trim(),
        prefix: col.prefix >= 0 ? String(r[col.prefix] ?? "").trim() : "",
        firstName: String(r[col.firstName] ?? "").trim(),
        lastName: String(r[col.lastName] ?? "").trim(),
        gradeLevel: String(r[col.gradeLevel] ?? "").replace(/[^\d]/g, ""),
        room: Number(String(r[col.room] ?? "").replace(/[^\d]/g, "")),
        number: Number(r[col.number]),
        birthDate: r[col.birthDate],
        schoolEmail: col.schoolEmail >= 0 ? String(r[col.schoolEmail] ?? "").trim() : "",
        nationalId: col.nationalId >= 0 ? r[col.nationalId] : "",
      }))
      .filter((r) => r.studentId)
      .map((r) => {
        // ตรวจเลขบัตรก่อนส่ง (ส่งค่าดิบให้ Cloud Function ตรวจซ้ำและแฮช) — แสดงผลแบบปิดบังเท่านั้น
        if (isBlankNationalId(r.nationalId)) return { ...r, nationalId: "", nidState: "none" };
        const n = normalizeNationalId(r.nationalId);
        return { ...r, nationalId: n ?? String(r.nationalId), nidState: n ? "ok" : "bad", nidMasked: n ? maskNationalId(n) : "" };
      });
  } catch (e) {
    toast(e.message ?? "อ่านไฟล์ไม่สำเร็จ", "bad");
    rows.value = [];
  }
}

async function upload() {
  busy.value = true;
  progress.value = 0;
  const total = { created: 0, updated: 0, nationalIds: 0, errors: [] };
  try {
    for (let i = 0; i < rows.value.length; i += 300) {
      // ส่งเฉพาะฟิลด์ที่ Cloud Function ใช้ (ไม่ส่งค่าที่ใช้แสดงผล)
      const chunk = rows.value.slice(i, i + 300).map(({ nidState, nidMasked, ...r }) => r); // eslint-disable-line no-unused-vars
      const r = await call("importStudents", { rows: chunk }, { timeout: 540_000 });
      total.created += r.created;
      total.updated += r.updated;
      total.nationalIds += r.nationalIds ?? 0;
      total.errors.push(...r.errors);
      progress.value = Math.round(((i + chunk.length) / rows.value.length) * 100);
    }
    report.value = total;
    rows.value = [];
    classes.value = await loadClasses();
  } catch (e) {
    toast(errorText(e), "bad");
    report.value = total;
  }
  busy.value = false;
}

async function template() {
  const { saveXlsx } = await import("../../lib/reports");
  await saveXlsx(
    [
      {
        name: "นักเรียน",
        widths: [14, 20, 10, 16, 16, 6, 6, 6, 14, 28],
        rows: [
          ["รหัสนักเรียน", "เลขบัตรประจำตัวประชาชน", "คำนำหน้า", "ชื่อ", "นามสกุล", "ชั้น", "ห้อง", "เลขที่", "วันเกิด", "อีเมลโรงเรียน"],
          ["12345", "1100800123457", "ด.ช.", "สมชาย", "ใจดี", 1, 1, 1, "15/03/2556", "12345@school.ac.th"],
          ["12346", "", "ด.ญ.", "สมหญิง", "รักเรียน", 1, 1, 2, "02/11/2556", "12346@school.ac.th"],
        ],
      },
    ],
    "แบบฟอร์มนำเข้านักเรียน.xlsx",
  );
}

async function loadStudents() {
  selected.value = [];
  students.value = classId.value ? await studentsOfClasses([classId.value], { includeInactive: showInactive.value }) : [];
}

function toggleAll(on) {
  selected.value = on ? students.value.map((s) => s.studentId) : [];
}

async function setStatus(status) {
  const reason = askReason(`เปลี่ยนสถานะ ${selected.value.length} คน เป็น “${STATUS[status]}”${status === "graduated" || status === "transferred" ? " (ระบบจะลบข้อมูลใบหน้าทันที)" : ""}`);
  if (!reason) return;
  try {
    const r = await call("setStudentStatus", { studentIds: selected.value, status, reason }, { timeout: 300_000 });
    toast(`เปลี่ยนสถานะแล้ว ${r.changed} คน`, "ok");
    await loadStudents();
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function printCards() {
  try {
    const { cards } = await call("getStudentCards", { classId: classId.value });
    const { cardsPdf } = await import("../../lib/reports");
    await cardsPdf(cards, classLabel(classId.value));
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

watch([classId, showInactive], loadStudents);
onMounted(async () => (classes.value = await loadClasses()));
</script>

<style scoped>
.preview { max-height: 260px; }
.nowrap { white-space: nowrap; }
.bad-text { color: var(--bad, #dc3c3d); }
</style>
