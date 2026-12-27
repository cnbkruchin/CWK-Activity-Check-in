<template>
  <main class="container">
    <div class="row between">
      <h1>กลุ่มนักเรียน</h1>
      <button class="btn primary" type="button" @click="openForm()">+ สร้างกลุ่ม</button>
    </div>
    <p class="muted">
      ตั้งกลุ่มไว้ล่วงหน้า แล้วเลือกเป็น “กลุ่มเป้าหมาย” ตอนสร้างกิจกรรมได้ทันที เช่น นักเรียนทุกคน, ม.ต้น, ม.4/1–4/3, นักกีฬาโรงเรียน, ชุมนุมดนตรี (เลือกรายคน)
      — แก้ไขสมาชิกกลุ่มภายหลัง กิจกรรมที่ยังไม่ปิดซึ่งใช้กลุ่มนี้จะได้สมาชิกล่าสุดอัตโนมัติ
    </p>

    <section class="card">
      <p v-if="loading" class="muted">กำลังโหลด…</p>
      <div v-else-if="!groups.length" class="stack">
        <p class="muted">ยังไม่มีกลุ่มนักเรียน</p>
        <div class="row">
          <button class="btn" type="button" :disabled="busy" @click="createStarter">สร้างกลุ่มพื้นฐาน (ทุกคน / ม.ต้น / ม.ปลาย)</button>
        </div>
      </div>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr><th>ชื่อกลุ่ม</th><th>สมาชิก</th><th class="right">นักเรียน</th><th>ปรับปรุงล่าสุด</th><th></th></tr>
          </thead>
          <tbody>
            <tr v-for="g in groups" :key="g.id">
              <td><strong>{{ g.name }}</strong><div v-if="g.description" class="small muted">{{ g.description }}</div></td>
              <td class="small">{{ g.label }}</td>
              <td class="right">{{ g.studentCount ?? 0 }}</td>
              <td class="small muted">{{ g.updatedAt ? thaiDateTime(g.updatedAt) : "-" }}</td>
              <td class="actions">
                <button class="btn sm" type="button" @click="openMembers(g)">รายชื่อ</button>
                <button class="btn sm" type="button" @click="openForm(g)">แก้ไข</button>
                <button class="btn ghost sm" type="button" :disabled="busy" @click="remove(g)">ลบ</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div v-if="form" class="modal-back" @click.self="form = null">
      <form class="modal stack wide" @submit.prevent="save">
        <div class="row between">
          <h2>{{ form.id ? "แก้ไขกลุ่ม" : "สร้างกลุ่มนักเรียน" }}</h2>
          <button class="btn ghost sm" type="button" @click="form = null">ปิด</button>
        </div>
        <label class="field">ชื่อกลุ่ม<input v-model="form.name" required maxlength="80" placeholder="เช่น นักกีฬาโรงเรียน, ม.ต้น" /></label>
        <label class="field">คำอธิบาย (ไม่บังคับ)<input v-model="form.description" maxlength="300" /></label>
        <TargetPicker v-model="form.spec" :classes="classes" />
        <div class="alert" :class="previewErr || preview?.unknownStudents?.length ? 'warn' : 'info'">
          <template v-if="isEmptySpec(form.spec)">เลือกสมาชิกของกลุ่ม: ทุกคน ระดับชั้น ห้อง หรือรายบุคคล</template>
          <template v-else>
            <strong>{{ describeSpec(form.spec) }}</strong><br />
            <span v-if="previewing" class="small">กำลังนับ…</span>
            <span v-else-if="preview" class="small">
              รวม <strong>{{ preview.targetCount }}</strong> คน ({{ preview.classCount }} ห้อง<template v-if="preview.individualCount"> + รายบุคคล {{ preview.individualCount }} คน</template>)
              <template v-if="preview.unknownStudents?.length"><br />ไม่พบรหัสนักเรียน: {{ preview.unknownStudents.join(", ") }}</template>
            </span>
            <span v-else-if="previewErr" class="small">{{ previewErr }}</span>
          </template>
        </div>
        <p v-if="err" class="alert bad">{{ err }}</p>
        <button class="btn primary block" :disabled="busy">บันทึกกลุ่ม</button>
      </form>
    </div>

    <div v-if="members" class="modal-back" @click.self="members = null">
      <div class="modal stack wide">
        <div class="row between">
          <h2>{{ members.group.name }} <span class="small muted">{{ members.list.length }} คน</span></h2>
          <div class="row">
            <button class="btn sm" type="button" :disabled="!members.list.length" @click="exportMembers">Excel</button>
            <button class="btn ghost sm" type="button" @click="members = null">ปิด</button>
          </div>
        </div>
        <p class="small muted">{{ members.group.label }}</p>
        <p v-if="members.loading" class="muted">กำลังโหลดรายชื่อ…</p>
        <div v-else class="table-wrap">
          <table>
            <thead><tr><th>ห้อง</th><th>เลขที่</th><th>รหัส</th><th>ชื่อ-สกุล</th></tr></thead>
            <tbody>
              <tr v-for="s in members.list" :key="s.id"><td>{{ classLabel(s.classId) }}</td><td>{{ s.number }}</td><td>{{ s.id }}</td><td>{{ s.fullName }}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </main>
</template>

<script setup>
import { onMounted, ref } from "vue";
import TargetPicker from "../../components/TargetPicker.vue";
import { call, errorText } from "../../lib/api";
import { loadClasses, studentsByIds, studentsOfClasses } from "../../lib/data";
import { classLabel, classSort } from "../../lib/labels";
import { saveXlsx } from "../../lib/reports";
import { cloneSpec, describeSpec, emptySpec, gradeOfClass, isEmptySpec, loadGroups, useTargetPreview } from "../../lib/targets";
import { thaiDateTime } from "../../lib/time";
import { confirmBox } from "../../lib/dialog";
import { toast } from "../../lib/toast";

const groups = ref([]);
const classes = ref([]);
const loading = ref(true);
const busy = ref(false);
const err = ref("");
const form = ref(null);
const members = ref(null);

const { preview, previewing, previewErr } = useTargetPreview(() => (form.value ? form.value.spec : emptySpec()));

async function reload() {
  loading.value = true;
  [groups.value, classes.value] = await Promise.all([loadGroups(), loadClasses()]);
  loading.value = false;
}

function openForm(g = null) {
  err.value = "";
  form.value = g ? { id: g.id, name: g.name, description: g.description ?? "", spec: cloneSpec(g.spec) } : { id: "", name: "", description: "", spec: emptySpec() };
}

async function save() {
  err.value = "";
  if (isEmptySpec(form.value.spec)) {
    err.value = "กรุณาเลือกสมาชิกของกลุ่มอย่างน้อย 1 รายการ";
    return;
  }
  busy.value = true;
  try {
    const r = await call("saveStudentGroup", { id: form.value.id || undefined, name: form.value.name, description: form.value.description, spec: form.value.spec });
    toast(`บันทึกกลุ่มแล้ว (${r.studentCount} คน)${r.resynced ? ` · ปรับกิจกรรมที่ใช้กลุ่มนี้ ${r.resynced} กิจกรรม` : ""}`, "ok");
    form.value = null;
    await reload();
  } catch (e) {
    err.value = errorText(e);
  } finally {
    busy.value = false;
  }
}

async function remove(g) {
  if (!(await confirmBox(`กลุ่ม “${g.name}” จะถูกลบ`, { title: "ลบกลุ่มนักเรียน?", okText: "ลบ", danger: true }))) return;
  busy.value = true;
  try {
    await call("deleteStudentGroup", { id: g.id });
    toast("ลบกลุ่มแล้ว", "ok");
    await reload();
  } catch (e) {
    toast(errorText(e), "bad", 8000);
  } finally {
    busy.value = false;
  }
}

async function createStarter() {
  busy.value = true;
  const starters = [
    { name: "นักเรียนทุกคน", description: "ทุกระดับชั้น", spec: { ...emptySpec(), all: true } },
    { name: "ม.ต้น", description: "ม.1–ม.3", spec: { ...emptySpec(), grades: [1, 2, 3] } },
    { name: "ม.ปลาย", description: "ม.4–ม.6", spec: { ...emptySpec(), grades: [4, 5, 6] } },
  ];
  try {
    for (const s of starters) await call("saveStudentGroup", s);
    toast("สร้างกลุ่มพื้นฐานแล้ว", "ok");
    await reload();
  } catch (e) {
    toast(errorText(e), "bad", 8000);
  } finally {
    busy.value = false;
  }
}

async function openMembers(g) {
  members.value = { group: g, list: [], loading: true };
  try {
    const spec = g.spec ?? emptySpec();
    const cls = classes.value
      .filter((c) => spec.all || spec.grades?.includes(Number(c.gradeLevel) || gradeOfClass(c.id)) || spec.classes?.includes(c.id))
      .map((c) => c.id);
    const list = await studentsOfClasses(cls);
    const extra = (spec.students ?? []).filter((id) => !list.some((s) => s.id === id));
    if (extra.length) list.push(...(await studentsByIds(extra)).filter((s) => s.status === "active"));
    members.value.list = list.sort((a, b) => classSort(a.classId, b.classId) || a.number - b.number);
  } catch (e) {
    toast(errorText(e), "bad");
  } finally {
    members.value.loading = false;
  }
}

async function exportMembers() {
  const m = members.value;
  await saveXlsx(
    [{ name: m.group.name, rows: [["ห้อง", "เลขที่", "รหัสนักเรียน", "ชื่อ-สกุล"], ...m.list.map((s) => [classLabel(s.classId), s.number, s.id, s.fullName])], widths: [10, 8, 14, 32] }],
    `กลุ่ม-${m.group.name}.xlsx`,
  );
}

onMounted(reload);
</script>

<style scoped>
.actions { white-space: nowrap; text-align: right; }
.actions .btn { margin-left: 4px; }
.modal.wide { width: min(96vw, 820px); }
</style>
