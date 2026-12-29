<template>
  <main class="container">
    <div class="row between">
      <h1>ครูและผู้ดูแลระบบ</h1>
      <button class="btn primary" type="button" @click="edit(null)">+ เพิ่มครู</button>
    </div>
    <div class="tabs">
      <button v-for="(v, k) in tabs" :key="k" :class="{ active: tab === k }" type="button" @click="tab = k">{{ v }}</button>
    </div>

    <!-- ฟอร์มเพิ่ม/แก้ไข -->
    <div v-if="form" class="modal-back" @click.self="form = null">
      <form class="modal stack wide" @submit.prevent="save">
        <h2>{{ form.id ? "แก้ไข" : "เพิ่ม" }}บัญชีครู</h2>
        <div class="grid-2">
          <label class="field">ชื่อ-สกุล (รวมคำนำหน้า)<input v-model="form.name" required maxlength="120" placeholder="นางสาวสมศรี ใจดี" /></label>
          <label class="field">อีเมล (Google หรือใช้เข้าสู่ระบบด้วยรหัสผ่าน)<input v-model="form.email" type="email" required /></label>
          <label class="field">เบอร์โทรศัพท์ (ไม่บังคับ)<input v-model="form.phone" type="tel" inputmode="tel" maxlength="20" placeholder="081-234-5678" /></label>
          <label class="field">กลุ่มสาระ/ฝ่าย (ไม่บังคับ)<input v-model="form.department" maxlength="100" list="departments" /></label>
          <label class="field">ตำแหน่ง (ไม่บังคับ)<input v-model="form.position" maxlength="100" placeholder="ครู, ครูชำนาญการ" /></label>
        </div>
        <datalist id="departments"><option v-for="d in departments" :key="d" :value="d" /></datalist>

        <fieldset>
          <legend>กลุ่มผู้ใช้และหน้าที่ (เลือกได้หลายข้อ)</legend>
          <div class="role-groups">
            <label v-for="g in STAFF_GROUPS" :key="g" :class="{ on: form.roles.includes(GROUPS[g].role) }">
              <input v-model="form.roles" type="checkbox" :value="GROUPS[g].role" />
              <span class="ic" :class="`duty-${g}`"><AppIcon :name="GROUPS[g].icon" size="20" /></span>
              <div>
                <strong>{{ GROUPS[g].label }}</strong>
                <ul class="small muted"><li v-for="d in GROUPS[g].duties" :key="d">{{ d }}</li></ul>
              </div>
            </label>
          </div>
          <p class="small muted">1 หน้าที่ = 1 กลุ่ม มีหน้าแรกและเมนูของตัวเอง · ผู้ที่ทำหลายหน้าที่สลับกลุ่มเองได้ในเมนู</p>
        </fieldset>

        <fieldset v-if="form.roles.includes('homeroom')">
          <legend>ห้องที่ปรึกษา (ไม่เกิน {{ MAX_CLASSES }} ห้อง) · เลือกแล้ว {{ form.homeroomClasses.length }}</legend>
          <p v-if="!formGrades.length" class="small muted">ยังไม่มีห้องในระบบ — พิมพ์ห้องด้านล่างเพื่อเพิ่ม (เช่น ม.1/3) หรือนำเข้านักเรียนก่อน</p>
          <div v-for="g in formGrades" :key="g.grade" class="grade-row">
            <span class="small muted grade">ม.{{ g.grade }}</span>
            <label v-for="c in g.classes" :key="c.id" class="room" :class="{ on: form.homeroomClasses.includes(c.id) }" :title="otherAdvisors(c).join(', ')">
              <input v-model="form.homeroomClasses" type="checkbox" :value="c.id" :disabled="!form.homeroomClasses.includes(c.id) && form.homeroomClasses.length >= MAX_CLASSES" />
              {{ c.label ?? classLabel(c.id) }}<sup v-if="otherAdvisors(c).length">{{ otherAdvisors(c).length }}</sup>
            </label>
          </div>
          <div class="row">
            <input v-model="formRoom" placeholder="เพิ่มห้องที่ยังไม่มีในรายการ เช่น ม.1/3" style="max-width: 280px" @keydown.enter.prevent="addFormRoom" />
            <button class="btn sm" type="button" :disabled="!formRoom.trim()" @click="addFormRoom">เพิ่มห้อง</button>
          </div>
          <p class="small muted">ตัวเลขยก = จำนวนครูที่ปรึกษาคนอื่นของห้องนั้น (ชี้เมาส์เพื่อดูชื่อ) · ห้องที่เพิ่มเองจะแสดงในระบบเมื่อบันทึก และนำเข้านักเรียนเข้าห้องนั้นภายหลังได้</p>
        </fieldset>

        <div class="grid-2">
          <label class="field">จำนวนเครื่องสูงสุด (ว่าง = ตามบทบาท)<input v-model="form.maxDevices" type="number" min="1" max="10" /></label>
          <label class="field">รหัสผ่านเริ่มต้น (ไม่บังคับ อย่างน้อย 8 ตัว)<input v-model="form.password" type="password" minlength="8" autocomplete="new-password" /></label>
        </div>
        <label class="check"><input v-model="form.active" type="checkbox" /> เปิดใช้งาน</label>
        <div class="row">
          <button class="btn primary" :disabled="busy || !form.roles.length">บันทึก</button>
          <button class="btn ghost" type="button" @click="form = null">ยกเลิก</button>
        </div>
      </form>
    </div>

    <!-- รายชื่อครู -->
    <section v-if="tab === 'list'" class="card">
      <div class="row">
        <input v-model="q" placeholder="ค้นหาชื่อ/อีเมล/กลุ่มสาระ" style="flex: 1; min-width: 180px" />
        <select v-model="groupFilter" style="max-width: 260px" aria-label="กรองตามกลุ่มผู้ใช้">
          <option value="">ทุกกลุ่ม ({{ list.length }})</option>
          <option v-for="g in STAFF_GROUPS" :key="g" :value="g">{{ GROUPS[g].label }} ({{ countIn(g) }})</option>
        </select>
        <button class="btn sm" type="button" @click="exportList">ส่งออก Excel</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>ชื่อ</th><th>อีเมล / โทร</th><th>กลุ่มผู้ใช้</th><th>ห้องที่ปรึกษา</th><th>สถานะ</th><th></th></tr></thead>
          <tbody>
            <tr v-for="t in shown" :key="t.id">
              <td>{{ t.name }}<div v-if="t.position || t.department" class="small muted">{{ [t.position, t.department].filter(Boolean).join(" · ") }}</div></td>
              <td class="small">{{ t.email }}<br /><EmailStatus kind="teacher" :doc="t" short /><div v-if="t.phone" class="muted">{{ fmtPhone(t.phone) }}</div></td>
              <td class="small">
                <span v-for="g in groupsOf(t.roles ?? [])" :key="g" class="badge duty" :class="`duty-${g}`">{{ GROUPS[g].label }}</span>
              </td>
              <td class="small">{{ (t.homeroomClasses ?? []).map(classLabel).join(", ") || "-" }}</td>
              <td><span class="badge" :class="t.active ? 'ok' : 'bad'">{{ t.active ? "ใช้งาน" : "ปิด" }}</span></td>
              <td><button class="btn sm" type="button" @click="edit(t)">แก้ไข</button></td>
            </tr>
            <tr v-if="!shown.length"><td colspan="6"><div v-if="loading" class="skeleton"></div><span v-else class="muted">ไม่พบรายชื่อ</span></td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- ครูที่ปรึกษารายห้อง -->
    <section v-if="tab === 'advisors'" class="card stack">
      <p class="small">
        ห้องทั้งหมด {{ classes.length }} ห้อง ·
        <span :class="{ err: noAdvisor.length }">ยังไม่มีครูที่ปรึกษา {{ noAdvisor.length }} ห้อง</span>
        <span v-if="noAdvisor.length" class="muted">({{ noAdvisor.map((c) => c.label ?? classLabel(c.id)).join(", ") }})</span>
      </p>
      <div class="row">
        <label class="check"><input v-model="onlyMissing" type="checkbox" /> แสดงเฉพาะห้องที่ยังไม่มีครูที่ปรึกษา</label>
        <span style="flex: 1"></span>
        <input v-model="newRoom" placeholder="ห้องที่ไม่มีในรายการ เช่น ม.1/3" style="max-width: 240px" @keydown.enter.prevent="addRoom" />
        <button class="btn sm" type="button" :disabled="!newRoom.trim()" @click="addRoom">เพิ่มห้อง</button>
      </div>
      <p class="small muted">ห้องจะแสดงในรายการเมื่อมีนักเรียนหรือมีครูที่ปรึกษา · ห้องที่เพิ่มใหม่ให้กำหนดครูแล้วกดบันทึก จากนั้นนำเข้านักเรียนของห้องนั้นได้ตามปกติ</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>ห้อง</th><th class="right">นักเรียน</th><th>ครูที่ปรึกษา</th><th></th></tr></thead>
          <tbody>
            <tr v-for="c in advisorRows" :key="c.id">
              <td><strong>{{ c.label ?? classLabel(c.id) }}</strong> <span v-if="c.local" class="badge info">ใหม่ ยังไม่บันทึก</span></td>
              <td class="right">{{ c.studentCount ?? 0 }}</td>
              <td>
                <template v-if="editingClass === c.id">
                  <div class="stack">
                    <div class="row">
                      <span v-for="id in pick" :key="id" class="chip">{{ teacherName(id) }} <button class="x" type="button" :aria-label="`เอา ${teacherName(id)} ออก`" @click="pick = pick.filter((x) => x !== id)">×</button></span>
                    </div>
                    <select v-if="pick.length < MAX_ADVISORS" :value="''" @change="addPick($event.target.value); $event.target.value = ''">
                      <option value="">+ เลือกครู…</option>
                      <option v-for="t in pickable" :key="t.id" :value="t.id">{{ t.name }}{{ t.homeroomClasses?.length ? ` (ที่ปรึกษา ${t.homeroomClasses.map(classLabel).join(", ")})` : "" }}</option>
                    </select>
                  </div>
                </template>
                <template v-else>
                  <span v-for="a in advisorsOf(c)" :key="a.id" class="chip">{{ a.name }}</span>
                  <span v-if="!advisorsOf(c).length" class="badge warn">ยังไม่มี</span>
                </template>
              </td>
              <td class="row">
                <template v-if="editingClass === c.id">
                  <button class="btn sm primary" type="button" :disabled="busy" @click="saveAdvisors(c)">บันทึก</button>
                  <button class="btn sm ghost" type="button" @click="cancelAdvisors(c)">ยกเลิก</button>
                </template>
                <button v-else class="btn sm" type="button" @click="startAdvisors(c)">กำหนดครู</button>
              </td>
            </tr>
            <tr v-if="!advisorRows.length"><td colspan="4" class="muted">{{ classes.length ? "ทุกห้องมีครูที่ปรึกษาแล้ว" : "ยังไม่มีห้องในระบบ (นำเข้านักเรียนก่อน)" }}</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- รีเซ็ตรหัสผ่าน -->
    <PasswordReset v-if="passwordsOpened" v-show="tab === 'passwords'" :teachers="list" :loading="loading" @done="reload" />

    <!-- นำเข้าจาก Excel -->
    <section v-if="tab === 'import'" class="card stack">
      <p class="small">
        คอลัมน์ (แถวแรกเป็นหัวตาราง): <strong>ชื่อ-สกุล, อีเมล</strong> (จำเป็น) และ บทบาท, ห้องที่ปรึกษา, เบอร์โทร, กลุ่มสาระ/ฝ่าย, ตำแหน่ง (ไม่บังคับ)
      </p>
      <ul class="small">
        <li>บทบาทใส่ได้หลายค่าคั่นด้วยจุลภาค เช่น <code>ครูที่ปรึกษา, ครูผู้รับผิดชอบกิจกรรม</code> (ว่าง = ครูผู้รับผิดชอบกิจกรรม หรือครูที่ปรึกษาถ้าระบุห้อง)</li>
        <li>ห้องที่ปรึกษาใช้รูปแบบ <code>ม.1/1</code> หลายห้องคั่นด้วยจุลภาค ระบุห้องแล้วได้บทบาทครูที่ปรึกษาอัตโนมัติ</li>
        <li>นำเข้าซ้ำได้: จับคู่ครูเดิมด้วยอีเมล ช่องที่ว่างจะคงค่าเดิม ไม่เปลี่ยนสถานะเปิด/ปิดบัญชี</li>
        <li>ครูเข้าสู่ระบบด้วย Google ตามอีเมลที่นำเข้า (ถ้าต้องใช้รหัสผ่าน ให้ตั้งรายคนในหน้ารายชื่อครู)</li>
      </ul>
      <div class="row">
        <button class="btn sm" type="button" @click="template">ดาวน์โหลดไฟล์ตัวอย่าง</button>
        <input type="file" accept=".xlsx,.xls,.csv" @change="readFile" />
      </div>
      <template v-if="rows.length">
        <p>อ่านได้ {{ rows.length }} แถว · ครูใหม่ {{ rows.filter((r) => !byEmail[r.email.toLowerCase()]).length }} · ครูเดิม {{ rows.filter((r) => byEmail[r.email.toLowerCase()]).length }}</p>
        <div class="table-wrap preview">
          <table>
            <thead><tr><th>แถว</th><th>ชื่อ-สกุล</th><th>อีเมล</th><th>บทบาท</th><th>ห้องที่ปรึกษา</th><th>โทร</th><th>กลุ่มสาระ/ฝ่าย</th></tr></thead>
            <tbody>
              <tr v-for="r in rows.slice(0, 10)" :key="r.row">
                <td>{{ r.row }}</td><td>{{ r.name }}</td><td>{{ r.email }} <span v-if="byEmail[r.email.toLowerCase()]" class="badge info">มีอยู่แล้ว</span></td>
                <td>{{ r.roles }}</td><td>{{ r.homeroomClasses }}</td><td>{{ r.phone }}</td><td>{{ r.department }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <button class="btn primary" type="button" :disabled="busy" @click="upload">นำเข้า {{ rows.length }} คน</button>
        <div v-if="busy && progress" class="progress"><span :style="{ width: `${progress}%` }"></span></div>
      </template>
      <div v-if="report" class="alert" :class="report.errors.length ? 'warn' : 'ok'">
        เพิ่มใหม่ {{ report.created }} · อัปเดต {{ report.updated }} · ผิดพลาด {{ report.errors.length }}
        <ul v-if="report.errors.length" class="small"><li v-for="(e, i) in report.errors.slice(0, 50)" :key="i">แถว {{ e.row }}: {{ e.message }}</li></ul>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import AppIcon from "../../components/AppIcon.vue";
import EmailStatus from "../../components/EmailStatus.vue";
import PasswordReset from "../../components/PasswordReset.vue";
import { GROUPS, groupsOf, STAFF_GROUPS } from "../../lib/groups";
import { call, errorText } from "../../lib/api";
import { loadClasses, loadTeachers } from "../../lib/data";
import { classLabel, classSort, ROLE_DESC, ROLE_LABEL, TEACHER_ROLES } from "../../lib/labels";
import { parseClassId } from "../../lib/classes";
import { toast } from "../../lib/toast";

const MAX_CLASSES = 6;
const MAX_ADVISORS = 4;
const tabs = { list: "รายชื่อ", advisors: "ครูที่ปรึกษารายห้อง", passwords: "รีเซ็ตรหัสผ่าน", import: "นำเข้าจาก Excel" };
const HEADERS = {
  name: ["ชื่อ-สกุล", "ชื่อ-นามสกุล", "ชื่อสกุล", "ชื่อครู", "ชื่อ", "name"],
  lastName: ["นามสกุล", "สกุล", "lastname"],
  email: ["อีเมล", "email", "e-mail", "gmail", "อีเมล์"],
  roles: ["บทบาท", "roles", "role"],
  homeroomClasses: ["ห้องที่ปรึกษา", "ครูที่ปรึกษาห้อง", "ประจำชั้น", "ห้อง", "homeroom"],
  phone: ["เบอร์โทร", "เบอร์โทรศัพท์", "โทรศัพท์", "โทร", "phone", "tel"],
  department: ["กลุ่มสาระ/ฝ่าย", "กลุ่มสาระ", "ฝ่าย", "กลุ่มงาน", "department"],
  position: ["ตำแหน่ง", "position"],
};

const { query } = useRoute();
const tab = ref(["advisors", "passwords"].includes(query.tab) ? query.tab : "list");
/** เปิดแท็บรีเซ็ตรหัสผ่านแล้ว: คงหน้าไว้แม้สลับแท็บ รหัสชั่วคราวที่ยังไม่ได้พิมพ์จะได้ไม่หาย */
const passwordsOpened = ref(false);
watch(tab, (t) => (passwordsOpened.value ||= t === "passwords"), { immediate: true });
const list = ref([]);
const classes = ref([]);
const form = ref(null);
const busy = ref(false);
const loading = ref(true);
const q = ref("");
const groupFilter = ref(STAFF_GROUPS.includes(query.group) ? query.group : "");
const countIn = (g) => list.value.filter((t) => t.roles?.includes(GROUPS[g].role)).length;
const onlyMissing = ref(false);
const editingClass = ref("");
const pick = ref([]);
const rows = ref([]);
const report = ref(null);
const progress = ref(0);
/** ห้องที่ผู้ดูแลระบบเพิ่มเอง (ยังไม่มีเอกสารห้อง จนกว่าจะบันทึกครูที่ปรึกษา) */
const extraRooms = ref([]);
const newRoom = ref("");
const formRoom = ref("");
const placeholder = (id) => ({ id, label: classLabel(id), gradeLevel: Number(id.slice(1, 2)), studentCount: 0, local: true });
const allClasses = computed(() => {
  const known = new Set(classes.value.map((c) => c.id));
  const extra = extraRooms.value.filter((id) => !known.has(id)).map(placeholder);
  return [...classes.value, ...extra].sort((a, b) => classSort(a.id, b.id));
});

const byId = computed(() => Object.fromEntries(list.value.map((t) => [t.id, t])));
const byEmail = computed(() => Object.fromEntries(list.value.map((t) => [String(t.email).toLowerCase(), t])));
const departments = computed(() => [...new Set(list.value.map((t) => t.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, "th")));
const shown = computed(() =>
  list.value.filter((t) => {
    if (groupFilter.value && !t.roles?.includes(GROUPS[groupFilter.value].role)) return false;
    const s = q.value.trim().toLowerCase();
    return !s || `${t.name} ${t.email} ${t.department ?? ""} ${t.position ?? ""}`.toLowerCase().includes(s);
  }),
);
/** ห้องในฟอร์มครู: ห้องในระบบ + ห้องที่ครูคนนี้เป็นที่ปรึกษาอยู่แล้วแม้ยังไม่มีเอกสารห้อง (จะได้เห็นและเอาออกได้) */
const formGrades = computed(() => {
  const known = new Set(allClasses.value.map((c) => c.id));
  const mine = (form.value?.homeroomClasses ?? []).filter((id) => !known.has(id)).map(placeholder);
  return groupByGrade([...allClasses.value, ...mine].sort((a, b) => classSort(a.id, b.id)));
});
function groupByGrade(list) {
  const m = new Map();
  for (const c of list) {
    const g = Number(c.gradeLevel ?? String(c.id).slice(1, 2));
    if (!m.has(g)) m.set(g, []);
    m.get(g).push(c);
  }
  return [...m.entries()].sort(([a], [b]) => a - b).map(([grade, cs]) => ({ grade, classes: cs }));
}
/** ครูที่ปรึกษาของห้อง (จากข้อมูลครูจริง ไม่ใช่สำเนาบนเอกสารห้อง) */
const advisorsOf = (c) => list.value.filter((t) => t.active !== false && t.roles?.includes("homeroom") && t.homeroomClasses?.includes(c.id));
const otherAdvisors = (c) => advisorsOf(c).filter((t) => t.id !== form.value?.id).map((t) => t.name);
const noAdvisor = computed(() => classes.value.filter((c) => !advisorsOf(c).length));
const advisorRows = computed(() => (onlyMissing.value ? allClasses.value.filter((c) => c.local || !advisorsOf(c).length) : allClasses.value));
const pickable = computed(() => list.value.filter((t) => t.active !== false && !pick.value.includes(t.id)));
const teacherName = (id) => byId.value[id]?.name ?? id;
const fmtPhone = (p) => (/^0\d{9}$/.test(p) ? `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}` : p);

function edit(t) {
  form.value = t
    ? {
        id: t.id,
        name: t.name,
        email: t.email,
        phone: t.phone ?? "",
        department: t.department ?? "",
        position: t.position ?? "",
        roles: [...(t.roles ?? [])],
        homeroomClasses: [...(t.homeroomClasses ?? [])],
        maxDevices: t.maxDevices ?? "",
        active: t.active !== false,
        password: "",
      }
    : { id: "", name: "", email: "", phone: "", department: "", position: "", roles: ["activity_owner"], homeroomClasses: [], maxDevices: "", active: true, password: "" };
}

async function reload() {
  [list.value, classes.value] = await Promise.all([loadTeachers(), loadClasses()]);
}

async function save() {
  busy.value = true;
  try {
    const f = form.value;
    await call("upsertTeacher", {
      id: f.id || undefined,
      name: f.name,
      email: f.email,
      phone: f.phone,
      department: f.department,
      position: f.position,
      roles: f.roles,
      homeroomClasses: f.roles.includes("homeroom") ? f.homeroomClasses : [],
      maxDevices: f.maxDevices === "" ? null : Number(f.maxDevices),
      active: f.active,
      password: f.password || undefined,
    });
    toast("บันทึกแล้ว (ครูต้องออกจากระบบแล้วเข้าใหม่หากบทบาทเปลี่ยน)", "ok", 6000);
    form.value = null;
    await reload();
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}

function startAdvisors(c) {
  editingClass.value = c.id;
  pick.value = advisorsOf(c).map((t) => t.id);
}
function cancelAdvisors(c) {
  editingClass.value = "";
  if (c.local) extraRooms.value = extraRooms.value.filter((id) => id !== c.id);
}
/** เพิ่มห้องในแท็บครูที่ปรึกษารายห้อง แล้วเปิดให้เลือกครูทันที */
function addRoom() {
  const id = parseClassId(newRoom.value);
  if (!id) return toast("รูปแบบห้องไม่ถูกต้อง ใช้ ม.1/3 (ชั้น 1–6 ห้อง 1–20)", "bad");
  newRoom.value = "";
  if (!allClasses.value.some((c) => c.id === id)) extraRooms.value = [...extraRooms.value, id];
  else toast(`${classLabel(id)} มีอยู่ในรายการแล้ว`, "info");
  onlyMissing.value = false;
  startAdvisors(allClasses.value.find((c) => c.id === id));
}
/** เพิ่มห้องในฟอร์มครู และเลือกให้ทันที */
function addFormRoom() {
  const id = parseClassId(formRoom.value);
  if (!id) return toast("รูปแบบห้องไม่ถูกต้อง ใช้ ม.1/3 (ชั้น 1–6 ห้อง 1–20)", "bad");
  formRoom.value = "";
  if (!allClasses.value.some((c) => c.id === id)) extraRooms.value = [...extraRooms.value, id];
  const f = form.value;
  if (!f.homeroomClasses.includes(id)) {
    if (f.homeroomClasses.length >= MAX_CLASSES) return toast(`เป็นครูที่ปรึกษาได้ไม่เกิน ${MAX_CLASSES} ห้อง`, "bad");
    f.homeroomClasses.push(id);
  }
}
function addPick(id) {
  if (id && !pick.value.includes(id)) pick.value = [...pick.value, id];
}
async function saveAdvisors(c) {
  busy.value = true;
  try {
    await call("setClassAdvisors", { classId: c.id, teacherIds: pick.value });
    toast(`บันทึกครูที่ปรึกษา ${c.label ?? classLabel(c.id)} แล้ว`, "ok");
    editingClass.value = "";
    await reload();
  } catch (e) {
    toast(errorText(e), "bad", 6000);
  }
  busy.value = false;
}

// ---------- Excel ----------
const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, "");
const cell = (v) => {
  if (typeof v === "number" && Number.isInteger(v) && String(v).length === 9) return `0${v}`; // เบอร์โทรที่ Excel ตัด 0 นำหน้า
  return String(v ?? "").trim();
};

async function readFile(ev) {
  const file = ev.target.files?.[0];
  if (!file) return;
  report.value = null;
  try {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
    const headerIdx = aoa.findIndex((r) => r.some((c) => HEADERS.email.map(norm).includes(norm(c))));
    if (headerIdx < 0) throw new Error("ไม่พบหัวตาราง “อีเมล” ในไฟล์");
    const head = aoa[headerIdx].map(norm);
    const used = new Set();
    const col = {};
    for (const [k, names] of Object.entries(HEADERS)) {
      const i = head.findIndex((h, j) => !used.has(j) && names.map(norm).includes(h));
      col[k] = i;
      if (i >= 0) used.add(i);
    }
    if (col.name < 0) throw new Error("ไม่พบคอลัมน์: ชื่อ-สกุล");
    const get = (r, k) => (col[k] >= 0 ? cell(r[col[k]]) : "");
    rows.value = aoa
      .slice(headerIdx + 1)
      .map((r, i) => ({
        row: headerIdx + i + 2,
        name: [get(r, "name"), get(r, "lastName")].filter(Boolean).join(" "),
        email: get(r, "email"),
        roles: get(r, "roles"),
        homeroomClasses: get(r, "homeroomClasses"),
        phone: get(r, "phone"),
        department: get(r, "department"),
        position: get(r, "position"),
      }))
      .filter((r) => r.name || r.email);
    if (!rows.value.length) throw new Error("ไม่พบข้อมูลครูใต้หัวตาราง");
  } catch (e) {
    toast(e.message ?? "อ่านไฟล์ไม่สำเร็จ", "bad");
    rows.value = [];
  }
  ev.target.value = "";
}

async function upload() {
  busy.value = true;
  progress.value = 0;
  const total = { created: 0, updated: 0, errors: [] };
  try {
    for (let i = 0; i < rows.value.length; i += 200) {
      const chunk = rows.value.slice(i, i + 200);
      const r = await call("importTeachers", { rows: chunk }, { timeout: 300_000 });
      total.created += r.created;
      total.updated += r.updated;
      total.errors.push(...r.errors);
      progress.value = Math.round(((i + chunk.length) / rows.value.length) * 100);
    }
    rows.value = [];
    await reload();
  } catch (e) {
    toast(errorText(e), "bad");
  }
  report.value = total;
  busy.value = false;
}

const SHEET_HEAD = ["ชื่อ-สกุล", "อีเมล", "บทบาท", "ห้องที่ปรึกษา", "เบอร์โทร", "กลุ่มสาระ/ฝ่าย", "ตำแหน่ง"];
const SHEET_WIDTHS = [28, 30, 36, 18, 14, 24, 18];

async function template() {
  const { saveXlsx } = await import("../../lib/reports");
  await saveXlsx(
    [
      {
        name: "ครู",
        widths: SHEET_WIDTHS,
        rows: [
          SHEET_HEAD,
          ["นางสาวสมศรี ใจดี", "somsri@school.ac.th", "ครูที่ปรึกษา, ครูผู้รับผิดชอบกิจกรรม", "ม.1/1", "081-234-5678", "คณิตศาสตร์", "ครูชำนาญการ"],
          ["นายสมชาย รักเรียน", "somchai@school.ac.th", "", "ม.1/1, ม.1/2", "", "ภาษาไทย", "ครู"],
          ["นางมาลี ศรีสุข", "malee@school.ac.th", "ฝ่ายกิจการนักเรียน", "", "", "งานกิจการนักเรียน", "หัวหน้างาน"],
        ],
      },
      { name: "บทบาทที่ใช้ได้", widths: [28, 90], rows: [["บทบาท", "ทำอะไรได้"], ...TEACHER_ROLES.map((r) => [ROLE_LABEL[r], ROLE_DESC[r]])] },
    ],
    "แบบฟอร์มนำเข้าครู.xlsx",
  );
}

async function exportList() {
  const { saveXlsx } = await import("../../lib/reports");
  const data = [...list.value].sort((a, b) => classSort(a.homeroomClasses?.[0] ?? "z", b.homeroomClasses?.[0] ?? "z") || String(a.name).localeCompare(String(b.name), "th"));
  await saveXlsx(
    [
      {
        name: "ครู",
        widths: [...SHEET_WIDTHS, 10],
        rows: [
          [...SHEET_HEAD, "สถานะ"],
          ...data.map((t) => [
            t.name,
            t.email,
            (t.roles ?? []).map((r) => ROLE_LABEL[r]).join(", "),
            (t.homeroomClasses ?? []).map(classLabel).join(", "),
            t.phone ?? "",
            t.department ?? "",
            t.position ?? "",
            t.active === false ? "ปิด" : "ใช้งาน",
          ]),
        ],
      },
      {
        name: "ครูที่ปรึกษารายห้อง",
        widths: [10, 10, 60],
        rows: [["ห้อง", "นักเรียน", "ครูที่ปรึกษา"], ...classes.value.map((c) => [c.label ?? classLabel(c.id), c.studentCount ?? 0, advisorsOf(c).map((t) => t.name).join(", ")])],
      },
    ],
    "รายชื่อครู.xlsx",
  );
}

onMounted(() =>
  reload()
    .catch((e) => toast(errorText(e), "bad"))
    .finally(() => (loading.value = false)),
);
</script>

<style scoped>
.modal.wide { width: min(96vw, 760px); }
.role-groups { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); }
.role-groups label { display: grid; grid-template-columns: auto auto 1fr; gap: 10px; align-items: start; padding: 12px; border: 2px solid var(--line); border-radius: 12px; cursor: pointer; }
.role-groups label.on { border-color: var(--primary); }
.role-groups input { margin-top: 8px; }
.role-groups .ic { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 10px; }
.role-groups ul { margin: 2px 0 0; padding-left: 18px; font-weight: 400; }
.badge.duty { margin: 0 4px 3px 0; }
.grade-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 6px; }
.grade { width: 34px; flex: none; }
.room { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--line); border-radius: 10px; padding: 4px 8px; cursor: pointer; font-size: 0.9rem; }
.room.on { background: var(--primary); color: #fff; border-color: var(--primary); }
.room input { margin: 0; }
.room sup { font-size: 0.7rem; opacity: 0.8; }
.chip { margin: 2px 4px 2px 0; }
.chip .x { border: 0; background: none; cursor: pointer; font-size: 1rem; line-height: 1; padding: 0 0 0 4px; color: inherit; }
.preview { max-height: 320px; }
</style>
