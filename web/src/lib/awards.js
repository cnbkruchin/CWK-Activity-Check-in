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
  student: { full: "อยู่ร่วมกิจกรรม", review: "ร่วมประเมิน", join: "มาร่วม", onTime: "ตรงเวลา", points: "คะแนนเชิงบวก" },
  advisor: { present: "อยู่ร่วมกิจกรรม", care: "ดูแลทันเวลา", room: "คะแนนห้อง", register: "ลงทะเบียน", pass: "นักเรียนผ่าน" },
  organizer: { load: "จัดกิจกรรม", report: "รายงาน", photo: "ส่งภาพ", rating: "ผลประเมิน", join: "มาร่วม", full: "อยู่ครบ" },
};
export const METRIC_HINT = {
  room: {
    join: "ร้อยละที่มา จากจำนวนครั้งที่นักเรียนทั้งห้องต้องเข้าร่วม (ไม่นับผู้ที่ลาและได้รับอนุมัติ)",
    steady: "ร้อยละของกิจกรรมที่ห้องมาร่วมถึงเกณฑ์ ห้องที่มาสม่ำเสมอทุกครั้งได้มากกว่าห้องที่มาเป็นบางครั้ง",
    full: "ร้อยละที่อยู่ร่วมจนจบและได้ชั่วโมง จากจำนวนครั้งที่ต้องเข้าร่วม",
    onTime: "ร้อยละที่เช็กอินตรงเวลา จากจำนวนครั้งที่ต้องเข้าร่วม",
  },
  student: {
    full: "ร้อยละของกิจกรรมที่อยู่ร่วมจนจบและได้ชั่วโมง ตลอดภาคเรียน (ไม่นับครั้งที่ลาและได้รับอนุมัติ)",
    review: "ร้อยละของกิจกรรมที่ประเมินภายใน 7 วันหลังเช็กเอาต์ ตลอดภาคเรียน ให้ดาวเท่าใดก็ได้คะแนนเท่ากัน",
    join: "ร้อยละของกิจกรรมที่มา แม้อยู่ไม่ครบ",
    onTime: "ร้อยละที่เช็กอินตรงเวลา จากจำนวนกิจกรรมที่ต้องเข้าร่วม",
    points: "คะแนนเชิงบวกที่สะสม รวมบันทึกความดีจากครูผู้จัดกิจกรรม เทียบกับผู้ที่ได้สูงสุดในระดับชั้นเดียวกัน",
  },
  advisor: {
    present: "ร้อยละของกิจกรรมของห้องที่ครูที่ปรึกษามาอยู่ร่วม ตลอดภาคเรียน (ครูเช็กอินเอง หรือครูผู้จัดกิจกรรมบันทึกให้)",
    care: "การดูแล: ร้อยละของใบลา ใบหน้า และคำขอย้ายเครื่องที่ครูที่ปรึกษาพิจารณาภายใน 3 วันทำการ",
    room: "การดูแล: คะแนนการร่วมกิจกรรมของห้องที่ปรึกษา (มีหลายห้องใช้ค่าเฉลี่ย)",
    register: "การดูแล: ร้อยละของนักเรียนที่ครูอนุมัติใบหน้าแล้ว (ไม่นับผู้ที่ไม่ยินยอม)",
    pass: "ร้อยละของนักเรียนในห้องที่ผ่านเกณฑ์ชั่วโมงสาธารณประโยชน์",
  },
  organizer: {
    load: "จำนวนกิจกรรมที่จัดตลอดภาคเรียน เทียบกับผู้ที่จัดมากที่สุด",
    report: "ร้อยละของกิจกรรมที่จัดแล้วและส่งรายงานผลการจัดกิจกรรม",
    photo: "ร้อยละของกิจกรรมที่จัดแล้วและส่งภาพกิจกรรม",
    rating: "คะแนนเฉลี่ยที่นักเรียนประเมินกิจกรรม (5 ดาว = 100) นับกิจกรรมที่มีผู้ประเมินตั้งแต่ 5 คน",
    join: "ร้อยละที่นักเรียนมาร่วมกิจกรรมที่รับผิดชอบ",
    full: "ร้อยละที่นักเรียนอยู่ร่วมจนจบ",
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
    student: { full: 70, review: 30, join: 0, onTime: 0, points: 0 },
    advisor: { present: 50, care: 20, room: 20, register: 10, pass: 0 },
    organizer: { load: 25, report: 25, photo: 25, rating: 25, join: 0, full: 0 },
  },
  quota: { room: { scope: "grade", count: 1 }, student: { scope: "class", count: 1 }, advisor: { scope: "grade", count: 1 }, organizer: { scope: "school", count: 3 } },
  titles: { room: "ห้องเรียนดีเด่นด้านกิจกรรม", student: "นักเรียนดีเด่นด้านกิจกรรม", advisor: "ครูที่ปรึกษาดีเด่นด้านกิจกรรม", organizer: "ครูผู้จัดกิจกรรมดีเด่น" },
};
/** เกณฑ์ตัดสินเมื่อคะแนนเท่ากัน ไล่ทีละข้อ (ต้องตรงกับ TIEBREAK ใน functions/src/lib/awards.ts) */
export const TIEBREAKS = {
  room: ["ร้อยละที่มาร่วม", "ร้อยละที่ตรงเวลา", "จำนวนกิจกรรมที่ทั้งห้องต้องเข้าร่วม"],
  student: ["ร้อยละที่ตรงเวลา", "จำนวนกิจกรรมที่อยู่ครบ", "คะแนนเชิงบวก"],
  advisor: ["ร้อยละที่อยู่ร่วมกิจกรรม", "ร้อยละที่ดูแลทันเวลา", "คะแนนห้อง"],
  organizer: ["ผลประเมินจากนักเรียน", "จำนวนกิจกรรมที่รับผิดชอบ", "จำนวนนักเรียนที่มาร่วม"],
};
/** ข้อที่ใช้คิดคะแนนจริง (น้ำหนักมากกว่า 0) → [[ข้อ, ป้าย, น้ำหนัก]] */
export const usedMetrics = (rules, kind) => Object.entries(METRICS[kind]).filter(([m]) => rules.weights[kind][m] > 0).map(([m, label]) => [m, label, rules.weights[kind][m]]);
/** ประเภทที่โรงเรียนตั้งน้ำหนักเองไว้ก่อนมีข้อใหม่ จึงยังไม่ได้ใช้ข้อใหม่ */
export const oldRuleKinds = (saved) => KINDS.filter((k) => saved?.weights?.[k] && Object.keys(METRICS[k]).some((m) => saved.weights[k][m] === undefined));

/**
 * เกณฑ์ที่บันทึกไว้ (ช่องที่ยังไม่เคยตั้งใช้ค่าเริ่มต้น) สำเนาใหม่ทุกครั้งเพื่อแก้ในฟอร์มได้
 * ตั้งน้ำหนักเองไว้ก่อนมีข้อใหม่: ข้อใหม่เป็น 0 ผลรวมยังเป็น 100
 */
export function rulesOf(saved = {}) {
  const pick = (k) => saved?.[k] ?? DEFAULT_RULES[k];
  const each = (f) => Object.fromEntries(KINDS.map((k) => [k, f(k)]));
  return {
    minActivities: pick("minActivities"),
    steadyPercent: pick("steadyPercent"),
    minScore: pick("minScore"),
    weights: each((k) => (saved?.weights?.[k] ? Object.fromEntries(Object.keys(METRICS[k]).map((m) => [m, saved.weights[k][m] ?? 0])) : { ...DEFAULT_RULES.weights[k] })),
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
  if (kind === "student") return `${classLabel(r.classId)} เลขที่ ${r.number} · ${[`มา ${r.came}/${r.acts} กิจกรรม`, r.toRate ? `ประเมิน ${r.rated}/${r.toRate}` : ""].filter(Boolean).join(" · ")}`;
  if (kind === "advisor") return [r.rooms.map(classLabel).join(", "), r.duty ? `อยู่ร่วม ${r.present}/${r.duty} กิจกรรม` : ""].filter(Boolean).join(" · ");
  return [r.department, `${r.acts} กิจกรรม`, r.toReport ? `รายงาน ${r.reports}/${r.toReport}` : "", r.photos !== undefined ? `ภาพ ${r.photos}/${r.acts}` : "", r.raters ? `ผู้ประเมิน ${r.raters} คน` : ""].filter(Boolean).join(" · ");
}
/** อันดับที่ใช้เทียบตามขอบเขตการคัดเลือก */
export const rankOf = (r, scope) => (scope === "class" ? r.classRank : scope === "grade" ? r.gradeRank : r.rank) ?? null;

/** กลุ่มที่แย่งรางวัลกันตามขอบเขตการคัดเลือก */
export const groupOf = (r, scope) => (scope === "class" ? r.classId : scope === "grade" ? `m${r.grade}` : "");
/** ครูที่ปรึกษาร่วมของห้องเดียวกันที่ได้อันดับเดียวกันรับรางวัลร่วมกัน นับเป็น 1 รางวัล */
export const unitOf = (r) => (r.rooms ? `${r.rooms.join("+")}#${r.gradeRank}` : r.id);
const units = (list) => new Set(list.map(unitOf)).size;
export const groupLabel = (g) => (g ? (g.includes("-") ? classLabel(g) : g.replace("m", "ม.")) : "ทั้งโรงเรียน");

/**
 * ระบบเสนอผู้ที่คะแนนและเกณฑ์ตัดสินเท่ากันทุกข้อพร้อมกัน จึงอาจเกินจำนวนรางวัล → Map รหัส → สถานะ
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
    const done = new Set(list.filter(isApproved).map(unitOf));
    const named = list.filter((r) => r.proposed);
    // อันดับรวมเกณฑ์ตัดสินไว้แล้ว (คะแนนจากระบบหลังบ้านรุ่นก่อนไม่มีเกณฑ์ตัดสิน อันดับจึงเท่ากันตามคะแนน)
    const ahead = (r) => (x) => (rankOf(x, scope) && rankOf(r, scope) ? rankOf(x, scope) <= rankOf(r, scope) : x.score >= r.score);
    for (const r of named) if (!isApproved(r)) out.set(r.id, done.size >= count && !done.has(unitOf(r)) ? "filled" : units(named.filter(ahead(r))) <= count ? "clear" : "tied");
  }
  return out;
}
export const PROPOSAL_LABEL = { clear: "ระบบเสนอ", tied: "คะแนนเท่ากัน ต้องเลือก", filled: "คะแนนเท่ากัน (ครบจำนวนแล้ว)" };
export const PROPOSAL_CLASS = { clear: "info", tied: "warn", filled: "" };

/** กลุ่มที่จะได้รางวัลเกินจำนวนที่ตั้งไว้ ถ้าอนุมัติรายการที่เลือกเพิ่ม → ["ม.1/1 (3/1)"] */
export function overQuota(rows, picked, { scope, count }, isApproved = () => false) {
  const n = new Map();
  for (const r of rows) if (isApproved(r) || picked.includes(r.id)) n.set(groupOf(r, scope), (n.get(groupOf(r, scope)) ?? new Set()).add(unitOf(r)));
  const touched = new Set(rows.filter((r) => picked.includes(r.id)).map((r) => groupOf(r, scope)));
  return [...n].filter(([g, x]) => x.size > count && touched.has(g)).map(([g, x]) => `${groupLabel(g)} (${x.size}/${count})`);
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
