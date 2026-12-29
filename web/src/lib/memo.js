// หน้ากระดาษบันทึกข้อความ ใช้ร่วมกันทั้งหนังสือขออนุญาตผู้ปกครองและบันทึกข้อความขออนุญาตจัดกิจกรรม
// รูปแบบตามคำอธิบายการพิมพ์หนังสือราชการ (ระเบียบสำนักนายกรัฐมนตรีว่าด้วยงานสารบรรณ พ.ศ. 2526):
// ขอบซ้าย 3 ซม. ขอบขวา 2 ซม. ครุฑสูง 1.5 ซม. "บันทึกข้อความ" ตัวหนา 29 พอยท์ หัวข้อตัวหนา 20 พอยท์ เนื้อความ 16 พอยท์ ย่อหน้า 2.5 ซม.
import { A4, ASCENT, CM, fitSize, layoutLines, LINE, thaiDigits } from "./paper.js";
import { thaiDateFormal } from "./time.js";

/** ตราครุฑมุมบนซ้ายของบันทึกข้อความ สูง 1.5 ซม. */
export const KRUT = { x: 3 * CM, y: 1.5 * CM, h: 1.5 * CM };
export const { w: PAGE_W, h: PAGE_H } = A4.portrait;
export const LEFT = 3 * CM;
export const RIGHT = PAGE_W - 2 * CM;
export const TOP = 1.5 * CM;
export const BOTTOM = PAGE_H - 2 * CM;
export const WIDTH = RIGHT - LEFT;
export const INDENT = 2.5 * CM;
export const BODY = 16;
const DOTS = [0.7, 2.1];

/** ผู้วาดหน้ากระดาษ 1 หน้า: ข้อความ เส้นประ ช่องกรอก และช่องทำเครื่องหมาย */
export function sheet(measure, num) {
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

/**
 * เริ่มบันทึกข้อความ: ตราครุฑ หัวเรื่อง และตัวช่วยเขียนย่อหน้าที่ขึ้นหน้าใหม่ให้เอง
 * m.y = ขอบบนของบรรทัดถัดไป · m.s = หน้าปัจจุบัน
 */
export function startMemo({ department, phone, docNo, date, subject, thaiDigits: thai }, { measure, garuda }, lh = LINE) {
  const num = thai ? thaiDigits : (s) => String(s);
  const m = {
    pages: [],
    s: null,
    y: 0,
    step: BODY * lh,
    newPage() {
      m.s = sheet(measure, num);
      m.pages.push({ w: PAGE_W, h: PAGE_H, items: m.s.items });
      m.y = TOP;
      if (m.pages.length > 1) {
        m.s.center(`- ${m.pages.length} -`, LEFT + WIDTH / 2, m.y + ASCENT * BODY);
        m.y += BODY * LINE * 2;
      }
    },
    /** ขึ้นหน้าใหม่ถ้าเหลือที่ไม่พอ */
    need(h) {
      if (m.y + h > BOTTOM) m.newPage();
    },
    paragraph(runs, { firstIndent = INDENT, before = 6 * (lh / LINE) } = {}) {
      m.y += before;
      const list = runs.map((r) => ({ ...r, t: num(r.t) }));
      for (const line of layoutLines(list, { size: BODY, width: WIDTH, measure, firstIndent, justify: true })) {
        m.need(m.step);
        for (const p of line.parts) m.s.items.push({ k: "text", t: p.t, x: LEFT + p.x, y: m.y + ASCENT * BODY, size: BODY, bold: p.bold, color: "#000000" });
        m.y += m.step;
      }
    },
  };

  m.newPage();
  const { s } = m;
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
  base = head("ส่วนราชการ", [department, phone && `โทร. ${phone}`].filter(Boolean).join("  "), base, LEFT, RIGHT) + 25;
  head("ที่", docNo, base, LEFT, mid - 6);
  base = head("วันที่", thaiDateFormal(date), base, mid, RIGHT) + 25;
  base = head("เรื่อง", subject, base, LEFT, RIGHT);
  m.y = base + 10;
  return m;
}

/** ให้บันทึกข้อความจบใน 1 หน้าถ้าลดระยะบรรทัดเล็กน้อยแล้วพอดี มิฉะนั้นใช้ระยะปกติและต่อหน้า 2 */
export function fitMemo(build) {
  for (const lh of [LINE, 1.25, 1.2, 1.15]) {
    const pages = build(lh);
    if (pages.length === 1) return pages;
  }
  return build(LINE);
}
