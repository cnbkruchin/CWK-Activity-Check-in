<template>
  <main class="container">
    <h1>ประวัติการใช้งานระบบ</h1>
    <section class="card row">
      <label class="field">การกระทำ
        <select v-model="action">
          <option value="">ทั้งหมด</option>
          <option v-for="(v, k) in ACTIONS" :key="k" :value="k">{{ v }}</option>
        </select>
      </label>
      <button class="btn" type="button" @click="load(true)">โหลดใหม่</button>
    </section>
    <section class="card">
      <div class="table-wrap">
        <table>
          <thead><tr><th>เวลา</th><th>ผู้ทำ</th><th>การกระทำ</th><th>เป้าหมาย</th><th>เหตุผล</th><th>รายละเอียด</th></tr></thead>
          <tbody>
            <tr v-for="l in logs" :key="l.id">
              <td class="small">{{ thaiDateTime(l.at) }}</td>
              <td>{{ l.actorName }}</td>
              <td>{{ ACTIONS[l.action] ?? l.action }}</td>
              <td class="small mono">{{ l.target }}</td>
              <td>{{ l.reason }}</td>
              <td><details v-if="l.before || l.after"><summary class="small">ดู</summary><pre class="small">{{ JSON.stringify({ before: l.before, after: l.after }, null, 1) }}</pre></details></td>
            </tr>
          </tbody>
        </table>
      </div>
      <button v-if="more" class="btn" type="button" @click="load(false)">โหลดเพิ่ม</button>
    </section>
  </main>
</template>

<script setup>
import { onMounted, ref, watch } from "vue";
import { collection, getDocs, limit, orderBy, query, startAfter, where } from "firebase/firestore";
import { db } from "../../firebase";
import { thaiDateTime } from "../../lib/time";

const ACTIONS = {
  manual_check_in: "เช็กอินแทน", manual_check_out: "เช็กเอาต์แทน", attendance_clear_in: "ลบการเข้าร่วม", attendance_clear_out: "ลบเช็กเอาต์",
  attendance_mark_fraud: "ยืนยันทุจริต", attendance_unmark_fraud: "ยกเลิกทุจริต", attendance_set_hours: "ปรับชั่วโมง", adjust_points: "ปรับคะแนน",
  create_activity: "สร้างกิจกรรม", update_activity: "แก้ไขกิจกรรม", activity_close: "ปิดกิจกรรม", activity_cancel: "ยกเลิกกิจกรรม", activity_publish: "เผยแพร่กิจกรรม", activity_reopen: "เปิดกิจกรรมใหม่",
  extend_activity: "ขยายเวลา", set_kiosk_override: "ปรับจำนวน iPad", regenerate_kiosk_pin: "สร้าง PIN ใหม่",
  approve_face: "อนุมัติใบหน้า", reject_face: "ไม่อนุมัติใบหน้า", consent_given: "ให้ความยินยอม", consent_declined: "ไม่ยินยอม", consent_withdrawn: "ถอนความยินยอม",
  approve_device_transfer: "อนุมัติย้ายเครื่อง", reject_device_transfer: "ไม่อนุมัติย้ายเครื่อง", reset_student_device: "ล้างการผูกเครื่อง", flag_shared_device: "ธงเครื่องใช้ร่วม",
  approve_leave: "อนุมัติใบลา", reject_leave: "ไม่อนุมัติใบลา", record_leave: "บันทึกการลา", approve_appeal: "อนุมัติคำร้อง", reject_appeal: "ไม่อนุมัติคำร้อง",
  process_semester: "ประมวลผล", finalize_semester: "ประมวลผลปลายภาค", create_semester: "สร้างภาคเรียน", update_semester: "แก้ไขภาคเรียน",
  import_students: "นำเข้านักเรียน", set_student_status: "เปลี่ยนสถานะนักเรียน", create_teacher: "เพิ่มครู", update_teacher: "แก้ไขครู",
  save_settings: "ตั้งค่าระบบ", force_sign_out: "บังคับออกจากระบบ", create_kiosk: "เพิ่ม iPad", revoke_kiosk: "ยกเลิก iPad",
  create_certificate: "สร้างแบบเกียรติบัตร", update_certificate: "แก้ไขแบบเกียรติบัตร", delete_certificate: "ลบแบบเกียรติบัตร", save_consent_letter: "แก้ไขหนังสือขออนุญาตผู้ปกครอง",
  export_behavior_scores: "ส่งออกคะแนนพฤติกรรม", link_personal_email: "ผูก Gmail", bootstrap_admin: "สร้างผู้ดูแลระบบคนแรก",
};

const action = ref("");
const logs = ref([]);
const more = ref(false);
let last = null;

async function load(reset) {
  if (reset) {
    logs.value = [];
    last = null;
  }
  const parts = [collection(db, "auditLogs")];
  if (action.value) parts.push(where("action", "==", action.value));
  parts.push(orderBy("at", "desc"));
  if (last) parts.push(startAfter(last));
  parts.push(limit(100));
  const snap = await getDocs(query(...parts));
  logs.value.push(...snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  last = snap.docs[snap.docs.length - 1] ?? null;
  more.value = snap.size === 100;
}

watch(action, () => load(true));
onMounted(() => load(true));
</script>

<style scoped>
pre { white-space: pre-wrap; max-width: 360px; max-height: 240px; overflow: auto; background: #faf8fc; padding: 6px; border-radius: 8px; }
</style>
