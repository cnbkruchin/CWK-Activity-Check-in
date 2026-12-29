// QR ตรวจสอบบนเกียรติบัตร และทะเบียนคุมเกียรติบัตรดีเด่น
import test from "node:test";
import assert from "node:assert/strict";
import QRCode from "qrcode";
import { codeText, qrPanel, readCode } from "../src/lib/certQr.js";
import { awardData, awardTemplate, BACKGROUNDS, buildCertificate, QR_WIDTH, rotateTemplate, sampleAward } from "../src/lib/certificate.js";
import { COLUMNS, countText, filterRegister, registerSheet } from "../src/lib/register.js";
import { measure } from "./measure.mjs";

const CODE = "7K3M9QXA2BCD";
const URL_ = `https://example.test/verify/${CODE}`;
const qr = { code: codeText(CODE), panel: (w, h) => qrPanel(URL_, w, h) };
const page = (t, o = {}) => buildCertificate(t, awardData({ ...sampleAward(), date: "2027-03-20", ...o }, "โรงเรียนจุนวิทยาคม"), { measure, image: null, logo: { src: "x", w: 10, h: 10 }, qr });
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const ink = (i) => (i.k === "text" ? { x: i.x, y: i.y - i.size * 0.75, w: measure(i.t, i.size, i.bold), h: i.size * 0.9 } : i);

test("รหัสตรวจสอบ: อ่านแบบมีขีด เว้นวรรค ตัวพิมพ์เล็ก และอักษรที่สับสนกับเลข", () => {
  assert.equal(codeText(CODE), "7K3M-9QXA-2BCD");
  assert.equal(readCode(" 7k3m-9qxa 2bcd"), CODE);
  assert.equal(readCode("OK3M-9QXA-IBCL"), "0K3M9QXA1BC1");
  for (const bad of ["", null, "7K3M-9QXA", "7K3M-9QXA-2BCDE", "7K3M-9QXA-2BC!"]) assert.equal(readCode(bad), null);
});

test("ภาพ QR ตรงกับตารางของ QR ทุกช่อง และมีขอบขาว", () => {
  const { modules } = QRCode.create(URL_, { errorCorrectionLevel: "M" });
  const svg = qrPanel(URL_, 62, 83);
  const cells = new Set();
  for (const [, x, y, w] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1/g)) for (let i = 0; i < +w; i++) cells.add(`${+x + i},${y}`);
  let dark = 0;
  for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) (dark++, assert.ok(cells.has(`${x},${y}`)));
  assert.equal(cells.size, dark);
  assert.match(svg, /<rect width="62" height="83"/);
});

test("เกียรติบัตรดีเด่นทุกแบบมี QR ในกระดาษ ไม่ทับข้อความ และรหัสไม่ถูกแปลงเป็นเลขไทย", () => {
  for (const key of Object.keys(BACKGROUNDS)) {
    for (const o of [{}, sampleAward(true), { kind: "room", advisors: ["นางสาวกมลวรรณพรรษา ศรีสุวรรณรุ่งเรืองกิจเจริญ", "นายธนวัฒน์พงศ์ศักดิ์ วงศ์สุวรรณไพศาล"] }]) {
      const land = { ...awardTemplate(), background: { kind: "builtin", key, fit: "stretch" } };
      for (const t of [land, rotateTemplate(land, "portrait")]) {
        const p = page(t, o);
        const box = p.boxes.qr;
        assert.ok(box.x >= 30 && box.y >= 30 && box.x + box.w <= p.w - 30 && box.y + box.h <= p.h - 30, `${key} ${t.orientation}`);
        for (const i of p.items) if (i.block && i.block !== "qr" && i.block !== "logo") assert.ok(!hit(ink(i), box), `${key} ${t.orientation} ทับ ${i.t}`);
        const text = p.items.filter((i) => i.block === "qr" && i.k === "text").map((i) => i.t).join("");
        assert.match(text, /7K3M-9QXA-2BCD/);
      }
    }
  }
});

test("แบบที่กำหนดตำแหน่ง QR เอง วาดที่ตำแหน่งนั้น 1 ที่ และซ่อนไม่ได้ · เกียรติบัตรทั่วไปไม่มี QR", () => {
  const t = awardTemplate();
  t.blocks.push({ ...t.blocks[1], id: "qr", kind: "qr", text: "", x: 70, y: 60, w: 80, visible: false });
  const p = page(t);
  assert.deepEqual(p.items.filter((i) => i.k === "svg" && i.block === "qr").map((i) => [i.x, i.y, i.w]), [[70, 60, 80]]);
  assert.deepEqual([p.boxes.qr.x, p.boxes.qr.w], [70, 80]);
  t.blocks.at(-1).w = 20;
  assert.equal(page(t).boxes.qr.w, 57); // อย่างน้อย 2 ซม. บนกระดาษ แม้ย่อเล็กกว่านั้น
  assert.ok(QR_WIDTH >= 57);
  const plain = buildCertificate(awardTemplate(), awardData({ ...sampleAward(), date: "2027-03-20" }, "รร"), { measure, image: null, logo: null });
  assert.ok(!plain.boxes.qr);
});

const row = (n, o = {}) => ({ code: CODE, certNo: `${n}/2569`, n, year: 2569, kind: "student", title: "นักเรียนดีเด่นด้านกิจกรรม", name: `นักเรียน ${n}`, classId: "m1-3", rooms: [], advisors: [], position: "", department: "", semesterLabel: "ภาคเรียนที่ 2 ปีการศึกษา 2569", date: "2027-03-20", approvedByName: "ครู ก", status: "valid", prints: 0, ...o });

test("ทะเบียน: เรียงตามเลขที่ ค้นได้ทั้งเลขที่ ชื่อ ห้อง และรหัส กรองประเภทกับสถานะ", () => {
  const rows = [row(10), row(2, { kind: "room", name: "ม.2/1", code: "AAAABBBBCCCC" }), row(1, { status: "revoked", revokedAt: Date.parse("2027-03-22T05:00:00Z"), revokeReason: "ชื่อผิด" })];
  const ids = (o) => filterRegister(rows, o).map((r) => r.n);
  assert.deepEqual(ids(), [1, 2, 10]);
  assert.deepEqual([ids({ find: "10/2569" }), ids({ find: "aaaa-bbbb" }), ids({ find: "ม.1/3" }), ids({ kind: "room" }), ids({ status: "revoked" }), ids({ find: "ไม่มี" })], [[10], [2], [1, 10], [2], [1], []]);
  assert.match(countText(rows), /รวม 3 ใบ · ใช้ได้ 2 · ยกเลิก 1/);
  // กว้างรวมต้องไม่เกิน A4 แนวนอน (เหลือให้ช่องรายละเอียดอย่างน้อย 60 พอยท์)
  const fixed = COLUMNS.reduce((n, c) => n + (typeof c.pdf === "number" ? c.pdf : 60) + 16, 0);
  assert.ok(fixed <= 842 - 72, `กว้าง ${fixed}`);
  const sheet = registerSheet(filterRegister(rows), 2569);
  assert.equal(sheet.rows.length, 4);
  for (const r of sheet.rows) assert.equal(r.length, sheet.widths.length);
  assert.match(sheet.rows[1][COLUMNS.findIndex((c) => c.label === "สถานะ")], /ยกเลิก .*ชื่อผิด/);
});
