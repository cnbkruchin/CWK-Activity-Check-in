import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebase";
import { classLabel, classSort } from "./labels";
import { thaiDateShort } from "./time";

/**
 * สารสนเทศสำหรับผู้บริหาร คำนวณจาก summaries/sem_{semesterId}
 * (เอกสารสรุปที่ Cloud Functions สร้างทุกคืน / เมื่อปิดกิจกรรม / เมื่อกดประมวลผล)
 */

export const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export async function loadSemesterSummary(semesterId) {
  if (!semesterId) return null;
  const snap = await getDoc(doc(db, `summaries/sem_${semesterId}`));
  return snap.exists() ? snap.data() : null;
}

const passOf = (x) => (x?.pass ?? 0) + (x?.pass_remedial ?? 0);

/** ตัวเลขหลักของภาคเรียน */
export function kpis(summary) {
  const t = summary?.totals ?? {};
  const acts = summary?.activities ?? [];
  const sum = acts.reduce((s, a) => ({ e: s.e + (a.totals?.e ?? 0), a: s.a + (a.totals?.a ?? 0), o: s.o + (a.totals?.o ?? 0), c: s.c + (a.totals?.c ?? 0) }), { e: 0, a: 0, o: 0, c: 0 });
  const students = t.students ?? 0;
  return {
    students,
    pass: passOf(t),
    progress: t.in_progress ?? 0,
    risk: t.at_risk ?? 0,
    fail: t.fail ?? 0,
    follow: (t.at_risk ?? 0) + (t.fail ?? 0),
    passRate: pct(passOf(t), students),
    activities: acts.length,
    activityHours: acts.reduce((s, a) => s + (Number(a.hours) || 0), 0),
    expected: sum.e,
    attended: sum.a,
    completed: sum.c,
    participation: summary?.participationRate ?? pct(sum.a, sum.e),
    onTime: summary?.onTimeRate ?? pct(sum.o, sum.a),
    points: summary?.pointsTotal ?? 0,
  };
}

/** สถิติรายห้อง พร้อมอัตราเข้าร่วม (เรียง ม.1/1 → ม.6/x) */
export function classStats(summary) {
  return Object.entries(summary?.byClass ?? {})
    .map(([id, c]) => ({
      id,
      label: c.label ?? classLabel(id),
      grade: Number(c.grade) || Number(id.slice(1, 2)),
      students: c.students ?? 0,
      pass: passOf(c),
      progress: c.in_progress ?? 0,
      risk: c.at_risk ?? 0,
      fail: c.fail ?? 0,
      expected: c.expected ?? 0,
      attended: c.attended ?? 0,
      onTime: c.onTime ?? 0,
      points: c.points ?? 0,
      rate: pct(c.attended ?? 0, c.expected ?? 0),
      onTimeRate: pct(c.onTime ?? 0, c.attended ?? 0),
    }))
    .sort((a, b) => classSort(a.id, b.id));
}

/** สถิติรายระดับชั้น ม.1–ม.6 (เฉพาะระดับที่มีข้อมูล) */
export function gradeStats(summary) {
  const out = [];
  const classes = classStats(summary);
  for (let g = 1; g <= 6; g++) {
    const list = classes.filter((c) => c.grade === g);
    if (!list.length) continue;
    const s = list.reduce(
      (x, c) => ({
        students: x.students + c.students,
        pass: x.pass + c.pass,
        progress: x.progress + c.progress,
        risk: x.risk + c.risk,
        fail: x.fail + c.fail,
        expected: x.expected + c.expected,
        attended: x.attended + c.attended,
        onTime: x.onTime + c.onTime,
        points: x.points + c.points,
      }),
      { students: 0, pass: 0, progress: 0, risk: 0, fail: 0, expected: 0, attended: 0, onTime: 0, points: 0 },
    );
    out.push({ grade: g, label: `ม.${g}`, classes: list.length, ...s, rate: pct(s.attended, s.expected), onTimeRate: pct(s.onTime, s.attended) });
  }
  return out;
}

/** แนวโน้มอัตราเข้าร่วมรายสัปดาห์ */
export function weeklyTrend(summary) {
  const m = new Map();
  for (const a of summary?.activities ?? []) {
    const w = m.get(a.week) ?? { e: 0, a: 0, o: 0, n: 0 };
    w.e += a.totals?.e ?? 0;
    w.a += a.totals?.a ?? 0;
    w.o += a.totals?.o ?? 0;
    w.n += 1;
    m.set(a.week, w);
  }
  return [...m.entries()]
    .sort(([x], [y]) => String(x).localeCompare(String(y)))
    .map(([week, w]) => ({ week, label: thaiDateShort(week), activities: w.n, rate: pct(w.a, w.e), onTimeRate: pct(w.o, w.a) }));
}

/** รายการกิจกรรมที่จัดแล้ว พร้อมอัตรา */
export function activityRows(summary) {
  return (summary?.activities ?? []).map((a) => ({
    ...a,
    expected: a.totals?.e ?? 0,
    attended: a.totals?.a ?? 0,
    completed: a.totals?.c ?? 0,
    rate: pct(a.totals?.a ?? 0, a.totals?.e ?? 0),
    onTimeRate: pct(a.totals?.o ?? 0, a.totals?.a ?? 0),
  }));
}

/** บทสรุปสำหรับผู้บริหาร (ข้อความอัตโนมัติจากข้อมูล) */
export function executiveFindings(summary, { target = 80 } = {}) {
  const k = kpis(summary);
  const grades = gradeStats(summary).filter((g) => g.expected > 0);
  const classes = classStats(summary).filter((c) => c.expected > 0);
  const acts = activityRows(summary).filter((a) => a.expected > 0);
  const lines = [];
  if (!k.activities) {
    lines.push("ภาคเรียนนี้ยังไม่มีกิจกรรมที่จัดแล้ว");
    return { findings: lines, suggestions: [] };
  }
  lines.push(`จัดกิจกรรมแล้ว ${k.activities} กิจกรรม รวม ${Math.round(k.activityHours * 100) / 100} ชั่วโมงกิจกรรม นักเรียนเข้าร่วมเฉลี่ยร้อยละ ${k.participation} และมาตรงเวลาร้อยละ ${k.onTime} ของผู้เข้าร่วม`);
  lines.push(`นักเรียน ${k.students} คน ผ่านเกณฑ์${summary?.finalized === false ? "ถึงตอนนี้" : "แล้ว"} ${k.pass} คน (ร้อยละ ${k.passRate})${k.progress ? ` ยังไม่มีผล ${k.progress} คน` : ""} และต้องติดตาม (เสี่ยง/ไม่ผ่าน) ${k.follow} คน`);
  if (grades.length > 1) {
    const sorted = [...grades].sort((a, b) => b.rate - a.rate);
    lines.push(`ระดับชั้นที่เข้าร่วมสูงสุดคือ ${sorted[0].label} (ร้อยละ ${sorted[0].rate}) ต่ำสุดคือ ${sorted.at(-1).label} (ร้อยละ ${sorted.at(-1).rate})`);
  }
  if (classes.length > 1) {
    const sorted = [...classes].sort((a, b) => b.rate - a.rate);
    const top = sorted.slice(0, 3).map((c) => `${c.label} (${c.rate}%)`).join(", ");
    lines.push(`ห้องที่เข้าร่วมสูงสุด: ${top}`);
  }
  if (acts.length > 1) {
    const sorted = [...acts].sort((a, b) => b.rate - a.rate);
    lines.push(`กิจกรรมที่มีผู้เข้าร่วมสูงสุดคือ “${sorted[0].name}” (ร้อยละ ${sorted[0].rate}) ต่ำสุดคือ “${sorted.at(-1).name}” (ร้อยละ ${sorted.at(-1).rate})`);
  }
  const suggestions = [];
  const low = classes.filter((c) => c.rate < target).sort((a, b) => a.rate - b.rate);
  if (low.length) suggestions.push(`ห้องที่อัตราเข้าร่วมต่ำกว่าร้อยละ ${target} มี ${low.length} ห้อง (${low.slice(0, 6).map((c) => c.label).join(", ")}${low.length > 6 ? " ฯลฯ" : ""}) ควรให้ครูที่ปรึกษาติดตามเป็นรายบุคคล`);
  if (k.follow > 0) suggestions.push(`นักเรียนกลุ่มเสี่ยง/ไม่ผ่าน ${k.follow} คน ควรจัดกิจกรรมซ่อมหรือแจ้งผู้ปกครองก่อนสิ้นภาคเรียน`);
  if (k.onTime < 85) suggestions.push(`อัตรามาตรงเวลาร้อยละ ${k.onTime} ควรประชาสัมพันธ์เวลาเริ่มกิจกรรมล่วงหน้าและเปิดเช็กอินก่อนเวลา`);
  if (!suggestions.length) suggestions.push("ภาพรวมอยู่ในเกณฑ์ดี ควรรักษามาตรฐานและยกย่องห้องที่เข้าร่วมสูงสุด");
  return { findings: lines, suggestions };
}

export const statusColors = { pass: "#0aac23", progress: "#9c9c9c", risk: "#fbb315", fail: "#dc3c3d" };
export const statusLabels = { pass: "ผ่านเกณฑ์", progress: "ยังไม่มีผล", risk: "เสี่ยง", fail: "ไม่ผ่าน" };
export const classLabelOf = classLabel;
