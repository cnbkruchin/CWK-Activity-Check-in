<template>
  <main class="container">
    <h1>iPad ส่วนกลาง</h1>
    <p class="small muted">
      ใช้งานได้สูงสุด {{ maxKiosks }} เครื่อง ({{ hasRole("admin") ? "แก้ได้ที่หน้าตั้งค่า" : "ผู้ดูแลระบบกำหนดที่หน้าตั้งค่า" }}) · iPad ไม่นับรวมในลิมิตจำนวนเครื่องของผู้ใช้ ·
      ใช้เครื่องเดิมซ้ำได้เสมอ แต่<strong>ทุกครั้งที่จับคู่ต้องออกรหัสใหม่</strong> (รหัสใช้ได้ครั้งเดียว 15 นาที รหัสเก่าถูกยกเลิกทันทีเมื่อออกรหัสใหม่)
    </p>

    <p v-if="serverVersion !== undefined && !ready" class="alert warn">ฝ่ายกิจการนักเรียนจัดการ iPad ได้หลังผู้ดูแลระบบอัปเดตระบบหลังบ้านเป็นเวอร์ชัน 1.15.0 ระหว่างนี้ดูสถานะเครื่องได้</p>
    <form v-if="ready" class="card stack" @submit.prevent="create">
      <h2>เพิ่มเครื่อง</h2>
      <div class="grid-2">
        <label class="field">ชื่อเครื่อง (อังกฤษ/ตัวเลข)<input v-model="name" placeholder="iPad-01" required maxlength="40" /></label>
        <label class="field">PIN ออกจากโหมด kiosk (4–8 หลัก)<input v-model="pin" inputmode="numeric" pattern="\d{4,8}" required /></label>
      </div>
      <button class="btn primary" :disabled="busy">สร้างเครื่องและรหัสจับคู่</button>
    </form>

    <section v-if="pairing" class="card center stack pairing" :class="pairState">
      <h2>จับคู่ {{ pairKiosk?.name ?? pairing.kioskId }}</h2>

      <template v-if="pairState === 'done'">
        <p class="done-icon" aria-hidden="true">✔</p>
        <p class="big">จับคู่สำเร็จ</p>
        <p>
          {{ pairKiosk?.deviceLabel || "iPad" }} · จับคู่ครั้งที่ {{ pairKiosk?.pairGen }} ·
          {{ pairKiosk?.pairedAt ? thaiDateTime(pairKiosk.pairedAt) : "" }}
        </p>
        <p class="small muted">รหัส {{ pairing.code }} ถูกใช้แล้ว การจับคู่ครั้งถัดไปต้องออกรหัสใหม่</p>
      </template>
      <template v-else-if="pairState === 'expired' || pairState === 'replaced'">
        <p class="big">{{ pairState === "expired" ? "รหัสหมดอายุแล้ว" : "รหัสนี้ถูกแทนที่ด้วยรหัสใหม่แล้ว" }}</p>
        <button class="btn primary" type="button" :disabled="busy" @click="reissue">ออกรหัสใหม่</button>
      </template>

      <div v-show="pairState === 'pending'" class="stack center">
        <p>บน iPad เปิด <strong>{{ origin }}/kiosk</strong> แล้วสแกน QR นี้ หรือพิมพ์รหัส</p>
        <canvas ref="qr"></canvas>
        <p class="big mono">{{ pairing.code }}</p>
        <p class="small muted">
          ใช้ได้ครั้งเดียว · เหลือเวลา {{ countdown }} (หมดอายุ {{ thaiTime(pairing.expiresAt) }})
          <template v-if="pairing.reactivated"> · นำเครื่องเดิมกลับมาใช้</template>
        </p>
        <p v-if="pairKiosk?.status === 'active'" class="small alert warn">
          iPad ที่จับคู่อยู่ตอนนี้ยังใช้งานได้ จนกว่าจะจับคู่ด้วยรหัสนี้สำเร็จ แล้วเครื่องเดิมจะหลุดทันที
        </p>
      </div>
      <button class="btn ghost" type="button" @click="pairing = null">ปิด</button>
    </section>

    <section class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>เครื่อง</th><th>สถานะ</th><th>การจับคู่</th><th>ความเร็วจริง (ใบหน้า/QR)</th><th>ออนไลน์ล่าสุด</th><th>กิจกรรม</th><th v-if="ready"></th></tr></thead>
          <tbody>
            <tr v-for="k in kiosks" :key="k.id">
              <td><strong>{{ k.name }}</strong><br /><small class="muted">{{ k.id }} {{ k.deviceLabel }}</small></td>
              <td><span class="badge" :class="{ ok: k.status === 'active', bad: k.status === 'revoked', info: k.status === 'unpaired' }">{{ STATUS[k.status] }}</span></td>
              <td class="small">
                ครั้งที่ {{ k.pairGen ?? 0 }}<template v-if="k.pairedAt"> · {{ thaiDateTime(k.pairedAt) }}</template>
                <br v-if="hasPendingCode(k)" /><span v-if="hasPendingCode(k)" class="badge info">มีรหัสรอใช้ ถึง {{ thaiTime(k.pairing.expiresAt) }}</span>
              </td>
              <td>{{ k.measuredRate?.face ?? "-" }} / {{ k.measuredRate?.qr ?? "-" }} คน/นาที</td>
              <td>{{ k.stats?.lastSeen ? thaiDateTime(k.stats.lastSeen) : "-" }}</td>
              <td class="small">{{ k.stats?.activityId ?? "-" }}</td>
              <td v-if="ready" class="row">
                <button v-if="k.status !== 'revoked'" class="btn sm" type="button" :disabled="busy" @click="newCode(k)">ออกรหัสจับคู่ใหม่</button>
                <button v-else class="btn sm primary" type="button" :disabled="busy" @click="newCode(k)">ใช้เครื่องเดิมอีกครั้ง</button>
                <button v-if="k.status !== 'revoked'" class="btn sm danger" type="button" :disabled="busy" @click="revoke(k)">ยกเลิกเครื่อง</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import QRCode from "qrcode";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../../firebase";
import { call, errorText } from "../../lib/api";
import { canSwitchTo, hasRole, state } from "../../lib/state";
import { thaiDateTime, thaiTime } from "../../lib/time";
import { askReason, askText, confirmBox } from "../../lib/dialog";
import { toast } from "../../lib/toast";
import { serverSince, serverVersion } from "../../lib/version";

const kioskReady = serverSince("1.15.0");
// ระบบหลังบ้านรุ่นก่อน 1.15.0 รับเฉพาะบัญชีที่เป็นผู้ดูแลระบบด้วย
const ready = computed(() => kioskReady.value || canSwitchTo("admin"));
const STATUS = { active: "ใช้งาน", unpaired: "รอจับคู่", revoked: "ยกเลิกแล้ว" };
const kiosks = ref([]);
const name = ref("");
const pin = ref("");
const busy = ref(false);
const pairing = ref(null);
const qr = ref(null);
const now = ref(Date.now());
const origin = new URL(import.meta.env.BASE_URL, location.origin).href.replace(/\/$/, "");
const maxKiosks = computed(() => state.settings?.maxKiosks ?? 10);
let unsub = () => {};
let tick = null;

const millis = (t) => (t?.toMillis ? t.toMillis() : Number(t ?? 0));
const hasPendingCode = (k) => k.status !== "revoked" && k.pairing?.expiresAt && millis(k.pairing.expiresAt) > now.value;
const pairKiosk = computed(() => (pairing.value ? kiosks.value.find((k) => k.id === pairing.value.kioskId) : null));

/** สถานะของรหัสที่กำลังแสดง: pending → done (iPad ใช้รหัสแล้ว) / expired / replaced (มีการออกรหัสใหม่กว่า) */
const pairState = computed(() => {
  const p = pairing.value;
  const k = pairKiosk.value;
  if (!p) return "";
  if (k && (k.pairGen ?? 0) > p.pairGen) return "done";
  if (now.value > p.expiresAt) return "expired";
  if (k?.pairing?.expiresAt && Math.abs(millis(k.pairing.expiresAt) - p.expiresAt) > 1000) return "replaced";
  return "pending";
});
const countdown = computed(() => {
  const s = Math.max(0, Math.round(((pairing.value?.expiresAt ?? 0) - now.value) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
});

async function showPairing(p) {
  pairing.value = p;
  await nextTick();
  await QRCode.toCanvas(qr.value, `${origin}/kiosk?pair=${p.code}`, { width: 260, margin: 2 });
}

async function create() {
  busy.value = true;
  try {
    const r = await call("createKiosk", { name: name.value, exitPin: pin.value });
    await showPairing(r);
    name.value = "";
    pin.value = "";
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}

async function issue(k, { askPin = true } = {}) {
  let exitPin = "";
  if (askPin) {
    const v = await askText("ตั้ง PIN สำหรับออกจากโหมด iPad ส่วนกลาง หรือเว้นว่างเพื่อใช้ PIN เดิม", {
      title: `ออกรหัสจับคู่ให้ ${k.name}`,
      label: "PIN ใหม่ (4–8 หลัก)",
      inputmode: "numeric",
      validate: (x) => (x && !/^\d{4,8}$/.test(x) ? "PIN ต้องเป็นตัวเลข 4–8 หลัก" : ""),
      okText: "ออกรหัส",
    });
    if (v === null) return;
    exitPin = v;
  }
  busy.value = true;
  try {
    const r = await call("newKioskPairingCode", exitPin ? { kioskId: k.id, exitPin } : { kioskId: k.id });
    await showPairing({ ...r, kioskId: k.id });
    if (r.reactivated) toast(`นำ ${k.name} กลับมาใช้แล้ว สแกน QR บน iPad เพื่อจับคู่`, "ok");
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}

async function newCode(k) {
  const text =
    k.status === "revoked"
      ? `· ระบบออกรหัสจับคู่ใหม่ (ใช้ได้ครั้งเดียว 15 นาที)\n· นับรวมในจำนวนเครื่องสูงสุด ${maxKiosks.value} เครื่อง`
      : `· รหัสเดิมที่ยังไม่ได้ใช้จะถูกยกเลิกทันที\n· iPad ที่ใช้งานอยู่ทำงานต่อได้จนกว่าจะจับคู่ด้วยรหัสใหม่ แล้วจะหลุดทันที`;
  if (!(await confirmBox(text, { title: k.status === "revoked" ? `นำ ${k.name} กลับมาใช้อีกครั้ง?` : `ออกรหัสจับคู่ใหม่ให้ ${k.name}?`, okText: "ดำเนินการต่อ" }))) return;
  issue(k);
}

const reissue = () => pairKiosk.value && issue(pairKiosk.value, { askPin: false });

async function revoke(k) {
  const reason = await askReason("เครื่องจะออกจากระบบทันที และรหัสจับคู่ที่ค้างจะใช้ไม่ได้\nนำกลับมาใช้ภายหลังได้ด้วยปุ่ม “ใช้เครื่องเดิมอีกครั้ง”", { title: `ยกเลิกเครื่อง ${k.name}?`, okText: "ยกเลิกเครื่องนี้", cancelText: "ย้อนกลับ", danger: true });
  if (!reason) return;
  try {
    await call("revokeKiosk", { kioskId: k.id, reason });
    if (pairing.value?.kioskId === k.id) pairing.value = null;
    toast("ยกเลิกเครื่องแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

onMounted(() => {
  unsub = onSnapshot(collection(db, "kiosks"), (s) => {
    kiosks.value = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  });
  tick = setInterval(() => (now.value = Date.now()), 1000);
});
onBeforeUnmount(() => {
  unsub();
  clearInterval(tick);
});
</script>

<style scoped>
.pairing.done { border: 3px solid var(--ok); }
.pairing.expired, .pairing.replaced { border: 3px solid var(--warn); }
.done-icon { font-size: 3rem; color: var(--ok); margin: 0; line-height: 1; }
.pairing canvas { justify-self: center; max-width: 100%; }
</style>
