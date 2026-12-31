<template>
  <main class="container narrow">
    <h1>{{ id ? "แก้ไขกิจกรรม" : from ? "คัดลอกกิจกรรม" : asked ? "เปิดระบบให้กิจกรรม" : "สร้างกิจกรรม" }}</h1>
    <div v-if="ready && request" class="alert info">
      คำขอของ <strong>{{ request.teacherName }}</strong> · เติมข้อมูลจากคำขอให้แล้ว
      <br />ยังต้องกำหนด: ปักหมุดสถานที่ และตรวจชั่วโมง คะแนน กับรูปแบบการเช็กอิน
      <template v-if="needsText(request)"><br /><span class="small">ครูขอให้เตรียม: {{ needsText(request) }}</span></template>
    </div>
    <div v-if="ready && from" class="alert info">
      คัดลอกจาก <strong>{{ source.name }}</strong> ({{ thaiDateShort(source.start) }}) · <strong>เลือกวันที่ใหม่</strong> แล้วตรวจข้อมูลก่อนบันทึก
      <br /><span class="small">ไม่คัดลอกรายชื่อผู้เข้าร่วม รูป และ PIN ของ iPad · กิจกรรมเดิมไม่เปลี่ยน</span>
    </div>
    <div v-else-if="ready && ended" class="alert warn">
      กิจกรรมนี้<strong>{{ ACTIVITY_STATUS_LABEL[source.status] }}</strong><template v-if="source.actual?.checkedIn"> มีนักเรียนเช็กอินแล้ว {{ source.actual.checkedIn }} คน</template>
      <br /><span class="small">แก้ชั่วโมงหรือคะแนน ระบบปรับให้คนที่เข้าร่วมครบแล้วและคำนวณผลใหม่ · แก้วันเวลาไม่เปลี่ยนเวลาเช็กอินที่บันทึกไว้</span>
    </div>
    <p v-if="ready && notes.length" class="alert warn">
      <template v-for="(n, i) in notes" :key="n"><br v-if="i" />{{ n }}</template>
    </p>
    <div v-if="!ready" class="card"><div class="skeleton tall"></div></div>
    <form v-show="ready" class="stack" @submit.prevent="save">
      <section class="card stack">
        <label class="field">ชื่อกิจกรรม<input v-model="f.name" required maxlength="150" /></label>
        <div class="grid-2">
          <label class="field">ประเภท
            <input v-model="f.type" list="act-types" required maxlength="60" />
            <datalist id="act-types"><option v-for="t in ACTIVITY_TYPES" :key="t" :value="t" /></datalist>
          </label>
          <label class="field">ภาคเรียน
            <select v-model="f.semesterId" required>
              <option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}</option>
            </select>
          </label>
        </div>
        <label class="field">รายละเอียด<textarea v-model="f.description" maxlength="2000"></textarea></label>
        <div class="grid-3">
          <label class="field">วันที่<input v-model="f.date" type="date" required /></label>
          <label class="field">เวลาเริ่ม<input v-model="f.startTime" type="time" required /></label>
          <label class="field">เวลาจบ<input v-model="f.endTime" type="time" required /></label>
        </div>
        <div class="grid-2">
          <label class="field">ชั่วโมงอบรม<input v-model.number="f.hours" type="number" min="0.25" max="24" step="0.25" required /></label>
          <label class="field">คะแนน (เว้นว่าง = ค่ากลาง {{ defaultPoints }})<input v-model="f.points" type="number" min="0" max="100" step="1" /></label>
        </div>
        <div class="counts">
          <label class="check"><input v-model="f.countsHours" type="checkbox" :disabled="f.isRemedial" /> <strong>ใช้คิดชั่วโมงสาธารณประโยชน์ปลายภาค</strong></label>
          <p class="small muted">
            <template v-if="f.isRemedial">กิจกรรมซ่อมใช้คิดชั่วโมงเสมอ</template>
            <template v-else-if="f.countsHours">นักเรียนที่ไม่ผ่านกิจกรรมนี้ต้องซ่อม และชั่วโมงอบรมนำไปคิดสัดส่วนตอนท้ายภาคเรียน</template>
            <template v-else>เช็กชื่อและให้คะแนนตามปกติ แต่ไม่นำไปคิดชั่วโมง นักเรียนที่ไม่ผ่านไม่ต้องซ่อม</template>
          </p>
        </div>
      </section>

      <section class="card stack">
        <h2>ครูผู้รับผิดชอบ <span class="small muted">({{ f.owners.length }} คน · เพิ่มได้หลายคน)</span></h2>
        <div class="owners">
          <span v-for="(oid, i) in f.owners" :key="oid" class="chip owner">
            <span v-if="i === 0" class="badge info">หลัก</span>
            {{ teacherName(oid) }}
            <button type="button" class="x" :aria-label="`นำ ${teacherName(oid)} ออก`" @click="f.owners = f.owners.filter((x) => x !== oid)">×</button>
          </span>
          <span v-if="!f.owners.length" class="small err">ยังไม่ได้เลือกครูผู้รับผิดชอบ</span>
        </div>
        <label class="field">เพิ่มครูผู้รับผิดชอบ
          <select :value="''" @change="addOwner($event.target.value); $event.target.value = ''">
            <option value="">— เลือกครู —</option>
            <option v-for="t in ownerChoices" :key="t.id" :value="t.id">{{ t.name }}{{ t.department ? ` · ${t.department}` : "" }}</option>
          </select>
        </label>
        <p v-if="newDuty.length" class="alert info small">เมื่อเปิดระบบ บัญชีของ {{ newDuty.map((t) => t.name).join(", ") }} จะได้หน้าที่ “ครูผู้รับผิดชอบกิจกรรม” เพิ่ม และจัดการได้เฉพาะกิจกรรมที่รับผิดชอบ</p>
        <p class="small muted">ครูผู้รับผิดชอบทุกคนเปิดจอ QR สแกนบัตร ดูรายชื่อ และปิดกิจกรรมได้ (รายชื่อนี้แสดงเฉพาะครูที่มีบทบาท “ครูผู้รับผิดชอบกิจกรรม”)</p>
      </section>

      <section class="card stack">
        <h2>จุดกิจกรรม</h2>
        <label class="field">ชื่อสถานที่<input v-model="f.locationName" maxlength="120" placeholder="เช่น หอประชุม, สนามฟุตบอล" /></label>
        <MapPicker :lat="f.lat" :lng="f.lng" :radius="f.radiusM" @update="(p) => ((f.lat = p.lat), (f.lng = p.lng))" />
        <label class="field">รัศมีที่อนุญาต: {{ f.radiusM }} ม.<input v-model.number="f.radiusM" type="range" min="20" max="50" step="1" /></label>
      </section>

      <section class="card stack">
        <h2>กลุ่มเป้าหมาย (ใครต้องเข้า)</h2>
        <label class="check"><input v-model="f.isRemedial" type="checkbox" /> กิจกรรมซ่อม (สำหรับนักเรียนที่ไม่ผ่าน)</label>
        <template v-if="f.isRemedial">
          <label class="field">ซ่อมให้กิจกรรมไหน
            <select v-model="f.remedialFor">
              <option value="">— ไม่ระบุ (ชั่วโมงซ่อมทั่วไป) —</option>
              <option v-for="o in originals" :key="o.id" :value="o.id">{{ thaiDateShort(o.start) }} · {{ o.name }} ({{ fmtNum(o.hours) }} ชม.)</option>
            </select>
          </label>
          <template v-if="original">
            <p class="small muted">ผ่านกิจกรรมซ่อมนี้แล้ว “{{ original.name }}” นับว่าผ่าน และได้ชั่วโมงอบรมเต็ม {{ fmtNum(original.hours) }} ชม.</p>
            <div><button class="btn sm" type="button" :disabled="picking" @click="pickFailed">เลือกเฉพาะนักเรียนที่ยังไม่ผ่านกิจกรรมนี้</button></div>
          </template>
          <p v-else class="small muted">ชั่วโมงของกิจกรรมซ่อมนี้นำไปเพิ่มชั่วโมงอบรมที่ผ่าน (ไม่เกินชั่วโมงอบรมทั้งหมด)</p>
        </template>
        <TargetPicker v-model="f.spec" :classes="classes" :groups="shownGroups" />
        <div class="alert" :class="targetSummaryClass">
          <template v-if="isEmptySpec(f.spec)">ยังไม่ได้เลือกกลุ่มเป้าหมาย</template>
          <template v-else-if="keepsTargets">
            <strong>{{ describeSpec(f.spec, groupNames) }}</strong><br />
            <span class="small">คงรายชื่อเดิมของกิจกรรม <strong>{{ source.targetCount ?? 0 }}</strong> คน (ไม่เปลี่ยนตามการย้ายห้องหรือแก้กลุ่มภายหลัง)</span>
          </template>
          <template v-else>
            <strong>{{ describeSpec(f.spec, groupNames) }}</strong><br />
            <span v-if="previewing" class="small">กำลังนับจำนวนนักเรียน…</span>
            <span v-else-if="targetPreview" class="small">
              รวม <strong>{{ targetPreview.targetCount }}</strong> คน ({{ targetPreview.classCount }} ห้อง<template v-if="targetPreview.individualCount"> + รายบุคคล {{ targetPreview.individualCount }} คน</template>)
              <template v-if="targetPreview.targetCount === 0"> · ยังไม่มีนักเรียนในกลุ่มนี้ บันทึกเป็นฉบับร่างได้ และระบบจะเติมห้องให้อัตโนมัติเมื่อนำเข้านักเรียน</template>
              <template v-if="targetPreview.unknownStudents?.length"><br />ไม่พบรหัสนักเรียน: {{ targetPreview.unknownStudents.join(", ") }}</template>
            </span>
            <span v-else-if="previewErr" class="small">{{ previewErr }}</span>
          </template>
        </div>
      </section>

      <section class="card stack">
        <h2>รูปแบบการเช็กอิน</h2>
        <label v-for="(v, k) in modeOptions" :key="k" class="check"><input v-model="f.modes" type="checkbox" :value="k" /> {{ v }}</label>
        <p v-if="closedModes.length" class="small muted">กิจกรรมนี้เลือกไว้ แต่โรงเรียนปิดใช้งานอยู่: {{ closedModes.map((m) => MODE_LABEL[m]).join(" · ") }} ใช้ครูสแกนบัตร QR แทน และกลับมาใช้ได้เมื่อเปิดอีกครั้ง</p>
        <details>
          <summary>ช่วงเวลา (ค่าเริ่มต้นจากหน้าตั้งค่า)</summary>
          <div class="grid-3">
            <label class="field">เปิดเช็กอินก่อนเริ่ม (นาที)<input v-model.number="f.windows.openBeforeMin" type="number" min="0" max="240" /></label>
            <label class="field">ตรงเวลาถึง +นาที<input v-model.number="f.windows.onTimeMin" type="number" min="0" max="120" /></label>
            <label class="field">สายได้ถึง +นาที<input v-model.number="f.windows.lateUntilMin" type="number" min="0" max="240" /></label>
            <label class="field">เปิดเช็กเอาต์ก่อนจบ (นาที)<input v-model.number="f.windows.checkoutBeforeEndMin" type="number" min="0" max="240" /></label>
            <label class="field">ปิดเช็กเอาต์หลังจบ (นาที)<input v-model.number="f.windows.checkoutAfterEndMin" type="number" min="0" max="240" /></label>
          </div>
        </details>
      </section>

      <section v-if="f.modes.includes('D') && moduleOn('kiosk')" class="card stack">
        <h2>iPad ส่วนกลาง</h2>
        <label class="check"><input v-model="f.noPhones" type="checkbox" /> กิจกรรมนี้ห้ามนำมือถือ (ทุกคนใช้ iPad = 100%)</label>
        <div class="grid-3">
          <label v-if="moduleOn('face')" class="field">วิธีบน iPad
            <select v-model="f.kioskMethod"><option value="face">สแกนใบหน้า (1:N)</option><option value="qr">QR บนบัตร</option></select>
          </label>
          <label class="field">สัดส่วนผู้ใช้ iPad % (ว่าง = อัตโนมัติ)<input v-model="f.kioskShare" type="number" min="1" max="100" :disabled="f.noPhones" /></label>
          <label class="field">เครื่องสำรอง (ว่าง = ค่ากลาง)<input v-model="f.kioskSpare" type="number" min="0" max="5" /></label>
          <label class="field">กำหนดจำนวนเครื่องเอง (ว่าง = ตามสูตร)<input v-model="f.kioskCountOverride" type="number" min="0" max="50" /></label>
        </div>
        <div v-if="plan" class="alert" :class="plan.shortage ? 'bad' : 'info'">
          <strong>{{ plan.message }}</strong><br />
          <span class="small">
            N = ceil(U / (R × T × {{ utilization }})) + spare · U = {{ targetCount }} × {{ plan.sharePercent }}% = {{ plan.users }} คน ({{ shareSourceText[plan.shareSource] }}) ·
            R = {{ plan.rate }} คน/นาที · T เช็กอิน {{ plan.checkInMinutes }} นาที → {{ plan.nCheckIn }} เครื่อง,
            T เช็กเอาต์ {{ plan.checkOutMinutes }} นาที → {{ plan.nCheckOut }} เครื่อง · สำรอง {{ plan.spare }} · รวม {{ plan.total }} เครื่อง
            <template v-if="assigned.length"> · จอง: {{ assigned.join(", ") }}</template>
          </span>
        </div>
        <p v-else-if="planErr" class="err">{{ planErr }}</p>
      </section>

      <section class="card stack">
        <template v-if="ended">
          <h2>หลังบันทึก</h2>
          <label class="check"><input v-model="f.status" type="radio" :value="source.status" /> คงสถานะ “{{ ACTIVITY_STATUS_LABEL[source.status] }}” ไว้ (แก้ข้อมูลอย่างเดียว)</label>
          <label class="check"><input v-model="f.status" type="radio" value="published" /> เปิดกิจกรรมอีกครั้ง</label>
          <template v-if="reopening">
            <div v-if="over" class="alert info stack">
              <span>วันเวลาที่ตั้งไว้เลยมาแล้ว: ครูเช็กอินแทนและแก้รายชื่อได้ แต่นักเรียนเช็กอินเองไม่ได้ ถ้าจะให้นักเรียนเช็กอินอีก ให้เปลี่ยนวันที่และเวลาด้านบน</span>
              <label class="field">เปิดไว้ถึง
                <select v-model="f.keepOpenDays"><option v-for="o in keepOptions" :key="o.value" :value="o.value">{{ o.label }}</option></select>
              </label>
            </div>
            <p v-else class="alert info">นักเรียนกลุ่มเป้าหมายได้รับแจ้งเตือน และเช็กอินได้ตามวันเวลาที่ตั้งไว้<template v-if="source.actual?.checkedIn"> · คนที่เช็กอินไปแล้วยังนับอยู่และเช็กอินซ้ำไม่ได้ ถ้าจัดใหม่ให้ทุกคน ใช้ <RouterLink :to="{ path: '/t/activities/new', query: { from: id } }">คัดลอกเป็นกิจกรรมใหม่</RouterLink></template></p>
          </template>
          <label class="field">เหตุผลของการแก้ไข (บันทึกในประวัติการใช้งานระบบ)<textarea v-model="f.reason" rows="2" required minlength="3" maxlength="300" placeholder="เช่น กรอกชั่วโมงผิด"></textarea></label>
        </template>
        <label v-else class="field">สถานะ
          <select v-model="f.status"><option value="draft">ฉบับร่าง (ยังไม่แสดงให้นักเรียน)</option><option value="published">เผยแพร่</option></select>
        </label>
        <RequestCheck v-if="check?.clashes.length" :check="check" :day="f.date" />
        <label v-if="request" class="check"><input v-model="director" type="checkbox" required /> <strong>ผู้อำนวยการอนุญาตแล้ว</strong> (ในบันทึกข้อความ)</label>
        <p v-if="err" class="alert bad">{{ err }}</p>
        <button class="btn primary xl block" :disabled="busy">{{ request ? "อนุมัติและเปิดระบบให้" : !ended ? "บันทึกกิจกรรม" : reopening ? "บันทึกและเปิดอีกครั้ง" : "บันทึกการแก้ไข" }}</button>
        <RouterLink class="btn ghost block" :to="asked ? '/t/approvals?tab=requests' : id || from ? `/t/activities/${id || from}` : '/t/activities'">ยกเลิก</RouterLink>
      </section>
    </form>
  </main>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import MapPicker from "../../components/MapPicker.vue";
import RequestCheck from "../../components/RequestCheck.vue";
import TargetPicker from "../../components/TargetPicker.vue";
import { activityFormOf, needsText, newOwnersOf } from "../../lib/activityRequest";
import { call, errorText } from "../../lib/api";
import { loadRequest, useRequestCheck } from "../../lib/requests";
import { state } from "../../lib/state";
import { allSemesters } from "../../lib/semester";
import { loadClasses, loadTeachers } from "../../lib/data";
import { ACTIVITY_STATUS_LABEL, ACTIVITY_TYPES, MODE_LABEL } from "../../lib/labels";
import { describeSpec, emptySpec, isEmptySpec, loadGroups, specOfActivity, useTargetPreview } from "../../lib/targets";
import { bangkokIso, dateKey, fmtNum, serverNow, thaiDateShort, toMs } from "../../lib/time";
import { DEFAULT_WINDOWS } from "../../lib/windows";
import { studentsToRepair } from "../../lib/hours";
import { copyOfForm, formOfActivity, isEnded, keepOpenOptions, replaceMissingGroups } from "../../lib/activityForm";
import { windowOver } from "../../lib/activityActions";
import { usableModes } from "../../lib/moduleList";
import { moduleOn } from "../../lib/modules";
import { toast } from "../../lib/toast";
import { refreshWork } from "../../lib/work";

const route = useRoute();
const router = useRouter();
const id = route.params.id ?? "";
const from = id ? "" : String(route.query.from ?? ""); // คัดลอกจากกิจกรรมนี้
const asked = id || from ? "" : String(route.query.request ?? ""); // เปิดระบบให้ตามคำขอของครู
const request = ref(null);
const director = ref(!!asked && !!history.state?.directorApproved);
const source = ref(null); // กิจกรรมเดิมที่กำลังแก้ไขหรือคัดลอก
const notes = ref([]);
const semesters = ref([]);
const classes = ref([]);
const owners = ref([]);
const teachers = ref([]);
const groups = ref([]);
const busy = ref(false);
const err = ref("");
const plan = ref(null);
const planErr = ref("");
const assigned = ref([]);
const targetCount = ref(0);
/** รูปแบบที่เลือกได้ตามโมดูลที่เปิด · รูปแบบที่เลือกไว้ก่อนปิดโมดูลยังเก็บไว้กับกิจกรรม */
const modeOptions = computed(() => Object.fromEntries(["A", "B", "C", "D"].filter((m) => moduleOn(m === "D" ? "kiosk" : m === "C" ? null : "face")).map((m) => [m, MODE_LABEL[m]])));
const closedModes = computed(() => f.modes.filter((m) => !(m in modeOptions.value)));
const shareSourceText = { no_phones: "ห้ามนำมือถือ", override: "กำหนดเอง", history: "ค่าเฉลี่ยจริง", default: "ค่าเริ่มต้น" };
const defaultPoints = computed(() => state.settings?.points?.perActivity ?? 5);
const utilization = computed(() => state.settings?.kiosk?.utilization ?? 0.8);

const f = reactive({
  name: "",
  type: "อบรมคุณธรรม",
  description: "",
  semesterId: "",
  date: dateKey(),
  startTime: "08:30",
  endTime: "11:30",
  hours: 3,
  points: "",
  owners: state.claims.tid ? [state.claims.tid] : [],
  locationName: "",
  lat: null,
  lng: null,
  radiusM: state.settings?.gps?.defaultRadiusM ?? 30,
  spec: emptySpec(),
  isRemedial: false,
  countsHours: true,
  remedialFor: "",
  modes: moduleOn("face") ? ["A", "C"] : ["C"],
  windows: { ...DEFAULT_WINDOWS, ...(state.settings?.windows ?? {}) },
  noPhones: false,
  kioskMethod: moduleOn("face") ? "face" : "qr",
  kioskShare: "",
  kioskSpare: "",
  kioskCountOverride: "",
  status: "draft",
  reason: "",
  keepOpenDays: "1",
});

const ready = ref(false); // แก้ไขกิจกรรม: แสดงฟอร์มเมื่อค่าเดิมมาครบแล้ว กันการบันทึกทับด้วยค่าเริ่มต้น
const ended = computed(() => !!id && isEnded(source.value));
const reopening = computed(() => ended.value && f.status === "published");
const keepOptions = keepOpenOptions(serverNow());
const rescheduled = computed(() => !!f.date && (Date.parse(bangkokIso(f.date, f.startTime || "00:00")) !== toMs(source.value?.start) || Date.parse(bangkokIso(f.date, f.endTime || "00:00")) !== toMs(source.value?.end)));
const over = computed(() => {
  if (!f.date || !f.startTime || !f.endTime) return false;
  const windows = { ...f.windows, ...(rescheduled.value ? { extendInMin: 0, extendOutMin: 0 } : {}) };
  return windowOver({ start: bangkokIso(f.date, f.startTime), end: bangkokIso(f.date, f.endTime), windows });
});
// แก้ข้อมูลโดยไม่เปิดใหม่และไม่ได้แตะกลุ่มเป้าหมาย เซิร์ฟเวอร์คงรายชื่อของวันนั้นไว้
const keepsTargets = computed(() => ended.value && !reopening.value && JSON.stringify(f.spec) === JSON.stringify(specOfActivity(source.value)));

const { preview: targetPreview, previewing, previewErr } = useTargetPreview(() => f.spec);
/** ปิดโมดูลกลุ่มนักเรียน: เลือกกลุ่มใหม่ไม่ได้ แต่กลุ่มที่กิจกรรมใช้อยู่ยังเห็นและเอาออกได้ */
const shownGroups = computed(() => (moduleOn("groups") ? groups.value : groups.value.filter((g) => f.spec.groups?.includes(g.id))));
const groupNames = computed(() => ({ ...(source.value?.targetGroupNames ?? {}), ...Object.fromEntries(groups.value.map((g) => [g.id, g.name])) }));
const targetSummaryClass = computed(() => {
  if (keepsTargets.value) return "info";
  if (isEmptySpec(f.spec) || previewErr.value || targetPreview.value?.unknownStudents?.length) return "warn";
  return targetPreview.value && targetPreview.value.targetCount === 0 ? "warn" : "info";
});
const teacherName = (tid) => teachers.value.find((t) => t.id === tid)?.name ?? source.value?.ownerNames?.[(source.value.owners ?? []).indexOf(tid)] ?? tid;
const newDuty = computed(() => (request.value ? newOwnersOf(request.value, teachers.value).filter((t) => f.owners.includes(t.id)) : []));
const ownerChoices = computed(() => owners.value.filter((t) => !f.owners.includes(t.id)));
function addOwner(id) {
  if (id && !f.owners.includes(id)) f.owners = [...f.owners, id];
}

// เวลาทับกับกิจกรรมหรือคำขออื่นของนักเรียนกลุ่มเดียวกัน (เตือนเท่านั้น ยังบันทึกได้)
const { check } = useRequestCheck(() =>
  ready.value && (!ended.value || reopening.value) && !over.value && f.date && f.endTime > f.startTime && !isEmptySpec(f.spec)
    ? { start: bangkokIso(f.date, f.startTime), end: bangkokIso(f.date, f.endTime), targetSpec: f.spec, locationName: f.locationName, ...(asked ? { id: asked } : {}), ...(id ? { activityId: id } : {}) }
    : null,
);

// กิจกรรมที่ซ่อมให้ได้: กิจกรรมปกติของภาคเรียนเดียวกันที่ใช้คิดชั่วโมง
const originals = ref([]);
const original = computed(() => originals.value.find((o) => o.id === f.remedialFor));
const picking = ref(false);
watch(
  () => [f.isRemedial, f.semesterId],
  async ([on, sem]) => {
    originals.value = [];
    if (!on || !sem) return;
    const snap = await getDocs(query(collection(db, "activities"), where("semesterId", "==", sem))).catch(() => null);
    if (!snap || sem !== f.semesterId) return;
    originals.value = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((a) => a.id !== id && !a.isRemedial && a.countsHours !== false && (a.status === "closed" || a.status === "published") && toMs(a.start) < serverNow())
      .sort((a, b) => toMs(b.start) - toMs(a.start));
    if (f.remedialFor && !original.value) f.remedialFor = ""; // กิจกรรมเดิมถูกลบ ยกเลิก หรืออยู่คนละภาคเรียน
  },
);
async function pickFailed() {
  picking.value = true;
  try {
    const snap = await getDocs(query(collection(db, "results"), where("semesterId", "==", f.semesterId)));
    const students = studentsToRepair(snap.docs.map((d) => d.data()), f.remedialFor);
    if (students.length) f.spec = { ...emptySpec(), students };
    toast(students.length ? `เลือกนักเรียนที่ต้องซ่อม ${students.length} คนแล้ว` : "ไม่มีนักเรียนที่ต้องซ่อมกิจกรรมนี้", students.length ? "ok" : "warn");
  } catch (e) {
    toast(errorText(e), "bad");
  }
  picking.value = false;
}

const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

function payload(dryRun = false) {
  return {
    id: id || undefined,
    dryRun,
    name: f.name,
    type: f.type,
    description: f.description,
    semesterId: f.semesterId,
    start: bangkokIso(f.date, f.startTime),
    end: bangkokIso(f.date, f.endTime),
    location: { lat: f.lat, lng: f.lng, name: f.locationName },
    radiusM: f.radiusM,
    modes: f.modes,
    hours: f.hours,
    points: num(f.points),
    targetSpec: reopening.value ? replaceMissingGroups(f.spec, source.value, groupIds()).spec : f.spec,
    owners: f.owners,
    windows: f.windows,
    noPhones: f.noPhones,
    kioskMethod: f.kioskMethod,
    kioskShare: num(f.kioskShare),
    kioskSpare: num(f.kioskSpare),
    kioskCountOverride: num(f.kioskCountOverride),
    isRemedial: f.isRemedial,
    countsHours: f.isRemedial || f.countsHours,
    remedialFor: (f.isRemedial && f.remedialFor) || null,
    status: f.status,
    ...(ended.value ? { reason: f.reason, keepOpenDays: reopening.value && over.value ? Number(f.keepOpenDays) : undefined } : {}),
    ...(from ? { copiedFrom: from } : {}),
    ...(request.value ? { requestId: request.value.id, requestRev: request.value.rev, directorApproved: director.value } : {}),
  };
}
const groupIds = () => groups.value.map((g) => g.id);

let timer = null;
watch(
  () => [f.date, f.startTime, f.endTime, JSON.stringify(f.spec), f.owners.join(), f.modes.join(), JSON.stringify(f.windows), f.noPhones, f.kioskMethod, f.kioskShare, f.kioskSpare, f.kioskCountOverride, reopening.value],
  () => {
    clearTimeout(timer);
    if (!f.modes.includes("D") || !moduleOn("kiosk") || (ended.value && !reopening.value)) return;
    timer = setTimeout(preview, 600);
  },
);

async function preview() {
  planErr.value = "";
  const missing = missingParts();
  if (missing.length) {
    planErr.value = `ยังขาด: ${missing.join(", ")} — กรอกให้ครบเพื่อคำนวณจำนวน iPad`;
    plan.value = null;
    return;
  }
  try {
    const r = await call("upsertActivity", payload(true));
    plan.value = r.plan;
    assigned.value = r.assigned;
    targetCount.value = r.targetCount;
  } catch (e) {
    plan.value = null;
    planErr.value = errorText(e);
  }
}

function missingParts() {
  const m = [];
  if (!f.date || !f.startTime || !f.endTime) m.push("วันที่และเวลา");
  if (!f.semesterId) m.push("ภาคเรียน");
  if (f.lat == null) m.push("จุดกิจกรรม (ปักหมุดบนแผนที่)");
  if (isEmptySpec(f.spec)) m.push("กลุ่มเป้าหมาย");
  if (!f.owners.length) m.push("ครูผู้รับผิดชอบ");
  return m;
}

async function save() {
  err.value = "";
  const missing = missingParts();
  if (missing.length) {
    err.value = `กรุณากรอกให้ครบ: ${missing.join(", ")}`;
    return;
  }
  busy.value = true;
  try {
    const r = await call("upsertActivity", payload(false), { timeout: 300_000 });
    // แก้ย้อนหลังหรือเปิดให้ครูบันทึกแทน ไม่ได้ใช้ iPad แล้ว
    if (r.plan?.shortage && (!ended.value || (reopening.value && !over.value))) toast(r.plan.message, "warn", 9000);
    const n = r.recordsUpdated;
    toast(`${request.value ? "เปิดระบบให้แล้ว ครูผู้ขอได้รับแจ้งเตือน" : reopening.value ? "บันทึกและเปิดกิจกรรมอีกครั้งแล้ว" : "บันทึกกิจกรรมแล้ว"}${n?.hours || n?.points ? ` · ปรับชั่วโมง ${n.hours} คน คะแนน ${n.points} คน` : ""}`, "ok", 6000);
    if (request.value) refreshWork({ maxAge: 0 }); // จำนวนคำขอที่เหลือบนเมนู
    router.replace(`/t/activities/${r.id}`);
  } catch (e) {
    err.value = errorText(e);
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  [semesters.value, classes.value, teachers.value, groups.value] = await Promise.all([allSemesters(), loadClasses(), loadTeachers(), loadGroups().catch(() => [])]);
  owners.value = teachers.value.filter((t) => t.active && t.roles?.some((r) => ["activity_owner", "affairs", "admin"].includes(r)));
  if (!id && !from) f.owners = f.owners.filter((o) => owners.value.some((t) => t.id === o));
  f.semesterId = semesters.value.find((s) => s.status === "active")?.id ?? semesters.value[0]?.id ?? "";
  if (asked) {
    const r = await loadRequest(asked).catch(() => null);
    if (r?.status !== "pending") {
      toast("คำขอนี้ไม่ได้รอพิจารณาแล้ว", "warn");
      router.replace("/t/approvals?tab=requests");
      return;
    }
    const live = replaceMissingGroups(r.targetSpec, r, groupIds());
    if (live.missing.length) notes.value.push(`กลุ่มนักเรียนถูกลบไปแล้ว: ${live.missing.join(", ")} · ใช้รายชื่อตอนที่ครูส่งคำขอแทน`);
    const form = activityFormOf({ ...r, targetSpec: live.spec }, f);
    const closed = form.owners.filter((o) => !teachers.value.some((t) => t.id === o && t.active));
    if (closed.length) notes.value.push(`นำครูที่ปิดบัญชีแล้วออก: ${closed.map((o) => (o === r.teacherId ? r.teacherName : r.coTeacherNames[r.coTeachers.indexOf(o)])).join(", ")}`);
    Object.assign(f, form, { owners: form.owners.filter((o) => !closed.includes(o)), semesterId: r.semesterId || f.semesterId });
    request.value = r;
  }
  if (id || from) {
    const snap = await getDoc(doc(db, `activities/${id || from}`)).catch(() => null);
    if (!snap?.exists()) {
      toast(from ? "ไม่พบกิจกรรมที่ต้องการคัดลอก" : "ไม่พบกิจกรรมนี้", "warn");
      router.replace("/t/activities");
      return;
    }
    const a = { id: snap.id, ...snap.data() };
    source.value = a;
    const form = formOfActivity(a, specOfActivity(a), { windows: f.windows });
    const live = replaceMissingGroups(form.spec, a, groupIds());
    if (live.missing.length) notes.value.push(`กลุ่มนักเรียนถูกลบไปแล้ว: ${live.missing.join(", ")} · ${from ? "ใช้รายชื่อเดิมของกิจกรรมแทน" : "ถ้าเปิดอีกครั้ง ระบบใช้รายชื่อเดิมของกิจกรรมแทน"}`);
    if (from) {
      const copy = copyOfForm({ ...form, spec: live.spec }, { semesterId: f.semesterId, ownerIds: owners.value.map((t) => t.id) });
      if (copy.droppedOwners.length) notes.value.push(`นำครูที่ปิดบัญชีหรือไม่มีหน้าที่นี้แล้วออก: ${copy.droppedOwners.map(teacherName).join(", ")}`);
      Object.assign(f, copy.form);
    } else {
      Object.assign(f, form);
      plan.value = a.kioskPlan ?? null;
      assigned.value = a.assignedKiosks ?? [];
      targetCount.value = a.targetCount ?? 0;
    }
  }
  if (!id) f.modes = usableModes(f.modes, state.publicSettings.modules); // กิจกรรมใหม่ใช้เฉพาะรูปแบบที่เปิดอยู่
  ready.value = true;
});
</script>

<style scoped>
.owners { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.chip.owner { display: inline-flex; align-items: center; gap: 6px; }
.chip .x { border: 0; background: none; cursor: pointer; color: var(--muted); font-size: 1rem; padding: 0 0 0 2px; }
.counts p { margin: 2px 0 0 28px; }
details summary { cursor: pointer; font-weight: 600; margin: 6px 0; }
</style>
