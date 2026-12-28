<template>
  <main class="container">
    <section v-if="gone" class="card stack">
      <h2>ไม่พบกิจกรรมนี้</h2>
      <p class="muted">กิจกรรมอาจถูกลบไปแล้ว</p>
      <div><RouterLink class="btn" to="/t/activities">กลับหน้ากิจกรรม</RouterLink></div>
    </section>
    <p v-else-if="!a" class="center"><span class="spinner dark"></span></p>
    <template v-else>
      <div class="row between">
        <div>
          <h1>{{ a.name }}</h1>
          <p class="muted small">
            {{ thaiWeekday(a.start) }} {{ thaiTime(a.start) }}–{{ thaiTime(a.end) }} · 📍 {{ a.location?.name || "จุดกิจกรรม" }} (รัศมี {{ a.radiusM }} ม.) ·
            {{ fmtNum(a.hours) }} ชม. · ผู้รับผิดชอบ {{ ownerNamesOf(a) }}
          </p>
          <p v-if="a.isRemedial" class="small"><span class="badge info">กิจกรรมซ่อม</span> <template v-if="original">ซ่อมให้ <RouterLink :to="`/t/activities/${a.remedialFor}`">{{ original }}</RouterLink></template></p>
          <p v-else-if="a.countsHours === false" class="small"><span class="badge">ไม่ใช้คิดชั่วโมงสาธารณประโยชน์</span></p>
          <p class="small">
            เปิดเช็กอิน {{ thaiTime(t.checkInOpen) }} · ตรงเวลาถึง {{ thaiTime(t.onTimeUntil) }} · ปิดเช็กอิน {{ thaiTime(t.checkInClose) }} ·
            เช็กเอาต์ {{ thaiTime(t.checkOutOpen) }}–{{ thaiTime(t.checkOutClose) }}
          </p>
        </div>
        <span class="badge" :class="{ ok: a.status === 'published', bad: a.status === 'cancelled', info: a.status === 'draft' }">{{ ACTIVITY_STATUS_LABEL[a.status] }}</span>
      </div>
      <div v-if="isAffairs" class="row manage">
        <RouterLink class="btn sm" :to="`/t/activities/${id}/edit`">แก้ไขข้อมูล</RouterLink>
        <button v-if="isEnded(a)" class="btn sm" type="button" :disabled="busy" @click="run(reopenActivity)">เปิดอีกครั้ง</button>
        <RouterLink class="btn sm" :to="{ path: '/t/activities/new', query: { from: id } }">คัดลอกเป็นกิจกรรมใหม่</RouterLink>
        <button v-if="!isEnded(a)" class="btn sm ghost" type="button" :disabled="busy" @click="run(cancelActivity)">ยกเลิกกิจกรรม</button>
        <button v-if="a.status !== 'draft'" class="btn sm ghost remove" type="button" :disabled="busy" @click="run(clearAttendance)">ล้างผลการเช็กอิน</button>
        <button class="btn sm ghost remove" type="button" :disabled="busy" @click="remove">ลบกิจกรรม</button>
      </div>
      <p v-if="a.status === 'published' && a.reopenUntil && over" class="alert info">
        เปิดอีกครั้งเพื่อให้ครูแก้รายชื่อและเช็กอินแทน <strong>ถึง {{ thaiDateTime(a.reopenUntil) }}</strong> แล้วระบบจะปิดและคำนวณผลให้เอง ·
        เลยเวลากิจกรรมแล้ว นักเรียนเช็กอินเองไม่ได้
      </p>
      <p v-else-if="a.status === 'cancelled'" class="alert bad">ยกเลิกกิจกรรม<template v-if="a.cancelReason"> · เหตุผล: {{ a.cancelReason }}</template></p>

      <div class="grid-3 kpis">
        <div class="kpi"><div class="v">{{ students.length || a.targetCount || 0 }}</div><div class="l">กลุ่มเป้าหมาย</div></div>
        <div class="kpi"><div class="v">{{ stats.in }}</div><div class="l">เช็กอินแล้ว ({{ pct(stats.in, students.length || a.targetCount) }})</div></div>
        <div class="kpi"><div class="v">{{ stats.onTime }} / {{ stats.late }}</div><div class="l">ตรงเวลา / สาย</div></div>
        <div class="kpi"><div class="v">{{ stats.out }}</div><div class="l">เช็กเอาต์แล้ว</div></div>
        <div class="kpi"><div class="v">{{ Math.max(0, (students.length || a.targetCount || 0) - stats.in) }}</div><div class="l">ยังไม่มา</div></div>
        <div class="kpi"><div class="v">{{ stats.kiosk }}</div><div class="l">ผ่าน iPad</div></div>
      </div>

      <section v-if="canManage && a.status === 'published'" class="card">
        <h2>เครื่องมือหน้างาน</h2>
        <div class="row">
          <RouterLink v-if="a.modes.includes('A') && !over" class="btn primary" :to="`/t/activities/${id}/qr`">🖥 เปิดจอ QR หมุน</RouterLink>
          <RouterLink v-if="a.modes.includes('C') && !over" class="btn" :to="`/t/activities/${id}/scan`">📷 สแกนบัตรนักเรียน (C)</RouterLink>
          <button class="btn" type="button" @click="showManual = !showManual">✍️ เช็กอินแทน</button>
          <button class="btn" type="button" @click="extend">⏱ ขยายเวลา</button>
          <button v-if="a.modes.includes('D')" class="btn" type="button" @click="showPin">🔑 PIN สำหรับ iPad</button>
          <label class="btn">📷 แนบรูปกิจกรรม<input type="file" accept="image/*" multiple hidden @change="uploadPhotos" /></label>
          <button class="btn danger" type="button" @click="setStatus('close')">ปิดกิจกรรม</button>
        </div>
        <form v-if="showManual" class="stack manual" @submit.prevent="manualCheck">
          <label class="field">นักเรียน
            <input v-model="manualQuery" list="stu-list" placeholder="พิมพ์รหัสหรือชื่อ" required />
            <datalist id="stu-list"><option v-for="s in students" :key="s.studentId" :value="s.studentId">{{ s.fullName }} {{ classLabel(s.classId) }}</option></datalist>
          </label>
          <div class="row">
            <label class="check"><input v-model="manualKind" type="radio" value="in" /> เช็กอิน</label>
            <label class="check"><input v-model="manualKind" type="radio" value="out" /> เช็กเอาต์</label>
            <label v-if="over" class="check"><input v-model="manualKind" type="radio" value="both" /> ทั้งเข้าและออก</label>
          </div>
          <label class="field">เหตุผล (บังคับ)<input v-model="manualReason" required minlength="3" maxlength="300" placeholder="เช่น โทรศัพท์แบตหมด" /></label>
          <p v-if="over" class="small muted">เลยเวลากิจกรรมแล้ว ระบบบันทึกเป็นเวลาเริ่มและเวลาจบของกิจกรรม พร้อมธง “บันทึกย้อนหลัง”</p>
          <button class="btn primary" :disabled="busy">บันทึก</button>
        </form>
      </section>

      <section v-if="a.modes.includes('D')" class="card">
        <div class="row between">
          <h2>iPad ส่วนกลาง</h2>
          <span class="small">{{ a.kioskPlan?.message }}</span>
        </div>
        <div class="row" v-if="canManage && (a.status === 'published' || a.status === 'draft')">
          <label class="field">ปรับจำนวนเครื่อง<input v-model="override" type="number" min="0" max="50" :placeholder="String(a.kioskCountAuto)" /></label>
          <button class="btn sm" type="button" @click="saveOverride">บันทึก</button>
          <button class="btn sm ghost" type="button" @click="override = ''; saveOverride()">ใช้ค่าอัตโนมัติ</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>เครื่อง</th><th>สถานะ</th><th class="right">คิวรอส่ง</th><th class="right">ความเร็ว (คน/นาที)</th><th class="right">บันทึกแล้ว</th><th>ล่าสุด</th></tr></thead>
            <tbody>
              <tr v-for="k in kiosks" :key="k.id">
                <td>{{ k.name }}</td>
                <td><span class="badge" :class="online(k) ? 'ok' : 'bad'">{{ online(k) ? "ออนไลน์" : "ออฟไลน์" }}</span></td>
                <td class="right">{{ k.stats?.queue ?? 0 }}</td>
                <td class="right">{{ k.stats?.ratePerMin ?? "-" }}</td>
                <td class="right">{{ k.stats?.processed ?? 0 }}</td>
                <td>{{ k.stats?.lastSeen ? thaiTime(k.stats.lastSeen) : "-" }}</td>
              </tr>
              <tr v-if="!kiosks.length"><td colspan="6" class="muted">ยังไม่มีเครื่องที่จอง</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="row between">
          <h2>รายห้อง</h2>
          <div class="row">
            <button class="btn sm" type="button" @click="exportPdf">PDF แยกห้อง</button>
            <button class="btn sm" type="button" @click="exportXlsx">Excel แยกห้อง</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ห้อง</th><th class="right">เป้าหมาย</th><th class="right">เข้า</th><th class="right">สาย</th><th class="right">ออก</th><th>ความคืบหน้า</th></tr></thead>
            <tbody>
              <tr v-for="c in perClass" :key="c.classId">
                <td>{{ classLabel(c.classId) }}</td><td class="right">{{ c.total }}</td><td class="right">{{ c.in }}</td><td class="right">{{ c.late }}</td><td class="right">{{ c.out }}</td>
                <td style="min-width: 120px"><div class="progress"><span :style="{ width: pct(c.in, c.total) }"></span></div></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="rejections.length" class="card">
        <h2>ความพยายามที่ถูกปฏิเสธล่าสุด</h2>
        <ul class="small rej">
          <li v-for="r in rejections" :key="r.id">{{ thaiTime(r.at) }} · {{ nameOf(r.studentId) }} · {{ r.message }}</li>
        </ul>
      </section>

      <section class="card">
        <div class="row between">
          <h2>รายชื่อ</h2>
          <div class="tabs">
            <button v-for="(v, k) in filters" :key="k" :class="{ active: filter === k }" type="button" @click="filter = k">{{ v }}</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>ห้อง</th><th>เลขที่</th><th>ชื่อ</th><th>เข้า</th><th>ออก</th><th>วิธี</th><th>ธง</th><th v-if="canManage"></th></tr></thead>
            <tbody>
              <tr v-for="s in shown" :key="s.studentId">
                <td>{{ classLabel(s.classId) }}</td>
                <td>{{ s.number }}</td>
                <td>{{ s.fullName }}</td>
                <td>
                  <template v-if="att[s.studentId]?.checkInAt">{{ thaiTime(att[s.studentId].checkInAt) }} <span class="badge" :class="att[s.studentId].onTime ? 'ok' : 'warn'">{{ att[s.studentId].onTime ? "ตรง" : "สาย" }}</span></template>
                  <span v-else class="muted">-</span>
                </td>
                <td>{{ att[s.studentId]?.checkOutAt ? thaiTime(att[s.studentId].checkOutAt) : "-" }}</td>
                <td>{{ MODE_SHORT[att[s.studentId]?.mode] ?? "" }}{{ att[s.studentId]?.modeOut && att[s.studentId]?.modeOut !== att[s.studentId]?.mode ? ` / ${MODE_SHORT[att[s.studentId].modeOut]}` : "" }}</td>
                <td><span v-for="fl in att[s.studentId]?.flags ?? []" :key="fl" class="badge warn">{{ FLAG_LABEL[fl] ?? fl }}</span></td>
                <td v-if="canManage">
                  <select v-if="att[s.studentId]" class="act-sel" @change="editRow(s, $event)">
                    <option value="">จัดการ…</option>
                    <option value="clear_out">ลบเช็กเอาต์</option>
                    <option value="clear_in">ลบการเข้าร่วม</option>
                    <option value="mark_fraud">ยืนยันทุจริต</option>
                    <option value="unmark_fraud">ยกเลิกทุจริต</option>
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="photos.length" class="card">
        <h2>รูปกิจกรรม</h2>
        <div class="photos"><img v-for="p in photos" :key="p" :src="p" alt="รูปกิจกรรม" loading="lazy" /></div>
      </section>
    </template>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { collection, doc, documentId, getDoc, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { getDownloadURL, ref as sref, uploadBytes } from "firebase/storage";
import { db } from "../../firebase";
import { storage } from "../../lib/storage";
import { hasRole, ownerNamesOf, ownsActivity, state } from "../../lib/state";
import { call, errorText } from "../../lib/api";
import { targetStudents } from "../../lib/data";
import { ACTIVITY_STATUS_LABEL, classLabel, classSort, FLAG_LABEL, MODE_SHORT } from "../../lib/labels";
import { fmtNum, serverNow, thaiDateTime, thaiTime, thaiWeekday, toMs } from "../../lib/time";
import { windowTimes } from "../../lib/windows";
import { isEnded } from "../../lib/activityForm";
import { cancelActivity, clearAttendance, deleteActivity, reopenActivity, windowOver } from "../../lib/activityActions";
import { alertBox, askForm, askReason, confirmBox, reasonField } from "../../lib/dialog";
import { toast } from "../../lib/toast";

const route = useRoute();
const router = useRouter();
const id = route.params.id;
const a = ref(null);
const gone = ref(false); // ถูกลบ (จากเครื่องนี้หรือเครื่องอื่น)
const students = ref([]);
const att = reactive({});
const rejections = ref([]);
const kiosks = ref([]);
const photos = ref([]);
const filter = ref("all");
const filters = { all: "ทั้งหมด", in: "เข้าแล้ว", none: "ยังไม่มา", late: "สาย", noout: "ยังไม่ออก" };
const showManual = ref(false);
const manualQuery = ref("");
const manualKind = ref("in");
const manualReason = ref("");
const override = ref("");
const busy = ref(false);
const now = ref(serverNow());
const unsubs = [];

const isAffairs = computed(() => hasRole("affairs"));
const over = computed(() => !!a.value && windowOver(a.value, now.value));

/** ชื่อกิจกรรมเดิมที่กิจกรรมซ่อมนี้ซ่อมให้ */
const original = ref("");
watch(
  () => a.value?.remedialFor,
  async (oid) => (original.value = oid ? ((await getDoc(doc(db, `activities/${oid}`)).catch(() => null))?.get("name") ?? "") : ""),
);
const canManage = computed(() => a.value && (hasRole("affairs") || (hasRole("activity_owner") && ownsActivity(a.value))));
const t = computed(() => (a.value ? windowTimes(a.value, state.settings?.windows) : {}));
const pct = (x, n) => (n ? `${Math.round((x / n) * 100)}%` : "0%");

const stats = computed(() => {
  let i = 0, o = 0, on = 0, late = 0, k = 0;
  for (const s of students.value) {
    const r = att[s.studentId];
    if (!r?.checkInAt) continue;
    i++;
    if (r.onTime) on++;
    else late++;
    if (r.checkOutAt) o++;
    if (r.mode === "D" || r.modeOut === "D") k++;
  }
  return { in: i, out: o, onTime: on, late, kiosk: k };
});

const perClass = computed(() => {
  const m = {};
  for (const s of students.value) {
    const c = (m[s.classId] ??= { classId: s.classId, total: 0, in: 0, late: 0, out: 0 });
    c.total++;
    const r = att[s.studentId];
    if (r?.checkInAt) {
      c.in++;
      if (!r.onTime) c.late++;
      if (r.checkOutAt) c.out++;
    }
  }
  return Object.values(m).sort((x, y) => classSort(x.classId, y.classId));
});

const shown = computed(() =>
  students.value.filter((s) => {
    const r = att[s.studentId];
    if (filter.value === "in") return !!r?.checkInAt;
    if (filter.value === "none") return !r?.checkInAt;
    if (filter.value === "late") return r?.checkInAt && !r.onTime;
    if (filter.value === "noout") return r?.checkInAt && !r.checkOutAt;
    return true;
  }),
);

const nameOf = (sid) => students.value.find((s) => s.studentId === sid)?.fullName ?? sid;
const online = (k) => k.stats?.lastSeen && serverNow() - toMs(k.stats.lastSeen) < 90_000;

async function run(action) {
  busy.value = true;
  const ok = await action(a.value);
  busy.value = false;
  return ok;
}
async function remove() {
  if (await run(deleteActivity)) router.replace("/t/activities");
}

async function setStatus(action) {
  if (action === "close" && !(await confirmBox("ผู้ที่ไม่เช็กเอาต์จะไม่ผ่านกิจกรรมนี้ ระบบสรุปผลและแจ้งนักเรียนรายคนว่าผ่านหรือไม่ และต้องซ่อมหรือไม่", { title: "ปิดกิจกรรม?", okText: "ปิดกิจกรรม", danger: true }))) return;
  try {
    await call("setActivityStatus", { id, action }, { timeout: 300_000 });
    toast("ปิดกิจกรรม สรุปผล และแจ้งนักเรียนแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function extend() {
  const minutes = (x) => (/^\d{1,3}$/.test(x || "0") ? "" : "กรุณากรอกจำนวนนาที");
  const v = await askForm(
    "",
    [
      { key: "inMin", label: "ขยายเวลาเช็กอิน (นาที)", inputmode: "numeric", value: "15", validate: minutes },
      { key: "outMin", label: "ขยายเวลาเช็กเอาต์ (นาที)", inputmode: "numeric", value: "0", validate: minutes },
      reasonField(),
    ],
    { title: "ขยายเวลา", okText: "ขยายเวลา" },
  );
  if (!v) return;
  try {
    const r = await call("extendActivity", { id, inMin: Number(v.inMin || 0), outMin: Number(v.outMin || 0), reason: v.reason });
    toast(r.message, "ok", 6000);
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function showPin() {
  try {
    const s = await getDoc(doc(db, `activities/${id}/private/secrets`));
    await alertBox(`${s.get("kioskPin")}\nอย่าเปิดเผยให้นักเรียน`, { title: "PIN เปิดกิจกรรมบน iPad" });
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function manualCheck() {
  const sid = manualQuery.value.trim().split(/\s/)[0];
  const kinds = manualKind.value === "both" ? (att[sid]?.checkInAt ? ["out"] : ["in", "out"]) : [manualKind.value];
  busy.value = true;
  try {
    let r;
    for (const kind of kinds) r = await call("teacherCheckIn", { activityId: id, kind, studentId: sid, reason: manualReason.value });
    toast(`${r.student.name}: ${r.message}`, "ok", 6000);
    manualQuery.value = "";
    manualReason.value = "";
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  } finally {
    busy.value = false;
  }
}

async function editRow(s, ev) {
  const action = ev.target.value;
  ev.target.value = "";
  if (!action) return;
  const reason = await askReason(s.fullName, { title: "แก้ไขการเข้าร่วม" });
  if (!reason) return;
  try {
    await call("editAttendance", { activityId: id, studentId: s.studentId, action, reason });
    toast("บันทึกแล้ว (เก็บในประวัติการใช้งานระบบ)", "ok");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function saveOverride() {
  try {
    const r = await call("setKioskOverride", { id, count: override.value === "" ? null : Number(override.value) });
    toast(r.plan.message, r.plan.shortage ? "warn" : "ok", 7000);
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function uploadPhotos(ev) {
  const files = [...(ev.target.files ?? [])];
  for (const file of files) {
    try {
      const path = `activities/${id}/photos/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${(file.type.split("/")[1] || "jpg").replace(/[^a-z]/g, "")}`;
      await uploadBytes(sref(storage, path), file, { contentType: file.type });
      await call("addActivityPhoto", { activityId: id, path });
    } catch (e) {
      toast(errorText(e), "bad");
    }
  }
  toast("อัปโหลดรูปแล้ว", "ok");
  ev.target.value = "";
}

async function exportRows() {
  const { attendanceRows } = await import("../../lib/reports");
  const leaves = new Set();
  return attendanceRows(students.value, att, leaves);
}
async function exportPdf() {
  try {
    const { attendancePdf } = await import("../../lib/reports");
    await attendancePdf(a.value, await exportRows());
  } catch (e) {
    toast(errorText(e), "bad");
  }
}
async function exportXlsx() {
  try {
    const { attendanceXlsx } = await import("../../lib/reports");
    await attendanceXlsx(a.value, await exportRows());
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

watch(
  () => a.value?.photos,
  async (list) => {
    photos.value = await Promise.all((list ?? []).map((p) => getDownloadURL(sref(storage, p)).catch(() => null))).then((x) => x.filter(Boolean));
  },
);

let kioskUnsub = () => {};
watch(
  () => (a.value?.assignedKiosks ?? []).join(","),
  (ids) => {
    kioskUnsub();
    const list = ids ? ids.split(",") : [];
    if (!list.length) {
      kiosks.value = [];
      return;
    }
    kioskUnsub = onSnapshot(query(collection(db, "kiosks"), where(documentId(), "in", list.slice(0, 30))), (snap) => {
      kiosks.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    });
  },
);

// รวมการเปลี่ยนแปลงที่มาติด ๆ กัน (เช็กอินพร้อมกันหลายคน หรือล้างผลทั้งกิจกรรม) แล้ววาดตารางครั้งเดียว
const pending = new Map();
let flushTimer = null;
function flush() {
  flushTimer = null;
  for (const [sid, v] of pending) {
    if (v) att[sid] = v;
    else delete att[sid];
  }
  pending.clear();
}

onMounted(() => {
  const tick = setInterval(() => (now.value = serverNow()), 30_000);
  unsubs.push(() => clearInterval(tick));
  unsubs.push(
    onSnapshot(doc(db, `activities/${id}`), async (snap) => {
      const first = !a.value;
      a.value = snap.exists() ? { id: snap.id, ...snap.data() } : null;
      gone.value = !snap.exists() && !snap.metadata.fromCache;
      if (first && a.value) {
        override.value = a.value.kioskCountOverride ?? "";
        students.value = await targetStudents(a.value);
      }
    }),
  );
  unsubs.push(
    onSnapshot(collection(db, `activities/${id}/attendance`), (snap) => {
      snap.docChanges().forEach((ch) => pending.set(ch.doc.id, ch.type === "removed" ? null : ch.doc.data()));
      flushTimer ??= setTimeout(flush, 150);
    }),
  );
  if (hasRole("affairs", "activity_owner")) {
    unsubs.push(
      onSnapshot(
        query(collection(db, `activities/${id}/rejections`), orderBy("at", "desc"), limit(30)),
        (snap) => (rejections.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        () => undefined,
      ),
    );
  }
});
onBeforeUnmount(() => {
  clearTimeout(flushTimer);
  unsubs.forEach((u) => u());
  kioskUnsub();
});
</script>

<style scoped>
.kpis { margin-bottom: 14px; }
.manage { margin: 10px 0 14px; }
.manual { margin-top: 12px; max-width: 520px; }
.rej { margin: 0; padding-left: 18px; max-height: 220px; overflow: auto; }
.photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
.photos img { border-radius: 10px; aspect-ratio: 4 / 3; object-fit: cover; width: 100%; }
.act-sel { min-height: 34px; padding: 4px; font-size: 0.85rem; }
</style>
