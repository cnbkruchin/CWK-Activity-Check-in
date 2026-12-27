// ทดสอบตัวจัดหน้ากระดาษของเกียรติบัตรและหนังสือขออนุญาต (รันด้วย node --test)
import { test } from "node:test";
import assert from "node:assert/strict";
import { breakUnits, fitSize, layoutLines, thaiDigits } from "../src/lib/paper.js";

// ความกว้างจำลอง: ตัวอักษรละครึ่งหนึ่งของขนาด สระบน/ล่างและวรรณยุกต์ไม่กินที่
const measure = (t, size) => t.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, "").length * size * 0.5;
const text = (l) => l.parts.map((p) => p.t).join("");

test("ตัดบรรทัดที่ขอบคำ ไม่มีข้อความหาย และไม่เกินความกว้าง", () => {
  const s = "โรงเรียนขอความยินยอมเก็บและใช้ข้อมูลใบหน้าของนักเรียนเพื่อยืนยันตัวตนในการเข้าร่วมกิจกรรม โดยไม่เสียสิทธิ์ใด ๆ ทั้งสิ้น";
  const lines = layoutLines(s, { size: 16, width: 200, measure });
  assert.ok(lines.length > 3);
  assert.equal(lines.map(text).join("").replace(/\s/g, ""), s.replace(/\s/g, ""));
  for (const l of lines) {
    assert.ok(l.width <= 200.01, `${text(l)} กว้าง ${l.width}`);
    assert.doesNotMatch(text(l), /^(?:[ะาำๆฯ) ]|[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E])/);
  }
});

test("ไม้ยมก วงเล็บ และเลขห้องไม่ถูกแยกคนละบรรทัด", () => {
  const units = breakUnits("สิทธิ์ใด ๆ (งานกิจการ) ห้อง 1/3 ปี 2569-2").map((u) => u.t);
  assert.ok(units.some((u) => u.endsWith("ใด ๆ") || u.endsWith("ๆ") && u.length > 1), units.join("|"));
  assert.ok(units.some((u) => u.startsWith("(งาน")), units.join("|"));
  assert.ok(units.includes("1/3"), units.join("|"));
  assert.ok(units.includes("2569-2"), units.join("|"));
});

test("จัดกึ่งกลาง ชิดขวา และเต็มแนว", () => {
  const [c] = layoutLines("กกกก", { size: 10, width: 100, measure, align: "center" });
  assert.equal(c.parts[0].x, 40);
  const [r] = layoutLines("กกกก", { size: 10, width: 100, measure, align: "right" });
  assert.equal(r.parts[0].x, 80);
  const lines = layoutLines("เข้าร่วมกิจกรรมของโรงเรียนอย่างต่อเนื่องและสม่ำเสมอตลอดภาคเรียน", { size: 10, width: 120, measure, justify: true });
  const first = lines[0];
  const lastPart = first.parts[first.parts.length - 1];
  assert.ok(Math.abs(lastPart.x + measure(lastPart.t, 10) - 120) < 0.01, "บรรทัดแรกต้องชิดขอบขวา");
  // วางทีละตัวอักษรโดยสระและวรรณยุกต์อยู่กับพยัญชนะ
  assert.equal(text(first), "เข้าร่วมกิจกรรมของโรงเรียน");
  assert.ok(first.parts.some((p) => p.t === "ข้") && first.parts.some((p) => p.t === "กิ"));
});

test("คำเดียวที่ยาวเกินบรรทัดถูกตัดโดยไม่แยกสระหรือวรรณยุกต์", () => {
  const s = "กี่".repeat(40);
  const lines = layoutLines(s, { size: 10, width: 50, measure });
  assert.equal(lines.map(text).join(""), s);
  for (const l of lines) assert.ok(text(l).startsWith("กี่") && text(l).endsWith("กี่"));
});

test("ชื่อยาวถูกย่อให้พอดีบรรทัดเดียว และเลขไทย", () => {
  const long = "ก".repeat(60);
  const size = fitSize(long, { size: 44, bold: true, width: 600, measure });
  assert.ok(size < 44 && measure(long, size) <= 600);
  assert.equal(fitSize("สั้น", { size: 44, bold: true, width: 600, measure }), 44);
  assert.equal(thaiDigits("ม.1/3 พ.ศ. 2569"), "ม.๑/๓ พ.ศ. ๒๕๖๙");
});
