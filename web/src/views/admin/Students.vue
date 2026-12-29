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
        ชั้น/ห้องใส่ได้ทั้ง <code>ชั้น 1 · ห้อง 3</code>, <code>ม.1</code> + <code>3</code>, หรือ <code>ม.1/3</code> ในคอลัมน์เดียว (หัวตาราง “ชั้น/ห้อง”) และใช้เลขไทยได้
        · ระบบจะแสดงว่านักเรียนแต่ละห้องจะไปอยู่ห้องไหน<strong>ก่อน</strong>กดนำเข้า
      </p>
      <p class="small muted">
        <strong>วันเกิด</strong> ใช้คอลัมน์ประเภทวันที่ของ Excel หรือข้อความก็ได้ เช่น <code>15/03/2556</code>, <code>15/3/56</code>, <code>15/03/2013</code>, <code>2013-03-15</code>, <code>15 มี.ค. 2556</code>
        (ไฟล์ .xlsx และ .csv) · ตรวจวันเกิดในตารางตัวอย่างก่อนกดนำเข้า — แถวที่อ่านไม่ได้จะไม่ถูกนำเข้า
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
        <p>อ่านได้ {{ rows.length }} แถว ({{ classSummary.length }} ห้อง) · มีเลขบัตรประชาชน {{ nidStats.ok }} คน<template v-if="nidStats.bad"> · <strong class="bad-text">เลขบัตรไม่ถูกต้อง {{ nidStats.bad }} แถว</strong> (แถวเหล่านี้จะไม่ถูกนำเข้า: {{ nidStats.badRows.slice(0, 10).join(", ") }}{{ nidStats.bad > 10 ? " …" : "" }})</template></p>
        <div class="class-summary">
          <span class="small muted">นักเรียนจะไปอยู่ห้อง:</span>
          <span v-for="c in classSummary" :key="c.classId" class="chip" :class="{ fresh: c.isNew }" :title="c.isNew ? 'ห้องนี้ยังไม่มีในระบบ ระบบจะสร้างห้องใหม่' : ''">
            {{ classLabel(c.classId) }} · {{ c.count }} คน<strong v-if="c.isNew"> · ห้องใหม่</strong>
          </span>
        </div>
        <p v-if="newClasses.length" class="small alert warn">
          มีห้องที่ยังไม่มีในระบบ: <strong>{{ newClasses.map(classLabel).join(", ") }}</strong> — ตรวจว่าเป็นห้องที่ถูกต้อง (เช่น ม.1/3 ไม่ใช่ ม.1/13) ก่อนกดนำเข้า
        </p>
        <div v-if="classErrors.length" class="alert bad small">
          <strong>ชั้น/ห้องไม่ถูกต้อง {{ classErrors.length }} แถว</strong> (แถวเหล่านี้จะไม่ถูกนำเข้า แก้ไฟล์แล้วนำเข้าใหม่ได้)
          <ul><li v-for="r in classErrors.slice(0, 10)" :key="r.row">แถว {{ r.row }} ({{ r.studentId }}): {{ r.classError }}</li></ul>
        </div>
        <div v-if="birthErrors.length" class="alert bad small">
          <strong>วันเกิดอ่านไม่ได้ {{ birthErrors.length }} แถว</strong> (แถวเหล่านี้จะไม่ถูกนำเข้า แก้ไฟล์แล้วนำเข้าใหม่ได้)
          <ul><li v-for="r in birthErrors.slice(0, 10)" :key="r.row">แถว {{ r.row }} ({{ r.studentId }}): {{ r.birthError }}</li></ul>
        </div>
        <p v-if="dateOrder === 'mdy'" class="small alert warn">
          วันเกิดในไฟล์นี้เป็นแบบ <strong>เดือน/วัน/ปี</strong> (เช่น 3/15/2013 ตามการตั้งค่าภาษาอังกฤษของ Excel) ระบบอ่านเป็นวัน/เดือน/ปีให้แล้ว — ตรวจวันเกิดในตารางตัวอย่างก่อนกดนำเข้า
        </p>
        <div v-if="checking" class="small muted">กำลังตรวจกับรายชื่อนักเรียนเดิม…</div>
        <div v-else-if="changes.moved.length || changes.renamed.length" class="alert warn small">
          <template v-if="changes.moved.length">
            <strong>นักเรียนเดิม {{ changes.moved.length }} คนจะถูกย้ายห้อง</strong>
            <ul><li v-for="m in changes.moved.slice(0, 10)" :key="m.studentId">{{ m.studentId }} {{ m.name }}: {{ classLabel(m.from) }} → {{ classLabel(m.to) }}</li></ul>
          </template>
          <template v-if="changes.renamed.length">
            <strong>รหัสซ้ำกับนักเรียนเดิมแต่ชื่อต่างกัน {{ changes.renamed.length }} คน</strong> — ถ้ารหัสในไฟล์ผิด ข้อมูลนักเรียนเดิมจะถูกเขียนทับ
            <ul><li v-for="m in changes.renamed.slice(0, 10)" :key="m.studentId">{{ m.studentId }}: เดิม “{{ m.before }}” → ไฟล์ “{{ m.after }}”</li></ul>
          </template>
        </div>
        <div class="table-wrap preview">
          <table>
            <thead><tr><th>แถว</th><th>รหัส</th><th>เลขบัตร ปชช.</th><th>ชื่อ</th><th>ชั้น/ห้อง</th><th>เลขที่</th><th>วันเกิด</th><th>อีเมล</th></tr></thead>
            <tbody>
              <tr v-for="r in previewRows" :key="r.row" :class="{ 'row-bad': r.classError || r.birthError }">
                <td>{{ r.row }}</td><td>{{ r.studentId }}</td>
                <td class="nowrap"><span v-if="r.nidState === 'ok'">{{ r.nidMasked }}</span><span v-else-if="r.nidState === 'bad'" class="badge bad">ไม่ถูกต้อง</span><span v-else class="muted">—</span></td>
                <td>{{ r.prefix }}{{ r.firstName }} {{ r.lastName }}</td>
                <td class="nowrap"><span v-if="r.classError" class="badge bad" :title="r.classError">ไม่ถูกต้อง</span><template v-else>{{ classLabel(r.classId) }}</template></td>
                <td>{{ r.number }}</td>
                <td class="nowrap" :title="`ในไฟล์: ${r.birthRaw}`"><span v-if="r.birthError" class="badge bad" :title="r.birthError">ไม่ถูกต้อง</span><template v-else>{{ thaiDate(r.birthDate) }}</template></td>
                <td>{{ r.schoolEmail }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <button class="btn primary" type="button" :disabled="busy || checking || !validRows.length" @click="upload">นำเข้า {{ validRows.length }} คน</button>
        <div v-if="busy || progress" class="progress"><span :style="{ width: `${progress}%` }"></span></div>
      </template>
      <div v-if="report" class="alert" :class="report.errors.length ? 'warn' : 'ok'">
        เพิ่มใหม่ {{ report.created }} · อัปเดต {{ report.updated }}<template v-if="report.moved"> (ย้ายห้อง {{ report.moved }})</template> · ตั้งเลขบัตรประชาชน {{ report.nationalIds }} คน · ผิดพลาด {{ report.errors.length }}
        <div v-if="report.classes?.length" class="small">ห้องที่นำเข้า: {{ report.classes.map(classLabel).join(", ") }}</div>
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
              <td class="small"><div v-for="e in [s.schoolEmail, s.personalEmail].filter(Boolean)" :key="e">{{ e }}</div><EmailStatus kind="student" :doc="s" short /></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import EmailStatus from "../../components/EmailStatus.vue";
import { call, errorText } from "../../lib/api";
import { loadClasses, studentsByIds, studentsOfClasses } from "../../lib/data";
import { arabicDigits, parseClassCells } from "../../lib/classes";
import { decodeCsv, detectDateOrder, parseBirthDate, thaiDate } from "../../lib/birthdate";
import { classLabel, classSort, FACE_STATUS_LABEL } from "../../lib/labels";
import { askReason, confirmBox } from "../../lib/dialog";
import { toast } from "../../lib/toast";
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
  classCombined: ["ชั้น/ห้อง", "ชั้นห้อง", "ห้องเรียน", "ชั้นเรียน", "class", "classroom"],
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
const checking = ref(false);
const changes = ref({ moved: [], renamed: [] });
const dateOrder = ref("dmy");
const validRows = computed(() => rows.value.filter((r) => !r.classError && !r.birthError));
const classErrors = computed(() => rows.value.filter((r) => r.classError));
const birthErrors = computed(() => rows.value.filter((r) => r.birthError));
const badRows = computed(() => rows.value.filter((r) => r.classError || r.birthError));
const classSummary = computed(() => {
  const known = new Set(classes.value.map((c) => c.id));
  const m = new Map();
  for (const r of validRows.value) m.set(r.classId, (m.get(r.classId) ?? 0) + 1);
  return [...m.entries()].sort(([a], [b]) => classSort(a, b)).map(([classId, count]) => ({ classId, count, isNew: !known.has(classId) }));
});
const newClasses = computed(() => classSummary.value.filter((c) => c.isNew).map((c) => c.classId));
/** แสดงแถวที่มีปัญหาก่อน แล้วตามด้วยตัวอย่างแถวปกติ */
const previewRows = computed(() => [...badRows.value.slice(0, 5), ...validRows.value.slice(0, 8)]);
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
    const bytes = await file.arrayBuffer();
    // CSV: อ่านทุกช่องเป็นข้อความตามที่เห็นในไฟล์ (ไม่ให้ไลบรารีเดาวันที่แบบเดือน/วัน/ปี ของสหรัฐฯ
    // ซึ่งทำให้ 05/03/2556 กลายเป็น 3 พ.ค. หรือห้อง 1/3 กลายเป็นวันที่ และไม่ตัดเลข 0 นำหน้า)
    const isCsv = /\.csv$/i.test(file.name) || /csv|text\/plain/i.test(file.type);
    const wb = isCsv ? XLSX.read(decodeCsv(bytes), { type: "string", raw: true }) : XLSX.read(bytes, { type: "array", cellDates: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
    const headerIdx = aoa.findIndex((r) => r.some((c) => HEADERS.studentId.map(norm).includes(norm(c))));
    if (headerIdx < 0) throw new Error("ไม่พบหัวตาราง “รหัสนักเรียน” ในไฟล์");
    const head = aoa[headerIdx].map(norm);
    const col = Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, head.findIndex((h) => names.map(norm).includes(h))]));
    const OPTIONAL = ["schoolEmail", "prefix", "nationalId", "gradeLevel", "room", "classCombined"];
    const missing = Object.entries(col).filter(([k, i]) => i < 0 && !OPTIONAL.includes(k)).map(([k]) => HEADERS[k][0]);
    if (col.classCombined < 0 && (col.gradeLevel < 0 || col.room < 0)) {
      // ยอมให้มีคอลัมน์ "ชั้น" เดียวที่ใส่ "ม.1/3" ได้ (ตรวจรายแถว)
      if (col.gradeLevel < 0 && col.room < 0) missing.push("ชั้น", "ห้อง");
    }
    if (missing.length) throw new Error(`ไม่พบคอลัมน์: ${missing.join(", ")}`);
    const at = (r, k) => (col[k] >= 0 ? r[col[k]] ?? "" : "");
    const text = (v) => arabicDigits(v).trim();
    const body = aoa.slice(headerIdx + 1);
    dateOrder.value = detectDateOrder(body.map((r) => at(r, "birthDate")));
    rows.value = body
      .map((r, i) => {
        const cls = parseClassCells({ grade: at(r, "gradeLevel"), room: at(r, "room"), combined: at(r, "classCombined") });
        const birth = at(r, "birthDate");
        const birthRaw = String(birth ?? "").trim();
        const birthIso = parseBirthDate(birth, dateOrder.value);
        return {
          row: headerIdx + i + 2,
          studentId: text(at(r, "studentId")),
          prefix: String(at(r, "prefix")).trim(),
          firstName: String(at(r, "firstName")).trim(),
          lastName: String(at(r, "lastName")).trim(),
          gradeLevel: cls.error ? "" : String(cls.gradeLevel),
          room: cls.error ? 0 : cls.room,
          classId: cls.classId ?? "",
          classError: cls.error ?? "",
          number: Number(text(at(r, "number"))),
          birthDate: birthIso ?? "",
          birthRaw,
          birthError: birthIso ? "" : birthRaw ? `วันเกิด “${birthRaw}” อ่านไม่ได้ (ใช้ วว/ดด/ปปปป เช่น 15/03/2556)` : "ไม่มีวันเกิด",
          schoolEmail: String(at(r, "schoolEmail")).trim(),
          nationalId: at(r, "nationalId"),
        };
      })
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
  ev.target.value = "";
  await checkExisting();
}

/** ตรวจกับนักเรียนที่มีอยู่แล้ว: ใครจะถูกย้ายห้อง และรหัสไหนซ้ำแต่ชื่อไม่ตรง (มักเกิดจากรหัสในไฟล์ผิด) */
async function checkExisting() {
  changes.value = { moved: [], renamed: [] };
  const list = validRows.value;
  if (!list.length) return;
  checking.value = true;
  try {
    const prev = new Map((await studentsByIds(list.map((r) => r.studentId))).map((s) => [s.studentId ?? s.id, s]));
    const moved = [];
    const renamed = [];
    for (const r of list) {
      const s = prev.get(r.studentId);
      if (!s) continue;
      if (s.classId !== r.classId) moved.push({ studentId: r.studentId, name: s.fullName, from: s.classId, to: r.classId });
      const before = `${s.firstName ?? ""} ${s.lastName ?? ""}`.trim();
      const after = `${r.firstName} ${r.lastName}`.trim();
      if (before && before.replace(/\s+/g, "") !== after.replace(/\s+/g, "")) renamed.push({ studentId: r.studentId, before: s.fullName ?? before, after: `${r.prefix}${after}` });
    }
    changes.value = { moved, renamed };
  } catch {
    /* ตรวจไม่ได้ก็ยังนำเข้าได้ (แสดงผลหลังนำเข้า) */
  }
  checking.value = false;
}

async function upload() {
  const { moved, renamed } = changes.value;
  const warn = [
    moved.length ? `· ย้ายห้องนักเรียนเดิม ${moved.length} คน` : "",
    renamed.length ? `· รหัสซ้ำกับนักเรียนเดิมแต่ชื่อต่างกัน ${renamed.length} คน (ข้อมูลเดิมจะถูกเขียนทับ)` : "",
    newClasses.value.length ? `· สร้างห้องใหม่: ${newClasses.value.map(classLabel).join(", ")}` : "",
  ].filter(Boolean);
  if (warn.length && !(await confirmBox(warn.join("\n"), { title: `ยืนยันนำเข้า ${validRows.value.length} คน?`, okText: "นำเข้า" }))) return;
  busy.value = true;
  progress.value = 0;
  const list = validRows.value;
  const imported = classSummary.value.map((c) => c.classId);
  const total = { created: 0, updated: 0, moved: 0, nationalIds: 0, classes: imported, errors: badRows.value.map((r) => ({ row: r.row, message: [r.classError, r.birthError].filter(Boolean).join(" · ") })) };
  try {
    for (let i = 0; i < list.length; i += 300) {
      // ส่งเฉพาะฟิลด์ที่ Cloud Function ใช้ (ไม่ส่งค่าที่ใช้แสดงผล)
      const chunk = list.slice(i, i + 300).map(({ nidState, nidMasked, classId: _c, classError, birthRaw, birthError, ...r }) => r); // eslint-disable-line no-unused-vars
      const r = await call("importStudents", { rows: chunk }, { timeout: 540_000 });
      total.created += r.created;
      total.updated += r.updated;
      total.moved += r.moved ?? 0;
      total.nationalIds += r.nationalIds ?? 0;
      total.errors.push(...r.errors);
      progress.value = Math.round(((i + chunk.length) / list.length) * 100);
    }
    total.errors.sort((a, b) => a.row - b.row);
    report.value = total;
    rows.value = [];
    changes.value = { moved: [], renamed: [] };
    classes.value = await loadClasses();
    // นำเข้าห้องเดียว: เปิดรายชื่อห้องนั้นให้ตรวจทันที
    if (imported.length === 1) classId.value = imported[0];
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
  const erases = status === "graduated" || status === "transferred";
  const reason = await askReason(`เปลี่ยนสถานะ ${selected.value.length} คน เป็น “${STATUS[status]}”${erases ? "\nระบบจะลบข้อมูลใบหน้าทันที" : ""}`, { title: "เปลี่ยนสถานะนักเรียน", danger: erases });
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
.class-summary { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.class-summary .chip.fresh { background: #fff2d6; outline: 1px solid var(--warn, #c98a00); }
.row-bad td { background: #fdeeee; }
</style>
