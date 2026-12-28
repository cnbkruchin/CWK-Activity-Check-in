<template>
  <main class="container narrow">
    <h1>บัญชีของฉัน</h1>

    <section v-if="s" class="card stack">
      <p><strong>{{ s.fullName }}</strong><br />
        <span class="muted">รหัส {{ s.studentId }} · {{ classLabel(s.classId) }} เลขที่ {{ s.number }}</span>
      </p>
      <p v-if="advisors.length" class="small">ครูที่ปรึกษา: {{ advisors.map((a) => a.name).join(", ") }}</p>
      <p class="small">อีเมลโรงเรียน: {{ s.schoolEmail || "-" }}<br />Gmail ส่วนตัว: {{ s.personalEmail || "ยังไม่ผูก" }}</p>
      <p class="small muted" v-if="!s.personalEmail">ผูก Gmail ส่วนตัวได้โดยออกจากระบบ แล้วกด “เข้าสู่ระบบด้วย Google” ด้วย Gmail นั้น ระบบจะให้ยืนยันรหัส + วันเกิด (หรือเลขบัตรประชาชน)</p>
      <button v-else class="btn sm" type="button" @click="unlink">ยกเลิกการผูก Gmail ส่วนตัว</button>
    </section>

    <section id="card" class="card stack center">
      <h2>บัตร QR ของฉัน</h2>
      <p class="small muted">ใช้เมื่อเช็กอินกับครู (รูปแบบ C) หรือที่ iPad (รูปแบบ D) กรณีไม่ใช้ใบหน้า</p>
      <canvas ref="qrCanvas" class="qr"></canvas>
      <p v-if="cardErr" class="err">{{ cardErr }}</p>
    </section>

    <section v-if="s" class="card stack">
      <h2>ข้อมูลใบหน้า (PDPA)</h2>
      <p>สถานะ: <span class="badge">{{ FACE_STATUS_LABEL[s.faceStatus] }}</span></p>
      <p class="small muted" v-if="s.consent">
        {{ s.consent.declined ? "ไม่ยินยอม" : s.consent.withdrawnAt ? "ถอนความยินยอมแล้ว" : "ยินยอมแล้ว" }}
        (ฉบับ {{ s.consent.version }})
      </p>
      <RouterLink v-if="s.faceStatus !== 'approved' && s.faceStatus !== 'pending'" class="btn" to="/s/onboarding">ให้ความยินยอม / ลงทะเบียนใบหน้า</RouterLink>
      <button v-if="s.faceStatus !== 'none'" class="btn danger" type="button" :disabled="busy" @click="withdraw">ถอนความยินยอมและลบข้อมูลใบหน้า</button>
    </section>

    <section class="card stack">
      <h2>การแจ้งเตือน</h2>
      <button class="btn" type="button" :disabled="busy" @click="push">เปิดการแจ้งเตือน</button>
      <p class="small muted">iPhone: ต้องเพิ่มแอปไปยังหน้าจอโฮมก่อนจึงรับการแจ้งเตือนได้</p>
    </section>

    <section class="card stack">
      <h2>เครื่องที่ใช้งาน</h2>
      <p class="small">บัญชีนักเรียนผูกกับเครื่องนี้ หากเปลี่ยนเครื่องให้เข้าสู่ระบบบนเครื่องใหม่แล้วกด “ขอย้ายเครื่อง”</p>
      <p class="small muted mono">รหัสเครื่อง: {{ deviceId().slice(0, 8) }}…</p>
      <button class="btn ghost" type="button" @click="logout">ออกจากระบบ</button>
    </section>
    <p class="center muted"><VersionLink /></p>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import QRCode from "qrcode";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../../firebase";
import VersionLink from "../../components/VersionLink.vue";
import { deviceId, signOut, state } from "../../lib/state";
import { call, errorText } from "../../lib/api";
import { classLabel, FACE_STATUS_LABEL } from "../../lib/labels";
import { confirmBox } from "../../lib/dialog";
import { toast } from "../../lib/toast";
import { enablePush } from "../../lib/push";

const router = useRouter();
const s = computed(() => state.student);
const qrCanvas = ref(null);
const cardErr = ref("");
const busy = ref(false);
const advisors = ref([]);

// ครูที่ปรึกษาตามห้องปัจจุบัน (โหลดใหม่เมื่อข้อมูลนักเรียนมาถึงหรือถูกย้ายห้อง)
watch(
  () => s.value?.classId,
  (cid) => {
    advisors.value = [];
    if (!cid) return;
    getDoc(doc(db, `classes/${cid}`))
      .then((d) => {
        if (s.value?.classId === cid) advisors.value = d.get("advisors") ?? [];
      })
      .catch(() => undefined);
  },
  { immediate: true },
);

onMounted(async () => {
  try {
    const { cards } = await call("getStudentCards", {});
    await QRCode.toCanvas(qrCanvas.value, cards[0].token, { width: 260, margin: 2, errorCorrectionLevel: "M" });
  } catch (e) {
    cardErr.value = errorText(e);
  }
  if (location.hash === "#card") qrCanvas.value?.scrollIntoView({ behavior: "smooth" });
});

async function withdraw() {
  if (!(await confirmBox("ระบบจะลบข้อมูลใบหน้าทันที และคุณจะเช็กอินด้วยบัตร QR แทน", { title: "ถอนความยินยอม?", okText: "ถอนความยินยอม", danger: true }))) return;
  busy.value = true;
  try {
    const r = await call("withdrawConsent", {});
    toast(r.message, "ok", 6000);
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}

async function unlink() {
  if (!(await confirmBox("ครั้งต่อไปจะเข้าสู่ระบบด้วย Gmail นี้ไม่ได้", { title: "ยกเลิกการผูก Gmail ส่วนตัว?", okText: "ยกเลิกการผูก", cancelText: "ย้อนกลับ" }))) return;
  try {
    const r = await call("unlinkPersonalEmail", {});
    toast(r.message ?? "ยกเลิกแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function push() {
  busy.value = true;
  try {
    await enablePush();
    toast("เปิดการแจ้งเตือนแล้ว", "ok");
  } catch (e) {
    toast(e.message, "bad");
  }
  busy.value = false;
}

async function logout() {
  await signOut();
  router.replace("/login");
}
</script>

<style scoped>
.qr { width: 260px !important; height: 260px !important; margin: 0 auto; }
</style>
