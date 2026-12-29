// รายงาน PDF (pdfmake + ฟอนต์ TH Sarabun New) และ Excel (SheetJS)
import { state } from "./state";
import { awardedHours, hoursText, isShare, requiredHours, statusLabelsOf, statusText, trainingText } from "./hours";
import { classLabel, classSort, MODE_SHORT } from "./labels";
import { fmtNum, thaiDate, thaiDateShort, thaiDateTime, thaiTime, toMs } from "./time";
import { mailText } from "./passwordReset";
import { loadPaperFont, toPdfContent } from "./paper";
import { loadConsentLetter } from "./paperAssets";
import { buildConsentLetter } from "./consentLetter";

let pdfMakeP = null;

async function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** โหลด pdfmake และฝังฟอนต์ TH Sarabun New (ครั้งแรกเท่านั้น) */
async function pdfMake() {
  pdfMakeP ??= (async () => {
    const mod = await import("pdfmake/build/pdfmake");
    const pm = mod.default ?? mod;
    const files = ["THSarabunNew-Regular.ttf", "THSarabunNew-Bold.ttf", "THSarabunNew-Italic.ttf", "THSarabunNew-BoldItalic.ttf"];
    const vfs = {};
    await Promise.all(
      files.map(async (f) => {
        const res = await fetch(`${import.meta.env.BASE_URL}fonts/${f}`);
        if (!res.ok) throw new Error("โหลดฟอนต์ภาษาไทยสำหรับ PDF ไม่สำเร็จ");
        vfs[f] = await toBase64(await res.arrayBuffer());
      }),
    );
    pm.addVirtualFileSystem(vfs);
    pm.addFonts({
      THSarabunNew: { normal: files[0], bold: files[1], italics: files[2], bolditalics: files[3] },
    });
    return pm;
  })().catch((e) => {
    pdfMakeP = null;
    throw e;
  });
  return pdfMakeP;
}

function logo() {
  const u = state.publicSettings.logoUrl;
  return typeof u === "string" && /^data:image\/(png|jpeg);base64,/.test(u) ? u : null;
}

/** หัวกระดาษมาตรฐาน: ชื่อโรงเรียน โลโก้ ชื่อรายงาน วันที่ออกรายงาน (พ.ศ.) */
export function header(title, subtitle) {
  const stack = [
    { text: state.publicSettings.schoolName, style: "school" },
    { text: title, style: "title" },
    ...(subtitle ? [{ text: subtitle, style: "subtitle" }] : []),
    { text: `วันที่ออกรายงาน ${thaiDate(Date.now())}`, style: "issued" },
  ];
  const img = logo();
  return {
    columns: img ? [{ image: img, width: 50, height: 50 }, { stack, margin: [10, 0, 0, 0] }] : [{ stack }],
    margin: [0, 0, 0, 8],
  };
}

const styles = {
  school: { fontSize: 20, bold: true },
  title: { fontSize: 18, bold: true },
  subtitle: { fontSize: 15 },
  issued: { fontSize: 12, color: "#555555" },
  th: { bold: true, fillColor: "#eeeeee" },
  h2: { fontSize: 16, bold: true, margin: [0, 6, 0, 4] },
  small: { fontSize: 12 },
};

async function savePdf(doc, filename) {
  const pm = await pdfMake();
  await pm
    .createPdf({
      pageSize: "A4",
      pageMargins: [32, 32, 32, 40],
      defaultStyle: { font: "THSarabunNew", fontSize: 14 },
      styles,
      footer: (cur, total) => ({ text: `หน้า ${cur}/${total}`, alignment: "right", margin: [0, 10, 32, 0], fontSize: 12 }),
      info: { title: filename.replace(/\.pdf$/, ""), creator: state.publicSettings.schoolName },
      ...doc,
    })
    .download(filename);
}

const th = (labels) => labels.map((t) => ({ text: t, style: "th" }));
const r = (v) => ({ text: String(v), alignment: "right" });

/** สร้างไฟล์ Excel จากหลายชีต: [{ name, rows: [[...], ...], widths? }] */
export async function saveXlsx(sheets, filename) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const used = new Set();
  for (const s of sheets) {
    let name = String(s.name).replace(/[\\/?*[\]:]/g, "-").slice(0, 31) || "Sheet";
    while (used.has(name)) name = `${name.slice(0, 28)}-${used.size}`;
    used.add(name);
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    if (s.widths) ws["!cols"] = s.widths.map((w) => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, filename);
}

export const sheetName = (classId) => classLabel(classId).replace("/", "-");

// ---------------- รายชื่อเข้า/ไม่เข้า/สาย แยกห้อง (รายกิจกรรม) ----------------

/** แถวข้อมูลการเข้าร่วมของกิจกรรม: students = รายชื่อกลุ่มเป้าหมาย, att = map studentId → attendance, leaves = Set */
export function attendanceRows(students, att, leaves) {
  return students.map((s) => {
    const a = att[s.studentId];
    let status = "ไม่เข้า";
    if (a?.checkInAt) status = a.onTime ? "เข้า (ตรงเวลา)" : "เข้า (สาย)";
    else if (leaves?.has(s.studentId)) status = "ลา";
    return {
      classId: s.classId,
      number: s.number,
      studentId: s.studentId,
      name: s.fullName,
      status,
      in: a?.checkInAt ? thaiTime(a.checkInAt) : "",
      out: a?.checkOutAt ? thaiTime(a.checkOutAt) : "",
      mode: a?.mode ? MODE_SHORT[a.mode] ?? a.mode : "",
      hours: a?.hoursEarned ?? 0,
    };
  });
}

function groupByClass(rows) {
  const m = new Map();
  for (const x of rows) {
    if (!m.has(x.classId)) m.set(x.classId, []);
    m.get(x.classId).push(x);
  }
  return [...m.entries()].sort(([a], [b]) => classSort(a, b)).map(([c, list]) => [c, list.sort((a, b) => a.number - b.number)]);
}

export async function attendancePdf(activity, rows) {
  const groups = groupByClass(rows);
  const content = [];
  groups.forEach(([cid, list], i) => {
    const come = list.filter((x) => x.status.startsWith("เข้า")).length;
    const late = list.filter((x) => x.status === "เข้า (สาย)").length;
    const leave = list.filter((x) => x.status === "ลา").length;
    content.push(
      header(`รายชื่อการเข้าร่วมกิจกรรม: ${activity.name}`, `${classLabel(cid)} · ${thaiDate(activity.start)} ${thaiTime(activity.start)}–${thaiTime(activity.end)}`),
      { text: `ทั้งหมด ${list.length} คน · เข้า ${come} · สาย ${late} · ลา ${leave} · ไม่เข้า ${list.length - come - leave}`, margin: [0, 0, 0, 6] },
      {
        table: {
          headerRows: 1,
          widths: [28, 60, "*", 70, 46, 46, 40, 30],
          body: [th(["เลขที่", "รหัส", "ชื่อ-สกุล", "สถานะ", "เข้า", "ออก", "วิธี", "ชม."]), ...list.map((x) => [r(x.number), x.studentId, x.name, x.status, x.in, x.out, x.mode, r(fmtNum(x.hours))])],
        },
        layout: "lightHorizontalLines",
        fontSize: 13,
        ...(i < groups.length - 1 ? { pageBreak: "after" } : {}),
      },
    );
  });
  if (!content.length) content.push(header(`รายชื่อการเข้าร่วมกิจกรรม: ${activity.name}`), { text: "ไม่มีข้อมูล" });
  await savePdf({ content }, `เข้าร่วม-${activity.name}.pdf`);
}

export async function attendanceXlsx(activity, rows) {
  const sheets = groupByClass(rows).map(([cid, list]) => ({
    name: sheetName(cid),
    widths: [7, 12, 30, 14, 10, 10, 10, 6],
    rows: [
      [`${state.publicSettings.schoolName} – ${activity.name} – ${classLabel(cid)}`],
      [`วันที่ ${thaiDate(activity.start)} (ออกรายงาน ${thaiDate(Date.now())})`],
      ["เลขที่", "รหัส", "ชื่อ-สกุล", "สถานะ", "เวลาเข้า", "เวลาออก", "วิธี", "ชม."],
      ...list.map((x) => [x.number, x.studentId, x.name, x.status, x.in, x.out, x.mode, x.hours]),
    ],
  }));
  await saveXlsx(sheets, `เข้าร่วม-${activity.name}.xlsx`);
}

// ---------------- รายงานผลการจัดกิจกรรม (A4) ----------------

/** perClass = [{ classId, total, in, late, out }] · photos = { images: [data URL], total } */
export async function activityReportPdf(activity, { report, ratings, perClass, photos }) {
  const sum = (k) => perClass.reduce((n, c) => n + c[k], 0);
  const share = (n, d) => (d ? `${fmtNum((n / d) * 100)}%` : "-");
  const para = (title, text) => [{ text: title, style: "h2" }, { text: text || "-", margin: [0, 0, 0, 4] }];
  const pairs = [];
  const images = photos?.images ?? [];
  for (let i = 0; i < images.length; i += 2) pairs.push({ columns: images.slice(i, i + 2).map((image) => ({ image, fit: [258, 178], alignment: "center" })), columnGap: 12, margin: [0, 0, 0, 8], unbreakable: true });
  const row = (c, label) => [label, r(c.total), r(c.in), r(c.late), r(c.out), r(share(c.in, c.total)), r(share(c.out, c.total))];
  const all = { total: sum("total"), in: sum("in"), late: sum("late"), out: sum("out") };
  await savePdf(
    {
      content: [
        header("รายงานผลการจัดกิจกรรม", activity.name),
        {
          table: {
            widths: [92, "*"],
            body: [
              ["วันและเวลา", `${thaiDate(activity.start)} ${thaiTime(activity.start)}–${thaiTime(activity.end)}`],
              ["สถานที่", activity.location?.name || "จุดกิจกรรม"],
              ["ผู้รับผิดชอบ", activity.ownerNames?.length ? activity.ownerNames.join(", ") : activity.ownerName ?? "-"],
              ...(activity.description ? [["รายละเอียด", activity.description]] : []),
              ["ผู้เข้าร่วม", `${all.in} จาก ${all.total} คน (${share(all.in, all.total)}) · เช็กเอาต์แล้ว ${all.out} คน`],
              ["ผลประเมิน", ratings?.average ? `${fmtNum(ratings.average)} จาก 5 (ผู้ประเมิน ${ratings.n} คน)` : ratings?.n ? `มีผู้ประเมิน ${ratings.n} คน ยังไม่ถึง ${ratings.min} คน` : "ยังไม่มีผู้ประเมิน"],
            ].map(([k, v]) => [{ text: k, bold: true }, v]),
          },
          layout: "noBorders",
        },
        ...para("ผลการดำเนินงาน", report?.result ?? "ยังไม่ได้ส่งรายงาน"),
        ...para("ปัญหาและอุปสรรค", report?.problems),
        ...para("ข้อเสนอแนะ", report?.suggestions),
        { text: "การเข้าร่วมรายห้อง", style: "h2" },
        {
          table: {
            headerRows: 1,
            widths: ["*", 55, 55, 45, 60, 65, 65],
            body: [th(["ห้อง", "เป้าหมาย", "มาร่วม", "สาย", "เช็กเอาต์", "ร้อยละที่มา", "ร้อยละที่ครบ"]), ...perClass.map((c) => row(c, classLabel(c.classId))), row(all, "รวม").map((c) => (typeof c === "string" ? { text: c, bold: true } : { ...c, bold: true }))],
          },
          layout: "lightHorizontalLines",
          fontSize: 13,
        },
        ...(pairs.length ? [{ text: "ภาพกิจกรรม", style: "h2" }, ...pairs] : []),
        ...((photos?.total ?? 0) > images.length ? [{ text: `มีภาพกิจกรรมในระบบทั้งหมด ${photos.total} ภาพ`, style: "small" }] : []),
        {
          unbreakable: true,
          margin: [0, 24, 0, 0],
          columns: [
            { width: "*", text: "" },
            { width: 240, alignment: "center", stack: ["ลงชื่อ........................................................", `(${report?.createdByName ?? activity.ownerNames?.[0] ?? activity.ownerName ?? "................................................"})`, "ผู้รายงาน"] },
          ],
        },
      ],
    },
    `รายงานผลการจัดกิจกรรม-${activity.name}.pdf`.replace(/[\\/:*?"<>|]/g, "-"),
  );
}

// ---------------- ผลผ่าน/ไม่ผ่านพร้อมเหตุผล ----------------

function resultGroups(results, classIds) {
  const m = new Map((classIds ?? []).map((c) => [c, []]));
  for (const x of results) {
    if (!m.has(x.classId)) m.set(x.classId, []);
    m.get(x.classId).push(x);
  }
  return [...m.entries()].sort(([a], [b]) => classSort(a, b)).map(([c, list]) => [c, list.sort((a, b) => a.number - b.number)]);
}

const reasonText = (x) => (x.reasons ?? []).map((r) => `${r.code} ${r.text}`).join("\n");

const SHORT_STATUS = { pass: "ผ่าน", pass_remedial: "ผ่าน(ซ่อม)", at_risk: "เสี่ยง", fail: "ไม่ผ่าน" };
const finalNote = (semester) => (semester?.status === "closed" ? "" : " · ผลถึงตอนนี้ ยังไม่ใช่ผลปลายภาค");

/** หัวกระดาษแบบกะทัดรัด (บรรทัดเดียว) สำหรับรายงานที่ต้องจบใน 1 หน้า */
function compactHeader(title, subtitle) {
  const img = logo();
  const text = {
    stack: [
      { text: `${state.publicSettings.schoolName} · ${title}`, bold: true, fontSize: 15 },
      { text: `${subtitle} · วันที่ออกรายงาน ${thaiDate(Date.now())}`, fontSize: 11, color: "#555555" },
    ],
  };
  return { columns: img ? [{ image: img, width: 30, height: 30 }, { ...text, margin: [6, 0, 0, 0] }] : [text], margin: [0, 0, 0, 4] };
}

const compactLayout = {
  hLineWidth: (i) => (i === 1 ? 0.8 : 0.3),
  vLineWidth: () => 0,
  hLineColor: () => "#999999",
  paddingTop: () => 0.5,
  paddingBottom: () => 0.5,
  paddingLeft: () => 3,
  paddingRight: () => 3,
};

/** PDF 1 ห้องต่อหน้า (A4 แนวตั้ง จัดให้ห้องขนาดปกติ ~40 คน จบใน 1 หน้า) */
export async function resultsPdf(semester, results, classIds) {
  const groups = resultGroups(results, classIds);
  const content = [];
  groups.forEach(([cid, list], i) => {
    const count = (st) => list.filter((x) => x.status === st).length;
    content.push(
      compactHeader(`ผลการประเมินชั่วโมงสาธารณประโยชน์ ${classLabel(cid)}`, `${semester?.label ?? ""}${finalNote(semester)}`),
      {
        text: `ทั้งหมด ${list.length} คน · ผ่าน ${count("pass")} · ผ่าน (ซ่อม) ${count("pass_remedial")} · เสี่ยง ${count("at_risk")} · ไม่ผ่าน ${count("fail")} · ${statusLabelsOf(semester).in_progress} ${count("in_progress")}`,
        fontSize: 11,
        margin: [0, 0, 0, 3],
      },
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [14, 32, 96, 28, 30, 18, 36, "*"],
          body: [
            th(["ที่", "รหัส", "ชื่อ-สกุล", "ชม.ที่ได้", "อบรม", "%", "สถานะ", "เหตุผล"]),
            ...list.map((x) => [r(x.number), x.studentId, x.studentName, r(hoursText(x)), r(trainingText(x)), r(x.percent), SHORT_STATUS[x.status] ?? statusText(x), { text: reasonText(x), fontSize: 8.5, lineHeight: 0.95 }]),
          ],
        },
        layout: compactLayout,
        fontSize: 10.5,
        ...(i < groups.length - 1 ? { pageBreak: "after" } : {}),
      },
    );
  });
  await savePdf({ content, pageMargins: [24, 20, 24, 26], footer: (cur, total) => ({ text: `หน้า ${cur}/${total}`, alignment: "right", margin: [0, 6, 24, 0], fontSize: 10 }) }, `ผลผ่านไม่ผ่าน-${semester?.id ?? ""}.pdf`);
}

/** Excel 1 ห้องต่อชีต */
export async function resultsXlsx(semester, results, classIds) {
  const sheets = resultGroups(results, classIds).map(([cid, list]) => ({
    name: sheetName(cid),
    widths: [7, 12, 30, 12, 12, 12, 12, 12, 8, 16, 80],
    rows: [
      [`${state.publicSettings.schoolName} – ผลการประเมิน ${classLabel(cid)} ${semester?.label ?? ""}`],
      [`ออกรายงาน ${thaiDate(Date.now())}${finalNote(semester)}`],
      ["เลขที่", "รหัส", "ชื่อ-สกุล", "ชม.ที่ได้รับ", "ชม.ที่กำหนด", "อบรมที่ผ่าน", "อบรมที่ใช้คิด", "เกณฑ์อบรม", "%", "สถานะ", "เหตุผล"],
      ...list.map((x) => [x.number, x.studentId, x.studentName, awardedHours(x), requiredHours(x), x.earnedHours, x.baseHours, x.thresholdHours, x.percent, statusText(x), reasonText(x).replace(/\n/g, " | ")]),
    ],
  }));
  await saveXlsx(sheets, `ผลผ่านไม่ผ่าน-${semester?.id ?? ""}.xlsx`);
}

// ---------------- Activity Transcript รายบุคคล ----------------

export async function transcriptPdf(student, rows, ledger, results = []) {
  const sorted = [...rows].sort((a, b) => (toMs(a.activity?.start) ?? 0) - (toMs(b.activity?.start) ?? 0));
  const total = sorted.reduce((s, x) => s + (x.hoursEarned ?? 0), 0);
  const points = ledger.reduce((s, x) => s + (x.points ?? 0), 0);
  const content = [
    header("Activity Transcript (ใบแสดงผลการเข้าร่วมกิจกรรม)", `${student.fullName} · รหัส ${student.studentId} · ${classLabel(student.classId)} เลขที่ ${student.number}`),
    {
      table: {
        headerRows: 1,
        widths: [70, "*", 50, 50, 46, 34],
        body: [
          th(["วันที่", "กิจกรรม", "เข้า", "ออก", "วิธี", "ชม."]),
          ...sorted.map((x) => [thaiDateShort(x.activity?.start), x.activity?.name ?? "", x.checkInAt ? thaiTime(x.checkInAt) : "-", x.checkOutAt ? thaiTime(x.checkOutAt) : "-", MODE_SHORT[x.mode] ?? "", r(fmtNum(x.hoursEarned ?? 0))]),
        ],
      },
      layout: "lightHorizontalLines",
      fontSize: 13,
    },
    { text: `รวมชั่วโมงอบรม/กิจกรรมที่ผ่าน ${fmtNum(total)} ชั่วโมง · คะแนนเชิงบวกรวม ${points} คะแนน`, bold: true, margin: [0, 8, 0, 0] },
    ...results.map((x) => ({ text: `${x.semesterLabel ?? x.semesterId}: ชั่วโมงสาธารณประโยชน์ ${hoursText(x)} ชม. · ${statusText(x)}${isShare(x) ? ` (ผ่านอบรม ${trainingText(x)} ชม. ร้อยละ ${x.percent})` : ""}`, margin: [0, 2, 0, 0] })),
    { text: "\n\nลงชื่อ ................................................ ครูที่ปรึกษา\n\nลงชื่อ ................................................ หัวหน้างานกิจการนักเรียน", alignment: "right", margin: [0, 24, 0, 0] },
  ];
  await savePdf({ content }, `transcript-${student.studentId}.pdf`);
}

// ---------------- สรุปภาคเรียน / สารสนเทศประจำปี (SAR) ----------------

function summaryTables(summary) {
  const t = summary.totals ?? {};
  const byGrade = Object.entries(summary.byGrade ?? {}).sort(([a], [b]) => Number(a) - Number(b));
  const byClass = Object.entries(summary.byClass ?? {}).sort(([a], [b]) => classSort(a, b));
  return { t, byGrade, byClass };
}

export async function semesterSummaryPdf(summaries, title) {
  const content = [header(title, summaries.map((s) => s.label).join(" และ "))];
  summaries.forEach((s, i) => {
    const { t, byGrade, byClass } = summaryTables(s);
    content.push(
      { text: s.label, style: "h2" },
      {
        text: `นักเรียน ${t.students ?? 0} คน · ผ่าน ${t.pass ?? 0} · ผ่าน (ซ่อม) ${t.pass_remedial ?? 0} · เสี่ยง ${t.at_risk ?? 0} · ไม่ผ่าน ${t.fail ?? 0} · อัตราเข้าร่วม ${s.participationRate ?? 0}% · ตรงเวลา ${s.onTimeRate ?? 0}% · จำนวนกิจกรรม ${(s.activities ?? []).length}`,
      },
      { text: "แยกตามระดับชั้น", style: "h2" },
      {
        table: {
          headerRows: 1,
          widths: ["*", 50, 50, 60, 50, 50, 60],
          body: [th(["ระดับชั้น", "นักเรียน", "ผ่าน", "ผ่าน(ซ่อม)", "เสี่ยง", "ไม่ผ่าน", "ร้อยละผ่าน"]), ...byGrade.map(([g, x]) => [`ม.${g}`, r(x.students), r(x.pass ?? 0), r(x.pass_remedial ?? 0), r(x.at_risk ?? 0), r(x.fail ?? 0), r(x.students ? `${Math.round((((x.pass ?? 0) + (x.pass_remedial ?? 0)) / x.students) * 1000) / 10}%` : "-")])],
        },
        layout: "lightHorizontalLines",
      },
      { text: "แยกตามห้อง", style: "h2" },
      {
        table: {
          headerRows: 1,
          widths: ["*", 50, 50, 50, 50, 60],
          body: [th(["ห้อง", "นักเรียน", "ผ่าน", "ไม่ผ่าน", "เสี่ยง", "อัตราเข้าร่วม"]), ...byClass.map(([c, x]) => [classLabel(c), r(x.students), r((x.pass ?? 0) + (x.pass_remedial ?? 0)), r(x.fail ?? 0), r(x.at_risk ?? 0), r(`${x.rate ?? 0}%`)])],
        },
        layout: "lightHorizontalLines",
        fontSize: 13,
      },
      { text: "รายการกิจกรรม", style: "h2" },
      {
        table: {
          headerRows: 1,
          widths: [70, "*", 70, 50, 50, 50],
          body: [th(["วันที่", "กิจกรรม", "ประเภท", "เป้าหมาย", "เข้าร่วม", "ร้อยละ"]), ...(s.activities ?? []).map((a) => [thaiDateShort(a.start), a.name, a.type, r(a.totals.e), r(a.totals.a), r(a.totals.e ? `${Math.round((a.totals.a / a.totals.e) * 1000) / 10}%` : "-")])],
        },
        layout: "lightHorizontalLines",
        fontSize: 13,
        ...(i < summaries.length - 1 ? { pageBreak: "after" } : {}),
      },
    );
  });
  await savePdf({ content }, `${title}.pdf`);
}

export async function semesterSummaryXlsx(summaries, title) {
  const sheets = [];
  for (const s of summaries) {
    const { t, byGrade, byClass } = summaryTables(s);
    sheets.push({
      name: `สรุป ${s.semesterId}`,
      widths: [20, 12, 12, 12, 12, 12, 14],
      rows: [
        [`${state.publicSettings.schoolName} – ${title} – ${s.label}`],
        [`ออกรายงาน ${thaiDate(Date.now())}`],
        ["นักเรียน", t.students ?? 0, "อัตราเข้าร่วม (%)", s.participationRate ?? 0, "ตรงเวลา (%)", s.onTimeRate ?? 0],
        [],
        ["ระดับชั้น", "นักเรียน", "ผ่าน", "ผ่าน(ซ่อม)", "เสี่ยง", "ไม่ผ่าน", s.finalized ? "รอพิจารณา" : "ยังไม่มีผล"],
        ...byGrade.map(([g, x]) => [`ม.${g}`, x.students, x.pass ?? 0, x.pass_remedial ?? 0, x.at_risk ?? 0, x.fail ?? 0, x.in_progress ?? 0]),
        [],
        ["ห้อง", "นักเรียน", "ผ่าน", "ผ่าน(ซ่อม)", "เสี่ยง", "ไม่ผ่าน", "อัตราเข้าร่วม (%)"],
        ...byClass.map(([c, x]) => [classLabel(c), x.students, x.pass ?? 0, x.pass_remedial ?? 0, x.at_risk ?? 0, x.fail ?? 0, x.rate ?? 0]),
      ],
    });
    sheets.push({
      name: `กิจกรรม ${s.semesterId}`,
      widths: [14, 40, 18, 10, 10, 10, 10],
      rows: [["วันที่", "กิจกรรม", "ประเภท", "เป้าหมาย", "เข้าร่วม", "ตรงเวลา", "ครบ"], ...(s.activities ?? []).map((a) => [a.date, a.name, a.type, a.totals.e, a.totals.a, a.totals.o, a.totals.c])],
    });
  }
  await saveXlsx(sheets, `${title}.xlsx`);
}

// ---------------- เอกสารที่จัดหน้าเอง: เกียรติบัตรและหนังสือขออนุญาตผู้ปกครอง ----------------

/** บันทึกหน้ากระดาษจาก lib/paper.js เป็น PDF (ตำแหน่งตรงกับภาพตัวอย่างบนจอ) */
export async function papersPdf(pages, filename) {
  if (!pages.length) throw new Error("ไม่มีหน้าที่จะพิมพ์");
  await savePdf({ content: toPdfContent(pages), pageSize: { width: pages[0].w, height: pages[0].h }, pageMargins: [0, 0, 0, 0], footer: undefined }, filename);
}

// ---------------- รีเซ็ตรหัสผ่านครู ----------------

const loginUrl = () => `${location.origin}${import.meta.env.BASE_URL}login`;
const roomsText = (r) => (r.homeroomClasses ?? []).map(classLabel).join(", ");

/** ใบแจ้งรหัสผ่านชั่วคราว 1 ใบ (4 ใบต่อหน้า A4) */
function passwordSlip(r, last) {
  const field = (label, value, style) => [{ text: label, color: "#555555", fontSize: 13, margin: [0, 2, 0, 0] }, { text: value, ...style }];
  return {
    unbreakable: true,
    stack: [
      {
        columns: [
          {
            width: "*",
            stack: [
              { text: `${state.publicSettings.schoolName} · ใบแจ้งรหัสผ่านชั่วคราว`, bold: true, fontSize: 14 },
              { text: `${r.name}${roomsText(r) ? ` · ที่ปรึกษา ${roomsText(r)}` : ""}`, bold: true, fontSize: 17, margin: [0, 1, 0, 3] },
              {
                table: { widths: [92, "*"], body: [field("อีเมล", r.email, { fontSize: 15 }), field("รหัสผ่านชั่วคราว", r.password, { fontSize: 22, bold: true, characterSpacing: 1.2 })] },
                layout: "noBorders",
              },
              {
                ol: [`สแกน QR หรือเปิด ${loginUrl()}`, "เลือกกลุ่มของคุณ แล้วกรอกอีเมลและรหัสผ่านนี้ในช่อง “หรือใช้อีเมล + รหัสผ่าน”", "ตั้งรหัสผ่านใหม่ของคุณเองตามที่ระบบแจ้ง"],
                fontSize: 13,
                margin: [0, 3, 0, 0],
              },
              { text: "ผู้ที่เข้าด้วยปุ่ม Google ใช้ปุ่มเดิมได้ตามปกติ · เอกสารนี้เป็นความลับ ตั้งรหัสใหม่แล้วให้ทำลายทิ้ง", fontSize: 12, color: "#555555", margin: [0, 3, 0, 0] },
            ],
          },
          { width: 100, qr: `${loginUrl()}${r.homeroomClasses?.length ? "?as=advisor" : ""}`, fit: 92, eccLevel: "M", margin: [8, 18, 0, 0] },
        ],
      },
      last ? { text: "" } : { canvas: [{ type: "line", x1: 0, y1: 0, x2: 531, y2: 0, dash: { length: 4, space: 3 }, lineWidth: 0.6, lineColor: "#888888" }], margin: [0, 9, 0, 9] },
    ],
  };
}

/** หน้าแรก: รายงานสำหรับผู้ดูแลระบบ (ไม่มีรหัสผ่าน) · หน้าถัดไป: ใบแจ้งรายคนสำหรับตัดแจก */
export async function passwordResetPdf(rows, { by, at = Date.now() }) {
  const slips = rows.filter((r) => r.password);
  const mailed = rows.filter((r) => r.mail === "sent").length;
  const who = rows.every((r) => r.homeroomClasses?.length) ? "ครูที่ปรึกษา" : "ครู";
  const counts = [`เลือก ${rows.length} คน`, `ส่งอีเมลแล้ว ${mailed}`, ...(slips.length ? [`ออกรหัสชั่วคราว ${slips.length}`] : []), `ไม่สำเร็จ ${rows.filter((r) => !r.ok).length}`];
  const content = [
    header(`รายงานการรีเซ็ตรหัสผ่าน${who}`, `ดำเนินการโดย ${by} · ${thaiDateTime(at)}`),
    { text: counts.join(" · "), margin: [0, 0, 0, 6] },
    {
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: slips.length ? [18, "*", 66, 150, 70, 78] : [18, "*", 80, 180, 90],
        body: [
          th(["ที่", "ชื่อ-สกุล", "ห้องที่ปรึกษา", "อีเมล", "ส่งอีเมล", ...(slips.length ? ["ลงชื่อรับใบแจ้ง"] : [])]),
          ...rows.map((r, i) => [String(i + 1), r.name, roomsText(r) || "-", { text: r.email, fontSize: 13 }, { text: mailText(r), fontSize: 13 }, ...(slips.length ? [r.password ? { text: " ", margin: [0, 4, 0, 4] } : "-"] : [])]),
        ],
      },
      layout: "lightHorizontalLines",
    },
    ...slips.map((r, i) => ({ ...passwordSlip(r, i === slips.length - 1 || i % 4 === 3), ...(i % 4 === 0 ? { pageBreak: "before" } : {}) })),
  ];
  const d = new Date(at + 7 * 3600_000).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  await savePdf({ content }, `รีเซ็ตรหัสผ่าน${who}-${d}.pdf`);
}

// ---------------- บัตร QR นักเรียน ----------------

export async function cardsPdf(cards, title) {
  const cells = cards.map((c) => ({
    stack: [
      { qr: c.token, fit: 110, alignment: "center", eccLevel: "M" },
      { text: c.name, bold: true, alignment: "center", fontSize: 14, margin: [0, 4, 0, 0] },
      { text: `${c.classLabel} เลขที่ ${c.number} · ${c.studentId}`, alignment: "center", fontSize: 12 },
    ],
    margin: [4, 8, 4, 8],
  }));
  const rows = [];
  for (let i = 0; i < cells.length; i += 3) rows.push([cells[i], cells[i + 1] ?? "", cells[i + 2] ?? ""]);
  await savePdf(
    {
      content: [header(`บัตร QR นักเรียน ${title}`, "ตัดตามเส้นแล้วติดหลังบัตรนักเรียน"), rows.length ? { table: { widths: ["*", "*", "*"], body: rows, dontBreakRows: true } } : { text: "ไม่มีข้อมูล" }],
    },
    `บัตรQR-${title}.pdf`,
  );
}

// ---------------- หนังสือขออนุญาตผู้ปกครอง (นักเรียนพิมพ์ของตนเอง) ----------------

export async function guardianConsentPdf(student) {
  const [{ letter, garuda }, measure] = await Promise.all([loadConsentLetter(), loadPaperFont()]);
  const pages = buildConsentLetter(
    { letter, consent: state.settings?.consent ?? {}, student, schoolName: state.publicSettings.schoolName, date: letter.date || Date.now() },
    { measure, garuda },
  );
  await papersPdf(pages, "หนังสือขออนุญาตผู้ปกครอง.pdf");
}

// ---------------- ทะเบียนคุมเกียรติบัตรดีเด่น ----------------

/** rows = รายการในทะเบียน เรียงตามเลขที่แล้ว */
export async function certRegisterPdf(rows, { year, columns, summary }) {
  await savePdf(
    {
      pageOrientation: "landscape",
      content: [
        header("ทะเบียนคุมเกียรติบัตรดีเด่นด้านกิจกรรม", `ปีการศึกษา ${year}`),
        { text: summary, margin: [0, 0, 0, 6] },
        { table: { headerRows: 1, dontBreakRows: true, widths: columns.map((c) => c.pdf), body: [th(columns.map((c) => c.label)), ...rows.map((x) => columns.map((c) => c.of(x)))] }, layout: "lightHorizontalLines", fontSize: 12 },
      ],
    },
    `ทะเบียนคุมเกียรติบัตร-${year}.pdf`,
  );
}
