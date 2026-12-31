// ประวัติทุกปีการศึกษาของนักเรียน 1 คน ใช้ในหน้าชั่วโมงและคะแนน และ Activity Transcript
import { collection, collectionGroup, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { call } from "./api";
import { allSemesters } from "./semester";
import { state } from "./state";
import { toMs } from "./time";
import { serverSince } from "./version";

/** ขึ้นปีการศึกษาใหม่ และผู้สำเร็จการศึกษาดูผลของตนได้ */
export const schoolYearReady = serverSince("1.17.0");

const newest = (key) => (a, b) => (toMs(key(b)) ?? 0) - (toMs(key(a)) ?? 0);

/**
 * student: ไม่ระบุ = ของผู้ที่เข้าสู่ระบบ
 * คืน { rows การเข้าร่วม, ledger คะแนน, results ผลรายภาค, awards } ใหม่สุดก่อน
 */
export async function loadRecord(student = null) {
  const r = schoolYearReady.value ? await call("getStudentRecord", student ? { studentId: student.studentId } : {}) : await readDirect(student);
  return {
    rows: r.attendance.sort(newest((x) => x.activity?.start)),
    ledger: r.points.sort(newest((x) => x.createdAt)),
    results: r.results.sort((a, b) => b.semesterId.localeCompare(a.semesterId)),
    awards: r.awards.sort((a, b) => String(b.date).localeCompare(String(a.date))),
  };
}

/** ระบบหลังบ้านรุ่นก่อน 1.17.0: อ่านจากฐานข้อมูลโดยตรง (เห็นเฉพาะผลที่ได้ในห้องปัจจุบัน) */
async function readDirect(student) {
  const sid = student?.studentId ?? state.claims.sid;
  const own = [...(student ? [where("classId", "==", student.classId)] : []), where("studentId", "==", sid)];
  const [att, points, results, semesters] = await Promise.all([
    getDocs(query(collectionGroup(db, "attendance"), where("studentId", "==", sid))),
    getDocs(query(collection(db, "pointsLedger"), ...own)),
    getDocs(query(collection(db, "results"), ...own)).catch(() => null),
    allSemesters(),
  ]);
  const attendance = await Promise.all(
    att.docs.map(async (d) => {
      const activityId = d.ref.parent.parent.id;
      const a = await getDoc(doc(db, `activities/${activityId}`)).catch(() => null);
      return { ...d.data(), activityId, activity: a?.data() ?? null };
    }),
  );
  return {
    attendance,
    points: points.docs.map((d) => ({ ...d.data(), id: d.id })),
    results: (results?.docs ?? []).map((d) => ({ ...d.data(), semesterLabel: semesters.find((s) => s.id === d.get("semesterId"))?.label ?? d.get("semesterId") })),
    awards: [],
  };
}
