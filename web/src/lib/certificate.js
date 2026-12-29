// แบบเกียรติบัตร: ภาพฟอร์มสำเร็จรูป ค่าเริ่มต้น และการวางข้อความลงหน้ากระดาษ
import { A4, addText, fitSize, LINE, thaiDigits } from "./paper.js";
import { classLabelFull, formalName } from "./labels.js";
import { awardedHours } from "./hours.js";
import { fmtNum, thaiDateFormal } from "./time.js";

export const VARIABLES = {
  ชื่อ: "ชื่อ-สกุลนักเรียน",
  ชั้น: "ชั้นแบบเต็ม เช่น มัธยมศึกษาปีที่ 1/3",
  เลขที่: "เลขที่ในห้อง",
  ชั่วโมง: "ชั่วโมงสาธารณประโยชน์ที่ได้รับ",
  ภาคเรียน: "ภาคเรียนและปีการศึกษา",
  วันที่: "วันที่มอบ เช่น 27 ธันวาคม พ.ศ. 2569",
  โรงเรียน: "ชื่อโรงเรียน",
};
/** ใช้ได้เฉพาะเกียรติบัตรรางวัล (แบบที่มี {รางวัล}) */
export const AWARD_VARIABLES = {
  รางวัล: "ชื่อรางวัล เช่น นักเรียนดีเด่นด้านกิจกรรม",
  ตำแหน่ง: "ชั้นของนักเรียน หรือตำแหน่งของครู เช่น นักเรียนชั้นมัธยมศึกษาปีที่ 1/3",
  คะแนน: "คะแนนที่ได้รับการคัดเลือก (เต็ม 100)",
  เลขที่เกียรติบัตร: "เลขที่ที่ระบบออกให้ เช่น 12/2569",
};
/** แบบที่ใช้พิมพ์รางวัล = มีชื่อรางวัลอยู่ในข้อความที่แสดง */
export const isAwardTemplate = (t) => t.blocks.some((b) => b.visible && /\{\s*รางวัล\s*\}/.test(b.text ?? ""));
export const variablesOf = (t) => {
  if (!isAwardTemplate(t)) return VARIABLES;
  return { ...Object.fromEntries(Object.entries(VARIABLES).filter(([k]) => k !== "ชั่วโมง")), ...AWARD_VARIABLES };
};

export const BACKGROUNDS = { gold: "กรอบทอง", royal: "ม่วง-ทอง", wave: "โค้งคลื่น", simple: "เรียบ", none: "กระดาษขาว" };

// ---------------- ภาพฟอร์มสำเร็จรูป (เวกเตอร์ คมชัดทุกขนาด) ----------------

/** วางลวดลายมุมทั้ง 4 โดยกลับด้านให้สมมาตร */
const corners = (w, h, art) => `<g>${art}</g><g transform="translate(${w} 0) scale(-1 1)">${art}</g><g transform="translate(0 ${h}) scale(1 -1)">${art}</g><g transform="translate(${w} ${h}) scale(-1 -1)">${art}</g>`;

function goldForm(w, h) {
  const corner = `
    <path d="M24 92 C24 54 54 24 92 24 L92 30 C58 30 30 58 30 92 Z" fill="url(#g)"/>
    <path d="M36 112 C36 78 44 60 60 60 C71 60 74 73 65 77 C58 80 53 73 58 69 M112 36 C78 36 60 44 60 60 C60 71 73 74 77 65 C80 58 73 53 69 58" fill="none" stroke="#b8892b" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M36 112 C40 128 38 144 36 156 M112 36 C128 40 144 38 156 36" fill="none" stroke="#c9a24a" stroke-width="1.4" stroke-linecap="round"/>
    <path d="M44 44 C54 44 60 50 60 60 C50 60 44 54 44 44 Z" fill="#b8892b"/>
    <circle cx="82" cy="50" r="2.4" fill="#b8892b"/><circle cx="50" cy="82" r="2.4" fill="#b8892b"/>`;
  return `<defs>
      <linearGradient id="p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffef9"/><stop offset="0.5" stop-color="#fffaf0"/><stop offset="1" stop-color="#fbf2dc"/></linearGradient>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8f6416"/><stop offset="0.3" stop-color="#e7c66c"/><stop offset="0.55" stop-color="#b8892b"/><stop offset="0.8" stop-color="#f0d68a"/><stop offset="1" stop-color="#8f6416"/></linearGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#p)"/>
    <rect x="17" y="17" width="${w - 34}" height="${h - 34}" fill="none" stroke="url(#g)" stroke-width="7"/>
    <rect x="25" y="25" width="${w - 50}" height="${h - 50}" fill="none" stroke="#b8892b" stroke-width="0.8"/>
    <rect x="36" y="36" width="${w - 72}" height="${h - 72}" fill="none" stroke="#d9bd77" stroke-width="0.8"/>
    ${corners(w, h, corner)}`;
}

function royalForm(w, h) {
  const a = Math.min(w, h);
  const corner = `
    <path d="M0 0 L${a * 0.46} 0 C${a * 0.3} ${a * 0.05} ${a * 0.07} ${a * 0.26} 0 ${a * 0.44} Z" fill="#d9b24c"/>
    <path d="M0 0 L${a * 0.43} 0 C${a * 0.27} ${a * 0.05} ${a * 0.06} ${a * 0.23} 0 ${a * 0.41} Z" fill="url(#v)"/>
    <path d="M0 0 L${a * 0.27} 0 C${a * 0.17} ${a * 0.035} ${a * 0.04} ${a * 0.14} 0 ${a * 0.25} Z" fill="#7a4bab" opacity="0.55"/>
    <path d="M0 0 L${a * 0.13} 0 C${a * 0.08} ${a * 0.02} ${a * 0.02} ${a * 0.07} 0 ${a * 0.12} Z" fill="#f0d68a" opacity="0.9"/>`;
  return `<defs>
      <linearGradient id="v" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b1a5a"/><stop offset="1" stop-color="#6d36a0"/></linearGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="#ffffff"/>
    <g>${corner}</g><g transform="translate(${w} ${h}) scale(-1 -1)">${corner}</g>
    <rect x="22" y="22" width="${w - 44}" height="${h - 44}" fill="none" stroke="#d9b24c" stroke-width="1.6"/>
    <rect x="27" y="27" width="${w - 54}" height="${h - 54}" fill="none" stroke="#d9b24c" stroke-width="0.5"/>`;
}

function waveForm(w, h) {
  const y = (r) => h * r;
  return `<rect width="${w}" height="${h}" fill="#ffffff"/>
    <path d="M0 0 H${w} V${y(0.055)} C${w * 0.72} ${y(0.13)} ${w * 0.38} ${y(-0.005)} 0 ${y(0.095)} Z" fill="#5b2a86"/>
    <path d="M0 ${y(0.095)} C${w * 0.38} ${y(-0.005)} ${w * 0.72} ${y(0.13)} ${w} ${y(0.055)} V${y(0.069)} C${w * 0.72} ${y(0.15)} ${w * 0.38} ${y(0.012)} 0 ${y(0.115)} Z" fill="#e0b94f"/>
    <path d="M0 ${y(0.84)} C${w * 0.25} ${y(0.94)} ${w * 0.55} ${y(0.86)} ${w} ${y(0.96)} V${h} H0 Z" fill="#efe7f7"/>
    <path d="M0 ${y(0.885)} C${w * 0.3} ${y(0.995)} ${w * 0.62} ${y(0.87)} ${w} ${y(0.945)} V${y(0.96)} C${w * 0.62} ${y(0.888)} ${w * 0.3} ${y(1.012)} 0 ${y(0.905)} Z" fill="#e0b94f"/>
    <path d="M0 ${y(0.905)} C${w * 0.3} ${y(1.012)} ${w * 0.62} ${y(0.888)} ${w} ${y(0.96)} V${h} H0 Z" fill="#5b2a86"/>`;
}

function simpleForm(w, h) {
  const corner = `<path d="M20 58 V20 H58" fill="none" stroke="#5b2a86" stroke-width="4"/><rect x="29" y="29" width="7" height="7" fill="#d9b24c"/>`;
  return `<rect width="${w}" height="${h}" fill="#ffffff"/>
    <rect x="32.5" y="32.5" width="${w - 65}" height="${h - 65}" fill="none" stroke="#5b2a86" stroke-width="0.8"/>
    ${corners(w, h, corner)}`;
}

const FORMS = { gold: goldForm, royal: royalForm, wave: waveForm, simple: simpleForm, none: (w, h) => `<rect width="${w}" height="${h}" fill="#ffffff"/>` };

export function builtinForm(key, orientation) {
  const { w, h } = A4[orientation] ?? A4.landscape;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${(FORMS[key] ?? FORMS.gold)(w, h)}</svg>`;
}

// ---------------- แบบเริ่มต้น ----------------

const block = (id, text, y, size, extra = {}) => ({ id, kind: "text", text, x: 0, y, w: 100, size, bold: false, fit: false, color: "#2b2233", align: "center", visible: true, ...extra });

export function defaultBlocks(orientation = "landscape") {
  const { w, h } = A4[orientation];
  const P = orientation === "portrait";
  const at = (l, p) => (P ? p : l);
  const side = at(110, 60);
  const body = { x: side, w: w - side * 2 };
  const sign = at(230, 210);
  const signY = at(452, 640);
  const logo = at(74, 90);
  return [
    { ...block("logo", "", at(44, 78), 20), kind: "logo", x: (w - logo) / 2, w: logo },
    block("school", "{โรงเรียน}", at(120, 176), at(32, 32), { ...body, bold: true }),
    block("lead", "เกียรติบัตรฉบับนี้ให้ไว้เพื่อแสดงว่า", at(166, 236), 22, body),
    block("name", "{ชื่อ}", at(198, 282), at(46, 42), { ...body, bold: true, fit: true, color: "#5b2a86" }),
    block("class", "นักเรียนชั้น{ชั้น}", at(262, 348), 22, body),
    block("body", "ได้เข้าร่วมกิจกรรมพัฒนาผู้เรียนและบำเพ็ญประโยชน์ รวม {ชั่วโมง} ชั่วโมง\nผ่านเกณฑ์ชั่วโมงสาธารณประโยชน์ {ภาคเรียน}", at(296, 392), at(22, 21), body),
    block("date", "ให้ไว้ ณ วันที่ {วันที่}", at(370, 520), 20, body),
    block("sign1", "........................................\nหัวหน้างานกิจการนักเรียน", signY, 18, { x: w * at(0.31, 0.28) - sign / 2, w: sign }),
    block("sign2", "........................................\nผู้อำนวยการโรงเรียน", signY, 18, { x: w * at(0.69, 0.72) - sign / 2, w: sign }),
  ].map((b) => ({ ...b, x: Math.round(b.x * 100) / 100, w: Math.round(b.w * 100) / 100, y: Math.min(b.y, h) }));
}

/** แบบรางวัลมาตรฐาน: ใช้เมื่อฝ่ายกิจการนักเรียนยังไม่ได้ออกแบบเอง */
export function awardBlocks() {
  const { w } = A4.landscape;
  const body = { x: 110, w: w - 220 };
  const base = Object.fromEntries(defaultBlocks("landscape").map((b) => [b.id, b]));
  return [
    base.logo,
    block("certno", "เลขที่ {เลขที่เกียรติบัตร}", 60, 16, { x: 590, w: 180, align: "right" }),
    base.school,
    base.lead,
    base.name,
    block("class", "{ตำแหน่ง}", 262, 22, { ...body, fit: true }),
    block("award", "ได้รับรางวัล{รางวัล}", 296, 30, { ...body, bold: true, fit: true, color: "#8a5a00" }),
    block("body", "ประจำ{ภาคเรียน}\nขอให้รักษาคุณงามความดีนี้ไว้ และเป็นแบบอย่างที่ดีสืบไป", 342, 20, body),
    { ...base.date, y: 404 },
    { ...base.sign1, y: 456 },
    { ...base.sign2, y: 456 },
  ];
}
export const awardTemplate = () => ({ name: "แบบรางวัลมาตรฐาน", orientation: "landscape", background: { kind: "builtin", key: "royal", fit: "stretch" }, thaiDigits: true, blocks: awardBlocks() });

export const defaultTemplate = () => ({
  name: "แบบมาตรฐาน",
  orientation: "landscape",
  background: { kind: "builtin", key: "gold", fit: "stretch" },
  thaiDigits: true,
  blocks: defaultBlocks("landscape"),
});

/** เปลี่ยนแนวกระดาษ: ย้ายข้อความตามสัดส่วนของหน้าใหม่ */
export function rotateTemplate(t, orientation) {
  if (t.orientation === orientation) return t;
  const a = A4[t.orientation];
  const b = A4[orientation];
  const r = (n) => Math.round(n * 100) / 100;
  return {
    ...t,
    orientation,
    blocks: t.blocks.map((x) => {
      const w = x.kind === "text" ? x.w * (b.w / a.w) : x.w;
      const centre = (x.x + x.w / 2) * (b.w / a.w);
      return { ...x, w: r(w), x: r(Math.max(0, centre - w / 2)), y: r(x.y * (b.h / a.h)) };
    }),
  };
}

// ---------------- ใส่ข้อมูลและวางลงหน้า ----------------

export function certificateData(result, semester, date, schoolName) {
  return {
    ชื่อ: formalName(result.studentName),
    ชั้น: classLabelFull(result.classId),
    เลขที่: String(result.number ?? ""),
    ชั่วโมง: fmtNum(awardedHours(result)),
    ภาคเรียน: semester?.label ?? "",
    วันที่: thaiDateFormal(date, { withEra: true }),
    โรงเรียน: schoolName,
  };
}

/** ข้อความบนเกียรติบัตรรางวัล จากข้อมูลที่บันทึกไว้ ณ วันที่อนุมัติ */
export function awardData(a, schoolName) {
  const cls = a.classId ? classLabelFull(a.classId) : "";
  const rooms = (a.rooms ?? []).map((c) => classLabelFull(c));
  const role = {
    student: `นักเรียนชั้น${cls}`,
    room: a.advisors?.length ? `ครูที่ปรึกษา ${a.advisors.map(formalName).join(" และ ")}` : "",
    advisor: rooms.length ? `ครูที่ปรึกษาชั้น${rooms.join(" และ ")}` : "ครูที่ปรึกษา",
    organizer: [a.position || "ครู", a.department].filter(Boolean).join(" "),
  };
  return {
    ชื่อ: a.kind === "room" ? `นักเรียนชั้น${cls}` : formalName(a.name),
    ชั้น: cls || rooms.join(" และ "),
    เลขที่: String(a.number ?? ""),
    ภาคเรียน: a.semesterLabel ?? "",
    วันที่: thaiDateFormal(`${a.date}T05:00:00Z`, { withEra: true }),
    โรงเรียน: schoolName,
    รางวัล: a.title,
    ตำแหน่ง: role[a.kind] ?? "",
    คะแนน: fmtNum(a.score),
    เลขที่เกียรติบัตร: a.certNo ?? "",
  };
}

export const sampleAward = (long = false) => ({
  kind: "student", title: "นักเรียนดีเด่นด้านกิจกรรม", name: sampleResult(long).studentName, classId: "m1-3", number: 12, semesterLabel: "ภาคเรียนที่ 2 ปีการศึกษา 2569", score: 96.5, certNo: "12/2569",
});

export const sampleResult = (long = false) => ({ studentName: long ? "เด็กหญิงกมลวรรณพรรษา ศรีสุวรรณรุ่งเรืองกิจเจริญ" : "เด็กหญิงตัวอย่าง รักเรียน", classId: "m1-3", number: 12, awardedHours: 2.7 });

export const fillText = (text, data) => String(text).replace(/\{([^{}]+)\}/g, (m, k) => data[k.trim()] ?? m);

/** ตัวแปรในวงเล็บปีกกาที่ระบบไม่รู้จัก (พิมพ์ผิด) */
export const unknownVariables = (t) => [...new Set(t.blocks.flatMap((b) => [...String(b.text).matchAll(/\{([^{}]+)\}/g)].map((m) => m[1].trim())).filter((k) => !(k in variablesOf(t))))];

/** กว้าง 62 พอยท์ (2.2 ซม.) สแกนจากกระดาษได้ด้วยกล้องมือถือทั่วไป */
export const QR_WIDTH = 62;
const QR_MIN = 57; // 2 ซม. เล็กกว่านี้สแกนจากกระดาษได้ยาก
const qrHeight = (w) => w * 1.34;

/** ที่ว่างสำหรับ QR เมื่อแบบไม่ได้กำหนดตำแหน่งไว้: ล่างกลาง → มุมล่าง → มุมบน เลือกจุดแรกที่ไม่ทับข้อความ */
function freeSpot({ w, h, items }, measure) {
  const [bw, bh] = [QR_WIDTH, qrHeight(QR_WIDTH)];
  const taken = items.filter((i) => i.block).map((i) => (i.k === "text" ? { x: i.x, y: i.y - i.size * 0.8, w: measure(i.t, i.size, i.bold), h: i.size } : i));
  const overlap = (p) => taken.reduce((s, r) => s + Math.max(0, Math.min(p.x + bw, r.x + r.w) - Math.max(p.x, r.x)) * Math.max(0, Math.min(p.y + bh, r.y + r.h) - Math.max(p.y, r.y)), 0);
  const [edge, side] = [46, 84];
  const spots = [
    { x: (w - bw) / 2, y: h - edge - bh },
    { x: side, y: h - edge - bh },
    { x: w - side - bw, y: h - edge - bh },
    { x: w - side - bw, y: edge },
    { x: side, y: edge },
  ].map((p) => ({ ...p, hit: overlap(p) }));
  return spots.find((p) => !p.hit) ?? spots.sort((a, b) => a.hit - b.hit)[0];
}

function addQr(page, box, { panel, code }, measure) {
  const w = Math.max(box.w, QR_MIN);
  const h = qrHeight(w);
  const x = Math.min(box.x, page.w - w);
  const y = Math.min(box.y, page.h - h);
  page.items.push({ k: "svg", svg: panel(w, h), x, y, w, h, block: "qr" });
  const line = (text, top, size, bold) => {
    const fit = fitSize(text, { size: (size * w) / QR_WIDTH, bold, width: w * 0.94, measure, min: 4 });
    addText(page.items, text, { x, y: y + top * h, w, size: fit, bold, color: "#1f1a24", align: "center", measure, lineHeight: 1, block: "qr" });
  };
  line("สแกนเพื่อตรวจสอบ", 0.735, 9.5, false);
  line(code, 0.855, 9.5, true);
  page.boxes.qr = { x, y, w, h };
}

/**
 * สร้างหน้าเกียรติบัตร 1 ใบ
 * assets: { measure, image: ภาพฟอร์ม { src, w, h } | null, logo: { src, w, h } | null, signs: { รหัสรายการ: { src, w, h } },
 *           qr: { panel(w, h) → svg, code: ข้อความรหัส } | null (มีเฉพาะเกียรติบัตรดีเด่น) }
 * boxes: กรอบของแต่ละรายการ ใช้ลากวางในหน้าออกแบบ (qr = ตำแหน่งที่ระบบวาง QR ให้)
 */
export function buildCertificate(t, data, { measure, image, logo, signs = {}, qr = null }) {
  const { w, h } = A4[t.orientation];
  const items = [];
  const boxes = {};
  if (t.background.kind === "image" && image) {
    let box = { x: 0, y: 0, w, h };
    if (t.background.fit === "contain" && image.w && image.h) {
      const s = Math.min(w / image.w, h / image.h);
      box = { x: (w - image.w * s) / 2, y: (h - image.h * s) / 2, w: image.w * s, h: image.h * s };
    }
    items.push({ k: "image", src: image.src, ...box });
  } else {
    items.push({ k: "svg", svg: builtinForm(t.background.key, t.orientation), x: 0, y: 0, w, h });
  }
  for (const b of t.blocks) {
    if (!b.visible || b.kind === "qr") continue;
    if (b.kind === "logo") {
      const lh = logo ? (b.w * logo.h) / logo.w : b.w;
      if (logo) items.push({ k: "image", src: logo.src, x: b.x, y: b.y, w: b.w, h: lh, block: b.id });
      boxes[b.id] = { x: b.x, y: b.y, w: b.w, h: lh };
      continue;
    }
    if (b.kind === "sign") {
      const img = signs[b.id];
      const sh = img ? (b.w * img.h) / img.w : b.w * 0.4;
      if (img) items.push({ k: "image", src: img.src, x: b.x, y: b.y, w: b.w, h: sh, block: b.id });
      boxes[b.id] = { x: b.x, y: b.y, w: b.w, h: sh };
      continue;
    }
    let text = fillText(b.text, data);
    if (t.thaiDigits) text = thaiDigits(text);
    const size = b.fit ? fitSize(text.replace(/\n/g, " "), { size: b.size, bold: b.bold, width: b.w, measure }) : b.size;
    // ชื่อที่ถูกย่อยังอยู่บนเส้นฐานเดิม
    const drop = b.fit ? (b.size - size) * 0.844 : 0;
    const bottom = addText(items, text, { x: b.x, y: b.y + drop, w: b.w, size, bold: b.bold, color: b.color, align: b.align, measure, lineHeight: LINE * 0.94, block: b.id });
    boxes[b.id] = { x: b.x, y: b.y, w: b.w, h: Math.max(bottom - b.y, b.size) };
  }
  const page = { w, h, items, boxes };
  if (qr) {
    // QR ปิดไม่ได้และวาดทับทุกอย่าง: เกียรติบัตรดีเด่นทุกใบต้องตรวจสอบได้
    const b = t.blocks.find((x) => x.kind === "qr");
    addQr(page, b ?? { ...freeSpot(page, measure), w: QR_WIDTH }, qr, measure);
    if (b) boxes[b.id] = boxes.qr;
  }
  return page;
}
