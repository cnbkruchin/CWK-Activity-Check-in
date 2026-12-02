<template>
  <main class="container">
    <div class="row between">
      <h1>บัญชีครูและบทบาท</h1>
      <button class="btn primary" type="button" @click="edit(null)">+ เพิ่มครู</button>
    </div>

    <form v-if="form" class="card stack" @submit.prevent="save">
      <h2>{{ form.id ? "แก้ไข" : "เพิ่ม" }}บัญชีครู</h2>
      <div class="grid-2">
        <label class="field">ชื่อ-สกุล<input v-model="form.name" required maxlength="120" /></label>
        <label class="field">อีเมล (Google หรือใช้เข้าสู่ระบบด้วยรหัสผ่าน)<input v-model="form.email" type="email" required /></label>
      </div>
      <fieldset>
        <legend>บทบาท (เลือกได้หลายบทบาท)</legend>
        <label v-for="r in TEACHER_ROLES" :key="r" class="check"><input v-model="form.roles" type="checkbox" :value="r" /> {{ ROLE_LABEL[r] }}</label>
      </fieldset>
      <label v-if="form.roles.includes('homeroom')" class="field">ห้องที่ปรึกษา
        <select v-model="form.homeroomClasses" multiple size="6">
          <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.label ?? classLabel(c.id) }}</option>
        </select>
      </label>
      <div class="grid-2">
        <label class="field">จำนวนเครื่องสูงสุด (ว่าง = ตามบทบาท)<input v-model="form.maxDevices" type="number" min="1" max="10" /></label>
        <label class="field">รหัสผ่านเริ่มต้น (ไม่บังคับ อย่างน้อย 8 ตัว)<input v-model="form.password" type="password" minlength="8" autocomplete="new-password" /></label>
      </div>
      <label class="check"><input v-model="form.active" type="checkbox" /> เปิดใช้งาน</label>
      <div class="row">
        <button class="btn primary" :disabled="busy">บันทึก</button>
        <button class="btn ghost" type="button" @click="form = null">ยกเลิก</button>
      </div>
    </form>

    <section class="card">
      <input v-model="q" placeholder="ค้นหาชื่อ/อีเมล" />
      <div class="table-wrap">
        <table>
          <thead><tr><th>ชื่อ</th><th>อีเมล</th><th>บทบาท</th><th>ห้องที่ปรึกษา</th><th>สถานะ</th><th></th></tr></thead>
          <tbody>
            <tr v-for="t in shown" :key="t.id">
              <td>{{ t.name }}</td>
              <td class="small">{{ t.email }}</td>
              <td class="small">{{ (t.roles ?? []).map((r) => ROLE_LABEL[r]).join(", ") }}</td>
              <td class="small">{{ (t.homeroomClasses ?? []).map(classLabel).join(", ") }}</td>
              <td><span class="badge" :class="t.active ? 'ok' : 'bad'">{{ t.active ? "ใช้งาน" : "ปิด" }}</span></td>
              <td><button class="btn sm" type="button" @click="edit(t)">แก้ไข</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { call, errorText } from "../../lib/api";
import { loadClasses, loadTeachers } from "../../lib/data";
import { classLabel, ROLE_LABEL, TEACHER_ROLES } from "../../lib/labels";
import { toast } from "../../lib/toast";

const list = ref([]);
const classes = ref([]);
const form = ref(null);
const busy = ref(false);
const q = ref("");
const shown = computed(() => list.value.filter((t) => !q.value || `${t.name} ${t.email}`.toLowerCase().includes(q.value.toLowerCase())));

function edit(t) {
  form.value = t
    ? { id: t.id, name: t.name, email: t.email, roles: [...(t.roles ?? [])], homeroomClasses: [...(t.homeroomClasses ?? [])], maxDevices: t.maxDevices ?? "", active: t.active !== false, password: "" }
    : { id: "", name: "", email: "", roles: ["activity_owner"], homeroomClasses: [], maxDevices: "", active: true, password: "" };
}

async function save() {
  busy.value = true;
  try {
    const f = form.value;
    await call("upsertTeacher", {
      id: f.id || undefined,
      name: f.name,
      email: f.email,
      roles: f.roles,
      homeroomClasses: f.roles.includes("homeroom") ? f.homeroomClasses : [],
      maxDevices: f.maxDevices === "" ? null : Number(f.maxDevices),
      active: f.active,
      password: f.password || undefined,
    });
    toast("บันทึกแล้ว (ครูต้องออกจากระบบแล้วเข้าใหม่หากบทบาทเปลี่ยน)", "ok", 6000);
    form.value = null;
    list.value = await loadTeachers();
  } catch (e) {
    toast(errorText(e), "bad");
  }
  busy.value = false;
}

onMounted(async () => {
  [list.value, classes.value] = await Promise.all([loadTeachers(), loadClasses()]);
});
</script>
