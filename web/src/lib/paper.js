// ตัวจัดหน้ากระดาษที่ใช้ร่วมกันระหว่างภาพตัวอย่างบนจอ (SVG) และไฟล์ PDF
// ทุกข้อความถูกคำนวณตำแหน่งไว้แล้วทีละบรรทัด สิ่งที่เห็นบนจอจึงตรงกับสิ่งที่พิมพ์
// หน่วยทั้งหมดเป็นพอยท์ (1/72 นิ้ว) จุด (0,0) อยู่มุมบนซ้าย ค่า y ของข้อความคือเส้นฐานตัวอักษร

export const CM = 72 / 2.54;
export const A4 = { landscape: { w: 841.89, h: 595.28 }, portrait: { w: 595.28, h: 841.89 } };
/** ฟอนต์ TH Sarabun New: ความสูงเหนือเส้นฐาน และระยะบรรทัดปกติ (Single) ต่อขนาดตัวอักษร */
export const ASCENT = 0.844;
export const LINE = 1.301;

export const thaiDigits = (s) => String(s ?? "").replace(/[0-9]/g, (c) => String.fromCharCode(0x0e50 + Number(c)));

let segmenter;
function thaiWords(text) {
  if (segmenter === undefined) {
    segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "word" }) : null;
  }
  // เบราว์เซอร์เก่าที่ตัดคำไทยไม่ได้: ตัดบรรทัดที่ช่องว่างแทน
  return segmenter ? [...segmenter.segment(text)].map((x) => x.segment) : text.split(/(\s+)/).filter(Boolean);
}

const OPENING = /^[("“‘[{<]+$/;
// ห้ามขึ้นบรรทัดใหม่ด้วยเครื่องหมายปิด ไม้ยมก ไปยาล หรือสระ/วรรณยุกต์ที่ต้องเกาะตัวหน้า
const CLOSING = /^(?:[)"”’\]}>,.:;!?%/-]|[ๆฯะาำๅ]|[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E])+$/;

/** แยกข้อความเป็นหน่วยที่ตัดบรรทัดได้: [{ t, space }] */
export function breakUnits(text) {
  const out = [];
  let glue = "";
  for (const seg of thaiWords(text)) {
    if (/^\s+$/.test(seg)) {
      if (glue) {
        glue += seg;
        continue;
      }
      out.push({ t: seg, space: true });
      continue;
    }
    if (OPENING.test(seg)) {
      glue += seg;
      continue;
    }
    const last = out[out.length - 1];
    if (!glue && CLOSING.test(seg) && last) {
      // "ใด ๆ": ไม้ยมกอยู่บรรทัดเดียวกับคำหน้าพร้อมช่องว่าง
      if (last.space && /^ๆ/.test(seg) && out.length > 1) {
        out.pop();
        out[out.length - 1].t += last.t + seg;
      } else if (last.space) out.push({ t: seg, space: false });
      else last.t += seg;
      continue;
    }
    // ตัวเลข วันที่ และคำที่ติดกับเครื่องหมาย / หรือ - (เช่น 1/3, 2569-2) ไม่แยกบรรทัด
    if (!glue && last && !last.space && /[/\-.][0-9๐-๙]*$/.test(last.t) && /^[0-9๐-๙]/.test(seg)) {
      last.t += seg;
      continue;
    }
    out.push({ t: glue + seg, space: false });
    glue = "";
  }
  if (glue) out.push({ t: glue, space: false });
  return out;
}

/** แยกเป็นตัวอักษรที่กินที่ (สระบน/ล่าง วรรณยุกต์ และสระอำ อยู่กับพยัญชนะ) */
const clusters = (t) => t.match(/[\s\S][\u0E31\u0E33-\u0E3A\u0E47-\u0E4E]*/gu) ?? [t];

/** ตัดคำที่ยาวเกินบรรทัดทีละตัวอักษร โดยไม่แยกสระ/วรรณยุกต์ออกจากพยัญชนะ */
function splitLong(unit, width, w) {
  const parts = [];
  let cur = "";
  for (const c of clusters(unit.t)) {
    if (cur && w(cur + c) > width) {
      parts.push(cur);
      cur = "";
    }
    cur += c;
  }
  if (cur) parts.push(cur);
  return parts.map((t) => ({ ...unit, t }));
}

/**
 * จัดข้อความลงบรรทัด
 * runs: ข้อความ หรือ [{ t, bold }] · measure(text, size, bold) → ความกว้าง
 * คืน [{ parts: [{ x, t, bold }], width }] ค่า x นับจากขอบซ้ายของกรอบ
 */
export function layoutLines(runs, { size, bold = false, width, measure, align = "left", firstIndent = 0, justify = false }) {
  const list = (Array.isArray(runs) ? runs : [{ t: String(runs ?? ""), bold }]).map((r) => ({ bold, ...r }));
  const units = list.flatMap((r) => breakUnits(r.t).map((u) => ({ ...u, bold: !!r.bold })));
  const w = (u) => measure(u.t, size, u.bold);
  const lines = [];
  let cur = [];
  let used = 0;
  const room = () => width - (lines.length ? 0 : firstIndent);
  const flush = (last) => {
    while (cur.length && cur[cur.length - 1].space) used -= cur.pop().w;
    lines.push({ units: cur, used, indent: lines.length ? 0 : firstIndent, last });
    cur = [];
    used = 0;
  };
  const queue = [...units];
  while (queue.length) {
    const u = queue.shift();
    u.w ??= w(u);
    if (used + u.w > room() + 0.01 && !u.space) {
      if (cur.some((x) => !x.space)) {
        flush(false);
        queue.unshift(u);
        continue;
      }
      if (u.w > room()) {
        const parts = splitLong(u, room(), (t) => measure(t, size, u.bold));
        if (parts.length > 1) {
          queue.unshift(...parts);
          continue;
        }
      }
    }
    if (u.space && !cur.length && lines.length) continue; // ไม่ขึ้นบรรทัดใหม่ด้วยช่องว่าง
    cur.push(u);
    used += u.w;
  }
  flush(true);

  return lines.map((l) => {
    const free = width - l.indent - l.used;
    // กระจายแบบไทย: เฉลี่ยช่องไฟทุกตัวอักษร ช่องว่างรับมากกว่า ถ้าต้องถ่างมากเกินไปให้ชิดซ้ายตามปกติ
    // วางทีละตัวอักษรเอง เพราะ letter-spacing ทำให้วรรณยุกต์ของฟอนต์เลื่อนจากตำแหน่ง
    const share = (u) => (u.space ? 4 * u.t.length : clusters(u.t).length);
    const gap = free / Math.max(1, l.units.reduce((s, u) => s + share(u), 0) - 1);
    const add = justify && !l.last && gap <= size * 0.08 ? gap : 0;
    let x = l.indent + (align === "center" ? free / 2 : align === "right" ? free : 0);
    const parts = [];
    for (const u of l.units) {
      const prev = parts[parts.length - 1];
      if (add && !u.space) {
        let before = "";
        clusters(u.t).forEach((c, i) => {
          parts.push({ x: x + measure(before, size, u.bold) + add * i, t: c, bold: u.bold });
          before += c;
        });
      } else if (!add && prev && prev.bold === u.bold) prev.t += u.t;
      else if (!add) parts.push({ x, t: u.t, bold: u.bold });
      x += u.w + add * share(u);
    }
    return { parts, width: l.used };
  });
}

/** เพิ่มข้อความหลายบรรทัดลงหน้า คืนค่า y ใต้บรรทัดสุดท้าย (y เข้า = ขอบบนของบรรทัดแรก) */
export function addText(items, text, { x, y, w, size, bold = false, color = "#000000", align = "left", lineHeight = LINE, measure, firstIndent = 0, justify = false, block }) {
  const paragraphs = Array.isArray(text) ? [text] : String(text ?? "").split("\n");
  for (const p of paragraphs) {
    for (const line of layoutLines(p, { size, bold, width: w, measure, align, firstIndent, justify })) {
      for (const part of line.parts) if (part.t.trim()) items.push({ k: "text", x: x + part.x, y: y + ASCENT * size, t: part.t, size, bold: part.bold, color, block });
      y += size * lineHeight;
    }
  }
  return y;
}

/** ลดขนาดตัวอักษรจนข้อความอยู่ในบรรทัดเดียว (ชื่อ-สกุลที่ยาว) */
export function fitSize(text, { size, bold, width, measure, min = 10 }) {
  const w = measure(text, size, bold);
  return w <= width ? size : Math.max(min, Math.floor(((size * width) / w) * 10) / 10);
}

// ---------------- วัดความกว้างตัวอักษรในเบราว์เซอร์ ----------------

export const PAPER_FONT = "CWK Sarabun";
let fontsP = null;

/** โหลดฟอนต์ TH Sarabun New ให้หน้าเว็บ แล้วคืนฟังก์ชันวัดความกว้างข้อความ */
export function loadPaperFont() {
  fontsP ??= (async () => {
    const face = async (file, weight) => {
      const f = new FontFace(PAPER_FONT, `url(${import.meta.env.BASE_URL}fonts/${file})`, { weight });
      document.fonts.add(await f.load());
    };
    await Promise.all([face("THSarabunNew-Regular.ttf", "400"), face("THSarabunNew-Bold.ttf", "700")]);
    const ctx = document.createElement("canvas").getContext("2d");
    const cache = new Map();
    return (text, size, bold) => {
      const key = `${bold ? 1 : 0}${text}`;
      let w = cache.get(key);
      if (w === undefined) {
        ctx.font = `${bold ? 700 : 400} 200px "${PAPER_FONT}"`;
        w = ctx.measureText(text).width / 200;
        if (cache.size > 20000) cache.clear();
        cache.set(key, w);
      }
      return w * size;
    };
  })().catch(() => {
    fontsP = null;
    throw new Error("โหลดฟอนต์ TH Sarabun New ไม่สำเร็จ กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่");
  });
  return fontsP;
}

// ---------------- แปลงเป็นเอกสาร pdfmake ----------------

export function toPdfContent(pages) {
  return pages.map((page, i) => ({
    stack: page.items.map((it) => {
      if (it.k === "text") return { text: it.t, fontSize: it.size, bold: !!it.bold, color: it.color, noWrap: true, preserveLeadingSpaces: true, absolutePosition: { x: it.x, y: it.y - ASCENT * it.size } };
      if (it.k === "image") return { image: it.src, width: it.w, height: it.h, absolutePosition: { x: it.x, y: it.y } };
      if (it.k === "svg") return { svg: it.svg, width: it.w, height: it.h, absolutePosition: { x: it.x, y: it.y } };
      const shape =
        it.k === "rect"
          ? { type: "rect", x: 0, y: 0, w: it.w, h: it.h, lineWidth: it.lw ?? 0.8, lineColor: it.stroke ?? "#000000" }
          : { type: "line", x1: 0, y1: 0, x2: it.x2 - it.x, y2: 0, lineWidth: it.lw ?? 0.6, lineColor: it.color ?? "#000000", ...(it.dash ? { dash: { length: it.dash[0], space: it.dash[1] } } : {}) };
      return { canvas: [shape], absolutePosition: { x: it.x, y: it.y } };
    }),
    ...(i ? { pageBreak: "before" } : {}),
  }));
}
