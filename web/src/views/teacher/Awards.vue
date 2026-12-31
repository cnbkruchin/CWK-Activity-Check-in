<template>
  <main class="container wide">
    <header class="page-head">
      <div>
        <h1>คะแนนห้องและรางวัล</h1>
        <p class="muted small"><template v-if="rooms">จาก {{ rooms.activities }} กิจกรรมที่จัดแล้ว · คะแนน ณ {{ thaiDateTime(rooms.updatedAt) }}</template><template v-else-if="!loading">ยังไม่มีคะแนนของภาคเรียนนี้</template></p>
      </div>
      <div class="row">
        <label class="field sem"><span class="sr">ภาคเรียน</span>
          <select v-model="semesterId" aria-label="ภาคเรียน"><option v-for="s in semesters" :key="s.id" :value="s.id">{{ s.label }}{{ s.status === "active" ? " (ปัจจุบัน)" : "" }}</option></select>
        </label>
        <button v-if="canManage && awardsReady" class="btn" type="button" :disabled="busy || !semesterId" @click="refresh">{{ busy === "refresh" ? "กำลังคำนวณ…" : "คำนวณใหม่" }}</button>
        <button class="btn" type="button" :disabled="busy || !rooms" @click="exportXlsx">Excel</button>
      </div>
    </header>

    <BackendNotice v-if="serverVersion !== undefined && !awardsReady" need="1.13.0" />
    <p v-else-if="semester && semester.status === 'active'" class="alert info small">ภาคเรียนนี้ยังไม่ปิด คะแนนและอันดับยังเปลี่ยนได้ ควรอนุมัติรางวัลหลัง “ประมวลผลปลายภาค” แล้ว</p>

    <div class="tabs">
      <button v-for="(label, k) in tabs" :key="k" type="button" :class="{ active: tab === k }" @click="tab = k">{{ label }}<template v-if="k === 'approved' && awards.length"> ({{ awards.length }})</template></button>
    </div>

    <p v-if="canManage && oldKinds.length && tab !== 'rules'" class="alert warn small">
      โรงเรียนตั้งน้ำหนักของ{{ oldKinds.map((k) => AWARD_LABEL[k]).join(" และ") }}ไว้เอง จึงยังไม่ได้ใช้ข้อใหม่ เช่น ร่วมประเมิน อยู่ร่วมกิจกรรม และรายงาน
      <button class="btn sm" type="button" @click="tab = 'rules'">ดูเกณฑ์</button>
    </p>

    <div v-if="loading" class="card"><div class="skeleton tall"></div></div>

    <AwardRules v-else-if="tab === 'rules'" :rules="saved" :semester-id="semesterId" :can-manage="canManage" :ready="awardsReady" @saved="load" />

    <!-- อนุมัติแล้ว -->
    <template v-else-if="tab === 'approved'">
      <section v-if="awards.length && contestReady" class="card row between">
        <div>
          <strong>{{ board ? "ประกาศผลแล้ว" : "ยังไม่ประกาศผล" }}</strong>
          <div class="small muted">{{ board ? `ประกาศเมื่อ ${thaiDateTime(board.announcedAt)} โดย ${board.announcedByName} · อนุมัติหรือยกเลิกรางวัลเพิ่ม ประกาศปรับตามเอง` : "ผู้รับเห็นรางวัลของตนแล้ว กดประกาศเมื่อต้องการให้ทุกคนในโรงเรียนเห็นรายชื่อ" }}</div>
        </div>
        <div class="row">
          <RouterLink v-if="certificates" class="btn sm" to="/t/certificate-register">ทะเบียนคุม</RouterLink>
          <button v-if="canManage" class="btn sm" :class="{ primary: !board }" type="button" :disabled="!!busy" @click="announce(!board)">{{ board ? "ยกเลิกการประกาศ" : "ประกาศผล" }}</button>
        </div>
      </section>
      <p v-if="!awards.length" class="card muted">ยังไม่มีรางวัลที่อนุมัติในภาคเรียนนี้ เลือกผู้รับรางวัลจากแท็บด้านบน แล้วกด “อนุมัติ”</p>
      <section v-for="g in approvedGroups" :key="g.kind" class="card">
        <div class="row between">
          <h2>{{ AWARD_LABEL[g.kind] }} <span class="muted">({{ g.list.length }})</span></h2>
          <div v-if="certificates" class="row">
            <button class="btn sm" type="button" :disabled="!!busy" @click="pdf(g.list, AWARD_LABEL[g.kind])">{{ busy === "pdf" ? "กำลังสร้างไฟล์…" : "เกียรติบัตรทั้งหมด (PDF)" }}</button>
            <button v-if="canManage" class="btn sm" type="button" :disabled="!!busy" @click="changeCertificate(g)">เปลี่ยนแบบ/วันที่มอบ</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>เลขที่</th><th>ผู้รับ</th><th>รางวัล</th><th class="right">คะแนน</th><th>วันที่มอบ</th><th></th></tr></thead>
            <tbody>
              <tr v-for="a in g.list" :key="a.id">
                <td class="nowrap">{{ a.certNo }}</td>
                <td class="who"><strong>{{ a.name }}</strong><div class="small muted">{{ awardNote(a) }}</div><div v-if="a.note" class="small">เหตุผลที่เลือก: {{ a.note }}</div></td>
                <td class="small">{{ a.title }}</td>
                <td class="right">{{ scoreText(a.score) }}</td>
                <td class="nowrap small">{{ thaiDate(a.date) }}</td>
                <td class="right nowrap">
                  <button v-if="certificates" class="btn sm" type="button" :disabled="!!busy" @click="pdf([a], a.name)">PDF</button>
                  <button v-if="canManage" class="btn sm ghost remove" type="button" :disabled="!!busy" @click="revoke(a)">ยกเลิก</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <p v-if="awards.length && certificates" class="small muted">ผู้รับรางวัลดาวน์โหลดเกียรติบัตรของตนได้จากหน้าหลักในแอป · รางวัลห้องเรียนดาวน์โหลดได้ทุกคนในห้อง</p>
    </template>

    <!-- คะแนนและการเสนอชื่อ -->
    <section v-else class="card">
      <div class="row between">
        <div class="row">
          <div class="tabs flat">
            <button type="button" :class="{ active: only }" @click="only = true">ระบบเสนอ ({{ proposed.length }})</button>
            <button type="button" :class="{ active: !only }" @click="only = false">ทั้งหมด ({{ rows.length }})</button>
          </div>
          <select v-if="tab !== 'organizer'" v-model="grade" class="grade" aria-label="ระดับชั้น"><option value="">ทุกชั้น</option><option v-for="g in 6" :key="g" :value="g">ม.{{ g }}</option></select>
          <input v-if="!only && rows.length > 30" v-model.trim="find" class="find" type="search" :placeholder="tab === 'student' ? 'ค้นหาชื่อ รหัส หรือห้อง' : 'ค้นหาชื่อ'" aria-label="ค้นหา" />
        </div>
        <button v-if="canManage && awardsReady && waiting.length" class="btn sm" type="button" @click="picked = waiting.map((r) => r.id)">เลือกที่ระบบเสนอ ({{ waiting.length }})</button>
      </div>
      <p class="small muted">{{ ruleText }}</p>
      <p v-if="tiedGroups.length" class="alert warn small"><strong>คะแนนเท่ากันเกินจำนวนรางวัล {{ tiedGroups.length }} กลุ่ม</strong> กรุณาเลือกผู้รับเองจากรายชื่อที่มีป้าย “{{ PROPOSAL_LABEL.tied }}”: {{ tiedGroups.slice(0, 12).join(", ") }}<template v-if="tiedGroups.length > 12"> และอีก {{ tiedGroups.length - 12 }}</template></p>
      <p v-if="!shown.length" class="muted">{{ only ? "ยังไม่มีรายชื่อที่ถึงเกณฑ์ ดูคะแนนทั้งหมดได้ที่ “ทั้งหมด”" : "ไม่มีข้อมูล" }}</p>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th v-if="canManage"></th><th class="right">อันดับ</th><th>{{ tab === "room" ? "ห้อง" : "ชื่อ" }}</th><th class="right">คะแนน</th>
              <th v-for="[m, label, w] in metrics" :key="m" class="right" :title="`${METRIC_HINT[tab][m]} (น้ำหนัก ${w})`">{{ label }}</th><th>สถานะ</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in shown.slice(0, limit)" :key="r.id" :class="{ on: picked.includes(r.id) }">
              <td v-if="canManage" class="pick"><input v-if="!awardOf(r) && !isSelf(r)" v-model="picked" type="checkbox" :value="r.id" :disabled="!awardsReady" :aria-label="`เลือก ${r.name}`" /></td>
              <td class="right">{{ rankOf(r, scope) ?? "-" }}</td>
              <td class="who"><strong>{{ r.name }}</strong><div class="small muted">{{ rowNote(tab, r) }}</div></td>
              <td class="right"><strong>{{ scoreText(r.score) }}</strong></td>
              <td v-for="[m] in metrics" :key="m" class="right">{{ scoreText(r.parts[m]) }}</td>
              <td>
                <span v-if="awardOf(r)" class="badge ok">อนุมัติแล้ว {{ awardOf(r).certNo }}</span>
                <span v-else-if="states.get(r.id)" class="badge" :class="PROPOSAL_CLASS[states.get(r.id)]">{{ PROPOSAL_LABEL[states.get(r.id)] }}</span>
                <span v-else-if="r.out" class="small muted">{{ OUT_LABEL[r.out] }}</span>
                <div v-if="canManage && isSelf(r) && !awardOf(r)" class="small muted">ให้ผู้อื่นอนุมัติ</div>
                <div v-if="opinionOf(r)" class="small" :class="opinionOf(r).opinion === 'support' ? 'ok-text' : 'err'">{{ opinionOf(r).opinion === "support" ? "ครูที่ปรึกษาเห็นด้วย" : "ครูที่ปรึกษาไม่เห็นด้วย" }}<span class="who-op"> · {{ opinionOf(r).byName }}<template v-if="opinionOf(r).note">: {{ opinionOf(r).note }}</template></span></div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <button v-if="shown.length > limit" class="btn block" type="button" @click="limit += 200">แสดงเพิ่ม (อีก {{ (shown.length - limit).toLocaleString("th-TH") }} รายการ)</button>
      <div v-if="picked.length" class="bar">
        <span>เลือกแล้ว {{ picked.length }} {{ KIND_UNIT[tab] }}</span>
        <button class="btn sm" type="button" :disabled="!!busy" @click="picked = []">ล้าง</button>
        <button class="btn sm primary" type="button" :disabled="!!busy" @click="approve">{{ busy === "approve" ? "กำลังอนุมัติ…" : "อนุมัติรางวัล" }}</button>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import BackendNotice from "../../components/BackendNotice.vue";
import AwardRules from "../../components/AwardRules.vue";
import { AWARD_LABEL, awardId, awardNote, awardSheets, certOrder, groupLabel, groupOf, KIND_LABEL, KIND_UNIT, KINDS, METRIC_HINT, oldRuleKinds, OUT_LABEL, overQuota, PROPOSAL_CLASS, PROPOSAL_LABEL, proposalStates, rankOf, rowNote, rulesOf, SCOPE_LABEL, scoreText, usedMetrics } from "../../lib/awards";
import { moduleOn } from "../../lib/modules";
import { awardsReady, downloadAwards, contestReady, semesterAwards } from "../../lib/awardFiles";
import { isAwardTemplate } from "../../lib/certificate";
import { loadTemplates } from "../../lib/paperAssets";
import { call, errorText } from "../../lib/api";
import { askForm, askReason, confirmBox } from "../../lib/dialog";
import { classLabel, classSort } from "../../lib/labels";
import { allSemesters } from "../../lib/semester";
import { hasRole, state } from "../../lib/state";
import { dateKey, thaiDate, thaiDateTime } from "../../lib/time";
import { serverVersion } from "../../lib/version";
import { toast } from "../../lib/toast";

const canManage = computed(() => hasRole("affairs"));
const tabs = { ...KIND_LABEL, approved: "อนุมัติแล้ว", rules: "เกณฑ์" };
const tab = ref("room");
const semesters = ref([]);
const semesterId = ref("");
const saved = ref(null); // เกณฑ์ใน settings/awards
const rooms = shallowRef(null);
const teachers = shallowRef(null);
const students = shallowRef(null);
const awards = shallowRef([]);
const opinions = shallowRef(new Map()); // ความเห็นครูที่ปรึกษาต่อนักเรียนที่ถูกเสนอชื่อ
const board = shallowRef(null); // ประกาศผล
const loading = ref(true);
const busy = ref("");
const only = ref(true);
const grade = ref("");
const find = ref("");
const limit = ref(100);
const picked = ref([]);

const semester = computed(() => semesters.value.find((s) => s.id === semesterId.value));
// เกณฑ์ที่ใช้คิดคะแนนที่แสดงอยู่ (อาจต่างจากเกณฑ์ที่เพิ่งบันทึก)
const rules = computed(() => rulesOf(rooms.value?.rules ?? saved.value));
const scope = computed(() => rules.value.quota[tab.value]?.scope);
const allRows = computed(() => ({ room: rooms.value?.rows ?? [], student: students.value ?? [], advisor: teachers.value?.advisor ?? [], organizer: teachers.value?.organizer ?? [] }));
const rows = computed(() => (allRows.value[tab.value] ?? []).filter((r) => !grade.value || tab.value === "organizer" || r.grade === Number(grade.value)));
const metrics = computed(() => (KIND_LABEL[tab.value] ? usedMetrics(rules.value, tab.value) : []));
const oldKinds = computed(() => (contestReady.value ? oldRuleKinds(saved.value) : []));
const opinionOf = (r) => (tab.value === "student" ? opinions.value.get(r.id) : undefined);
/** อนุมัติรางวัลให้ตนเองไม่ได้ (เซิร์ฟเวอร์ตรวจซ้ำ) */
const isSelf = (r) => (tab.value === "advisor" || tab.value === "organizer") && r.id === state.claims.tid;
const objected = (r) => opinionOf(r)?.opinion === "object";
const quota = computed(() => rules.value.quota[tab.value] ?? { scope: "school", count: 1 });
const states = computed(() => proposalStates(allRows.value[tab.value] ?? [], quota.value, awardOf));
// เรียงตามกลุ่มที่คัดเลือก (ห้อง/ระดับชั้น) ให้เทียบคนในกลุ่มเดียวกันได้
const proposed = computed(() => rows.value.filter((r) => r.proposed || awardOf(r)).sort((a, b) => classSort(groupOf(a, scope.value), groupOf(b, scope.value)) || b.score - a.score));
const waiting = computed(() => rows.value.filter((r) => states.value.get(r.id) === "clear" && !isSelf(r) && !objected(r)));
const tiedGroups = computed(() => [...new Set(proposed.value.filter((r) => states.value.get(r.id) === "tied").map((r) => groupOf(r, scope.value)))].map(groupLabel));
const shown = computed(() => {
  const q = find.value;
  if (only.value) return proposed.value;
  return q ? rows.value.filter((r) => [r.name, r.id, r.classId && classLabel(r.classId)].some((x) => String(x ?? "").includes(q))) : rows.value;
});
const byId = computed(() => new Map(awards.value.map((a) => [a.id, a])));
const awardOf = (r) => byId.value.get(awardId(semesterId.value, tab.value, r.id));
const ruleText = computed(() => {
  const r = rules.value;
  const q = r.quota[tab.value];
  return `ระบบเสนอ ${SCOPE_LABEL[q.scope]} ${q.count} ${KIND_UNIT[tab.value]} ที่คะแนนสูงสุดและได้ตั้งแต่ ${scoreText(r.minScore)} ขึ้นไป · อันดับใน${{ class: "ห้อง", grade: "ระดับชั้น", school: "โรงเรียน" }[q.scope]}`;
});
const approvedGroups = computed(() => KINDS.map((kind) => ({ kind, list: awards.value.filter((a) => a.kind === kind).sort((a, b) => certOrder(a) - certOrder(b)) })).filter((g) => g.list.length));

watch([tab, semesterId], () => {
  picked.value = [];
  find.value = ""; // ช่องค้นหาไม่แสดงทุกแท็บ
});
watch([tab, grade, find, only], () => (limit.value = 100));
// เลือกได้เฉพาะรายการที่มองเห็น กันการอนุมัติรายชื่อที่ถูกตัวกรองซ่อนไว้
watch(shown, (list) => {
  if (!picked.value.length) return;
  const ids = new Set(list.map((r) => r.id));
  picked.value = picked.value.filter((id) => ids.has(id));
});

const score = async (part) => (await getDoc(doc(db, `awardScores/${semesterId.value}_${part}`))).data() ?? null;
async function load() {
  const id = semesterId.value;
  if (!id) return;
  loading.value = true;
  try {
    const extras = Promise.all([getDocs(query(collection(db, "awardOpinions"), where("semesterId", "==", id))), getDoc(doc(db, `awardBoards/${id}`))]).catch(() => null); // ระบบหลังบ้านรุ่นก่อนยังไม่มี
    const [settings, r, t, list, extra, ...grades] = await Promise.all([getDoc(doc(db, "settings/awards")), score("rooms"), score("teachers"), semesterAwards(id), extras, ...[1, 2, 3, 4, 5, 6].map((g) => score(`m${g}`))]);
    if (id !== semesterId.value) return;
    saved.value = settings.data() ?? null;
    rooms.value = r;
    teachers.value = t;
    awards.value = list;
    opinions.value = new Map((extra?.[0].docs ?? []).map((d) => [d.get("studentId"), d.data()]));
    board.value = extra?.[1].data() ?? null;
    students.value = grades.flatMap((g) => g?.rows ?? []).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.score - a.score);
  } catch (e) {
    // ระบบหลังบ้านรุ่นก่อนยังไม่เปิดให้อ่านคะแนน
    [rooms.value, teachers.value, students.value, awards.value] = [null, null, null, []];
    if (awardsReady.value) toast(errorText(e), "bad");
  }
  loading.value = false;
}
watch(semesterId, load);

/** ทำงานทีละอย่าง แล้วโหลดข้อมูลใหม่ */
async function run(name, work, { reload = true } = {}) {
  busy.value = name;
  try {
    const msg = await work();
    if (msg) toast(msg, "ok");
  } catch (e) {
    toast(errorText(e), "bad", 7000);
  }
  if (reload) await load();
  busy.value = "";
}
const refresh = () => run("refresh", async () => {
  await call("refreshAwardScores", { semesterId: semesterId.value }, { timeout: 540_000 });
  return "คิดคะแนนใหม่แล้ว";
});

/** ปิดโมดูลเกียรติบัตร: อนุมัติรางวัลได้ตามปกติ ออกเกียรติบัตรได้เมื่อเปิดอีกครั้ง */
const certificates = computed(() => moduleOn("certificates"));
/** ช่องเลือกแบบเกียรติบัตรและวันที่มอบ */
async function certificateFields(current = {}) {
  const date = { key: "date", label: "วันที่มอบ", type: "date", value: current.date ?? dateKey(), validate: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? "" : "กรุณาเลือกวันที่มอบ") };
  if (!certificates.value) return [date];
  const templates = (await loadTemplates()).filter(isAwardTemplate);
  const known = templates.some((t) => t.id === current.templateId);
  return [
    { key: "templateId", label: "แบบเกียรติบัตร", value: known ? current.templateId : current.date ? "" : (templates[0]?.id ?? ""), options: [...templates.map((t) => ({ value: t.id, label: t.name })), { value: "", label: "แบบรางวัลมาตรฐานของระบบ" }], hint: "ออกแบบเองได้ที่หน้า “ออกแบบเกียรติบัตร” ปุ่ม “+ แบบรางวัล”" },
    date,
  ];
}

async function approve() {
  const kind = tab.value;
  const ids = [...picked.value];
  const chosen = shown.value.filter((r) => ids.includes(r.id));
  const extra = chosen.filter((r) => !r.proposed || objected(r));
  let fields;
  try {
    fields = await certificateFields();
  } catch (e) {
    return toast(errorText(e), "bad");
  }
  if (extra.length)
    fields.push({ key: "note", label: `${extra.some(objected) ? "เหตุผลที่อนุมัติ แม้ครูที่ปรึกษาไม่เห็นด้วยหรือระบบไม่ได้เสนอ" : "เหตุผลที่เลือกนอกเหนือจากที่ระบบเสนอ"} (${extra.length} ${KIND_UNIT[kind]})`, multiline: true, hint: "บันทึกไว้กับรางวัล ผู้รับรางวัลเปิดดูได้", validate: (v) => (v.length < 3 ? "กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร" : "") });
  const over = overQuota(allRows.value[kind], ids, quota.value, awardOf);
  const names = chosen.slice(0, 6).map((r) => r.name).join("\n");
  const form = await askForm(
    `${rules.value.titles[kind]} ${chosen.length} ${KIND_UNIT[kind]}\n${names}${chosen.length > 6 ? `\nและอีก ${chosen.length - 6}` : ""}\n\n${over.length ? `⚠ เกินจำนวนรางวัลที่ตั้งไว้: ${over.slice(0, 5).join(", ")}${over.length > 5 ? ` และอีก ${over.length - 5} กลุ่ม` : ""}\n` : ""}ผู้รับดาวน์โหลดเกียรติบัตรได้ทันทีหลังอนุมัติ${semester.value?.status === "active" ? "\nภาคเรียนยังไม่ปิด คะแนนอาจเปลี่ยนได้อีก" : ""}`,
    fields,
    { title: "อนุมัติรางวัล", okText: "อนุมัติ" },
  );
  if (!form) return;
  await run("approve", async () => {
    let n = 0;
    for (let i = 0; i < ids.length; i += 200) n += (await call("approveAwards", { semesterId: semesterId.value, kind, targetIds: ids.slice(i, i + 200), ...form })).approved;
    picked.value = [];
    return `อนุมัติแล้ว ${n} ${KIND_UNIT[kind]}`;
  });
}

async function changeCertificate(g) {
  let fields;
  try {
    fields = await certificateFields(g.list[0]);
  } catch (e) {
    return toast(errorText(e), "bad");
  }
  const form = await askForm(`ใช้กับ${AWARD_LABEL[g.kind]}ที่อนุมัติแล้วทั้ง ${g.list.length} รายการ\nไฟล์ที่ดาวน์โหลดไปแล้วไม่เปลี่ยน`, fields, { title: "เปลี่ยนแบบและวันที่มอบ" });
  if (form) await run("change", async () => `ปรับแล้ว ${(await call("setAwardCertificate", { semesterId: semesterId.value, kind: g.kind, ...form })).updated} รายการ`);
}

async function announce(on) {
  const ok = on
    ? await confirmBox(`${semester.value?.label}\nรายชื่อผู้ได้รับรางวัล ${awards.value.length} รางวัลจะแสดงให้นักเรียนและครูทุกคนเห็น พร้อมคะแนน และระบบส่งการแจ้งเตือน`, { title: "ประกาศผลรางวัล?", okText: "ประกาศผล" })
    : await confirmBox("รายชื่อจะหายจากหน้าประกาศผลของทุกคน รางวัลและเกียรติบัตรที่อนุมัติแล้วไม่เปลี่ยน", { title: "ยกเลิกการประกาศ?", okText: "ยกเลิกการประกาศ", cancelText: "ไม่ยกเลิก", danger: true });
  if (ok) await run("announce", async () => ((await call("announceAwards", { semesterId: semesterId.value, on }, { timeout: 300_000 })), on ? "ประกาศผลและแจ้งเตือนแล้ว" : "ยกเลิกการประกาศแล้ว"));
}

async function revoke(a) {
  const reason = await askReason(`${a.name}\n${a.title} เลขที่ ${a.certNo}\n\nผู้รับจะดาวน์โหลดเกียรติบัตรไม่ได้อีก สแกน QR บนใบเดิมจะขึ้นว่ายกเลิกแล้ว และเลขที่นี้จะไม่นำมาใช้ซ้ำ`, { title: "ยกเลิกรางวัลนี้?", okText: "ยกเลิกรางวัล", cancelText: "ไม่ยกเลิก", danger: true });
  if (reason) await run("revoke", async () => ((await call("revokeAward", { awardId: a.id, reason })), "ยกเลิกรางวัลแล้ว"));
}

async function pdf(list, name) {
  if (list.length > 300 && !(await confirmBox(`ไฟล์มี ${list.length} หน้า อาจใช้เวลาสักครู่`, { title: "สร้างไฟล์ PDF?", okText: "สร้างไฟล์" }))) return;
  await run("pdf", () => downloadAwards(list, `เกียรติบัตร-${name}-${semesterId.value}.pdf`.replace(/[\\/:*?"<>|]/g, "-")), { reload: false });
}
const exportXlsx = () => run("xlsx", async () => {
  const { saveXlsx } = await import("../../lib/reports");
  await saveXlsx(awardSheets(allRows.value, awards.value, semesterId.value, rules.value.quota), `คะแนนห้องและรางวัล-${semesterId.value}.xlsx`);
}, { reload: false });

onMounted(async () => {
  try {
    semesters.value = await allSemesters();
    semesterId.value = (semesters.value.find((s) => s.status === "active") ?? semesters.value[0])?.id ?? "";
  } catch (e) {
    toast(errorText(e), "bad");
  }
  if (!semesterId.value) loading.value = false;
});
</script>

<style scoped>
.wide { max-width: 1240px; }
.sem { min-width: 210px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.tabs.flat { margin: 0; }
.grade { width: auto; }
.find { width: 210px; }
.nowrap { white-space: nowrap; }
.pick { width: 40px; }
.who { min-width: 180px; }
.who-op { color: var(--ink); font-weight: 400; }
tr.on td { background: var(--info-bg); }
.bar { position: sticky; bottom: calc(76px + env(safe-area-inset-bottom)); display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 12px; padding: 10px 12px; border-radius: 12px; background: #211d2b; color: #fff; }
.bar span { margin-right: auto; font-weight: 600; }
@media (min-width: 960px) { .bar { bottom: 12px; } }
</style>
