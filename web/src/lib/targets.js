import { onBeforeUnmount, ref, watch } from "vue";
import { collection, getDocs } from "firebase/firestore";
import { db } from "../firebase";
import { call, errorText } from "./api";
import { classLabel } from "./labels";

/**
 * กลุ่มเป้าหมาย (TargetSpec) — ตรงกับ functions/src/lib/targetSpec.ts
 * { all, grades: [1..6], classes: ["m1-1"], students: ["10001"], groups: ["<groupId>"] }
 */
export const emptySpec = () => ({ all: false, grades: [], classes: [], students: [], groups: [] });

export const cloneSpec = (s) => ({
  all: !!s?.all,
  grades: [...(s?.grades ?? [])],
  classes: [...(s?.classes ?? [])],
  students: [...(s?.students ?? [])],
  groups: [...(s?.groups ?? [])],
});

export const isEmptySpec = (s) => !s || (!s.all && !s.grades?.length && !s.classes?.length && !s.students?.length && !s.groups?.length);

/** กิจกรรมเดิม (ก่อนมีระบบกลุ่ม) → spec */
export const specOfActivity = (a) => (a?.targetSpec ? cloneSpec(a.targetSpec) : { ...emptySpec(), classes: [...(a?.targets ?? [])], students: [...(a?.targetStudents ?? [])] });

export const gradeOfClass = (id) => Number(String(id).match(/^m([1-6])-/)?.[1] ?? 0);

export function describeSpec(spec, groupNames = {}) {
  if (!spec) return "-";
  const parts = [];
  if (spec.all) parts.push("นักเรียนทุกคน");
  if (spec.grades?.length === 6) parts.push("ทุกระดับชั้น");
  else if (spec.grades?.length) parts.push(spec.grades.map((g) => `ม.${g} ทั้งระดับ`).join(", "));
  const cls = (spec.classes ?? []).filter((c) => !spec.all && !spec.grades?.includes(gradeOfClass(c)));
  if (cls.length) parts.push(cls.length > 6 ? `${cls.length} ห้อง` : cls.map(classLabel).join(", "));
  if (spec.groups?.length) parts.push(`กลุ่ม: ${spec.groups.map((g) => groupNames[g] ?? g).join(", ")}`);
  if (spec.students?.length) parts.push(`รายบุคคล ${spec.students.length} คน`);
  return parts.join(" · ") || "-";
}

/** แยกรหัสนักเรียนจากข้อความที่วาง (คัดลอกคอลัมน์จาก Excel ได้) */
export const parseStudentIds = (text) => [...new Set(String(text ?? "").split(/[\s,;]+/).map((x) => x.trim()).filter((x) => /^[0-9A-Za-z]{3,15}$/.test(x)))];

export async function loadGroups() {
  const snap = await getDocs(collection(db, "studentGroups"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name).localeCompare(String(b.name), "th"));
}

/**
 * นับจำนวนนักเรียนของกลุ่มเป้าหมายจริงจากเซิร์ฟเวอร์ (หน่วงเวลาเล็กน้อยระหว่างพิมพ์/ติ๊ก)
 * คืน { preview, previewing, previewErr }
 */
export function useTargetPreview(getSpec, { delay = 500 } = {}) {
  const preview = ref(null);
  const previewing = ref(false);
  const previewErr = ref("");
  let timer = null;
  let seq = 0;
  async function run() {
    const spec = getSpec();
    const my = ++seq;
    if (isEmptySpec(spec)) {
      preview.value = null;
      previewErr.value = "";
      return;
    }
    previewing.value = true;
    try {
      const r = await call("previewTargets", { spec });
      if (my === seq) {
        preview.value = r;
        previewErr.value = "";
      }
    } catch (e) {
      if (my === seq) {
        preview.value = null;
        previewErr.value = errorText(e);
      }
    } finally {
      if (my === seq) previewing.value = false;
    }
  }
  watch(
    () => JSON.stringify(getSpec()),
    () => {
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    },
    { immediate: true },
  );
  onBeforeUnmount(() => clearTimeout(timer));
  return { preview, previewing, previewErr, refresh: run };
}
