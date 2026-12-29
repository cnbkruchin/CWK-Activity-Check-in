<template>
  <main class="container">
    <h1>คำร้องและใบลา</h1>
    <div class="tabs">
      <button :class="{ active: tab === 'appeals' }" type="button" @click="tab = 'appeals'">คำร้องรอพิจารณา <b v-if="appeals.length" class="n">{{ appeals.length }}</b></button>
      <button :class="{ active: tab === 'leaves' }" type="button" @click="tab = 'leaves'">ใบลารอพิจารณา <b v-if="leaves.length" class="n">{{ leaves.length }}</b></button>
    </div>

    <template v-if="tab === 'appeals'">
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
import { onMounted, reactive, ref } from "vue";
import { useRoute } from "vue-router";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { getDownloadURL, ref as sref } from "firebase/storage";
import { db } from "../../firebase";
import { storage } from "../../lib/storage";
import { call, errorText } from "../../lib/api";
import { APPEAL_TYPE_LABEL, classLabel, LEAVE_TYPE_LABEL } from "../../lib/labels";
import { thaiDateTime } from "../../lib/time";
import { refreshWork } from "../../lib/work";
import { askReason } from "../../lib/dialog";
import { toast } from "../../lib/toast";

const tab = ref(useRoute().query.tab === "leaves" ? "leaves" : "appeals");
const appeals = ref([]);
const leaves = ref([]);
const notes = reactive({});
const loading = ref(true);

async function load() {
  const [a, l] = await Promise.all([
    getDocs(query(collection(db, "appeals"), where("status", "==", "pending"), orderBy("createdAt", "desc"))),
    getDocs(query(collection(db, "leaves"), where("status", "==", "pending"), orderBy("createdAt", "desc"))),
  ]);
  appeals.value = a.docs.map((d) => ({ id: d.id, ...d.data() }));
  leaves.value = l.docs.map((d) => ({ id: d.id, ...d.data() }));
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
    .finally(() => (loading.value = false)),
);
</script>
