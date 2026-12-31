<template>
  <main class="container">
    <h1>{{ approvalsLabel(state.publicSettings.modules) }}</h1>
    <div v-if="moduleOn('requests') || moduleOn('leaves')" class="tabs">
      <button v-if="moduleOn('requests')" :class="{ active: tab === 'requests' }" type="button" @click="pick('requests')">ขอจัดกิจกรรม <b v-if="requests.length" class="n">{{ requests.length }}</b></button>
      <button v-if="moduleOn('leaves')" :class="{ active: tab === 'appeals' }" type="button" @click="pick('appeals')">คำร้องรอพิจารณา <b v-if="appeals.length" class="n">{{ appeals.length }}</b></button>
      <button v-if="moduleOn('leaves')" :class="{ active: tab === 'leaves' }" type="button" @click="pick('leaves')">ใบลารอพิจารณา <b v-if="leaves.length" class="n">{{ leaves.length }}</b></button>
    </div>

    <template v-if="tab === 'requests'">
      <div v-if="loading" class="card"><div class="skeleton tall"></div></div>
      <BackendNotice v-else-if="!requestsReady" need="1.16.0" text="ครูส่งคำขอจัดกิจกรรมได้" />
      <RequestReview v-else :list="requests" @changed="load" />
    </template>

    <template v-else-if="tab === 'appeals'">
      <div v-if="loading" class="card"><div class="skeleton"></div></div>
      <p v-else-if="!appeals.length" class="muted">ไม่มีคำร้องค้าง</p>
      <article v-for="x in appeals" :key="x.id" class="card stack">
        <div class="row between">
          <strong>{{ x.studentName }} ({{ classLabel(x.classId) }})</strong>
          <span class="small muted">{{ thaiDateTime(x.createdAt) }}</span>
        </div>
        <p class="small">กิจกรรม: <strong>{{ x.activityName }}</strong> · {{ APPEAL_TYPE_LABEL[x.type] }}<br />{{ x.detail }}</p>
        <button v-if="x.evidencePath" class="btn sm" type="button" @click="openFile(x.evidencePath)">ดูหลักฐาน</button>
        <label class="field">เหตุผลการพิจารณา (บังคับ)<input v-model="notes[x.id]" maxlength="500" /></label>
        <div class="row">
          <button class="btn sm ok" type="button" @click="decide(x, true, true)">อนุมัติ + บันทึกการเข้าร่วมให้</button>
          <button class="btn sm" type="button" @click="decide(x, true, false)">อนุมัติ (ไม่แก้ข้อมูล)</button>
          <button class="btn sm danger" type="button" @click="decide(x, false, false)">ไม่อนุมัติ</button>
        </div>
      </article>
    </template>

    <template v-else>
      <div v-if="loading" class="card"><div class="skeleton"></div></div>
      <p v-else-if="!leaves.length" class="muted">ไม่มีใบลาค้าง</p>
      <article v-for="l in leaves" :key="l.id" class="card stack">
        <strong>{{ l.studentName }} ({{ classLabel(l.classId) }}) · {{ l.activityName }}</strong>
        <p class="small">{{ LEAVE_TYPE_LABEL[l.leaveType] }} · {{ l.reason }} · ยื่น {{ thaiDateTime(l.createdAt) }}</p>
        <button v-if="l.attachmentPath" class="btn sm" type="button" @click="openFile(l.attachmentPath)">ดูไฟล์แนบ</button>
        <div class="row">
          <button class="btn sm ok" type="button" @click="leave(l, true)">อนุมัติ</button>
          <button class="btn sm danger" type="button" @click="leave(l, false)">ไม่อนุมัติ</button>
        </div>
      </article>
    </template>
  </main>
</template>

<script setup>
import { onMounted, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { getDownloadURL, ref as sref } from "firebase/storage";
import { db } from "../../firebase";
import BackendNotice from "../../components/BackendNotice.vue";
import RequestReview from "../../components/RequestReview.vue";
import { storage } from "../../lib/storage";
import { call, errorText } from "../../lib/api";
import { APPEAL_TYPE_LABEL, classLabel, LEAVE_TYPE_LABEL } from "../../lib/labels";
import { thaiDateTime } from "../../lib/time";
import { approvalsLabel } from "../../lib/groups";
import { moduleOn } from "../../lib/modules";
import { state } from "../../lib/state";
import { refreshWork } from "../../lib/work";
import { askReason } from "../../lib/dialog";
import { toast } from "../../lib/toast";
import { pendingRequests, requestsReady } from "../../lib/requests";

const asked = useRoute().query.tab;
const usable = (t) => ["requests", "appeals", "leaves"].includes(t) && moduleOn(t === "requests" ? t : "leaves");
const tab = ref(usable(asked) ? asked : moduleOn("leaves") ? "appeals" : "requests");
const requests = ref([]);
let picked = usable(asked);
const pick = (t) => {
  picked = true;
  tab.value = t;
};
/** เปิดจากเมนูโดยไม่ระบุแท็บ: ไปที่แท็บแรกที่มีงานค้าง */
const land = () => {
  if (!picked && moduleOn("leaves")) tab.value = requests.value.length ? "requests" : appeals.value.length || !leaves.value.length ? "appeals" : "leaves";
};
const appeals = ref([]);
const leaves = ref([]);
const notes = reactive({});
const loading = ref(true);

async function load() {
  const waiting = async (name) => (moduleOn("leaves") ? (await getDocs(query(collection(db, name), where("status", "==", "pending"), orderBy("createdAt", "desc")))).docs : []);
  const [a, l, r] = await Promise.all([
    waiting("appeals"),
    waiting("leaves"),
    requestsReady.value ? pendingRequests() : [],
  ]);
  // กิจกรรมที่จัดก่อนต้องเตรียมก่อน
  requests.value = r.sort((x, y) => x.start.toMillis() - y.start.toMillis());
  appeals.value = a.map((d) => ({ id: d.id, ...d.data() }));
  leaves.value = l.map((d) => ({ id: d.id, ...d.data() }));
  refreshWork({ maxAge: 0 }); // ตัวเลขบนเมนู
}

async function decide(x, approve, grantAttendance) {
  const note = (notes[x.id] ?? "").trim();
  if (note.length < 3) {
    toast("กรุณาระบุเหตุผลการพิจารณา", "warn");
    return;
  }
  try {
    await call("reviewAppeal", { appealId: x.id, approve, grantAttendance, note });
    toast("บันทึกผลพิจารณาแล้ว", "ok");
    await load();
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function leave(l, approve) {
  const note = approve ? "" : await askReason("นักเรียนจะเห็นข้อความนี้", { title: "เหตุผลที่ไม่อนุมัติ" });
  if (!approve && !note) return;
  try {
    await call("reviewLeave", { leaveId: l.id, approve, note });
    toast("บันทึกแล้ว", "ok");
    await load();
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function openFile(path) {
  try {
    window.open(await getDownloadURL(sref(storage, path)), "_blank", "noopener");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

onMounted(() =>
  load()
    .catch((e) => toast(errorText(e), "bad"))
    .finally(() => {
      land();
      loading.value = false;
    }),
);
// ทราบเวอร์ชันของระบบหลังบ้านหลังเปิดหน้านี้
watch(() => [requestsReady.value, moduleOn("leaves")], () => load().then(land).catch((e) => toast(errorText(e), "bad")));
</script>
