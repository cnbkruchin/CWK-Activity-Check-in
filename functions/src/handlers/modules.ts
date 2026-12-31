import { onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import type { Query } from "firebase-admin/firestore";
import { callOpts } from "../config";
import { db, FieldValue, rtdb } from "../lib/firebase";
import type { ActivityDoc, CheckMode } from "../lib/activity";
import { auditDoc } from "../lib/audit";
import { TRACKING } from "../lib/awardScores";
import { ctxOf, requireTeacher } from "../lib/ctx";
import { isOn, MODULE_IDS, MODULE_LABEL, type ModuleId } from "../lib/modules";
import { activeSemesterId } from "../lib/results";
import { isLive, syncLive } from "../lib/roomLive";
import { clearSettingsCache, DEFAULT_SETTINGS, getSettings, mergeDeep, publicSettings, type AppSettings } from "../lib/settings";
import { rebuildSemesterSummary } from "../lib/summaries";
import { bool, obj, oneOf } from "../lib/validate";

const running = () => db.collection("activities").where("status", "==", "published").where("windowEnd", ">", new Date());

/** ปริมาณงานของแต่ละโมดูล ให้ผู้ดูแลระบบเห็นก่อนปิดว่ามีอะไรค้างหรือใช้อยู่ */
async function usage(): Promise<Record<string, number>> {
  const n = async (q: Query) => (await q.count().get()).data().count;
  const pending = (col: string) => n(db.collection(col).where("status", "==", "pending"));
  const faces = (status: string) => n(db.collection("students").where("status", "==", "active").where("faceStatus", "==", status));
  const [acts, faceApproved, facePending, kiosks, requests, leaves, appeals, awards, templates, groups] = await Promise.all([
    running().select("modes").get(),
    faces("approved"),
    faces("pending"),
    n(db.collection("kiosks").where("status", "==", "active")),
    pending("activityRequests"),
    pending("leaves"),
    pending("appeals"),
    n(db.collection("awards")),
    n(db.collection("certificateTemplates")),
    n(db.collection("studentGroups")),
  ]);
  const using = (...m: CheckMode[]) => acts.docs.filter((d) => (d.get("modes") as CheckMode[] | undefined)?.some((x) => m.includes(x))).length;
  return { faceActivities: using("A", "B"), kioskActivities: using("D"), faceApproved, facePending, kiosks, requests, leaves, appeals, awards, templates, groups };
}

/** บันทึกสถานะโมดูล → true เมื่อสถานะเปลี่ยนจริง */
async function setModule(id: ModuleId, on: boolean, by: { uid: string; name: string }): Promise<boolean> {
  const app = db.doc("settings/app");
  return db.runTransaction(async (tx) => {
    const [snap, track] = await tx.getAll(app, TRACKING);
    const cur: AppSettings = mergeDeep(DEFAULT_SETTINGS, snap.data() ?? {});
    if (isOn(cur, id) === on) return false;
    const modules = { ...cur.modules, [id]: on };
    // ยังไม่เคยบันทึกหน้าตั้งค่า: เก็บค่าเริ่มต้นให้ครบ หน้าเว็บอ่านเอกสารนี้โดยตรง
    tx.set(app, snap.exists ? { modules } : { ...cur, modules }, { merge: true });
    tx.set(db.doc("settings/public"), { ...publicSettings({ ...cur, modules }), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    if (id === "followUp") {
      const now = Date.now();
      const from = track.get("pausedAt") as number | undefined;
      tx.set(TRACKING, on ? { pausedAt: FieldValue.delete(), ...(from ? { gaps: FieldValue.arrayUnion({ from, to: now }) } : {}) } : { pausedAt: now }, { merge: true });
    }
    tx.create(db.collection("auditLogs").doc(), auditDoc({ actorUid: by.uid, actorName: by.name, action: on ? "enable_module" : "disable_module", target: `modules/${id}`, after: { module: MODULE_LABEL[id] } }));
    return true;
  });
}

/** เปิดการประกวดอีกครั้ง: คิดคะแนนของภาคเรียนนี้และยอดสดของกิจกรรมที่กำลังจัดให้ทันที · ปิด: เอายอดสดออก */
async function afterContest(on: boolean): Promise<void> {
  if (!on) return rtdb.ref("roomLive").remove();
  const semesterId = await activeSemesterId();
  if (semesterId) await rebuildSemesterSummary(semesterId);
  for (const d of (await running().get()).docs) {
    const a = d.data() as ActivityDoc;
    if (isLive(a) && !(await d.ref.collection("attendance").limit(1).get()).empty) await syncLive(d.id, a);
  }
}

/** หน้าโมดูลของผู้ดูแลระบบ: ไม่ระบุ id = อ่านสถานะและปริมาณงาน · ระบุ id และ on = เปิด/ปิด 1 โมดูล */
export const manageModules = onCall(callOpts({ timeoutSeconds: 300, memory: "1GiB" }), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "admin");
  const d = obj(req.data ?? {});
  let ready = true;
  if (d.id !== undefined) {
    const id = oneOf(d.id, MODULE_IDS, "โมดูล");
    const on = bool(d.on);
    const changed = await setModule(id, on, { uid: ctx.uid, name: t.data.name });
    clearSettingsCache();
    if (changed && id === "contest") {
      // เปิด/ปิดสำเร็จแล้ว คะแนนที่คิดไม่สำเร็จตอนนี้ รอบกลางคืนคิดให้
      await afterContest(on).catch((e) => {
        ready = false;
        logger.error("ปรับคะแนนหลังเปลี่ยนโมดูลการประกวดไม่สำเร็จ", { on, error: String(e) });
      });
    }
  }
  const [settings, use] = await Promise.all([getSettings(true), usage()]);
  return { modules: Object.fromEntries(MODULE_IDS.map((m) => [m, isOn(settings, m)])), usage: use, ready };
});
