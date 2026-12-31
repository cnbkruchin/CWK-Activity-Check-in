import { describe, expect, it } from "vitest";
import { currentSlot, extractToken, signActivityToken, signCardToken, verifyActivityToken, verifyCardToken } from "../../src/lib/qr";
import { haversineM } from "../../src/lib/geo";
import { bestDistance, consistentSet, decodeDescriptor, encodeDescriptor, isValidDescriptor } from "../../src/lib/face";
import { hashBirthDate, normalizeBirthDate, verifyBirthDate } from "../../src/lib/birthdate";
import { classifyCheckIn, classifyCheckOut, computeWindowTimes, presencePercent, windowMinutes } from "../../src/lib/windows";
import { DEFAULT_SETTINGS } from "../../src/lib/settings";

const SECRET = "test-secret-for-unit-tests-only";

describe("QR หมุนลงลายมือชื่อ HMAC", () => {
  const rot = 20;
  const now = 1_800_000_000_000;
  it("QR ปัจจุบันผ่านการตรวจ", () => {
    const tok = signActivityToken(SECRET, "act1", "in", currentSlot(now, rot));
    const v = verifyActivityToken(SECRET, tok, now + 3000, rot, 40);
    expect(v.ok).toBe(true);
  });
  it("QR หมดอายุถูกปฏิเสธ", () => {
    const tok = signActivityToken(SECRET, "act1", "in", currentSlot(now, rot));
    const v = verifyActivityToken(SECRET, tok, now + 61_000 + rot * 1000, rot, 40);
    expect(v).toEqual({ ok: false, reason: "expired" });
  });
  it("QR ที่ถูกแก้ไขถูกปฏิเสธ", () => {
    const tok = signActivityToken(SECRET, "act1", "in", currentSlot(now, rot)).replace(".in.", ".out.");
    expect(verifyActivityToken(SECRET, tok, now, rot, 40)).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyActivityToken("other", signActivityToken(SECRET, "act1", "in", currentSlot(now, rot)), now, rot, 40)).toEqual({ ok: false, reason: "bad_signature" });
  });
  it("รองรับ QR ที่เป็น URL", () => {
    const tok = signActivityToken(SECRET, "act1", "out", currentSlot(now, rot));
    expect(extractToken(`https://example.web.app/q/${tok}`)).toBe(tok);
    expect(verifyActivityToken(SECRET, `https://example.web.app/q/${tok}`, now, rot, 40).ok).toBe(true);
  });
  it("QR บัตรนักเรียน", () => {
    const card = signCardToken(SECRET, "12345");
    expect(verifyCardToken(SECRET, card)).toEqual({ ok: true, studentId: "12345" });
    expect(verifyCardToken(SECRET, card.replace("12345", "12346"))).toEqual({ ok: false });
  });
});

describe("GPS (Haversine)", () => {
  it("คำนวณระยะทางถูกต้อง", () => {
    const a = { lat: 19.4194, lng: 100.1352 };
    const b = { lat: 19.4194 + 86 / 111_195, lng: 100.1352 };
    expect(Math.round(haversineM(a, b))).toBe(86);
  });
});

describe("ใบหน้า", () => {
  const unit = (seed: number) => {
    const v = Array.from({ length: 128 }, (_, i) => Math.sin(seed * 7.3 + i * 1.7));
    const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    return v.map((x) => x / n);
  };
  it("ตรวจรูปแบบ descriptor", () => {
    expect(isValidDescriptor(unit(1))).toBe(true);
    expect(isValidDescriptor(unit(1).slice(0, 127))).toBe(false);
    expect(isValidDescriptor(new Array(128).fill(0))).toBe(false);
  });
  it("ใบหน้าคนเดียวกันระยะต่ำ คนอื่นระยะสูง", () => {
    const me = unit(1);
    const meAgain = me.map((x, i) => x + (i % 2 ? 0.01 : -0.01));
    expect(bestDistance(meAgain, [me])).toBeLessThan(0.5);
    expect(bestDistance(unit(2), [me])).toBeGreaterThan(0.5);
    expect(consistentSet([me, meAgain])).toBe(true);
    expect(consistentSet([me, unit(2)])).toBe(false);
  });
  it("เข้ารหัส/ถอดรหัส Float32 base64", () => {
    const v = unit(3);
    const back = decodeDescriptor(encodeDescriptor(v))!;
    expect(back).toHaveLength(128);
    expect(bestDistance(back, [v])).toBeLessThan(1e-6);
  });
});

describe("วันเกิด", () => {
  it("แปลงรูปแบบต่าง ๆ เป็น ค.ศ.", () => {
    expect(normalizeBirthDate("15/03/2553")).toBe("2010-03-15");
    expect(normalizeBirthDate("๑๕/๐๓/๒๕๕๓")).toBe("2010-03-15");
    expect(normalizeBirthDate("2010-03-15")).toBe("2010-03-15");
    expect(normalizeBirthDate("2553-03-15")).toBe("2010-03-15");
    expect(normalizeBirthDate("15 มี.ค. 2553")).toBe("2010-03-15");
    expect(normalizeBirthDate(40252)).toBe("2010-03-15");
    expect(normalizeBirthDate("31/02/2553")).toBeNull();
  });
  it("วันเกิดจาก CSV/Excel หลายรูปแบบ (วัน/เดือน/ปี แบบไทยเสมอ)", () => {
    const serial = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86_400_000 + 25569;
    for (const v of [
      "05/03/2556", "5/3/2556", "05/03/2013", "5/3/13", "05/03/56", "2013/3/5",
      "5-Mar-13", "5 มีนาคม 2556", "5มี.ค.2556", "March 5, 2013",
      "05/03/2556 0:00", "2013-03-05T00:00:00.000Z", String(serial(2013, 3, 5)),
    ]) {
      expect(normalizeBirthDate(v), v).toBe("2013-03-05");
    }
    expect(normalizeBirthDate(serial(2556, 3, 5))).toBe("2013-03-05"); // Excel ที่ไม่ได้ตั้งปฏิทินไทย
    for (const v of ["15/13/2556", "01/01/2600", "5 ABC 2556", "", 12]) expect(normalizeBirthDate(v), String(v)).toBeNull();
  });
  it("แฮช + salt และตรวจสอบ", async () => {
    const h = await hashBirthDate("2010-03-15");
    expect(h).toMatch(/^s1\$/);
    expect(h).not.toBe(await hashBirthDate("2010-03-15"));
    expect(await verifyBirthDate("2010-03-15", h)).toBe(true);
    expect(await verifyBirthDate("2010-03-16", h)).toBe(false);
  });
});

describe("ช่วงเวลาเช็กอิน/เช็กเอาต์ (ค่าเริ่มต้น)", () => {
  const start = Date.parse("2026-12-02T08:00:00+07:00");
  const end = Date.parse("2026-12-02T11:00:00+07:00");
  const t = computeWindowTimes(start, end, DEFAULT_SETTINGS.windows);
  const at = (hm: string) => Date.parse(`2026-12-02T${hm}:00+07:00`);
  it("เปิด 30 นาทีก่อนเริ่ม / ตรงเวลาถึง +10 / สายถึง +30 / ปิดหลังจากนั้น", () => {
    expect(classifyCheckIn(at("07:29"), t)).toBe("not_open");
    expect(classifyCheckIn(at("07:30"), t)).toBe("on_time");
    expect(classifyCheckIn(at("08:10"), t)).toBe("on_time");
    expect(classifyCheckIn(at("08:11"), t)).toBe("late");
    expect(classifyCheckIn(at("08:30"), t)).toBe("late");
    expect(classifyCheckIn(at("08:31"), t)).toBe("closed");
  });
  it("เช็กเอาต์ 15 นาทีก่อนจบ ถึง 30 นาทีหลังจบ", () => {
    expect(classifyCheckOut(at("10:44"), t)).toBe("not_open");
    expect(classifyCheckOut(at("10:45"), t)).toBe("open");
    expect(classifyCheckOut(at("11:30"), t)).toBe("open");
    expect(classifyCheckOut(at("11:31"), t)).toBe("closed");
  });
  it("ความยาวช่วงเวลา (ใช้คำนวณ iPad)", () => {
    expect(windowMinutes(t)).toEqual({ checkIn: 60, checkOut: 45 });
  });
  it("ร้อยละเวลาที่อยู่ร่วมกิจกรรม ≥ 80% จึงนับชั่วโมง", () => {
    expect(presencePercent(at("07:45"), at("10:50"), t, true)).toBe(100);
    expect(presencePercent(at("08:30"), at("10:50"), t, true)).toBeCloseTo(83.3, 1);
    expect(presencePercent(at("08:00"), at("10:00"), t, true)).toBeCloseTo(66.7, 1);
    expect(presencePercent(at("08:00"), at("10:50"), t, false)).toBeCloseTo(94.4, 1);
  });
});
