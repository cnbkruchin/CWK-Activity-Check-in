// รางวัลที่อนุมัติแล้ว: อ่านรายการของผู้ใช้ คะแนนห้อง และสร้างไฟล์เกียรติบัตร
import { computed } from "vue";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { call } from "./api";
import { certOrder } from "./awards";
import { awardData, awardTemplate, buildCertificate } from "./certificate";
import { awardAssets } from "./paperAssets";
import { compareVersions } from "./semver";
import { state } from "./state";
import { serverVersion } from "./version";

/** ระบบหลังบ้านรองรับคะแนนและรางวัลแล้ว (หน้าเว็บบน GitHub Pages อัปเดตก่อนระบบหลังบ้านได้) */
export const awardsReady = computed(() => !!serverVersion.value && compareVersions(serverVersion.value, "1.13.0") >= 0);

const listOf = async (...conds) => (await getDocs(query(collection(db, "awards"), ...conds))).docs.map((d) => ({ id: d.id, ...d.data() }));

/** รางวัลของนักเรียนที่เข้าสู่ระบบ และของห้อง · อ่านไม่ได้ (ระบบหลังบ้านรุ่นก่อน) = ยังไม่มี */
export async function myAwards() {
  const { sid, classId, tid } = state.claims;
  const lists = await Promise.all(
    (sid ? [[where("studentId", "==", sid)], [where("kind", "==", "room"), where("classId", "==", classId ?? "")]] : tid ? [[where("teacherId", "==", tid)]] : []).map((c) => listOf(...c).catch(() => [])),
  );
  return lists.flat().sort(newest);
}
/** รางวัลของห้องและของนักเรียนในห้องที่ปรึกษา */
export async function classAwards(classIds) {
  return (await Promise.all(classIds.map((c) => listOf(where("classId", "==", c)).catch(() => [])))).flat().sort(newest);
}
export const semesterAwards = (semesterId) => listOf(where("semesterId", "==", semesterId));
const newest = (a, b) => String(b.date).localeCompare(String(a.date)) || certOrder(a) - certOrder(b);

/** คะแนนของทุกห้องในภาคเรียน → { rows, updatedAt, finalized } หรือ null เมื่อยังไม่มี/อ่านไม่ได้ */
const roomCache = new Map();
export function roomScores(semesterId) {
  if (!roomCache.has(semesterId)) {
    const p = getDoc(doc(db, `awardScores/${semesterId}_rooms`)).then((s) => s.data() ?? null, () => null);
    roomCache.set(semesterId, p);
    setTimeout(() => roomCache.delete(semesterId), 60_000);
  }
  return roomCache.get(semesterId);
}

/** ดาวน์โหลดเกียรติบัตร 1 รางวัล (แบบ ภาพฟอร์ม และลายเซ็นมาจากเซิร์ฟเวอร์หลังตรวจว่าเป็นของผู้ขอ) */
export async function downloadAward(id) {
  const r = await call("getAwardCertificate", { awardId: id });
  await savePages([r.award], r, `เกียรติบัตร-${r.award.name}-${r.award.title}.pdf`);
}

/** หลายรางวัลในไฟล์เดียว: รางวัลที่ใช้แบบเดียวกันอ่านแบบครั้งเดียว · กระดาษคนละแนวแยกไฟล์ */
export async function downloadAwards(awards, filename) {
  const { papersPdf } = await import("./reports");
  const pages = new Map();
  const kits = new Map();
  for (const a of awards) {
    if (!kits.has(a.templateId)) kits.set(a.templateId, await kitOf(await call("getAwardCertificate", { awardId: a.id })));
    const page = draw(a, kits.get(a.templateId));
    const side = page.w > page.h ? "แนวนอน" : "แนวตั้ง";
    (pages.get(side) ?? pages.set(side, []).get(side)).push(page);
  }
  for (const [side, list] of pages) await papersPdf(list, pages.size > 1 ? filename.replace(/\.pdf$/, `-${side}.pdf`) : filename);
}

const kitOf = async (r) => ({ template: r.template ?? awardTemplate(), assets: await awardAssets(r) });
const draw = (a, kit) => buildCertificate(kit.template, awardData(a, state.publicSettings.schoolName), kit.assets);
async function savePages(awards, source, filename) {
  const kit = await kitOf(source);
  const { papersPdf } = await import("./reports");
  await papersPdf(awards.map((a) => draw(a, kit)), filename.replace(/[\\/:*?"<>|]/g, "-"));
}
