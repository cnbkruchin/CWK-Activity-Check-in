// กระดานคะแนนห้องแบบเรียลไทม์: คะแนนของกิจกรรมที่ปิดแล้ว + ยอดสดของกิจกรรมที่กำลังจัด (ฟังก์ชันล้วน ไม่แตะฐานข้อมูล)
import { rulesOf } from "./awards.js";
import { classLabel } from "./labels.js";

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const pct = (n, d) => (d > 0 ? round2((n / d) * 100) : null);

/** คะแนนรวม 0–100 (เหมือน weighted ใน functions/src/lib/awards.ts) */
function weighted(parts, weights) {
  let [total, used] = [0, 0];
  for (const [k, w] of Object.entries(weights)) {
    if (parts[k] == null) continue;
    total += parts[k] * w;
    used += w;
  }
  return used > 0 ? round2(total / used) : 0;
}

/** in = กำลังเปิดเช็กอิน · on = ปิดเช็กอินแล้ว กำลังทำกิจกรรม · end = จบแล้ว รอสรุปผล */
export const phaseOf = (n, now) => (now <= n.inUntil ? "in" : now <= n.outUntil ? "on" : "end");
export const PHASE_LABEL = { in: "กำลังเช็กอิน", on: "กำลังทำกิจกรรม", end: "รอสรุปผล" };

/** กิจกรรมที่กำลังจัดและยังไม่อยู่ในคะแนนที่สรุปแล้ว เรียงตามเวลา */
export function runningOf(base, live, now) {
  const counted = new Set(base?.counted ?? []);
  return Object.entries(live ?? {})
    .filter(([id, n]) => n?.outUntil && n.per && !counted.has(id)) // ไม่มี outUntil = ยอดที่กำลังถูกลบ
    .map(([id, n]) => ({ id, name: n.name, inUntil: n.inUntil, outUntil: n.outUntil, phase: phaseOf(n, now), per: n.per }))
    .sort((a, b) => a.inUntil - b.inUntil);
}

/**
 * รวมกิจกรรมที่กำลังจัดเข้ากับคะแนนที่สรุปแล้ว ให้ยุติธรรมระหว่างกิจกรรม:
 *  - ก่อนปิดเช็กอิน คนที่ยังไม่มาไม่ถูกหัก (ห้องที่มาถึงช้ากว่าไม่เสียเปรียบระหว่างที่ยังเปิดรับอยู่)
 *  - คนที่ยังอยู่ในกิจกรรมไม่ถูกหักข้ออยู่ครบ จนกว่าจะปิดเช็กเอาต์
 * จบกิจกรรมแล้วได้ผลเท่ากับที่ระบบสรุปพอดี
 */
function addLive(r, running, rules) {
  const cells = running.map((n) => ({ ...n, ...n.per[r.id] })).filter((c) => c.e > 0);
  if (!cells.length || r.done === undefined) return { ...r, live: [] };
  const s = { a: r.came, c: r.done, o: r.onTime, eJoin: r.expected, eFull: r.expected, eOn: r.expected, acts: r.acts, good: r.goodActs };
  for (const x of cells) {
    const inDone = x.phase !== "in";
    s.a += x.a;
    s.c += x.c;
    if (s.o !== null) s.o += x.o;
    s.eJoin += inDone ? x.e : x.a;
    s.eOn += inDone ? x.e : x.a;
    s.eFull += x.phase === "end" ? x.e : (inDone ? x.e - x.a : 0) + x.c;
    const good = (x.a / x.e) * 100 + 1e-9 >= rules.steadyPercent;
    if (x.w && (good || inDone)) {
      s.acts++;
      if (good) s.good++;
    }
  }
  const parts = { join: pct(s.a, s.eJoin), steady: pct(s.good, s.acts), full: pct(s.c, s.eFull), onTime: s.o === null ? null : pct(s.o, s.eOn) };
  return { ...r, parts, acts: s.acts, goodActs: s.good, score: weighted(parts, rules.weights.room), live: cells.map(({ id, name, phase, e, a, c }) => ({ id, name, phase, e, a, c })) };
}

const keys = (r) => [r.score, r.parts.join ?? -1, r.parts.onTime ?? -1, r.acts];
const compare = (a, b) => {
  const [x, y] = [keys(a), keys(b)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
  return 0;
};
function rank(list, field) {
  const sorted = [...list].sort(compare);
  sorted.forEach((r, i) => (r[field] = i && compare(sorted[i - 1], r) === 0 ? sorted[i - 1][field] : i + 1));
}

/** ห้องที่ยังไม่มีคะแนนสรุป (ต้นภาคเรียน) */
const blank = (id) => ({ id, name: classLabel(id), grade: Number(id[1]), acts: 0, goodActs: 0, expected: 0, came: 0, done: 0, onTime: 0, parts: { join: null, steady: null, full: null, onTime: null }, score: 0, gradeRank: null, prevRank: null });

/**
 * กระดานคะแนน ณ ตอนนี้ → { rows, running, rules }
 * แต่ละห้อง: คะแนน อันดับในชั้น/ทั้งโรงเรียน · early = กิจกรรมยังไม่ถึงขั้นต่ำ อันดับจึงยังไม่เป็นทางการ
 * move = อันดับในชั้นที่ขึ้น (+) หรือลง (−) เทียบกับก่อนกิจกรรมที่กำลังจัด (ไม่มีกิจกรรมที่กำลังจัด = เทียบกับก่อนกิจกรรมล่าสุด)
 */
export function roomBoard(base, live, now) {
  const rules = rulesOf(base?.rules);
  const running = runningOf(base, live, now);
  const known = new Set((base?.rows ?? []).map((r) => r.id));
  const fresh = [...new Set(running.flatMap((n) => Object.keys(n.per)))].filter((id) => !known.has(id)).map(blank);
  const rows = [...(base?.rows ?? []), ...fresh].map((r) => addLive(r, running, rules)).filter((r) => r.expected > 0 || r.live.length || r.acts);
  const official = rows.filter((r) => r.acts >= rules.minActivities);
  for (const r of rows) Object.assign(r, { before: running.length ? (r.gradeRank ?? null) : (r.prevRank ?? null), rank: null, gradeRank: null, early: r.acts < rules.minActivities });
  rank(official, "rank");
  for (const g of new Set(rows.map((r) => r.grade))) {
    const mine = rows.filter((r) => r.grade === g);
    // ยังไม่มีห้องใดในชั้นถึงขั้นต่ำ: จัดอันดับชั่วคราวให้เห็นการแข่งขัน
    rank(mine.some((r) => !r.early) ? mine.filter((r) => !r.early) : mine, "gradeRank");
  }
  for (const r of rows) r.move = r.before && r.gradeRank ? r.before - r.gradeRank : 0;
  rows.sort((a, b) => a.grade - b.grade || (a.gradeRank ?? Infinity) - (b.gradeRank ?? Infinity) || compare(a, b));
  return { rows, running, rules };
}

/** วิธีเพิ่มคะแนนของแต่ละข้อ */
export const ROOM_TIP = {
  join: "ชวนเพื่อนมาให้ครบทุกกิจกรรม",
  steady: "มาให้ถึงเกณฑ์ทุกกิจกรรม ไม่ใช่เฉพาะบางครั้ง",
  full: "อยู่จนจบและอย่าลืมเช็กเอาต์",
  onTime: "มาเช็กอินให้ตรงเวลา",
};
export const STUDENT_TIP = {
  full: "มาให้ครบทุกกิจกรรม อยู่จนจบ และเช็กเอาต์ทุกครั้ง ถ้ามาไม่ได้ให้ยื่นใบลา",
  review: "ประเมินกิจกรรมหลังเช็กเอาต์ทุกครั้ง ภายใน 7 วัน",
  join: "มาให้ครบทุกกิจกรรม ถ้ามาไม่ได้ให้ยื่นใบลา",
  onTime: "มาเช็กอินให้ตรงเวลา",
  points: "ช่วยงานหรือเป็นแกนนำกิจกรรม ครูผู้จัดบันทึกความดีให้ได้",
};
export const ADVISOR_TIP = {
  present: "มาอยู่ร่วมกิจกรรมกับนักเรียน และกดเช็กอินที่จุดกิจกรรม",
  care: "พิจารณาใบลา ใบหน้า และคำขอย้ายเครื่องภายใน 3 วันทำการ",
  room: "ชวนนักเรียนในห้องมาร่วมกิจกรรมให้ครบและตรงเวลา",
  register: "ตามนักเรียนที่ยังไม่ลงทะเบียนใบหน้า",
  pass: "ติดตามนักเรียนที่เสี่ยงไม่ผ่านเกณฑ์ชั่วโมง",
};
export const ORGANIZER_TIP = {
  load: "รับผิดชอบกิจกรรมเพิ่ม",
  report: "ส่งรายงานผลการจัดกิจกรรมหลังจัดทุกครั้ง",
  photo: "ส่งภาพกิจกรรมทุกครั้ง",
  rating: "ชวนนักเรียนประเมินกิจกรรม แล้วนำความเห็นไปปรับปรุง",
  join: "ประชาสัมพันธ์ให้นักเรียนมาร่วมกิจกรรม",
  full: "เตือนนักเรียนให้เช็กเอาต์ก่อนกลับ",
};
/** คะแนนที่จะเพิ่มได้จากแต่ละข้อ เรียงมากไปน้อย (ใช้กับทุกประเภท) */
export const gainsOf = (row, weights) =>
  Object.entries(weights)
    .filter(([k, w]) => w > 0 && row.parts[k] != null && row.parts[k] < 100)
    .map(([key, w]) => ({ key, gain: round2(((100 - row.parts[key]) * w) / 100) }))
    .sort((a, b) => b.gain - a.gain);
