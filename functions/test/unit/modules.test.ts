import { describe, expect, it } from "vitest";
import { isTracked } from "../../src/lib/awards";
import { RATE_DAYS } from "../../src/lib/merits";
import { isOn, MODULE_IDS } from "../../src/lib/modules";
import { DEFAULT_SETTINGS, publicSettings } from "../../src/lib/settings";

const DAY = 86_400_000;

describe("โมดูล", () => {
  it("โรงเรียนที่ยังไม่เคยตั้งค่าใช้ได้ทุกโมดูล และหน้าเข้าสู่ระบบรู้สถานะ", () => {
    expect(MODULE_IDS.every((id) => isOn(DEFAULT_SETTINGS, id))).toBe(true);
    expect(publicSettings({ ...DEFAULT_SETTINGS, modules: { kiosk: false } })).toMatchObject({ modules: { kiosk: false } });
  });

  it("กิจกรรมในช่วงที่ปิดการประเมิน ไม่นำมาหักคะแนน", () => {
    const since = 100 * DAY;
    const gap = { from: 200 * DAY, to: 230 * DAY };
    const t = { since, gaps: [gap] };
    expect(isTracked(since, t)).toBe(false);
    expect(isTracked(since + 1, t)).toBe(true);
    // ช่วงประเมินหลังกิจกรรมจบทับกับช่วงที่ปิด
    expect(isTracked(gap.from - RATE_DAYS * DAY, t)).toBe(true);
    expect(isTracked(gap.from - RATE_DAYS * DAY + 1, t)).toBe(false);
    expect(isTracked(gap.to - 1, t)).toBe(false);
    expect(isTracked(gap.to, t)).toBe(true);
    // ยังปิดอยู่
    expect(isTracked(300 * DAY, { since, gaps: [{ from: 250 * DAY, to: Infinity }] })).toBe(false);
  });
});
