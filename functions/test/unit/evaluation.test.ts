import { describe, expect, it } from "vitest";
import { attendancePoints, evaluateStudent, onTimeStreakOf, type EvalActivity } from "../../src/lib/evaluation";

const acts = (list: [string, string, number, boolean?, boolean?][]): EvalActivity[] =>
  list.map(([id, name, hours, ended = true, isRemedial = false]) => ({ id, name, hours, ended, isRemedial }));

const base = {
  requiredHours: 3,
  passPercent: 80,
  riskMarginHours: 1,
  approvedLeaves: new Set<string>(),
  finalized: true,
};

describe("เกณฑ์ผ่าน/ไม่ผ่านชั่วโมงสาธารณประโยชน์", () => {
  it("เกณฑ์ยอมรับงาน: ได้ 2.4/3 ชม. → ผ่าน", () => {
    const r = evaluateStudent({
      ...base,
      activities: acts([["a", "อบรมคุณธรรม", 1.2], ["b", "วันต้านยาเสพติด", 1.2], ["c", "อบรมพัฒนา", 0.6]]),
      attendance: { a: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1.2 }, b: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1.2 } },
    });
    expect(r.earnedHours).toBe(2.4);
    expect(r.thresholdHours).toBe(2.4);
    expect(r.status).toBe("pass");
    expect(r.reasons).toEqual([]);
  });

  it("เกณฑ์ยอมรับงาน: ได้ 2/3 ชม. → ไม่ผ่าน พร้อมเหตุผล F1 ระบุกิจกรรมที่ขาด", () => {
    const r = evaluateStudent({
      ...base,
      activities: acts([["a", "อบรมคุณธรรม", 1], ["b", "วันต้านยาเสพติด", 1], ["c", "อบรมพัฒนา", 1]]),
      attendance: { a: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 }, b: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 } },
    });
    expect(r.status).toBe("fail");
    expect(r.reasons).toHaveLength(1);
    expect(r.reasons[0].code).toBe("F1");
    expect(r.reasons[0].text).toBe("ได้ 2/3 ชม. (67%) ขาด 0.4 ชม. กิจกรรมที่ขาด: อบรมพัฒนา");
    expect(r.reasons[0].activities).toEqual(["อบรมพัฒนา"]);
  });

  it("F2 เช็กอินแต่ไม่เช็กเอาต์ ระบุชื่อกิจกรรมและชั่วโมงที่ไม่นับ", () => {
    const r = evaluateStudent({
      ...base,
      activities: acts([["a", "อบรมคุณธรรม", 1], ["b", "วันต้านยาเสพติด", 1], ["c", "อบรมพัฒนา", 1]]),
      attendance: {
        a: { checkInAt: 1, checkOutAt: null, hoursEarned: 0, flags: ["no_checkout"] },
        b: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 },
        c: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 },
      },
    });
    expect(r.status).toBe("fail");
    expect(r.reasons.map((x) => x.code)).toEqual(["F1", "F2"]);
    expect(r.reasons[0].text).toBe("ได้ 2/3 ชม. (67%) ขาด 0.4 ชม.");
    expect(r.reasons[1].text).toBe("ไม่เช็กเอาต์: อบรมคุณธรรม (ไม่นับ 1 ชม.)");
  });

  it("F3 ทุจริต (ครูยืนยันแล้ว) = ไม่ผ่าน แม้ชั่วโมงครบ", () => {
    const r = evaluateStudent({
      ...base,
      activities: acts([["a", "อบรมคุณธรรม", 3], ["b", "จิตอาสา", 1]]),
      attendance: { a: { checkInAt: 1, checkOutAt: 2, hoursEarned: 3 }, b: { checkInAt: 1, checkOutAt: 2, hoursEarned: 0, flags: ["fraud_confirmed"] } },
    });
    expect(r.status).toBe("fail");
    expect(r.reasons.map((x) => x.code)).toEqual(["F3"]);
    expect(r.reasons[0].text).toContain("จิตอาสา");
  });

  it("การลาที่อนุมัติแล้วหักชั่วโมงกิจกรรมนั้นออกจากฐาน", () => {
    const r = evaluateStudent({
      ...base,
      approvedLeaves: new Set(["c"]),
      activities: acts([["a", "อบรมคุณธรรม", 1], ["b", "วันต้านยาเสพติด", 1], ["c", "อบรมพัฒนา", 1]]),
      attendance: { a: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 }, b: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 } },
    });
    expect(r.leaveHours).toBe(1);
    expect(r.baseHours).toBe(2);
    expect(r.thresholdHours).toBe(1.6);
    expect(r.status).toBe("pass");
  });

  it("ผ่าน (ซ่อม) เมื่อผ่านได้เพราะกิจกรรมซ่อม", () => {
    const r = evaluateStudent({
      ...base,
      activities: acts([["a", "อบรมคุณธรรม", 1], ["b", "วันต้านยาเสพติด", 1], ["c", "อบรมพัฒนา", 1], ["r", "กิจกรรมซ่อม", 1, true, true]]),
      attendance: {
        a: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 },
        b: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 },
        r: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 },
      },
    });
    expect(r.status).toBe("pass_remedial");
    expect(r.remedialHours).toBe(1);
  });

  it("ระหว่างภาค: เหลือกิจกรรมพอ = อยู่ระหว่างสะสม, ขาดเล็กน้อย = เสี่ยง, ขาดมาก = ไม่ผ่าน", () => {
    const list = acts([["a", "อบรมคุณธรรม", 1], ["b", "วันต้านยาเสพติด", 1], ["c", "อบรมพัฒนา", 1, false]]);
    const inProgress = evaluateStudent({ ...base, finalized: false, activities: list, attendance: { a: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 }, b: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 } } });
    expect(inProgress.status).toBe("in_progress");
    expect(inProgress.remainingHours).toBe(1);

    const atRisk = evaluateStudent({ ...base, finalized: false, activities: list, attendance: { a: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 } } });
    // ได้ 1 + เหลือ 1 = 2 < 2.4 แต่ขาดเพียง 0.4 (≤ 1 ชม.)
    expect(atRisk.status).toBe("at_risk");
    expect(atRisk.reasons[0].code).toBe("F1");
    expect(atRisk.reasons[0].text).toContain("วันต้านยาเสพติด");

    const fail = evaluateStudent({ ...base, finalized: false, activities: list, attendance: {} });
    // ได้ 0 + เหลือ 1 = 1 ขาด 1.4 (> 1 ชม.)
    expect(fail.status).toBe("fail");
  });

  it("อยู่ไม่ครบตามเกณฑ์ (เช็กอิน+เช็กเอาต์ แต่ไม่ได้ชั่วโมง) ถูกระบุในรายการที่ขาด", () => {
    const r = evaluateStudent({
      ...base,
      activities: acts([["a", "อบรมคุณธรรม", 1], ["b", "วันต้านยาเสพติด", 1], ["c", "อบรมพัฒนา", 1]]),
      attendance: { a: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 }, b: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 }, c: { checkInAt: 1, checkOutAt: 2, hoursEarned: 0 } },
    });
    expect(r.status).toBe("fail");
    expect(r.reasons[0].text).toContain("อบรมพัฒนา (อยู่ไม่ครบตามเกณฑ์)");
  });

  it("passPercent ตั้งค่าได้", () => {
    const r = evaluateStudent({
      ...base,
      passPercent: 60,
      activities: acts([["a", "อบรมคุณธรรม", 1], ["b", "วันต้านยาเสพติด", 1], ["c", "อบรมพัฒนา", 1]]),
      attendance: { a: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 }, b: { checkInAt: 1, checkOutAt: 2, hoursEarned: 1 } },
    });
    expect(r.status).toBe("pass");
  });
});

describe("คะแนนเชิงบวก", () => {
  const off = { onTimeBonus: { enabled: false, points: 1 }, streakBonus: { enabled: false, streak: 3, points: 3 } };
  it("+5 ต่อการเข้าร่วม 1 ครั้ง โบนัสปิดไว้เป็นค่าเริ่มต้น", () => {
    const r = attendancePoints({ basePoints: 5, onTime: true, previousStreak: 2, ...off });
    expect(r.entries).toEqual([{ source: "attendance", points: 5, reason: "เข้าร่วมกิจกรรมครบ (เช็กอิน + เช็กเอาต์)" }]);
    expect(r.newStreak).toBe(3);
  });
  it("โบนัสตรงเวลา และโบนัสต่อเนื่อง N ครั้ง เมื่อเปิดใช้", () => {
    const r = attendancePoints({
      basePoints: 5,
      onTime: true,
      previousStreak: 2,
      onTimeBonus: { enabled: true, points: 1 },
      streakBonus: { enabled: true, streak: 3, points: 3 },
    });
    expect(r.entries.map((e) => [e.source, e.points])).toEqual([["attendance", 5], ["ontime_bonus", 1], ["streak_bonus", 3]]);
  });
  it("มาสายรีเซ็ตการนับต่อเนื่อง", () => {
    const r = attendancePoints({ basePoints: 5, onTime: false, previousStreak: 2, onTimeBonus: { enabled: true, points: 1 }, streakBonus: { enabled: true, streak: 3, points: 3 } });
    expect(r.newStreak).toBe(0);
    expect(r.entries).toHaveLength(1);
  });
  it("นับตรงเวลาต่อเนื่องใหม่จากประวัติที่เหลือ (หลังลบผลการเช็กอิน)", () => {
    const r = (outAt: number, onTime = true, fraud = false) => ({ outAt, onTime, fraud });
    expect(onTimeStreakOf([])).toBe(0);
    expect(onTimeStreakOf([r(3), r(1, false), r(2)])).toBe(2);
    expect(onTimeStreakOf([r(1), r(2), r(3, true, true)])).toBe(0);
  });
});
