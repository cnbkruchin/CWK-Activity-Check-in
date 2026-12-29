<template>
  <article class="card stack">
    <div class="row between head">
      <h2>{{ r.name }}</h2>
      <span class="badge" :class="status.tone">{{ status.label }}</span>
    </div>
    <dl>
      <div v-if="showOwner"><dt>ผู้ขอ</dt><dd>{{ r.teacherName }}<template v-if="r.department"> · {{ r.department }}</template></dd></div>
      <div v-if="r.coTeacherNames?.length"><dt>ครูผู้ร่วมจัด</dt><dd>{{ r.coTeacherNames.join(", ") }}</dd></div>
      <div><dt>วันเวลา</dt><dd>{{ thaiWeekday(r.start) }} {{ timeText(r) }}</dd></div>
      <div><dt>สถานที่</dt><dd>{{ r.locationName }}</dd></div>
      <div><dt>นักเรียน</dt><dd>{{ r.targetLabel }} · {{ r.targetCount.toLocaleString("th-TH") }} คน</dd></div>
      <template v-if="full">
        <div><dt>วัตถุประสงค์</dt><dd class="pre">{{ r.objective }}</dd></div>
        <div v-if="needsText(r)"><dt>ขอให้เตรียม</dt><dd>{{ needsText(r) }}</dd></div>
        <div v-if="r.exceptionReason"><dt>เหตุผลที่แจ้ง</dt><dd class="pre">{{ r.exceptionReason }}</dd></div>
      </template>
      <div v-if="r.files?.length && canOpenFiles">
        <dt>เอกสาร</dt>
        <dd class="row"><button v-for="f in r.files" :key="f.path" class="link" type="button" @click="open(f)">📎 {{ f.name }}</button></dd>
      </div>
    </dl>
    <p v-if="r.late && isOpen(r)" class="small"><span class="badge warn">ส่งล่วงหน้า {{ r.leadDays }} วันทำการ</span> น้อยกว่าที่กำหนด</p>
    <p v-if="note" class="alert warn"><strong>{{ r.status === "rejected" ? "เหตุผลที่ไม่อนุมัติ" : r.status === "returned" ? "ขอให้แก้ไข" : "หมายเหตุ" }}</strong><br />{{ note }}</p>
    <slot></slot>
    <details>
      <summary class="small">ประวัติคำขอ · {{ STEP_LABEL[r.history.at(-1).step] }} {{ thaiDateTime(r.history.at(-1).at) }}</summary>
      <ol>
        <li v-for="(h, i) in r.history" :key="i" :class="STEP_TONE[h.step]">
          {{ STEP_LABEL[h.step] }} <small class="muted">{{ thaiDateTime(h.at) }} · {{ h.byName }}<template v-if="h.note"><br />“{{ h.note }}”</template></small>
        </li>
      </ol>
    </details>
  </article>
</template>

<script setup>
import { computed } from "vue";
import { getDownloadURL, ref as sref } from "firebase/storage";
import { isOpen, lastNote, needsText, statusOf, STEP_LABEL, STEP_TONE, timeText } from "../lib/activityRequest";
import { errorText } from "../lib/api";
import { hasRole, state } from "../lib/state";
import { storage } from "../lib/storage";
import { thaiDateTime, thaiWeekday } from "../lib/time";
import { toast } from "../lib/toast";

const props = defineProps({
  r: { type: Object, required: true },
  /** กิจกรรมที่เปิดให้แล้ว (ใช้บอกสถานะจริง) */
  activity: { type: Object, default: undefined },
  showOwner: Boolean,
  full: Boolean,
});
const status = computed(() => statusOf(props.r, props.activity));
const note = computed(() => lastNote(props.r));
// ครูผู้ร่วมจัดเห็นคำขอ แต่ไฟล์แนบเปิดได้เฉพาะผู้ขอและผู้ดูแลทั้งโรงเรียน
const canOpenFiles = computed(() => props.r.teacherId === state.claims.tid || hasRole("affairs", "executive"));
async function open(f) {
  try {
    window.open(await getDownloadURL(sref(storage, f.path)), "_blank", "noopener");
  } catch (e) {
    toast(errorText(e), "bad");
  }
}
</script>

<style scoped>
article :deep(p) { margin: 0; }
.head { align-items: flex-start; flex-wrap: nowrap; }
.head h2 { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.head .badge { flex: none; }
dl { display: grid; gap: 6px; margin: 0; }
dl > div { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 10px; align-items: baseline; }
dt { color: var(--muted); }
dd { margin: 0; overflow-wrap: anywhere; }
.pre { white-space: pre-line; }
.link { border: 0; padding: 4px 0; background: none; color: var(--primary); font: inherit; text-decoration: underline; cursor: pointer; text-align: left; overflow-wrap: anywhere; }
summary { cursor: pointer; color: var(--muted); }
ol { list-style: none; margin: 10px 0 0; padding: 0; }
li { position: relative; padding: 0 0 12px 24px; }
li::before { content: ""; position: absolute; left: 3px; top: 8px; width: 11px; height: 11px; border-radius: 50%; background: var(--ok); }
li:not(:last-child)::after { content: ""; position: absolute; left: 8px; top: 20px; bottom: -7px; width: 1px; background: var(--line); }
li.warn::before { background: var(--warn); }
li.bad::before { background: var(--bad); }
li.off::before { background: var(--muted); }
li small { display: block; }
</style>
