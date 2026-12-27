// ทดสอบเกียรติบัตรและหนังสือขออนุญาตผู้ปกครอง โดยวัดตัวอักษรจากฟอนต์จริง (รันด้วย node --test)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { A4, CM, thaiDigits } from "../src/lib/paper.js";
import { BACKGROUNDS, buildCertificate, builtinForm, certificateData, defaultBlocks, defaultTemplate, fillText, rotateTemplate, sampleResult, unknownVariables } from "../src/lib/certificate.js";
import { formalName } from "../src/lib/labels.js";
import { buildConsentLetter, DEFAULT_LETTER, parseConsentText, SIGN } from "../src/lib/consentLetter.js";

const fontkit = createRequire(import.meta.url)("fontkit");
const font = (f) => fontkit.create(readFileSync(new URL(`../../functions/assets/fonts/THSarabunNew-${f}.ttf`, import.meta.url)));
const [regular, bold] = [font("Regular"), font("Bold")];
const cache = new Map();
export const measure = (t, size, b) => {
  const k = (b ? "1" : "0") + t;
  if (!cache.has(k)) cache.set(k, (b ? bold : regular).layout(t).advanceWidth / 1000);
  return cache.get(k) * size;
};
const right = (it) => it.x + measure(it.t, it.size, it.bold);
const texts = (page) => page.items.filter((i) => i.k === "text");
const joined = (page) => texts(page).map((i) => i.t).join("").replace(/\s/g, "");

const consent = {
  version: "1.0",
  text: ["โรงเรียนจุนวิทยาคม (งานกิจการนักเรียน) ขอความยินยอมเก็บและใช้ข้อมูลใบหน้าของนักเรียน ดังนี้", "1. วัตถุประสงค์: ใช้ยืนยันตัวตนเท่านั้น", "2. ข้อมูลที่เก็บ: ค่าตัวเลขลักษณะใบหน้า", "และภาพย่อ 1 ภาพ", "3. ติดต่อ: งานกิจการนักเรียน"].join("\n"),
};
const student = { studentId: "10001", fullName: "เด็กชายทดสอบ ระบบดี", classId: "m1-3", number: 7 };
const input = (o = {}) => ({ letter: DEFAULT_LETTER, consent, student, schoolName: "โรงเรียนจุนวิทยาคม", date: Date.parse("2026-12-27T03:00:00Z"), ...o });

test("เกียรติบัตร: เติมข้อมูลนักเรียน เลขไทย และอยู่ในหน้ากระดาษทั้งสองแนว", () => {
  for (const orientation of ["landscape", "portrait"]) {
    for (const key of Object.keys(BACKGROUNDS)) {
      const t = { ...defaultTemplate(), orientation, blocks: defaultBlocks(orientation), background: { kind: "builtin", key, fit: "stretch" } };
      const data = certificateData(sampleResult(true), { label: "ภาคเรียนที่ 2 ปีการศึกษา 2569" }, "2026-12-27T03:00:00Z", "โรงเรียนจุนวิทยาคม");
      const page = buildCertificate(t, data, { measure, image: null, logo: null });
      assert.deepEqual([page.w, page.h], [A4[orientation].w, A4[orientation].h]);
      for (const it of texts(page)) assert.ok(it.x >= 20 && right(it) <= page.w - 20 && it.y < page.h - 20, `${orientation} ${it.t}`);
      const all = joined(page);
      assert.match(all, /มัธยมศึกษาปีที่๑\/๓/);
      assert.match(all, /๒๗ธันวาคมพ\.ศ\.๒๕๖๙/);
      assert.doesNotMatch(all, /[0-9{}]/);
    }
  }
});

test("คำนำหน้าย่อพิมพ์เป็นคำเต็มในเอกสารทางการ", () => {
  assert.deepEqual(["ด.ช.สมชาย ดี", "ด.ญ. สุดา ใจดี", "น.ส.สุดา", "นายสมชาย", "เด็กหญิงสุดา", "ด. ญ.สุดา"].map(formalName), ["เด็กชายสมชาย ดี", "เด็กหญิงสุดา ใจดี", "นางสาวสุดา", "นายสมชาย", "เด็กหญิงสุดา", "เด็กหญิงสุดา"]);
});

test("เกียรติบัตร: ชื่อยาวอยู่บรรทัดเดียว", () => {
  const page = buildCertificate(defaultTemplate(), certificateData(sampleResult(true), null, Date.now(), "รร"), { measure, image: null, logo: null });
  const name = texts(page).filter((i) => i.block === "name");
  assert.equal(new Set(name.map((i) => i.y)).size, 1);
  assert.ok(name[0].size < 46);
});

test("เกียรติบัตร: ภาพฟอร์มของโรงเรียน เต็มหน้าหรือพอดีหน้า", () => {
  const image = { src: "data:image/jpeg;base64,x", w: 1600, h: 900 };
  const t = (fit) => ({ ...defaultTemplate(), background: { kind: "image", key: "", fit } });
  const bg = (fit) => buildCertificate(t(fit), {}, { measure, image, logo: null }).items[0];
  assert.deepEqual([bg("stretch").w, bg("stretch").h], [841.89, 595.28]);
  assert.ok(Math.abs(bg("contain").w / bg("contain").h - 16 / 9) < 0.001);
});

test("เกียรติบัตร: ตัวแปรที่พิมพ์ผิดถูกแจ้ง และการหมุนหน้ายังอยู่ในกระดาษ", () => {
  const t = defaultTemplate();
  t.blocks[2].text = "{ชือ} {ชื่อ}";
  assert.deepEqual(unknownVariables(t), ["ชือ"]);
  assert.equal(fillText("{ชือ} {ชื่อ}", { ชื่อ: "ก" }), "{ชือ} ก");
  for (const b of rotateTemplate(defaultTemplate(), "portrait").blocks) assert.ok(b.x >= 0 && b.x + b.w <= A4.portrait.w + 0.1 && b.y < A4.portrait.h, b.id);
  assert.match(builtinForm("gold", "landscape"), /^<svg /);
});

test("หนังสือ: แยกรายการจากข้อความความยินยอมในหน้าตั้งค่า", () => {
  const { intro, items } = parseConsentText(consent.text);
  assert.match(intro, /^โรงเรียนจุนวิทยาคม/);
  assert.deepEqual(items.map((i) => [i.no, i.head]), [["1", "วัตถุประสงค์"], ["2", "ข้อมูลที่เก็บ"], ["3", "ติดต่อ"]]);
  assert.match(items[1].text, /ภาพย่อ 1 ภาพ$/);
});

test("หนังสือ: ตามแบบบันทึกข้อความ ขอบ ขนาดตัวอักษร และข้อความครบ", () => {
  const pages = buildConsentLetter(input(), { measure, garuda: { src: "data:image/png;base64,x", w: 330, h: 357 } });
  assert.equal(pages.length, 2);
  const [memo, reply] = pages;
  const krut = memo.items.find((i) => i.k === "image");
  assert.ok(Math.abs(krut.h - 1.5 * CM) < 0.01 && Math.abs(krut.x - 3 * CM) < 0.01);
  const size = (t) => texts(memo).find((i) => i.t === t);
  assert.deepEqual([size("บันทึกข้อความ").size, size("บันทึกข้อความ").bold], [29, true]);
  for (const l of ["ส่วนราชการ", "ที่", "วันที่", "เรื่อง"]) assert.deepEqual([size(l).size, size(l).bold], [20, true], l);
  for (const p of pages) for (const it of texts(p)) assert.ok(it.x >= 3 * CM - 0.1 && right(it) <= A4.portrait.w - 2 * CM + 0.6 && it.y <= A4.portrait.h - 1.5 * CM, `${it.t} x=${it.x} right=${right(it)}`);
  const all = joined(memo);
  for (const part of [DEFAULT_LETTER.opening, DEFAULT_LETTER.closing, DEFAULT_LETTER.subject, "๒๗ ธันวาคม ๒๕๖๙", `ผู้ปกครองของ${student.fullName}`, "ใช้ยืนยันตัวตนเท่านั้น"]) {
    assert.ok(all.includes(thaiDigits(part).replace(/\s/g, "")), part);
  }
  assert.match(joined(reply), /ไม่ยินยอม/);
  assert.ok(joined(reply).includes("มัธยมศึกษาปีที่๑/๓"));
  assert.equal(reply.items.filter((i) => i.k === "rect").length, 3);
});

test("หนังสือ: ฟอร์มเปล่าไม่มีข้อมูลนักเรียน และข้อความยาวต่อหน้าใหม่พร้อมเลขหน้า", () => {
  const blank = buildConsentLetter(input({ student: null }), { measure });
  assert.match(joined(blank[0]), /เรียนผู้ปกครองนักเรียน/);
  assert.doesNotMatch(joined(blank[1]), /undefined|null/);
  const long = buildConsentLetter(input({ letter: { ...DEFAULT_LETTER, opening: `${DEFAULT_LETTER.opening} `.repeat(6) } }), { measure });
  assert.ok(long.length >= 3);
  assert.match(joined(long[1]), /^-๒-/);
  for (const p of long) for (const it of texts(p)) assert.ok(it.y <= A4.portrait.h - 1.5 * CM);
});

test("หนังสือ: ลายเซ็นอยู่เหนือชื่อผู้ลงนาม ตรงกลาง ไม่เลยขอบ และไม่ทับเนื้อความ", () => {
  const lettered = (o) => ({ ...DEFAULT_LETTER, signerName: "นายทดสอบ ผู้ลงนาม", ...o });
  const cases = [
    [{ w: 900, h: 200 }, {}],
    [{ w: 300, h: 400 }, {}],
    [{ w: 700, h: 300 }, { signerPosition: "รองผู้อำนวยการกลุ่มบริหารกิจการนักเรียน ปฏิบัติราชการแทน\nผู้อำนวยการโรงเรียนจุนวิทยาคม" }],
  ];
  for (const [size, o] of cases) {
    const pages = buildConsentLetter(input({ letter: lettered(o) }), { measure, garuda: null, signature: { src: "sign", ...size } });
    const memo = pages.at(-2);
    const sign = memo.items.find((i) => i.src === "sign");
    const parts = texts(memo);
    const name = parts.filter((i) => i.t.includes("ทดสอบ ผู้ลงนาม"));
    assert.equal(name.length, 1);
    assert.ok(Math.abs(sign.w / sign.h - size.w / size.h) < 0.001, "ไม่ยืดภาพ");
    assert.ok(sign.w <= SIGN.w + 0.01 && sign.h <= SIGN.h + 0.01);
    assert.ok(Math.abs(sign.x + sign.w / 2 - (name[0].x + right(name[0])) / 2) < 0.5, "ตรงกลางชื่อ");
    assert.ok(sign.y + sign.h <= name[0].y - 2, "ไม่ทับชื่อ");
    const above = Math.max(...parts.filter((i) => i.y < name[0].y - 1).map((i) => i.y));
    assert.ok(sign.y >= above, `ไม่ทับเนื้อความ ${sign.y} ${above}`);
    for (const it of parts) assert.ok(right(it) <= A4.portrait.w - 2 * CM + 0.6 && it.y <= A4.portrait.h - 1.5 * CM, it.t);
    // ลายเซ็นอยู่ในบันทึกข้อความเท่านั้น แบบที่ผู้ปกครองลงนามไม่มี
    assert.ok(!pages.at(-1).items.some((i) => i.src === "sign"));
  }
  assert.ok(!buildConsentLetter(input(), { measure }).flatMap((p) => p.items).some((i) => i.k === "image"));
});
