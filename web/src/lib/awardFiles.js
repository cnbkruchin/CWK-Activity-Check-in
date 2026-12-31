// รางวัลที่อนุมัติแล้ว: อ่านรายการของผู้ใช้ คะแนนห้อง และสร้างไฟล์เกียรติบัตร
import { computed } from "vue";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { call } from "./api";
import { certOrder } from "./awards";
import { awardData, awardTemplate, buildCertificate } from "./certificate";
import { codeText, qrPanel } from "./certQr";
import { awardAssets } from "./paperAssets";
import { allSemesters } from "./semester";
import { moduleOn } from "./modules";
import { state } from "./state";
import { serverSince } from "./version";

/** ระบบหลังบ้านรองรับคะแนนและรางวัลแล้ว */
export const awardsReady = serverSince("1.13.0");
/** คะแนนรายบุคคล ทะเบียนคุม และประกาศผล */
export const contestReady = serverSince("1.14.0");
/** คะแนนสด ประเมินกิจกรรม รายงาน บันทึกความดี ความเห็นครูที่ปรึกษา ประกาศผล และทะเบียนคุมเกียรติบัตร */
export const followUpReady = computed(() => contestReady.value && moduleOn("followUp"));

const listOf = async (...conds) => (await getDocs(query(collection(db, "awards"), ...conds))).docs.map((d) => ({ id: d.id, ...d.data() }));

/** รางวัลของนักเรียนที่เข้าสู่ระบบ และของห้อง · อ่านไม่ได้ (ระบบหลังบ้านรุ่นก่อน) = ยังไม่มี */
export async function myAwards() {
  const { sid, classId, tid } = state.claims;
  const lists = await Promise.all(
    (sid ? [[where("studentId", "==", sid)], [where("kind", "==", "room"), where("classId", "==", classId ?? "")]] : tid ? [[where("teacherId", "==", tid)]] : []).map((c) => listOf(...c).catch(() => [])),
  );
  if (!sid) return lists.flat().sort(newest);
  const history = state.student?.classHistory ?? {};
  return (await keepRooms(lists.flat(), (a, year) => history[`y${year}`]?.classId === a.classId)).sort(newest);
}
/** รางวัลของห้องและของนักเรียนในห้องที่ปรึกษา */
export async function classAwards(classIds) {
  return (await keepRooms((await Promise.all(classIds.map((c) => listOf(where("classId", "==", c)).catch(() => [])))).flat(), () => false)).sort(newest);
}
/** หลังขึ้นปีการศึกษาใหม่ ห้องชื่อเดียวกันเป็นของนักเรียนคนละรุ่น รางวัลของปีก่อนจึงแสดงเฉพาะที่ mine(รางวัล, ปี) ตอบว่าใช่ */
async function keepRooms(list, mine) {
  if (!list.some((a) => a.classId && a.studentId !== state.claims.sid)) return list;
  const past = new Map((await allSemesters().catch(() => [])).filter((s) => s.frozen).map((s) => [s.id, s.year]));
  return list.filter((a) => !past.has(a.semesterId) || (!!state.claims.sid && a.studentId === state.claims.sid) || mine(a, past.get(a.semesterId)));
}
export const semesterAwards = (semesterId) => listOf(where("semesterId", "==", semesterId));
const newest = (a, b) => String(b.date).localeCompare(String(a.date)) || certOrder(a) - certOrder(b);

/** ดาวน์โหลดเกียรติบัตร 1 รางวัล (แบบ ภาพฟอร์ม และลายเซ็นมาจากเซิร์ฟเวอร์หลังตรวจว่าเป็นของผู้ขอ) */
export async function downloadAward(id) {
  const r = await call("getAwardCertificate", { awardId: id });
  const { papersPdf } = await import("./reports");
  await papersPdf([draw(r.award, await kitOf(r))], `เกียรติบัตร-${r.award.name}-${r.award.title}.pdf`.replace(/[\\/:*?"<>|]/g, "-"));
}

const BATCH = 200; // จำนวนรหัสที่ขอได้ต่อครั้ง
/** หลายรางวัลในไฟล์เดียว: รางวัลที่ใช้แบบเดียวกันอ่านแบบครั้งเดียว · กระดาษคนละแนวแยกไฟล์ */
export async function downloadAwards(awards, filename) {
  const { papersPdf } = await import("./reports");
  const pages = new Map();
  const byTemplate = new Map();
  for (const a of awards) byTemplate.set(a.templateId, [...(byTemplate.get(a.templateId) ?? []), a]);
  const kits = new Map();
  for (const [key, list] of byTemplate) {
    for (let i = 0; i < list.length; i += BATCH) {
      const [first, ...rest] = list.slice(i, i + BATCH);
      // ระบบหลังบ้านรุ่นก่อนไม่รู้จัก also และยังไม่มีรหัส
      const r = await call("getAwardCertificate", { awardId: first.id, ...(rest.length ? { also: rest.map((x) => x.id) } : {}) }, { timeout: 300_000 });
      const kit = kits.get(key) ?? (await kitOf(r));
      kits.set(key, { ...kit, codes: { ...kit.codes, ...r.codes } });
    }
  }
  for (const a of awards) {
    const page = draw(a, kits.get(a.templateId));
    const side = page.w > page.h ? "แนวนอน" : "แนวตั้ง";
    (pages.get(side) ?? pages.set(side, []).get(side)).push(page);
  }
  for (const [side, list] of pages) await papersPdf(list, pages.size > 1 ? filename.replace(/\.pdf$/, `-${side}.pdf`) : filename);
}

/** หน้าตรวจสอบของเว็บนี้ ใช้เมื่อเซิร์ฟเวอร์ยังไม่ได้ตั้งที่อยู่เว็บหลัก */
const VERIFY_HERE = `${location.origin}${import.meta.env.BASE_URL}verify/{code}`;
export const qrOf = (code, verifyUrl) => ({ code: codeText(code), panel: (w, h) => qrPanel((verifyUrl ?? VERIFY_HERE).replace("{code}", code), w, h) });

const kitOf = async (r) => ({ template: r.template ?? awardTemplate(), assets: await awardAssets(r), codes: r.codes ?? {}, verifyUrl: r.verifyUrl });
function draw(a, { template, assets, codes, verifyUrl }) {
  const code = codes[a.id];
  return buildCertificate(template, awardData(a, state.publicSettings.schoolName), { ...assets, qr: code ? qrOf(code, verifyUrl) : null });
}
