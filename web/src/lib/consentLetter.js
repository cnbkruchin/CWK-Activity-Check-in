// หนังสือขออนุญาตผู้ปกครองจัดเก็บข้อมูลใบหน้า: หน้า 1 บันทึกข้อความ หน้า 2 แบบแสดงความยินยอม
import { ASCENT, CM, layoutLines, LINE, thaiDigits } from "./paper.js";
import { classLabelFull, formalName } from "./labels.js";
import { BODY, fitMemo, INDENT, KRUT, LEFT, PAGE_H, PAGE_W, RIGHT, sheet, startMemo, TOP, WIDTH } from "./memo.js";

export { KRUT };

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

function memoPages({ letter, consent, student, date }, { measure, garuda, signature }, lh) {
  const m = startMemo({ ...letter, date }, { measure, garuda }, lh);
  m.paragraph([{ t: `เรียน  ผู้ปกครอง${student ? `ของ${formalName(student.fullName)}` : "นักเรียน"}` }], { firstIndent: 0 });
  m.paragraph([{ t: letter.opening }]);
  const { intro, items } = parseConsentText(consent.text);
  if (intro) m.paragraph([{ t: intro }]);
  for (const it of items) m.paragraph([{ t: `${it.no}. ` }, ...(it.head ? [{ t: `${it.head}  `, bold: true }] : []), { t: it.text }], { before: 0 });
  m.paragraph([{ t: letter.closing }]);

  // ลายมือชื่อเริ่มจากกึ่งกลางหน้า และไม่แยกหน้ากัน
  const name = letter.signerName ? `(${letter.signerName})` : `(${".".repeat(52)})`;
  const position = String(letter.signerPosition).split("\n");
  const gap = signature ? SIGN.h - SIGN.overlap + 4 : 36;
  m.need(gap + m.step * (1 + position.length));
  const { s } = m;
  // ชื่อหรือตำแหน่งที่ยาวเลื่อนกึ่งกลางเข้ามา ไม่ให้เลยขอบขวา
  const cx = Math.max(LEFT + WIDTH / 2, Math.min(LEFT + WIDTH * 0.72, RIGHT - Math.max(...[name, ...position].map((t) => s.width(t))) / 2));
  m.y += gap;
  if (signature) {
    const k = Math.min(SIGN.w / signature.w, SIGN.h / signature.h);
    const [w, h] = [signature.w * k, signature.h * k];
    s.items.push({ k: "image", src: signature.src, x: cx - w / 2, y: m.y + SIGN.overlap - h, w, h });
  }
  s.center(name, cx, m.y + ASCENT * BODY);
  m.y += m.step;
  for (const line of position) {
    s.center(line, cx, m.y + ASCENT * BODY);
    m.y += m.step;
  }
  return m.pages;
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
  return [...fitMemo((lh) => memoPages(input, assets, lh)), replyPage(input, assets)];
}
