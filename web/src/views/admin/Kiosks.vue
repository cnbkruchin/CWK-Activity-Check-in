<template>
  <main class="container">
    <h1>iPad ส่วนกลาง (kiosk)</h1>
    <p class="small muted">ใช้งานได้สูงสุด {{ maxKiosks }} เครื่อง (แก้ได้ที่หน้าตั้งค่า) · iPad ไม่นับรวมในลิมิตจำนวนเครื่องของผู้ใช้</p>

    <form class="card stack" @submit.prevent="create">
      <h2>เพิ่มเครื่อง</h2>
      <div class="grid-2">
        <label class="field">ชื่อเครื่อง (อังกฤษ/ตัวเลข)<input v-model="name" placeholder="iPad-01" required maxlength="40" /></label>
        <label class="field">PIN ออกจากโหมด kiosk (4–8 หลัก)<input v-model="pin" inputmode="numeric" pattern="\d{4,8}" required /></label>
      </div>
      <button class="btn primary" :disabled="busy">สร้างเครื่องและรหัสจับคู่</button>
    </form>

    <section v-if="pairing" class="card center stack">
      <h2>จับคู่ {{ pairing.kioskId }}</h2>
      <p>บน iPad เปิด <strong>{{ origin }}/kiosk</strong> แล้วสแกน QR นี้ หรือพิมพ์รหัส</p>
      <canvas ref="qr"></canvas>
      <p class="big mono">{{ pairing.code }}</p>
      <p class="small muted">รหัสใช้ได้ครั้งเดียว หมดอายุ {{ thaiTime(pairing.expiresAt) }}</p>
      <button class="btn ghost" type="button" @click="pairing = null">ปิด</button>
    </section>

    <section class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>เครื่อง</th><th>สถานะ</th><th>ความเร็วจริง (ใบหน้า/QR)</th><th>ออนไลน์ล่าสุด</th><th>กิจกรรม</th><th></th></tr></thead>
          <tbody>
            <tr v-for="k in kiosks" :key="k.id">
              <td><strong>{{ k.name }}</strong><br /><small class="muted">{{ k.id }} {{ k.deviceLabel }}</small></td>
              <td><span class="badge" :class="{ ok: k.status === 'active', bad: k.status === 'revoked', info: k.status === 'unpaired' }">{{ STATUS[k.status] }}</span></td>
              <td>{{ k.measuredRate?.face ?? "-" }} / {{ k.measuredRate?.qr ?? "-" }} คน/นาที</td>
              <td>{{ k.stats?.lastSeen ? thaiDateTime(k.stats.lastSeen) : "-" }}</td>
              <td class="small">{{ k.stats?.activityId ?? "-" }}</td>
              <td class="row">
                <button v-if="k.status !== 'revoked'" class="btn sm" type="button" @click="newCode(k)">รหัสจับคู่ใหม่</button>
                <button v-if="k.status !== 'revoked'" class="btn sm danger" type="button" @click="revoke(k)">ยกเลิกเครื่อง</button>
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
import { state } from "../../lib/state";
import { thaiDateTime, thaiTime } from "../../lib/time";
import { askReason, toast } from "../../lib/toast";

const STATUS = { active: "ใช้งาน", unpaired: "รอจับคู่", revoked: "ยกเลิกแล้ว" };
const kiosks = ref([]);
const name = ref("");
const pin = ref("");
const busy = ref(false);
const pairing = ref(null);
const qr = ref(null);
const origin = new URL(import.meta.env.BASE_URL, location.origin).href.replace(/\/$/, "");
const maxKiosks = computed(() => state.settings?.maxKiosks ?? 10);
let unsub = () => {};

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

async function newCode(k) {
  try {
    const r = await call("newKioskPairingCode", { kioskId: k.id });
    await showPairing({ ...r, kioskId: k.id });
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

async function revoke(k) {
  const reason = askReason(`ยกเลิกเครื่อง ${k.name} (เครื่องจะออกจากระบบทันที)`);
  if (!reason) return;
  try {
    await call("revokeKiosk", { kioskId: k.id, reason });
    toast("ยกเลิกเครื่องแล้ว", "ok");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}

onMounted(() => {
  unsub = onSnapshot(collection(db, "kiosks"), (s) => {
    kiosks.value = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  });
});
onBeforeUnmount(() => unsub());
</script>
