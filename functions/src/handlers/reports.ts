import { onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions/v2";
import type { DocumentSnapshot, Query } from "firebase-admin/firestore";
import { callOpts, REGION } from "../config";
import { bucket, db, FieldValue, Timestamp } from "../lib/firebase";
import { moduleOn, requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { ctxOf, requireTeacher, type StudentDoc } from "../lib/ctx";
import { getSettings } from "../lib/settings";
import { classLabel, obj, RE, str } from "../lib/validate";
import { classInYear } from "../lib/schoolYear";
import { writeAudit } from "../lib/audit";
import { rebuildDaySummary, type ClassCell } from "../lib/summaries";
import { loadLogo, renderPdf, reportHeader } from "../lib/pdf";
import { dateKey, dayRange, thaiDate, thaiDateShort, thaiTime } from "../lib/time";
import { sendToTopic } from "../lib/notify";

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 1000) / 10}%` : "-");

/** สร้าง PDF สรุปการเข้าร่วมประจำวัน แล้วเก็บที่ reports/daily/YYYY-MM-DD.pdf */
export async function buildDailyReport(key: string): Promise<string> {
  const settings = await getSettings();
  const summary = await rebuildDaySummary(key);
  const logo = await loadLogo(settings);
  const acts = (summary.activities as Record<string, unknown>[]) ?? [];
  const totals = summary.totals as ClassCell;

  const actRows = acts.map((a) => {
    const t = a.totals as ClassCell;
    return [
      `${thaiTime(a.start as number)}–${thaiTime(a.end as number)}`,
      String(a.name),
      String(a.location ?? ""),
      String(a.ownerName ?? ""),
      { text: String(t.e), alignment: "right" },
      { text: String(t.a), alignment: "right" },
      { text: pct(t.a, t.e), alignment: "right" },
      { text: String(t.o), alignment: "right" },
      { text: String(t.c), alignment: "right" },
    ];
  });
  const perClass: Record<string, ClassCell> = {};
  for (const a of acts) {
    for (const [cid, c] of Object.entries(a.perClass as Record<string, ClassCell>)) {
      const x = (perClass[cid] ??= { e: 0, a: 0, o: 0, c: 0 });
      x.e += c.e; x.a += c.a; x.o += c.o; x.c += c.c;
    }
  }
  const classRows = Object.entries(perClass)
    .sort(([x], [y]) => x.localeCompare(y, "en", { numeric: true }))
    .map(([cid, c]) => [classLabel(cid), { text: String(c.e), alignment: "right" }, { text: String(c.a), alignment: "right" }, { text: String(c.e - c.a), alignment: "right" }, { text: pct(c.a, c.e), alignment: "right" }, { text: String(c.a - c.o), alignment: "right" }]);

  const content: unknown[] = [
    reportHeader(settings, "สรุปการเข้าร่วมกิจกรรมประจำวัน", `ประจำวันที่ ${thaiDate(dayRange(key).start)}`, logo),
  ];
  if (acts.length === 0) {
    content.push({ text: "วันนี้ไม่มีกิจกรรม", margin: [0, 20, 0, 0] });
  } else {
    content.push(
      { text: `ภาพรวม: เป้าหมาย ${totals.e} คน เข้าร่วม ${totals.a} คน (${pct(totals.a, totals.e)}) ตรงเวลา ${totals.o} คน (${pct(totals.o, totals.a)}) เข้าร่วมครบ ${totals.c} คน`, margin: [0, 0, 0, 6] },
      { text: "รายกิจกรรม", style: "h2" },
      {
        table: {
          headerRows: 1,
          widths: [62, "*", 60, 70, 34, 34, 36, 34, 30],
          body: [
            ["เวลา", "กิจกรรม", "สถานที่", "ผู้รับผิดชอบ", "เป้าหมาย", "เข้าร่วม", "ร้อยละ", "ตรงเวลา", "ครบ"].map((h) => ({ text: h, style: "th" })),
            ...actRows,
          ],
        },
        layout: "lightHorizontalLines",
        fontSize: 13,
      },
      { text: "แยกตามห้อง", style: "h2" },
      {
        table: {
          headerRows: 1,
          widths: ["*", 60, 60, 60, 60, 60],
          body: [["ห้อง", "เป้าหมาย", "เข้าร่วม", "ไม่เข้า", "ร้อยละ", "สาย"].map((h) => ({ text: h, style: "th" })), ...classRows],
        },
        layout: "lightHorizontalLines",
        fontSize: 13,
      },
    );
  }
  const buf = await renderPdf({ content, info: { title: `สรุปการเข้าร่วมประจำวัน ${key}` } });
  const path = `reports/daily/${key}.pdf`;
  await bucket().file(path).save(buf, { contentType: "application/pdf", resumable: false });
  await db.doc(`summaries/day_${key}`).set({ pdfPath: path, pdfAt: FieldValue.serverTimestamp() }, { merge: true });
  return path;
}

/** สร้างรายงานประจำวันอัตโนมัติ 17:00 น. (เวลาประเทศไทย) */
export const dailyReport = onSchedule(
  { schedule: "0 17 * * *", timeZone: "Asia/Bangkok", region: REGION, memory: "1GiB", timeoutSeconds: 300 },
  async () => {
    if (!(await moduleOn("dailyReport"))) return;
    const key = dateKey(Date.now());
    const path = await buildDailyReport(key);
    logger.info("สร้างรายงานประจำวันแล้ว", { path });
    await sendToTopic("role_executive", { title: "รายงานประจำวันพร้อมแล้ว", body: `สรุปการเข้าร่วมกิจกรรม ${thaiDateShort(Date.now())}`, link: "/t/reports" });
  },
);

/** สร้างรายงานประจำวันย้อนหลัง/ทันที (ฝ่ายกิจการฯ/ผู้ดูแลระบบ) */
export const runDailyReport = onCall(callOpts({ memory: "1GiB", timeoutSeconds: 300 }), async (req) => {
  const ctx = ctxOf(req);
  await requireTeacher(ctx, "affairs", "admin", "executive");
  const d = obj(req.data);
  const key = str(d.date, "วันที่", { optional: true, pattern: /^\d{4}-\d{2}-\d{2}$/ }) || dateKey(Date.now());
  const path = await buildDailyReport(key);
  return { path };
});

/**
 * ส่งออกคะแนนเข้าระบบคะแนนพฤติกรรม (ผู้ดูแลระบบ)
 * เลือกภาคเรียน หรือช่วงวันที่ → รวมคะแนนที่ยังไม่เคยส่งออก บันทึก exportedBatchId ใน ledger เพื่อกันส่งซ้ำ
 */
export const exportBehaviorScores = onCall(callOpts({ timeoutSeconds: 300, memory: "512MiB" }), async (req) => {
  await requireModule("behaviorExport");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "admin");
  const d = obj(req.data);
  const settings = await getSettings();
  const semesterId = str(d.semesterId, "ภาคเรียน", { optional: true, pattern: RE.docId });
  const from = str(d.from, "วันที่เริ่ม", { optional: true, pattern: /^\d{4}-\d{2}-\d{2}$/ });
  const to = str(d.to, "วันที่สิ้นสุด", { optional: true, pattern: /^\d{4}-\d{2}-\d{2}$/ });
  if (!semesterId && !(from && to)) fail("invalid-argument", "กรุณาเลือกภาคเรียน หรือช่วงวันที่");
  if (from && to && to < from) fail("invalid-argument", "วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม");

  let q: Query = db.collection("pointsLedger").where("exportedBatchId", "==", null);
  let rangeText: string;
  let year: number | null = null; // ภาคเรียนของปีก่อน: แสดงห้องของปีนั้น
  if (semesterId) {
    q = q.where("semesterId", "==", semesterId);
    const sem = await db.doc(`semesters/${semesterId}`).get();
    rangeText = (sem.get("label") as string) ?? semesterId;
    if (sem.get("frozen") === true) year = sem.get("year") as number;
  } else {
    q = q.where("createdAt", ">=", Timestamp.fromMillis(dayRange(from).start)).where("createdAt", "<", Timestamp.fromMillis(dayRange(to).end));
    rangeText = `${thaiDateShort(dayRange(from).start)} – ${thaiDateShort(dayRange(to).start)}`;
  }
  const snap = await q.get();
  if (snap.empty) return { batchId: null, rows: [], columns: settings.behaviorExport.columns, sheetName: settings.behaviorExport.sheetName, message: "ไม่มีคะแนนใหม่ที่ยังไม่ได้ส่งออก" };

  const agg = new Map<string, { points: number; details: string[]; refs: DocumentSnapshot[] }>();
  snap.forEach((doc) => {
    const sid = doc.get("studentId") as string;
    const x = agg.get(sid) ?? { points: 0, details: [], refs: [] };
    x.points += (doc.get("points") as number) ?? 0;
    const label = (doc.get("activityName") as string) || (doc.get("reason") as string) || "";
    const p = doc.get("points") as number;
    x.details.push(`${label} (${p > 0 ? "+" : ""}${p})`);
    x.refs.push(doc);
    agg.set(sid, x);
  });
  const ids = [...agg.keys()];
  const students = new Map<string, StudentDoc>();
  for (let i = 0; i < ids.length; i += 100) {
    (await db.getAll(...ids.slice(i, i + 100).map((x) => db.doc(`students/${x}`)))).forEach((s) => {
      if (!s.exists) return;
      const v = s.data() as StudentDoc;
      students.set(s.id, { ...v, ...(year === null ? null : classInYear(v, year)) });
    });
  }
  const rows = ids
    .map((sid) => {
      const s = students.get(sid);
      const x = agg.get(sid)!;
      return {
        studentId: sid,
        fullName: s?.fullName ?? "",
        classLabel: s ? classLabel(s.classId) : "",
        classId: s?.classId ?? "",
        number: s?.number ?? 0,
        points: x.points,
        detail: x.details.join(", "),
        dateRange: rangeText,
      };
    })
    .filter((r) => r.points !== 0)
    .sort((a, b) => a.classId.localeCompare(b.classId, "en", { numeric: true }) || a.number - b.number);

  const batchRef = db.collection("exportBatches").doc();
  await batchRef.set({
    createdAt: FieldValue.serverTimestamp(),
    createdBy: t.id,
    createdByName: t.data.name,
    semesterId: semesterId || null,
    from: from || null,
    to: to || null,
    rangeText,
    columns: settings.behaviorExport.columns,
    sheetName: settings.behaviorExport.sheetName,
    rows,
    count: rows.length,
    entryCount: snap.size,
  });
  let wb = db.batch();
  let n = 0;
  for (const doc of snap.docs) {
    wb.update(doc.ref, { exportedBatchId: batchRef.id, exportedAt: FieldValue.serverTimestamp() });
    if (++n % 400 === 0) {
      await wb.commit();
      wb = db.batch();
    }
  }
  await wb.commit();
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "export_behavior_scores", target: `exportBatches/${batchRef.id}`, after: { rows: rows.length, entries: snap.size, rangeText } });
  return { batchId: batchRef.id, rows, columns: settings.behaviorExport.columns, sheetName: settings.behaviorExport.sheetName, rangeText };
});
