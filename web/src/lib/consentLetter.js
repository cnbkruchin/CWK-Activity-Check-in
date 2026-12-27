// หนังสือขออนุญาตผู้ปกครองจัดเก็บข้อมูลใบหน้า: หน้า 1 บันทึกข้อความ หน้า 2 แบบแสดงความยินยอม
// รูปแบบตามคำอธิบายการพิมพ์หนังสือราชการ (ระเบียบสำนักนายกรัฐมนตรีว่าด้วยงานสารบรรณ พ.ศ. 2526):
// ขอบซ้าย 3 ซม. ขอบขวา 2 ซม. ครุฑสูง 1.5 ซม. "บันทึกข้อความ" ตัวหนา 29 พอยท์ หัวข้อตัวหนา 20 พอยท์ เนื้อความ 16 พอยท์ ย่อหน้า 2.5 ซม.
import { A4, CM, fitSize, layoutLines, LINE, ASCENT, thaiDigits } from "./paper.js";
import { classLabelFull, formalName } from "./labels.js";
import { thaiDateFormal } from "./time.js";

/** ตราครุฑมุมบนซ้ายของบันทึกข้อความ สูง 1.5 ซม. */
export const KRUT = { x: 3 * CM, y: 1.5 * CM, h: 1.5 * CM };
const { w: PAGE_W, h: PAGE_H } = A4.portrait;
const LEFT = 3 * CM;
const RIGHT = PAGE_W - 2 * CM;
const TOP = 1.5 * CM;
const BOTTOM = PAGE_H - 2 * CM;
const WIDTH = RIGHT - LEFT;
const INDENT = 2.5 * CM;
const BODY = 16;
const DOTS = [0.7, 2.1];
/** ลายเซ็นผู้ลงนาม: ย่อให้พอดีกรอบนี้ วางเหนือชื่อ (ทับหัวตัวอักษรของชื่อเล็กน้อยแบบลงนามจริง) */
export const SIGN = { w: 5 * CM, h: 1.5 * CM, overlap: 5 };

export const DEFAULT_LETTER = {
  department: "งานกิจการนักเรียน โรงเรียนจุนวิทยาคม อำเภอจุน จังหวัดพะเยา",
  phone: "",
  docNo: "",
  date: "",
  subject: "ขออนุญาตจัดเก็บและใช้ข้อมูลใบหน้าของนักเรียนเพื่อบันทึกการเข้าร่วมกิจกรรม",
  opening:
    "ด้วยโรงเรียนจุนวิทยาคม โดยงานกิจการนักเรียน ใช้ระบบบันทึกการเข้าร่วมกิจกรรมของนักเรียน ซึ่งนักเรียนสามารถยืนยันตัวตนด้วยใบหน้าผ่านโทรศัพท์ของตนเองหรือเครื่อง iPad ของโรงเรียน ข้อมูลใบหน้าเป็นข้อมูลชีวภาพที่ต้องได้รับความยินยอมโดยชัดแจ้งตามมาตรา 26 และกรณีนักเรียนเป็นผู้เยาว์ต้องได้รับความยินยอมจากผู้ใช้อำนาจปกครองด้วยตามมาตรา 20 แห่งพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562",
  closing: "จึงเรียนมาเพื่อโปรดพิจารณา และขอความอนุเคราะห์กรอกแบบแสดงความยินยอมที่แนบมาพร้อมนี้ ส่งคืนครูที่ปรึกษา ทั้งนี้ การไม่ให้ความยินยอมไม่มีผลกระทบต่อสิทธิ์ใด ๆ ของนักเรียน",
  signerName: "",
  signerPosition: "ผู้อำนวยการโรงเรียนจุนวิทยาคม",
  thaiDigits: true,
};

/** แยกข้อความความยินยอมในหน้าตั้งค่าเป็นย่อหน้านำและรายการที่ 1, 2, 3 … */
export function parseConsentText(text) {
  const intro = [];
  const items = [];
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^([0-9๐-๙]+)[.)]\s*(.*)$/);
    if (m) {
      const i = m[2].indexOf(":");
      const head = i > 0 && i <= 60;
      items.push({ no: m[1], head: head ? m[2].slice(0, i).trim() : "", text: head ? m[2].slice(i + 1).trim() : m[2] });
    } else if (items.length) items[items.length - 1].text += ` ${line}`;
    else intro.push(line);
  }
  return { intro: intro.join(" "), items };
}

/** ผู้วาดหน้ากระดาษ 1 หน้า: ข้อความ เส้นประ ช่องกรอก และช่องทำเครื่องหมาย */
function sheet(measure, num) {
  const items = [];
  const put = (t, x, y, { size = BODY, bold = false, color = "#000000" } = {}) => t.trim() && items.push({ k: "text", t, x, y, size, bold, color });
  const width = (t, size = BODY, bold = false) => measure(num(t), size, bold);
  return {
    items,
    text: (t, x, y, o = {}) => put(num(t), x, y, o),
    center: (t, cx, y, o = {}) => put(num(t), cx - width(t, o.size, o.bold) / 2, y, o),
    dots: (x, x2, y) => x2 > x && items.push({ k: "line", x, x2, y, lw: 0.7, dash: DOTS }),
    line: (x, x2, y) => items.push({ k: "line", x, x2, y, lw: 0.5 }),
    box: (x, y) => items.push({ k: "rect", x, y: y - 10.5, w: 11.5, h: 11.5, lw: 0.9 }),
    width,
    /** บรรทัดแบบฟอร์ม: ข้อความสลับช่องกรอก { v: ค่าที่เติมให้, flex } ช่องกรอกแบ่งที่เหลือตามสัดส่วน */
    form(y, segs, { x = LEFT, x2 = RIGHT } = {}) {
      const gap = 4;
      const fixed = segs.reduce((s, g) => s + (typeof g === "string" ? width(g) : 0), 0) + gap * (segs.length - 1);
      const flex = segs.reduce((s, g) => s + (typeof g === "string" ? 0 : g.flex ?? 1), 0);
      const unit = flex ? Math.max(0, x2 - x - fixed) / flex : 0;
      for (const g of segs) {
        if (typeof g === "string") {
          put(num(g), x, y);
          x += width(g) + gap;
          continue;
        }
        const w = unit * (g.flex ?? 1);
        this.dots(x, x + w, y + 3);
        if (g.v) {
          const size = fitSize(num(g.v), { size: BODY, bold: false, width: w - 4, measure });
          put(num(g.v), x + (w - measure(num(g.v), size, false)) / 2, y, { size });
        }
        x += w + gap;
      }
    },
  };
}

function memoPages({ letter, consent, student, date }, { measure, garuda, signature }, lh) {
  const num = letter.thaiDigits ? thaiDigits : (s) => String(s);
  const pages = [];
  let s;
  let y; // ขอบบนของบรรทัดถัดไป
  const newPage = () => {
    s = sheet(measure, num);
    pages.push({ w: PAGE_W, h: PAGE_H, items: s.items });
    y = TOP;
    if (pages.length > 1) {
      s.center(`- ${pages.length} -`, LEFT + WIDTH / 2, y + ASCENT * BODY);
      y += BODY * LINE * 2;
    }
  };
  const step = BODY * lh;
  const paragraph = (runs, { firstIndent = INDENT, before = 6 * (lh / LINE) } = {}) => {
    y += before;
    const list = runs.map((r) => ({ ...r, t: num(r.t) }));
    for (const line of layoutLines(list, { size: BODY, width: WIDTH, measure, firstIndent, justify: true })) {
      if (y + step > BOTTOM) newPage();
      for (const p of line.parts) s.items.push({ k: "text", t: p.t, x: LEFT + p.x, y: y + ASCENT * BODY, size: BODY, bold: p.bold, color: "#000000" });
      y += step;
    }
  };

  newPage();
  const krutH = KRUT.h;
  if (garuda) s.items.push({ k: "image", src: garuda.src, x: KRUT.x, y: KRUT.y, w: (krutH * garuda.w) / garuda.h, h: krutH });
  s.center("บันทึกข้อความ", LEFT + WIDTH / 2, TOP + krutH - 7, { size: 29, bold: true });

  // หัวข้อ: ป้ายตัวหนา 20 พอยท์ ค่าที่กรอก 16 พอยท์ บนเส้นประถึงขอบขวา
  const head = (label, value, base, x, x2) => {
    s.text(label, x, base, { size: 20, bold: true });
    const from = x + s.width(label, 20, true) + 6;
    const lines = value ? layoutLines(num(value), { size: BODY, width: x2 - x, measure, firstIndent: from - x + 4 }) : [{ parts: [] }];
    lines.forEach((l, i) => {
      s.dots(i ? x : from, x2, base + 4 + i * 23);
      for (const p of l.parts) s.items.push({ k: "text", t: p.t, x: x + p.x, y: base + i * 23, size: BODY, bold: false, color: "#000000" });
    });
    return base + (lines.length - 1) * 23;
  };
  const mid = LEFT + WIDTH / 2;
  let base = TOP + krutH + 25;
  base = head("ส่วนราชการ", [letter.department, letter.phone && `โทร. ${letter.phone}`].filter(Boolean).join("  "), base, LEFT, RIGHT) + 25;
  head("ที่", letter.docNo, base, LEFT, mid - 6);
  base = head("วันที่", thaiDateFormal(date), base, mid, RIGHT) + 25;
  base = head("เรื่อง", letter.subject, base, LEFT, RIGHT);
  y = base + 10;

  paragraph([{ t: `เรียน  ผู้ปกครอง${student ? `ของ${formalName(student.fullName)}` : "นักเรียน"}` }], { firstIndent: 0 });
  paragraph([{ t: letter.opening }]);
  const { intro, items } = parseConsentText(consent.text);
  if (intro) paragraph([{ t: intro }]);
  for (const it of items) paragraph([{ t: `${it.no}. ` }, ...(it.head ? [{ t: `${it.head}  `, bold: true }] : []), { t: it.text }], { before: 0 });
  paragraph([{ t: letter.closing }]);

  // ลายมือชื่อเริ่มจากกึ่งกลางหน้า และไม่แยกหน้ากัน
  const name = letter.signerName ? `(${letter.signerName})` : `(${".".repeat(52)})`;
  const position = String(letter.signerPosition).split("\n");
  const gap = signature ? SIGN.h - SIGN.overlap + 4 : 36;
  if (y + gap + step * (1 + position.length) > BOTTOM) newPage();
  // ชื่อหรือตำแหน่งที่ยาวเลื่อนกึ่งกลางเข้ามา ไม่ให้เลยขอบขวา
  const cx = Math.max(LEFT + WIDTH / 2, Math.min(LEFT + WIDTH * 0.72, RIGHT - Math.max(...[name, ...position].map((t) => s.width(t))) / 2));
  y += gap;
  if (signature) {
    const k = Math.min(SIGN.w / signature.w, SIGN.h / signature.h);
    const [w, h] = [signature.w * k, signature.h * k];
    s.items.push({ k: "image", src: signature.src, x: cx - w / 2, y: y + SIGN.overlap - h, w, h });
  }
  s.center(name, cx, y + ASCENT * BODY);
  y += step;
  for (const line of position) {
    s.center(line, cx, y + ASCENT * BODY);
    y += step;
  }
  return pages;
}

function replyPage({ letter, consent, student, schoolName }, { measure }) {
  const num = letter.thaiDigits ? thaiDigits : (t) => String(t);
  const s = sheet(measure, num);
  const cx = LEFT + WIDTH / 2;
  const row = 25;
  let y = TOP + 26;
  s.center("แบบแสดงความยินยอมของผู้ปกครอง", cx, y, { size: 20, bold: true });
  y += 22;
  s.center("ในการจัดเก็บและใช้ข้อมูลใบหน้าของนักเรียน", cx, y, { size: 18, bold: true });
  y += 22;
  s.center(schoolName, cx, y);
  y += 30;
  s.form(y, ["วันที่", { flex: 1 }, "เดือน", { flex: 2.4 }, "พ.ศ.", { flex: 1.2 }], { x: cx });
  y += row + 6;
  s.form(y, ["ข้าพเจ้า (นาย/นาง/นางสาว)", { flex: 1 }], { x: LEFT + INDENT });
  y += row;
  s.form(y, ["เกี่ยวข้องเป็น", { flex: 1 }, "ของนักเรียนชื่อ", { v: student && formalName(student.fullName), flex: 1.9 }]);
  y += row;
  s.form(y, ["ชั้น", { v: student && classLabelFull(student.classId), flex: 2.6 }, "เลขที่", { v: student && String(student.number ?? ""), flex: 0.8 }, "รหัสประจำตัวนักเรียน", { v: student?.studentId, flex: 1.4 }]);
  y += row;
  s.form(y, ["หมายเลขโทรศัพท์ของผู้ปกครองที่ติดต่อได้", { flex: 1 }]);
  y += row + 2;

  const para = (runs, o = {}) => {
    const x = o.x ?? LEFT;
    for (const line of layoutLines(runs.map((r) => ({ ...r, t: num(r.t) })), { size: BODY, width: RIGHT - x, measure, firstIndent: o.firstIndent ?? 0, justify: true })) {
      for (const p of line.parts) s.items.push({ k: "text", t: p.t, x: x + p.x, y, size: BODY, bold: p.bold, color: "#000000" });
      y += BODY * LINE;
    }
  };
  para(
    [{ t: `ได้อ่านและเข้าใจวัตถุประสงค์ ข้อมูลที่จัดเก็บ ระยะเวลาเก็บ ผู้เข้าถึงข้อมูล และสิทธิ์ของนักเรียนและผู้ปกครองตามหนังสือที่แนบ (ข้อความความยินยอมฉบับที่ ${consent.version ?? "1.0"}) แล้ว จึงขอแสดงความประสงค์ ดังนี้ (ทำเครื่องหมายในช่องเดียว)` }],
    { firstIndent: INDENT },
  );
  y += 8;
  for (const [head, text] of [
    ["ยินยอม", "ให้โรงเรียนจัดเก็บและใช้ข้อมูลใบหน้าของนักเรียนเพื่อยืนยันตัวตนในการบันทึกการเข้าร่วมกิจกรรมของโรงเรียน"],
    ["ไม่ยินยอม", "นักเรียนใช้บัตร QR ในการบันทึกการเข้าร่วมกิจกรรมแทน โดยไม่เสียสิทธิ์ใด ๆ"],
  ]) {
    s.box(LEFT + INDENT - 20, y);
    para([{ t: `${head}  `, bold: true }, { t: text }], { x: LEFT + INDENT });
    y += 6;
  }
  y += 2;
  para([{ t: "ข้าพเจ้าทราบว่าสามารถถอนความยินยอมได้ทุกเมื่อผ่านแอปของนักเรียน หรือแจ้งงานกิจการนักเรียน และโรงเรียนจะลบข้อมูลใบหน้าของนักเรียน" }], { firstIndent: INDENT });

  const sign = (x, x2, who, name) => {
    s.form(y, ["ลงชื่อ", { flex: 1 }, who], { x, x2 });
    const from = x + s.width("ลงชื่อ") + 4;
    const to = x2 - s.width(who) - 4;
    s.form(y + 22, ["(", { v: name, flex: 1 }, ")"], { x: from, x2: to });
  };
  y += 34;
  const half = (WIDTH - 16) / 2;
  sign(LEFT, LEFT + half, "ผู้ปกครอง");
  sign(RIGHT - half, RIGHT, "นักเรียน", student && formalName(student.fullName));

  y += 58;
  s.line(LEFT, RIGHT, y);
  y += 24;
  s.text("สำหรับครูที่ปรึกษา", LEFT, y, { bold: true });
  y += row;
  s.box(LEFT, y);
  s.form(y, ["ได้รับแบบแสดงความยินยอมแล้ว เมื่อวันที่", { flex: 1 }], { x: LEFT + 20 });
  y += 40;
  sign(RIGHT - half - 20, RIGHT, "ครูที่ปรึกษา");
  return { w: PAGE_W, h: PAGE_H, items: s.items };
}

/**
 * สร้างหนังสือ 1 ชุด (บันทึกข้อความ + แบบแสดงความยินยอม)
 * student = null → ฟอร์มเปล่าให้กรอกด้วยมือ
 */
export function buildConsentLetter(input, assets) {
  // ให้บันทึกข้อความจบใน 1 หน้าถ้าลดระยะบรรทัดเล็กน้อยแล้วพอดี มิฉะนั้นใช้ระยะปกติและต่อหน้า 2
  let memo = null;
  for (const lh of [LINE, 1.25, 1.2, 1.15]) {
    const pages = memoPages(input, assets, lh);
    if (pages.length === 1) {
      memo = pages;
      break;
    }
  }
  return [...(memo ?? memoPages(input, assets, LINE)), replyPage(input, assets)];
}
