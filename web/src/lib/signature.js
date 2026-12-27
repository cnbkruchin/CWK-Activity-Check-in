// แยกลายเซ็นออกจากพื้นกระดาษ: รับภาพถ่าย/สแกน คืนลายเส้นบนพื้นโปร่งใส ตัดขอบพอดี (ไม่ใช้ DOM จึงทดสอบด้วย node ได้)

const CELL = 24; // ขนาดช่องที่ใช้ประมาณความสว่างของกระดาษ (พิกเซล)
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** ความสว่างของกระดาษแต่ละจุด: ค่าสว่างเกือบสุดของช่อง 3×3 รอบจุดนั้น แล้วไล่ระดับระหว่างช่อง → เงาและแสงไม่เท่ากันไม่กลายเป็นหมึก */
function paperLight(lum, w, h) {
  const cw = Math.ceil(w / CELL);
  const ch = Math.ceil(h / CELL);
  const cell = new Float32Array(cw * ch);
  const hist = new Uint32Array(256);
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      hist.fill(0);
      let n = 0;
      for (let y = Math.max(0, (cy - 1) * CELL); y < Math.min(h, (cy + 2) * CELL); y += 2) {
        for (let x = Math.max(0, (cx - 1) * CELL); x < Math.min(w, (cx + 2) * CELL); x += 2) {
          hist[lum[y * w + x] | 0]++;
          n++;
        }
      }
      let v = 255;
      for (let left = n * 0.15; v > 0 && (left -= hist[v]) > 0; ) v--;
      cell[cy * cw + cx] = Math.max(1, v);
    }
  }
  return (x, y) => {
    const fx = Math.min(cw - 1, Math.max(0, (x + 0.5) / CELL - 0.5));
    const fy = Math.min(ch - 1, Math.max(0, (y + 0.5) / CELL - 0.5));
    const [x0, y0] = [fx | 0, fy | 0];
    const [x1, y1] = [Math.min(cw - 1, x0 + 1), Math.min(ch - 1, y0 + 1)];
    const [tx, ty] = [fx - x0, fy - y0];
    return (cell[y0 * cw + x0] * (1 - tx) + cell[y0 * cw + x1] * tx) * (1 - ty) + (cell[y1 * cw + x0] * (1 - tx) + cell[y1 * cw + x1] * tx) * ty;
  };
}

/** ลบจุดเล็ก ๆ (ฝุ่น เม็ดสีของภาพถ่าย) ที่ไม่ใช่ส่วนของลายเซ็น และคืนกรอบของลายเส้นที่เหลือ */
function cleanAndBound(alpha, w, h) {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const parts = [null];
  for (let i = 0; i < alpha.length; i++) {
    if (label[i] || alpha[i] < 0.35) continue;
    const id = parts.length;
    const p = { n: 0, x0: w, y0: h, x1: -1, y1: -1 };
    let top = 0;
    stack[top++] = i;
    label[i] = id;
    while (top) {
      const k = stack[--top];
      const x = k % w;
      const y = (k - x) / w;
      p.n++;
      p.x0 = Math.min(p.x0, x);
      p.x1 = Math.max(p.x1, x);
      p.y0 = Math.min(p.y0, y);
      p.y1 = Math.max(p.y1, y);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const m = ny * w + nx;
          if (!label[m] && alpha[m] >= 0.35) {
            label[m] = id;
            stack[top++] = m;
          }
        }
      }
    }
    parts.push(p);
  }
  const min = Math.max(6, Math.max(0, ...parts.slice(1, 20_000).map((p) => p.n)) * 0.004);
  const keep = parts.map((p) => !!p && p.n >= min);
  const box = { x0: w, y0: h, x1: -1, y1: -1 };
  parts.forEach((p, i) => {
    if (!keep[i]) return;
    box.x0 = Math.min(box.x0, p.x0);
    box.y0 = Math.min(box.y0, p.y0);
    box.x1 = Math.max(box.x1, p.x1);
    box.y1 = Math.max(box.y1, p.y1);
  });
  // ขอบจางของเส้น (ไม่มีหมายเลข) เก็บไว้เมื่ออยู่ติดเส้นที่เก็บ
  const near = (i) => {
    const x = i % w;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const k = i + dy * w + dx;
        if (x + dx >= 0 && x + dx < w && k >= 0 && k < label.length && keep[label[k]]) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < alpha.length; i++) if (alpha[i] && !keep[label[i]] && !near(i)) alpha[i] = 0;
  return box;
}

/**
 * @param {Uint8ClampedArray} px RGBA บนพื้นทึบ
 * @returns {{ data: Uint8ClampedArray, w: number, h: number }} ลายเส้นสีหมึกเดิมบนพื้นโปร่งใส
 */
export function extractSignature(px, w, h) {
  const lum = new Float32Array(w * h);
  for (let i = 0; i < lum.length; i++) lum[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  const light = paperLight(lum, w, h);

  // ความเข้มเทียบกับกระดาษตรงจุดนั้น 0–1
  const alpha = new Float32Array(w * h);
  const hist = new Uint32Array(101);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      alpha[i] = clamp01(1 - lum[i] / light(x, y));
      hist[Math.round(alpha[i] * 100)]++;
    }
  }
  // ความเข้มของหมึก = จุดที่เข้มที่สุด 0.2% ของภาพ (ลายเซ็นเส้นบางกินพื้นที่ราว 1–5%)
  let peak = 100;
  for (let left = Math.max(20, w * h * 0.002); peak > 0 && (left -= hist[peak]) > 0; ) peak--;
  peak /= 100;
  if (peak < 0.22) throw new Error("ไม่พบลายเซ็นในภาพ กรุณาใช้ปากกาสีเข้มบนกระดาษขาว แล้วถ่ายให้เห็นเฉพาะลายเซ็น");
  const [lo, hi] = [Math.max(0.1, peak * 0.28), peak * 0.75];
  let ink = 0;
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = clamp01((alpha[i] - lo) / (hi - lo));
    if (alpha[i] > 0.5) ink++;
  }
  if (ink > w * h * 0.25) throw new Error("พื้นหลังของภาพไม่ขาวพอ กรุณาถ่ายลายเซ็นบนกระดาษขาวโดยไม่ให้เห็นโต๊ะหรือสิ่งอื่น");

  const box = cleanAndBound(alpha, w, h);
  if (box.x1 < 0 || box.x1 - box.x0 < 40 || box.y1 - box.y0 < 15) throw new Error("ลายเซ็นในภาพเล็กเกินไป กรุณาถ่ายใกล้ขึ้นหรือตัดภาพให้เหลือเฉพาะลายเซ็น");

  // สีหมึกเฉลี่ยสีเดียวทั้งลายเซ็น (น้ำเงินยังเป็นน้ำเงิน) เส้นจึงคมและไฟล์เล็ก
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] < 0.9) continue;
    for (let c = 0; c < 3; c++) sum[c] += px[i * 4 + c];
    n++;
  }
  const color = sum.map((v) => Math.round(v / Math.max(1, n)));

  const pad = 3;
  const [x0, y0] = [Math.max(0, box.x0 - pad), Math.max(0, box.y0 - pad)];
  const [ow, oh] = [Math.min(w - 1, box.x1 + pad) - x0 + 1, Math.min(h - 1, box.y1 + pad) - y0 + 1];
  const data = new Uint8ClampedArray(ow * oh * 4);
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      const o = (y * ow + x) * 4;
      data[o] = color[0];
      data[o + 1] = color[1];
      data[o + 2] = color[2];
      data[o + 3] = Math.round(alpha[(y + y0) * w + x + x0] * 255);
    }
  }
  return { data, w: ow, h: oh };
}
