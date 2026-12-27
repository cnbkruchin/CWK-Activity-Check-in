// แยกลายเซ็นออกจากพื้นกระดาษ (web/src/lib/signature.js) ด้วยภาพจำลองแบบถ่ายจากโทรศัพท์
import test from "node:test";
import assert from "node:assert/strict";
import { extractSignature } from "../src/lib/signature.js";

/** กระดาษที่แสงไม่เท่ากัน + เม็ดสี + ลายเส้นโค้งสีหมึก */
function photo({ w = 700, h = 400, ink = [30, 50, 150], light = (x) => 235 - (x / 700) * 110, noise = 5, draw = true, dust = [] } = {}) {
  const px = new Uint8ClampedArray(w * h * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = light(x, y) + rnd() * noise;
      px.set([v, v - 3, v - 10, 255], (y * w + x) * 4);
    }
  }
  const dot = (cx, cy, r, c) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) px.set(c.map((v) => v * (light(x, y) / 255)), (y * w + x) * 4);
  };
  if (draw) for (let t = 0; t <= 1; t += 0.0005) dot(150 + t * 400, 200 + Math.sin(t * 18) * 70 * (1 - t * 0.5), 3, ink);
  for (const [x, y] of dust) dot(x, y, 1, [60, 60, 60]);
  return [px, w, h];
}
const at = (r, x, y) => r.data[(Math.round(y) * r.w + Math.round(x)) * 4 + 3];

test("ลบพื้นกระดาษที่มีเงาให้โปร่งใส คงสีหมึก และตัดขอบพอดีลายเซ็น", () => {
  const r = extractSignature(...photo({ dust: [[20, 20], [680, 380]] }));
  // ลายเส้นกว้าง 150–550 สูงราว 130–270 · ฝุ่นที่มุมภาพไม่ทำให้กรอบใหญ่ขึ้น
  assert.ok(Math.abs(r.w - 413) <= 8, `กว้าง ${r.w}`);
  assert.ok(r.h > 110 && r.h < 160, `สูง ${r.h}`);
  let clear = 0;
  let solid = 0;
  for (let i = 3; i < r.data.length; i += 4) {
    if (r.data[i] === 0) clear++;
    if (r.data[i] > 230) solid++;
  }
  const n = r.w * r.h;
  assert.ok(clear / n > 0.8, `โปร่งใส ${clear / n}`);
  assert.ok(solid / n > 0.05, `หมึก ${solid / n}`);
  assert.ok(r.data[2] > r.data[0] + 30, "หมึกน้ำเงินยังเป็นน้ำเงิน");
  assert.equal(at(r, r.w / 2, 0), 0);
});

test("ภาพสแกนพื้นขาวล้วนและหมึกดำใช้ได้", () => {
  const r = extractSignature(...photo({ light: () => 255, noise: 0, ink: [0, 0, 0] }));
  assert.ok(Math.abs(r.w - 413) <= 8);
  assert.ok(r.data[0] < 40 && r.data[2] < 40);
});

test("ภาพที่ใช้ไม่ได้ แจ้งเหตุผลภาษาไทย", () => {
  assert.throws(() => extractSignature(...photo({ draw: false })), /ไม่พบลายเซ็น|เล็กเกินไป/);
  // โต๊ะลายเข้มสลับกระดาษ
  assert.throws(() => extractSignature(...photo({ light: (x, y) => ((x >> 3) + (y >> 3)) % 2 ? 230 : 60 })), /ไม่ขาวพอ/);
});
