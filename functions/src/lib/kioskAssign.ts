import type { Transaction } from "firebase-admin/firestore";
import { db, Timestamp } from "./firebase";
import type { AppSettings } from "./settings";
import {
  computeKioskCount,
  effectiveRate,
  effectiveSharePercent,
  planKiosks,
  type KioskPlan,
} from "./kiosk";
import { computeWindowTimes, windowMinutes } from "./windows";
import type { ActivityDoc } from "./activity";

export interface PlanContext {
  sharePercent: number;
  shareSource: string;
  rate: number;
  checkInMinutes: number;
  checkOutMinutes: number;
}

/** นับนักเรียนกลุ่มเป้าหมาย (สถานะใช้งาน) */
export async function countTargets(classIds: string[], studentIds: string[]): Promise<number> {
  let total = 0;
  for (let i = 0; i < classIds.length; i += 30) {
    const q = db
      .collection("students")
      .where("classId", "in", classIds.slice(i, i + 30))
      .where("status", "==", "active");
    total += (await q.count().get()).data().count;
  }
  if (studentIds.length > 0) {
    // นักเรียนรายบุคคลที่ไม่อยู่ในห้องเป้าหมาย
    for (let i = 0; i < studentIds.length; i += 30) {
      const snap = await db.getAll(...studentIds.slice(i, i + 30).map((id) => db.doc(`students/${id}`)));
      total += snap.filter((s) => s.exists && s.get("status") === "active" && !classIds.includes(s.get("classId"))).length;
    }
  }
  return total;
}

/** ข้อมูลประกอบสูตร: kioskShare จากประวัติ และความเร็วที่วัดได้จริง */
export async function planContext(
  a: Pick<ActivityDoc, "start" | "end" | "windows" | "noPhones" | "kioskShare" | "kioskMethod">,
  settings: AppSettings,
): Promise<PlanContext> {
  const hist = await db
    .collection("activities")
    .where("status", "==", "closed")
    .orderBy("closedAt", "desc")
    .limit(10)
    .get();
  const history: number[] = [];
  hist.forEach((d) => {
    const v = d.get("actual.kioskSharePercent");
    if (typeof v === "number" && d.get("noPhones") !== true && (d.get("modes") as string[] | undefined)?.includes("D")) {
      history.push(v);
    }
  });
  history.reverse();
  const share = effectiveSharePercent({
    noPhones: a.noPhones,
    override: a.kioskShare,
    history,
    defaultPercent: settings.kiosk.defaultSharePercent,
    historyMin: settings.kiosk.historyMinActivities,
  });
  const kiosks = await db.collection("kiosks").where("status", "==", "active").get();
  const measured: number[] = [];
  kiosks.forEach((k) => {
    const v = k.get(`measuredRate.${a.kioskMethod}`);
    if (typeof v === "number") measured.push(v);
  });
  const fallback = a.kioskMethod === "face" ? settings.kiosk.rateFacePerMin : settings.kiosk.rateQrPerMin;
  const times = computeWindowTimes(a.start.toMillis(), a.end.toMillis(), { ...settings.windows, ...a.windows });
  const mins = windowMinutes(times);
  return {
    sharePercent: share.percent,
    shareSource: share.source,
    rate: effectiveRate(measured, fallback),
    checkInMinutes: mins.checkIn,
    checkOutMinutes: mins.checkOut,
  };
}

/** เครื่องที่ว่าง (ไม่ถูกจองโดยกิจกรรมอื่นที่เวลาทับกัน) อ่านภายใน transaction */
export async function availableKiosks(
  tx: Transaction,
  windowStart: number,
  windowEnd: number,
  excludeActivityId: string | null,
): Promise<string[]> {
  const kiosks = await tx.get(db.collection("kiosks").where("status", "==", "active"));
  const overlapping = await tx.get(
    db
      .collection("activities")
      .where("status", "==", "published")
      .where("windowStart", "<", Timestamp.fromMillis(windowEnd)),
  );
  const busy = new Set<string>();
  overlapping.forEach((d) => {
    if (d.id === excludeActivityId) return;
    const we = (d.get("windowEnd") as Timestamp | undefined)?.toMillis() ?? 0;
    if (we > windowStart) ((d.get("assignedKiosks") as string[]) ?? []).forEach((k) => busy.add(k));
  });
  return kiosks.docs
    .map((k) => k.id)
    .filter((id) => !busy.has(id))
    .sort((x, y) => x.localeCompare(y, "en", { numeric: true }));
}

/** คำนวณแผนและเลือกเครื่อง (คงเครื่องเดิมไว้ก่อนถ้ายังว่าง) */
export function assignKiosks(opts: {
  ctx: PlanContext;
  targetCount: number;
  settings: AppSettings;
  method: "face" | "qr";
  spare: number | null;
  override: number | null;
  enabled: boolean;
  available: string[];
  current: string[];
}): { plan: KioskPlan; assigned: string[] } {
  const count = computeKioskCount({
    targetCount: opts.targetCount,
    sharePercent: opts.ctx.sharePercent,
    ratePerMin: opts.ctx.rate,
    checkInMinutes: opts.ctx.checkInMinutes,
    checkOutMinutes: opts.ctx.checkOutMinutes,
    spare: opts.spare ?? opts.settings.kiosk.spare,
    utilization: opts.settings.kiosk.utilization,
  });
  const plan = planKiosks({
    count,
    sharePercent: opts.ctx.sharePercent,
    shareSource: opts.ctx.shareSource,
    method: opts.method,
    override: opts.enabled ? opts.override : 0,
    available: opts.available.length,
    utilization: opts.settings.kiosk.utilization,
  });
  const ordered = [
    ...opts.current.filter((k) => opts.available.includes(k)),
    ...opts.available.filter((k) => !opts.current.includes(k)),
  ];
  return { plan, assigned: ordered.slice(0, plan.assignedCount) };
}
