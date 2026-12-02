// รายงาน PDF (pdfmake + ฟอนต์ TH Sarabun New) และ Excel (SheetJS)
import { state } from "./state";
import { classLabel, classSort, MODE_SHORT, STATUS_LABEL } from "./labels";
import { fmtNum, thaiDate, thaiDateShort, thaiTime, toMs } from "./time";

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

const SHORT_STATUS = { pass: "ผ่าน", pass_remedial: "ผ่าน(ซ่อม)", at_risk: "เสี่ยง", fail: "ไม่ผ่าน", in_progress: "กำลังสะสม" };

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
      compactHeader(`ผลการประเมินชั่วโมงสาธารณประโยชน์ ${classLabel(cid)}`, semester?.label ?? ""),
      {
        text: `ทั้งหมด ${list.length} คน · ผ่าน ${count("pass")} · ผ่าน (ซ่อม) ${count("pass_remedial")} · เสี่ยง ${count("at_risk")} · ไม่ผ่าน ${count("fail")} · กำลังสะสม ${count("in_progress")}`,
        fontSize: 11,
        margin: [0, 0, 0, 3],
      },
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [14, 32, 100, 26, 18, 36, "*"],
          body: [
            th(["ที่", "รหัส", "ชื่อ-สกุล", "ชม.", "%", "สถานะ", "เหตุผล"]),
            ...list.map((x) => [r(x.number), x.studentId, x.studentName, r(`${fmtNum(x.earnedHours)}/${fmtNum(x.baseHours)}`), r(x.percent), SHORT_STATUS[x.status] ?? x.status, { text: reasonText(x), fontSize: 8.5, lineHeight: 0.95 }]),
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
    widths: [7, 12, 30, 8, 8, 8, 8, 14, 80],
    rows: [
      [`${state.publicSettings.schoolName} – ผลการประเมิน ${classLabel(cid)} ${semester?.label ?? ""}`],
      [`ออกรายงาน ${thaiDate(Date.now())}`],
      ["เลขที่", "รหัส", "ชื่อ-สกุล", "ชม.ที่ได้", "ฐาน", "เกณฑ์", "%", "สถานะ", "เหตุผล"],
      ...list.map((x) => [x.number, x.studentId, x.studentName, x.earnedHours, x.baseHours, x.thresholdHours, x.percent, STATUS_LABEL[x.status] ?? x.status, reasonText(x).replace(/\n/g, " | ")]),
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
    { text: `รวมชั่วโมงกิจกรรม ${fmtNum(total)} ชั่วโมง · คะแนนเชิงบวกรวม ${points} คะแนน`, bold: true, margin: [0, 8, 0, 0] },
    ...results.map((x) => ({ text: `${x.semesterLabel ?? x.semesterId}: ${STATUS_LABEL[x.status]} (${fmtNum(x.earnedHours)}/${fmtNum(x.baseHours)} ชม.)`, margin: [0, 2, 0, 0] })),
    { text: "\n\nลงชื่อ ................................................ ครูประจำชั้น\n\nลงชื่อ ................................................ หัวหน้างานกิจการนักเรียน", alignment: "right", margin: [0, 24, 0, 0] },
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
        ["ระดับชั้น", "นักเรียน", "ผ่าน", "ผ่าน(ซ่อม)", "เสี่ยง", "ไม่ผ่าน", "ระหว่างสะสม"],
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

// ---------------- เกียรติบัตรผู้ผ่าน ----------------

export async function certificatesPdf(semester, passers) {
  const img = logo();
  const content = passers.map((x, i) => ({
    stack: [
      ...(img ? [{ image: img, width: 70, alignment: "center", margin: [0, 10, 0, 6] }] : []),
      { text: state.publicSettings.schoolName, fontSize: 26, bold: true, alignment: "center" },
      { text: "เกียรติบัตรฉบับนี้ให้ไว้เพื่อแสดงว่า", fontSize: 20, alignment: "center", margin: [0, 16, 0, 6] },
      { text: x.studentName, fontSize: 36, bold: true, alignment: "center", color: "#3b1a5a" },
      { text: `นักเรียนชั้น ${classLabel(x.classId)}`, fontSize: 20, alignment: "center" },
      {
        text: `ได้เข้าร่วมกิจกรรมพัฒนาผู้เรียนและบำเพ็ญประโยชน์ ครบ ${fmtNum(x.earnedHours)} ชั่วโมง ผ่านเกณฑ์ชั่วโมงสาธารณประโยชน์\n${semester?.label ?? ""}`,
        fontSize: 20,
        alignment: "center",
        margin: [40, 10, 40, 0],
      },
      { text: `ให้ไว้ ณ วันที่ ${thaiDate(Date.now())}`, fontSize: 18, alignment: "center", margin: [0, 16, 0, 30] },
      {
        columns: [
          { text: "........................................\nหัวหน้างานกิจการนักเรียน", alignment: "center", fontSize: 16 },
          { text: "........................................\nผู้อำนวยการโรงเรียน", alignment: "center", fontSize: 16 },
        ],
      },
    ],
    margin: [0, 50, 0, 0],
    ...(i < passers.length - 1 ? { pageBreak: "after" } : {}),
  }));
  if (!content.length) content.push({ text: "ไม่มีนักเรียนผู้ผ่านในรายการที่เลือก" });
  await savePdf(
    {
      content,
      pageOrientation: "landscape",
      pageMargins: [50, 40, 50, 40],
      footer: undefined,
      background: (_page, size) => ({ canvas: [{ type: "rect", x: 18, y: 18, w: size.width - 36, h: size.height - 36, lineWidth: 4, lineColor: "#b8860b" }] }),
    },
    `เกียรติบัตร-${semester?.id ?? ""}.pdf`,
  );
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

// ---------------- แบบฟอร์มความยินยอมผู้ปกครอง ----------------

export async function guardianConsentPdf(student) {
  const c = state.settings?.consent ?? {};
  const content = [
    header(c.title ?? "หนังสือขอความยินยอม", `ฉบับที่ ${c.version ?? "-"}`),
    { text: c.text ?? "", margin: [0, 6, 0, 12] },
    { text: "ส่วนของผู้ปกครอง", style: "h2" },
    {
      text:
        `ข้าพเจ้า ............................................................ ผู้ปกครองของ ${student?.fullName ?? "........................................"} ` +
        `ชั้น ${student ? classLabel(student.classId) : "........"} เลขที่ ${student?.number ?? "...."} รหัสประจำตัว ${student?.studentId ?? "............"}`,
    },
    { text: "\n☐ ยินยอม ให้โรงเรียนเก็บและใช้ข้อมูลใบหน้าของนักเรียนตามวัตถุประสงค์ข้างต้น\n☐ ไม่ยินยอม (นักเรียนใช้บัตร QR ในการเช็กอินแทน โดยไม่เสียสิทธิ์ใด ๆ)" },
    { text: "\n\nลงชื่อ ................................................ ผู้ปกครอง\n(................................................)\nวันที่ ........ / ........ / ............\nโทรศัพท์ ................................", alignment: "right" },
    { text: "\n\nลงชื่อ ................................................ นักเรียน", alignment: "right" },
  ];
  await savePdf({ content }, "แบบยินยอมผู้ปกครอง.pdf");
}
