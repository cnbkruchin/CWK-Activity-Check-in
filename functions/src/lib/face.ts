export const DESCRIPTOR_LENGTH = 128;

export function isValidDescriptor(v: unknown): v is number[] {
  if (!Array.isArray(v) || v.length !== DESCRIPTOR_LENGTH) return false;
  let norm = 0;
  for (const x of v) {
    if (typeof x !== "number" || !Number.isFinite(x) || Math.abs(x) > 2) return false;
    norm += x * x;
  }
  // descriptor ของ face-api.js มีขนาดเวกเตอร์ราว 1 เสมอ
  return norm > 0.25 && norm < 4;
}

export function euclidean(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

/** ระยะใกล้สุดระหว่าง descriptor ที่สแกนได้กับ descriptor ที่ลงทะเบียนไว้ */
export function bestDistance(probe: ArrayLike<number>, enrolled: ArrayLike<number>[]): number {
  let best = Infinity;
  for (const e of enrolled) {
    if (e.length !== probe.length) continue;
    const d = euclidean(probe, e);
    if (d < best) best = d;
  }
  return best;
}

export function encodeDescriptor(v: number[]): string {
  return Buffer.from(new Float32Array(v).buffer).toString("base64");
}

export function decodeDescriptor(b64: unknown): number[] | null {
  if (typeof b64 !== "string") return null;
  try {
    const buf = Buffer.from(b64, "base64");
    if (buf.length !== DESCRIPTOR_LENGTH * 4) return null;
    const copy = new Uint8Array(buf).buffer;
    return Array.from(new Float32Array(copy));
  } catch {
    return null;
  }
}

/** ตรวจว่า descriptor หลายมุมเป็นคนเดียวกัน (ระยะระหว่างกันต้องไม่เกินเกณฑ์) */
export function consistentSet(list: number[][], maxDist = 0.6): boolean {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (euclidean(list[i], list[j]) > maxDist) return false;
    }
  }
  return true;
}
