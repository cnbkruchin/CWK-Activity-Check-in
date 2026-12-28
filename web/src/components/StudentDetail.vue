<template>
  <div class="modal-back" @click.self="$emit('close')">
    <section class="modal stack detail" role="dialog" aria-modal="true" :aria-label="`ข้อมูลของ ${student.fullName}`">
      <div class="row between">
        <div>
          <h2>{{ student.fullName }}</h2>
          <p class="small muted">เลขที่ {{ student.number }} · รหัส {{ student.studentId }} · {{ classLabel(student.classId) }} · {{ semester?.label ?? "" }}</p>
        </div>
        <button class="btn sm ghost" type="button" aria-label="ปิด" @click="$emit('close')">✕</button>
      </div>

      <div class="grid-3">
        <div class="kpi">
          <div class="v">{{ hoursText(result) }}</div>
          <div class="l">ชั่วโมงสาธารณประโยชน์{{ result && !result.finalized ? " (ถึงตอนนี้)" : "" }}</div>
        </div>
        <div class="kpi">
          <div class="v">{{ result ? `${Math.round(result.percent ?? 0)}%` : "-" }}</div>
          <div class="l">
            <template v-if="isShare(result)">ผ่านอบรม {{ trainingText(result) }} ชม. </template>
            <span v-if="result" class="badge" :class="STATUS_CLASS[result.status]">{{ statusText(result) }}</span>
          </div>
        </div>
        <div class="kpi">
          <div class="v">{{ totalPoints }}</div>
          <div class="l">คะแนนการเข้าร่วมภาคนี้</div>
        </div>
      </div>
      <div v-if="result?.reasons?.length" class="alert bad small">
        <div v-for="r in result.reasons" :key="r.code"><strong>{{ r.code }}</strong> {{ r.text }}</div>
      </div>
      <p class="small muted">
        ใบหน้า: {{ FACE_STATUS_LABEL[student.faceStatus] ?? "-" }} · เครื่อง: {{ student.boundDeviceId ? "ผูกแล้ว" : "ยังไม่ผูก" }}
        <span v-if="needHours(result) > 0"> · ต้องซ่อมอีก {{ fmtNum(needHours(result)) }} ชม.</span>
      </p>

      <h3>การเข้าร่วมกิจกรรม</h3>
      <p v-if="loading" class="center"><span class="spinner dark"></span></p>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th>วันที่</th><th>กิจกรรม</th><th>สถานะ</th><th>เช็กอิน</th><th>เช็กเอาต์</th><th>วิธี</th><th class="right">ชม.</th></tr></thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id">
              <td class="nowrap">{{ thaiDateShort(r.start) }}</td>
              <td>{{ r.name }}<span v-if="r.remedial" class="badge info">ซ่อม</span></td>
              <td><span class="badge" :class="activityResult(r).cls">{{ activityResult(r).label }}</span><div v-if="activityResult(r).note" class="small muted">{{ activityResult(r).note }}</div></td>
              <td class="nowrap">
                {{ r.att?.checkInAt ? hm(r.att.checkInAt) : "-" }}
                <span v-if="r.att?.checkInAt" class="badge" :class="r.att.onTime ? 'ok' : 'warn'">{{ r.att.onTime ? "ตรงเวลา" : "สาย" }}</span>
              </td>
              <td class="nowrap">{{ r.att?.checkOutAt ? hm(r.att.checkOutAt) : "-" }}</td>
              <td>{{ MODE_SHORT[r.att?.mode] ?? "-" }}</td>
              <td class="right nowrap">{{ fmtNum(r.earned ?? r.att?.hoursEarned ?? 0) }}/{{ fmtNum(r.hours ?? 0) }}</td>
            </tr>
            <tr v-if="!rows.length"><td colspan="7" class="muted">ยังไม่มีกิจกรรมในภาคเรียนนี้</td></tr>
          </tbody>
        </table>
      </div>

      <h3>คะแนนการเข้าร่วม</h3>
      <div class="row">
        <span v-for="(v, k) in bySource" :key="k" class="chip">{{ POINT_SOURCE_LABEL[k] ?? k }} {{ v > 0 ? "+" : "" }}{{ v }}</span>
        <span v-if="!ledger.length && !loading" class="muted small">ยังไม่มีคะแนน</span>
      </div>
      <div v-if="ledger.length" class="table-wrap">
        <table>
          <thead><tr><th>วันที่</th><th>รายการ</th><th class="right">คะแนน</th></tr></thead>
          <tbody>
            <tr v-for="l in ledger" :key="l.id">
              <td class="nowrap">{{ thaiDateShort(l.createdAt) }}</td>
              <td>{{ l.activityName ? `${l.activityName} – ` : "" }}{{ l.reason || POINT_SOURCE_LABEL[l.source] }}</td>
              <td class="right" :class="l.points < 0 ? 'err' : 'ok-text'">{{ l.points > 0 ? "+" : "" }}{{ l.points }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <template v-if="notes.length">
        <h3>หมายเหตุ</h3>
        <ul class="small notes">
          <li v-for="n in notes" :key="n.id">{{ n.text }} <span class="muted">— {{ n.byName }} {{ thaiDateTime(n.at) }}</span></li>
        </ul>
      </template>

      <div class="row">
        <button class="btn sm" type="button" @click="$emit('transcript')">Transcript (PDF)</button>
        <button class="btn sm" type="button" @click="$emit('note')">เพิ่มหมายเหตุ</button>
        <button class="btn sm ghost" type="button" @click="$emit('close')">ปิด</button>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { collection, collectionGroup, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { errorText } from "../lib/api";
import {
  classLabel,
  FACE_STATUS_LABEL,
  MODE_SHORT,
  POINT_SOURCE_LABEL,
  STATUS_CLASS,
} from "../lib/labels";
import { activityResult, hoursText, isShare, needHours, stateOfAttendance, statusText, trainingText } from "../lib/hours";
import { fmtNum, hm, thaiDateShort, thaiDateTime, toMs } from "../lib/time";
import { toast } from "../lib/toast";

const props = defineProps({
  student: { type: Object, required: true },
  result: { type: Object, default: null },
  semester: { type: Object, default: null },
  /** กิจกรรมของภาคเรียน (ใช้วันที่และกิจกรรมที่ยังไม่มีในผลประเมิน) */
  activities: { type: Array, default: () => [] },
  notes: { type: Array, default: () => [] },
});
defineEmits(["close", "transcript", "note"]);

const loading = ref(true);
const attendance = ref({});
const ledger = ref([]);

const totalPoints = computed(() => (ledger.value.length ? ledger.value.reduce((s, l) => s + (l.points ?? 0), 0) : props.result?.points ?? 0));
const bySource = computed(() => {
  const m = {};
  for (const l of ledger.value) m[l.source] = (m[l.source] ?? 0) + (l.points ?? 0);
  return m;
});
/** รวมผลประเมินรายกิจกรรมกับเวลาเช็กอินจริง */
const rows = computed(() => {
  const acts = new Map(props.activities.map((a) => [a.id, a]));
  const out = (props.result?.activities ?? []).map((x) => ({ ...x, start: acts.get(x.id)?.start ?? x.start ?? null, att: attendance.value[x.id] }));
  // กิจกรรมที่มีการเข้าร่วมแต่ผลประเมินยังไม่ได้คำนวณ
  for (const [id, att] of Object.entries(attendance.value)) {
    if (out.some((x) => x.id === id)) continue;
    const a = acts.get(id);
    out.push({ id, name: a?.name ?? id, hours: a?.hours ?? 0, earned: att.hoursEarned ?? 0, state: stateOfAttendance(att), presence: att.presencePercent, counts: a?.countsHours, remedial: !!a?.isRemedial, start: a?.start ?? null, att });
  }
  return out.sort((a, b) => (toMs(b.start) ?? 0) - (toMs(a.start) ?? 0));
});

onMounted(async () => {
  const sid = props.student.studentId;
  try {
    const att = await getDocs(query(collectionGroup(db, "attendance"), where("studentId", "==", sid)));
    const m = {};
    att.forEach((d) => {
      if (!props.semester || d.get("semesterId") === props.semester.id) m[d.ref.parent.parent.id] = d.data();
    });
    attendance.value = m;
    const filters = [where("classId", "==", props.student.classId), where("studentId", "==", sid)];
    if (props.semester) filters.push(where("semesterId", "==", props.semester.id));
    const l = await getDocs(query(collection(db, "pointsLedger"), ...filters));
    ledger.value = l.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (toMs(b.createdAt) ?? 0) - (toMs(a.createdAt) ?? 0));
  } catch (e) {
    toast(errorText(e), "bad");
  }
  loading.value = false;
});

</script>

<style scoped>
.detail { width: min(96vw, 820px); }
.detail h2 { margin: 0; }
.nowrap { white-space: nowrap; }
.notes { padding-left: 18px; }
</style>
