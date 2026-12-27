<template>
  <main class="container narrow">
    <h1>ใบลาและคำร้อง</h1>
    <div class="tabs">
      <button :class="{ active: tab === 'leave' }" type="button" @click="tab = 'leave'">ยื่นใบลา</button>
      <button :class="{ active: tab === 'appeal' }" type="button" @click="tab = 'appeal'">ยื่นคำร้อง</button>
      <button :class="{ active: tab === 'list' }" type="button" @click="tab = 'list'">รายการของฉัน</button>
    </div>

    <form v-if="tab !== 'list'" class="card stack" @submit.prevent="submit">
      <label class="field">กิจกรรม
        <select v-model="activityId" required>
          <option value="" disabled>เลือกกิจกรรม</option>
          <option v-for="a in activities" :key="a.id" :value="a.id">{{ thaiDateShort(a.start) }} – {{ a.name }}</option>
        </select>
      </label>
      <template v-if="tab === 'leave'">
        <label class="field">ประเภทการลา
          <select v-model="leaveType">
            <option v-for="(v, k) in LEAVE_TYPE_LABEL" :key="k" :value="k">{{ v }}</option>
          </select>
        </label>
        <label class="field">เหตุผล<textarea v-model="text" maxlength="500" required></textarea></label>
      </template>
      <template v-else>
        <label class="field">เรื่อง
          <select v-model="appealType">
            <option v-for="(v, k) in APPEAL_TYPE_LABEL" :key="k" :value="k">{{ v }}</option>
          </select>
        </label>
        <label class="field">รายละเอียด<textarea v-model="text" maxlength="1000" required></textarea></label>
      </template>
      <label class="field">แนบไฟล์ (รูปหรือ PDF ไม่เกิน 5 MB ไม่บังคับ)
        <input type="file" accept="image/*,application/pdf" @change="onFile" />
      </label>
      <p v-if="err" class="err">{{ err }}</p>
      <button class="btn primary block xl" :disabled="busy">ส่ง{{ tab === "leave" ? "ใบลา" : "คำร้อง" }}</button>
      <p class="small muted">{{ tab === "leave" ? "ใบลาส่งถึงครูที่ปรึกษา เมื่ออนุมัติแล้วชั่วโมงของกิจกรรมนั้นจะไม่นำมาคิดเกณฑ์" : "คำร้องส่งถึงฝ่ายกิจการนักเรียนพิจารณา" }}</p>
    </form>

    <section v-else>
      <article v-for="r in mine" :key="r.id" class="card">
        <div class="row between">
          <strong>{{ r.kind === "leave" ? "ใบลา" : "คำร้อง" }}: {{ r.activityName }}</strong>
          <span class="badge" :class="{ ok: r.status === 'approved', bad: r.status === 'rejected', info: r.status === 'pending' }">{{ REQUEST_STATUS_LABEL[r.status] }}</span>
        </div>
        <p class="small">{{ r.kind === "leave" ? LEAVE_TYPE_LABEL[r.leaveType] : APPEAL_TYPE_LABEL[r.type] }} · {{ r.reason || r.detail }}</p>
        <p v-if="r.reviewNote || r.decision" class="small muted">ผลพิจารณา: {{ r.reviewNote || r.decision }}</p>
        <p class="small muted">ยื่นเมื่อ {{ thaiDateTime(r.createdAt) }}</p>
        <button v-if="r.status === 'pending'" class="btn sm" type="button" @click="cancel(r)">ยกเลิก</button>
      </article>
      <p v-if="!mine.length" class="muted">ยังไม่มีรายการ</p>
    </section>
  </main>
</template>

<script setup>
import { onMounted, ref, watch } from "vue";
import { addDoc, collection, deleteDoc, doc, getDocs, limit, orderBy, query, serverTimestamp, where } from "firebase/firestore";
import { ref as sref, uploadBytes } from "firebase/storage";
import { db } from "../../firebase";
import { storage } from "../../lib/storage";
import { state } from "../../lib/state";
import { APPEAL_TYPE_LABEL, LEAVE_TYPE_LABEL, REQUEST_STATUS_LABEL } from "../../lib/labels";
import { thaiDateShort, thaiDateTime, toMs } from "../../lib/time";
import { errorText } from "../../lib/api";
import { confirmBox } from "../../lib/dialog";
import { toast } from "../../lib/toast";

const tab = ref("leave");
const activities = ref([]);
const activityId = ref("");
const leaveType = ref("sick");
const appealType = ref("missing_checkin");
const text = ref("");
const file = ref(null);
const busy = ref(false);
const err = ref("");
const mine = ref([]);

function onFile(e) {
  const f = e.target.files?.[0] ?? null;
  if (f && f.size > 5 * 1024 * 1024) {
    err.value = "ไฟล์ใหญ่เกิน 5 MB";
    e.target.value = "";
    file.value = null;
    return;
  }
  err.value = "";
  file.value = f;
}

async function loadActivities() {
  const snap = await getDocs(query(collection(db, "activities"), where("targets", "array-contains", state.claims.classId), where("status", "in", ["published", "closed"]), orderBy("start", "desc"), limit(40)));
  activities.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function loadMine() {
  const sid = state.claims.sid;
  const [l, a] = await Promise.all([
    getDocs(query(collection(db, "leaves"), where("studentId", "==", sid), orderBy("createdAt", "desc"))),
    getDocs(query(collection(db, "appeals"), where("studentId", "==", sid), orderBy("createdAt", "desc"))),
  ]);
  mine.value = [
    ...l.docs.map((d) => ({ id: d.id, kind: "leave", ...d.data() })),
    ...a.docs.map((d) => ({ id: d.id, kind: "appeal", ...d.data() })),
  ].sort((x, y) => (toMs(y.createdAt) ?? 0) - (toMs(x.createdAt) ?? 0));
}

async function submit() {
  const a = activities.value.find((x) => x.id === activityId.value);
  if (!a) return;
  busy.value = true;
  err.value = "";
  try {
    const sid = state.claims.sid;
    let path = null;
    if (file.value) {
      const ext = (file.value.name.split(".").pop() || "dat").replace(/[^A-Za-z0-9]/g, "").slice(0, 5);
      path = `${tab.value === "leave" ? "leaves" : "appeals"}/${sid}/${Date.now()}.${ext}`;
      await uploadBytes(sref(storage, path), file.value, { contentType: file.value.type });
    }
    const base = {
      studentId: sid,
      studentName: state.student?.fullName ?? sid,
      classId: state.claims.classId,
      activityId: a.id,
      activityName: a.name,
      semesterId: a.semesterId,
      status: "pending",
      createdAt: serverTimestamp(),
    };
    if (tab.value === "leave") {
      await addDoc(collection(db, "leaves"), { ...base, leaveType: leaveType.value, reason: text.value.trim(), attachmentPath: path });
    } else {
      await addDoc(collection(db, "appeals"), { ...base, type: appealType.value, detail: text.value.trim(), evidencePath: path });
    }
    toast("ส่งเรียบร้อยแล้ว", "ok");
    text.value = "";
    file.value = null;
    tab.value = "list";
  } catch (e) {
    err.value = e?.code === "permission-denied" ? "ข้อมูลไม่ถูกต้อง (เหตุผลต้องยาว 3–500 ตัวอักษร และต้องเป็นกิจกรรมของห้องคุณ)" : errorText(e);
  } finally {
    busy.value = false;
  }
}

async function cancel(r) {
  if (!(await confirmBox("ใบลาหรือคำร้องนี้จะถูกลบ", { title: "ยกเลิกรายการนี้?", okText: "ลบรายการ", cancelText: "ย้อนกลับ", danger: true }))) return;
  await deleteDoc(doc(db, r.kind === "leave" ? "leaves" : "appeals", r.id));
  await loadMine();
}

watch(tab, (t) => t === "list" && loadMine());
// ผู้ดูแลระบบย้ายห้องระหว่างใช้งาน → รายการกิจกรรมที่ยื่นคำร้องได้เป็นของห้องใหม่
watch(
  () => state.claims.classId,
  () => loadActivities().catch((e) => toast(errorText(e), "bad")),
);
onMounted(async () => {
  try {
    await loadActivities();
  } catch (e) {
    toast(errorText(e), "bad");
  }
});
</script>
