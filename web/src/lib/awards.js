// คะแนนห้องและรางวัลดีเด่น: ป้ายกำกับ เกณฑ์เริ่มต้น และตารางส่งออก (ไม่แตะฐานข้อมูล)
import { classLabel } from "./labels.js";

export const KINDS = ["room", "student", "advisor", "organizer"];
export const KIND_LABEL = { room: "คะแนนห้อง", student: "นักเรียนดีเด่น", advisor: "ครูที่ปรึกษาดีเด่น", organizer: "ครูผู้จัดกิจกรรมดีเด่น" };
/** ชื่อประเภทเมื่อพูดถึงผู้ได้รับรางวัล (แท็บคะแนนห้องแสดงคะแนนทุกห้อง) */
export const AWARD_LABEL = { ...KIND_LABEL, room: "ห้องเรียนดีเด่น" };
export const KIND_UNIT = { room: "ห้อง", student: "คน", advisor: "คน", organizer: "คน" };

/** ข้อที่ใช้คิดคะแนน (ต้องตรงกับ functions/src/lib/awards.ts) */
export const METRICS = {
  room: { join: "มาร่วม", steady: "สม่ำเสมอ", full: "อยู่ครบ", onTime: "ตรงเวลา" },
  student: { join: "มาร่วม", full: "อยู่ครบ", onTime: "ตรงเวลา", points: "คะแนนเชิงบวก" },
  advisor: { room: "คะแนนห้อง", pass: "นักเรียนผ่าน", register: "ลงทะเบียน" },
  organizer: { join: "มาร่วม", full: "อยู่ครบ", load: "จำนวนงาน", photo: "ภาพกิจกรรม" },
};
export const METRIC_HINT = {
  room: {
    join: "ร้อยละที่มา จากจำนวนครั้งที่นักเรียนทั้งห้องต้องเข้าร่วม (ไม่นับผู้ที่ลาและได้รับอนุมัติ)",
    steady: "ร้อยละของกิจกรรมที่ห้องมาร่วมถึงเกณฑ์ ห้องที่มาสม่ำเสมอทุกครั้งได้มากกว่าห้องที่มาเป็นบางครั้ง",
    full: "ร้อยละที่อยู่ร่วมจนจบและได้ชั่วโมงครบ",
    onTime: "ร้อยละที่เช็กอินตรงเวลา จากครั้งที่มา",
  },
  student: {
    join: "ร้อยละของกิจกรรมที่มา (ไม่นับครั้งที่ลาและได้รับอนุมัติ)",
    full: "ร้อยละของกิจกรรมที่อยู่ร่วมจนจบและได้ชั่วโมงครบ",
    onTime: "ร้อยละที่เช็กอินตรงเวลา จากครั้งที่มา",
    points: "คะแนนเชิงบวกที่สะสม เทียบกับผู้ที่ได้สูงสุดในระดับชั้นเดียวกัน",
  },
  advisor: {
    room: "คะแนนของห้องที่ปรึกษา (มีหลายห้องใช้ค่าเฉลี่ย)",
    pass: "ร้อยละของนักเรียนในห้องที่ผ่านเกณฑ์ชั่วโมงสาธารณประโยชน์",
    register: "ร้อยละของนักเรียนที่ครูอนุมัติใบหน้าแล้ว (ไม่นับผู้ที่ไม่ยินยอม)",
  },
  organizer: {
    join: "ร้อยละที่นักเรียนมาร่วมกิจกรรมที่รับผิดชอบ",
    full: "ร้อยละที่นักเรียนอยู่ร่วมจนจบ",
    load: "จำนวนกิจกรรมที่รับผิดชอบ เทียบกับผู้ที่รับผิดชอบมากที่สุด",
    photo: "ร้อยละของกิจกรรมที่แนบภาพ",
  },
};
export const SCOPES = { room: ["grade", "school"], student: ["class", "grade", "school"], advisor: ["grade", "school"], organizer: ["school"] };
export const SCOPE_LABEL = { class: "ห้องละ", grade: "ระดับชั้นละ", school: "ทั้งโรงเรียน" };
export const OUT_LABEL = { few: "กิจกรรมยังน้อย ยังไม่จัดอันดับ", fraud: "มีบันทึกทุจริต", hours: "ยังไม่ผ่านเกณฑ์ชั่วโมง", low: "คะแนนต่ำกว่าเกณฑ์" };

export const DEFAULT_RULES = {
  minActivities: 3,
  steadyPercent: 80,
  minScore: 80,
  weights: {
    room: { join: 40, steady: 30, full: 20, onTime: 10 },
    student: { join: 40, full: 25, onTime: 15, points: 20 },
    advisor: { room: 60, pass: 20, register: 20 },
    organizer: { join: 35, full: 25, load: 30, photo: 10 },
  },
  quota: { room: { scope: "grade", count: 1 }, student: { scope: "class", count: 1 }, advisor: { scope: "grade", count: 1 }, organizer: { scope: "school", count: 3 } },
  titles: { room: "ห้องเรียนดีเด่นด้านกิจกรรม", student: "นักเรียนดีเด่นด้านกิจกรรม", advisor: "ครูที่ปรึกษาดีเด่นด้านกิจกรรม", organizer: "ครูผู้จัดกิจกรรมดีเด่น" },
};
/** เกณฑ์ที่บันทึกไว้ (ช่องที่ยังไม่เคยตั้งใช้ค่าเริ่มต้น) สำเนาใหม่ทุกครั้งเพื่อแก้ในฟอร์มได้ */
export function rulesOf(saved = {}) {
  const pick = (k) => saved?.[k] ?? DEFAULT_RULES[k];
  const each = (f) => Object.fromEntries(KINDS.map((k) => [k, f(k)]));
  return {
    minActivities: pick("minActivities"),
    steadyPercent: pick("steadyPercent"),
    minScore: pick("minScore"),
    weights: each((k) => ({ ...DEFAULT_RULES.weights[k], ...saved?.weights?.[k] })),
    quota: each((k) => ({ ...DEFAULT_RULES.quota[k], ...saved?.quota?.[k] })),
    titles: each((k) => saved?.titles?.[k] ?? DEFAULT_RULES.titles[k]),
  };
}
export const weightSum = (w) => Math.round(Object.values(w).reduce((n, x) => n + (Number(x) || 0), 0) * 100) / 100;

const pts = (n) => (n == null ? "-" : Number(n).toLocaleString("th-TH", { maximumFractionDigits: 2 }));
export const scoreText = pts;

/** รายละเอียดใต้ชื่อ */
export function rowNote(kind, r) {
  if (kind === "room") return `${r.students} คน · ${r.acts} กิจกรรม เข้าร่วมดี ${r.goodActs}`;
  if (kind === "student") return `${classLabel(r.classId)} เลขที่ ${r.number} · มา ${r.came}/${r.acts} กิจกรรม`;
  if (kind === "advisor") return r.rooms.map(classLabel).join(", ");
  return [r.department, `${r.acts} กิจกรรม`].filter(Boolean).join(" · ");
}
/** อันดับที่ใช้เทียบตามขอบเขตการคัดเลือก */
export const rankOf = (r, scope) => (scope === "class" ? r.classRank : scope === "grade" ? r.gradeRank : r.rank) ?? null;

/** กลุ่มที่แย่งรางวัลกันตามขอบเขตการคัดเลือก */
export const groupOf = (r, scope) => (scope === "class" ? r.classId : scope === "grade" ? `m${r.grade}` : "");
export const groupLabel = (g) => (g ? (g.includes("-") ? classLabel(g) : g.replace("m", "ม.")) : "ทั้งโรงเรียน");

/**
 * ระบบเสนอผู้ที่คะแนนเท่ากันพร้อมกัน จึงอาจเกินจำนวนรางวัล → Map รหัส → สถานะ
 * clear = อยู่ในจำนวนรางวัลแน่นอน · tied = คะแนนเท่ากันเกินจำนวน ฝ่ายกิจการฯ ต้องเลือก · filled = อนุมัติครบจำนวนแล้ว
 */
export function proposalStates(rows, { scope, count }, isApproved = () => false) {
  const groups = new Map();
  for (const r of rows) {
    const g = groupOf(r, scope);
    (groups.get(g) ?? groups.set(g, []).get(g)).push(r);
  }
  const out = new Map();
  for (const list of groups.values()) {
    const full = list.filter(isApproved).length >= count;
    const named = list.filter((r) => r.proposed);
    for (const r of named) if (!isApproved(r)) out.set(r.id, full ? "filled" : named.filter((x) => x.score >= r.score).length <= count ? "clear" : "tied");
  }
  return out;
}
export const PROPOSAL_LABEL = { clear: "ระบบเสนอ", tied: "คะแนนเท่ากัน ต้องเลือก", filled: "คะแนนเท่ากัน (ครบจำนวนแล้ว)" };
export const PROPOSAL_CLASS = { clear: "info", tied: "warn", filled: "" };

/** กลุ่มที่จะได้รางวัลเกินจำนวนที่ตั้งไว้ ถ้าอนุมัติรายการที่เลือกเพิ่ม → ["ม.1/1 (3/1)"] */
export function overQuota(rows, picked, { scope, count }, isApproved = () => false) {
  const n = new Map();
  for (const r of rows) if (isApproved(r) || picked.includes(r.id)) n.set(groupOf(r, scope), (n.get(groupOf(r, scope)) ?? 0) + 1);
  const touched = new Set(rows.filter((r) => picked.includes(r.id)).map((r) => groupOf(r, scope)));
  return [...n].filter(([g, x]) => x > count && touched.has(g)).map(([g, x]) => `${groupLabel(g)} (${x}/${count})`);
}

export const awardId = (semesterId, kind, id) => `${semesterId}_${kind}_${id}`;

/** ผู้รับรางวัลในรายการที่อนุมัติแล้ว */
export function awardNote(a) {
  if (a.kind === "student") return `${classLabel(a.classId)}${a.number ? ` เลขที่ ${a.number}` : ""}`;
  if (a.kind === "room") return (a.advisors ?? []).join(", ");
  if (a.kind === "advisor") return `ที่ปรึกษา ${(a.rooms ?? []).map(classLabel).join(", ")}`;
  return [a.position, a.department].filter(Boolean).join(" · ");
}
export const certOrder = (a) => Number(String(a.certNo).split("/")[0]) || 0;

const status = (r, award, state) => (award ? `อนุมัติแล้ว เลขที่ ${award.certNo}` : state ? PROPOSAL_LABEL[state] : r.out ? OUT_LABEL[r.out] : "");

/** ไฟล์ Excel: 1 ชีตต่อ 1 ประเภท และรายการที่อนุมัติแล้ว */
export function awardSheets(rows, awards, semesterId, quota = DEFAULT_RULES.quota) {
  const byId = new Map(awards.map((a) => [a.id, a]));
  const sheets = KINDS.filter((k) => rows[k]?.length).map((k) => {
    const m = Object.entries(METRICS[k]);
    const award = (r) => byId.get(awardId(semesterId, k, r.id));
    const states = proposalStates(rows[k], quota[k], award);
    return {
      name: KIND_LABEL[k],
      widths: [8, 12, 34, 34, 10, ...m.map(() => 13), 30],
      rows: [
        ["อันดับ", "อันดับในชั้น", k === "room" ? "ห้อง" : "ชื่อ-สกุล", "รายละเอียด", "คะแนน", ...m.map(([, label]) => `${label} (%)`), "สถานะ"],
        ...rows[k].map((r) => [r.rank ?? "", r.gradeRank ?? "", r.name, rowNote(k, r), r.score, ...m.map(([key]) => r.parts[key] ?? ""), status(r, award(r), states.get(r.id))]),
      ],
    };
  });
  if (awards.length)
    sheets.push({
      name: "อนุมัติแล้ว",
      widths: [12, 34, 34, 36, 10, 14, 40],
      rows: [
        ["เลขที่", "รางวัล", "ผู้รับ", "รายละเอียด", "คะแนน", "วันที่มอบ", "เหตุผล (กรณีระบบไม่ได้เสนอ)"],
        ...[...awards].sort((a, b) => certOrder(a) - certOrder(b)).map((a) => [a.certNo, a.title, a.name, awardNote(a), a.score, a.date, a.note ?? ""]),
      ],
    });
  return sheets;
}
