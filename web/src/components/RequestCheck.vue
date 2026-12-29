<template>
  <p v-if="err" class="alert bad small">{{ err }}</p>
  <template v-else-if="check">
    <div v-if="check.clashes.length" class="alert warn">
      <strong>{{ check.clashes.length > 1 ? `เวลาทับกับ ${check.clashes.length} รายการ` : "เวลาทับกับกิจกรรมอื่น" }}</strong>
      <ul>
        <li v-for="c in check.clashes" :key="c.kind + c.id">
          {{ c.name }} {{ clashWhen(c, day) }}<br />
          <span class="small">{{ clashWhy(c) }}<template v-if="c.kind === 'request'"> · คำขอที่รอพิจารณา</template><template v-else-if="c.status === 'draft'"> · ฉบับร่าง</template></span>
        </li>
      </ul>
      <slot name="clash"></slot>
    </div>
    <p v-else class="alert ok small">เวลานี้ไม่ทับกับกิจกรรมอื่นของนักเรียนกลุ่มนี้</p>
    <p v-if="check.ipad" class="alert small" :class="check.ipad.shortage ? 'bad' : 'info'">
      <strong>{{ check.ipad.shortage ? "iPad ไม่พอ" : "iPad ว่างพอ" }}</strong> ต้องใช้ {{ check.ipad.need }} เครื่อง ว่าง {{ check.ipad.free }} เครื่อง
    </p>
  </template>
</template>

<script setup>
import { clashWhen, clashWhy } from "../lib/activityRequest";

defineProps({
  /** ผลจาก useRequestCheck */
  check: { type: Object, default: null },
  err: { type: String, default: "" },
  /** วันที่ของกิจกรรม (2027-01-15) บอกวันที่ของรายการที่ทับเฉพาะเมื่อเป็นคนละวัน */
  day: { type: String, default: "" },
});
</script>

<style scoped>
.alert { margin: 0; }
ul { margin: 4px 0 0; padding-left: 20px; }
li + li { margin-top: 4px; }
</style>
