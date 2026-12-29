// บันทึกข้อความขออนุญาตจัดกิจกรรม: ครูลงนามเสนอผู้อำนวยการ มีช่องความเห็นงานกิจการนักเรียนและคำสั่งผู้อำนวยการ
import { ASCENT } from "./paper.js";
import { BODY, fitMemo, LEFT, RIGHT, startMemo, WIDTH } from "./memo.js";
import { needsText } from "./activityRequest.js";
import { hm, thaiDateFormal, toMs } from "./time.js";

const DAYS = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const dayName = (v) => DAYS[new Date(toMs(v) + 7 * 3_600_000).getUTCDay()];
const clock = (v) => hm(v).replace(":", ".");

/** "ภาษาไทย" → "กลุ่มสาระการเรียนรู้ภาษาไทย" · ที่ระบุชนิดมาแล้วใช้ตามเดิม */
export const departmentText = (d) => {
  const t = String(d ?? "").trim();
  return !t || /^(กลุ่ม|งาน|ฝ่าย|หมวด|แผนก)/.test(t) ? t : `กลุ่มสาระการเรียนรู้${t}`;
};
const purpose = (t) => (/^(เพื่อ|1[.)]|๑[.)])/.test(t) ? t : `เพื่อ${t}`);

/** letter = ค่าจากหนังสือขออนุญาตผู้ปกครอง (ชื่อและตำแหน่งผู้อำนวยการ เลขไทย) */
export function buildRequestMemo({ request: r, letter, school, date }, assets) {
  const { measure } = assets;
  const dept = departmentText(r.department);
  const director = String(letter.signerPosition).split("\n");
  const people = r.coTeacherNames ?? [];
  const facts = [
    ["วันและเวลา", `วัน${dayName(r.start)}ที่ ${thaiDateFormal(r.start, { withEra: true })} เวลา ${clock(r.start)}–${clock(r.end)} น.`],
    ["สถานที่", r.locationName],
    ["นักเรียนที่เข้าร่วม", `${r.targetLabel} จำนวน ${r.targetCount} คน`],
    people.length && ["ครูผู้ร่วมจัด", people.join(", ")],
    needsText(r) && ["ขอให้งานกิจการนักเรียนเตรียม", needsText(r)],
    r.exceptionReason && ["เหตุผลเพิ่มเติม", r.exceptionReason],
  ].filter(Boolean);

  return fitMemo((lh) => {
    const m = startMemo(
      { department: [dept, school.name, school.address].filter(Boolean).join(" "), subject: `ขออนุญาตจัดกิจกรรม “${r.name}”`, date, thaiDigits: letter.thaiDigits },
      assets,
      lh,
    );
    m.paragraph([{ t: `เรียน  ${director[0]}` }], { firstIndent: 0 });
    m.paragraph([{ t: `ด้วยข้าพเจ้า ${r.teacherName}${r.position ? ` ตำแหน่ง ${r.position}` : ""}${dept ? ` ${dept}` : ""} มีความประสงค์ขออนุญาตจัดกิจกรรม “${r.name}” ${purpose(r.objective)} โดยมีรายละเอียดดังนี้` }]);
    facts.forEach(([head, text], i) => m.paragraph([{ t: `${i + 1}. ` }, { t: `${head}  `, bold: true }, { t: text }], { before: 0 }));
    m.paragraph([{ t: "จึงเรียนมาเพื่อโปรดพิจารณาอนุญาต และมอบหมายงานกิจการนักเรียนเปิดระบบบันทึกการเข้าร่วมกิจกรรมให้" }]);

    // ลงชื่อผู้ขอ ความเห็น และคำสั่ง อยู่หน้าเดียวกัน
    const boxH = 186;
    m.need(40 + m.step * 2 + 14 + boxH);
    const { s } = m;
    const cx = Math.min(LEFT + WIDTH * 0.72, RIGHT - Math.max(measure(`(${r.teacherName})`, BODY, false), 170) / 2);
    m.y += 34;
    const line = (t, x, y) => s.center(t, x, y + ASCENT * BODY);
    s.form(m.y + ASCENT * BODY - 6, ["ลงชื่อ", { flex: 1 }, "ผู้ขออนุญาต"], { x: cx - 118, x2: Math.min(RIGHT, cx + 118) });
    m.y += m.step;
    line(`(${r.teacherName})`, cx, m.y);
    m.y += m.step + 14;

    const gap = 14;
    const w = (WIDTH - gap) / 2;
    const box = (x, title, body) => {
      s.items.push({ k: "rect", x, y: m.y, w, h: boxH, lw: 0.7 });
      s.text(title, x + 10, m.y + 20, { bold: true });
      body(x + 10, x + w - 10);
    };
    const sign = (x, x2, name, position) => {
      const mid = (x + x2) / 2;
      const y = m.y + boxH - 34 - (position.length - 1) * 17;
      s.form(y - 36, ["ลงชื่อ", { flex: 1 }], { x, x2 });
      s.form(y - 17, ["(", { v: name, flex: 1 }, ")"], { x, x2 });
      position.forEach((p, i) => {
        const size = Math.min(BODY, (BODY * (x2 - x)) / Math.max(1, measure(p, BODY, false)));
        s.center(p, mid, y + 2 + i * 17, { size });
      });
      s.form(y + 2 + position.length * 17, ["วันที่", { flex: 1 }], { x: x + 30, x2: x2 - 30 });
    };
    box(LEFT, "ความเห็นของงานกิจการนักเรียน", (x, x2) => {
      for (const dy of [46, 68]) s.dots(x, x2, m.y + dy);
      sign(x, x2, "", ["หัวหน้างานกิจการนักเรียน"]);
    });
    box(LEFT + w + gap, "คำสั่ง", (x, x2) => {
      s.box(x, m.y + 44);
      s.text("อนุญาต", x + 18, m.y + 44);
      s.box(x, m.y + 66);
      s.form(m.y + 66, ["ไม่อนุญาต เพราะ", { flex: 1 }], { x: x + 18, x2 });
      sign(x, x2, letter.signerName, director);
    });
    m.y += boxH;
    return m.pages;
  });
}
