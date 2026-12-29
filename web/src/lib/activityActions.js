// เปิดอีกครั้ง / ยกเลิก / ลบกิจกรรม และล้างผลการเช็กอิน (ใช้ร่วมกันในหน้ารายการและหน้าติดตามกิจกรรม)
import { ref, uploadBytes } from "firebase/storage";
import { call, errorText } from "./api";
import { askForm, askReason, reasonField } from "./dialog";
import { state } from "./state";
import { storage } from "./storage";
import { serverNow, thaiDateTime, thaiTime } from "./time";
import { toast } from "./toast";
import { windowTimes } from "./windows";
import { keepOpenOptions } from "./activityForm";
import { hasRecords, purgeFields, purgeMessage, purgeReason } from "./activityPurge";

/** เลยเวลาเช็กอินและเช็กเอาต์ของกิจกรรมแล้ว */
export function windowOver(a, now = serverNow()) {
  const t = windowTimes(a, state.settings?.windows);
  return now > Math.max(t.checkInClose, t.checkOutClose);
}

/** เปิดกิจกรรมที่ปิด/ยกเลิกแล้วอีกครั้ง → true เมื่อสำเร็จ */
export async function reopenActivity(a) {
  const over = windowOver(a);
  const message = over
    ? `${a.name}\n\nเลยเวลาของกิจกรรมนี้แล้ว เปิดครั้งนี้ครูเช็กอินแทนและแก้รายชื่อได้ แต่นักเรียนเช็กอินเองไม่ได้\nถ้าจะให้นักเรียนเช็กอินอีก ให้กดยกเลิก แล้วกดแก้ไขเพื่อเปลี่ยนวันเวลา`
    : `${a.name}\n\nยังอยู่ในเวลากิจกรรม นักเรียนเช็กอินและเช็กเอาต์ต่อได้ถึง ${thaiTime(windowTimes(a, state.settings?.windows).checkOutClose)}`;
  const fields = [...(over ? [{ key: "keep", label: "เปิดไว้ถึง", value: "1", options: keepOpenOptions(serverNow()), hint: "ครบเวลาแล้วระบบปิดและคำนวณผลให้เอง" }] : []), reasonField()];
  const v = await askForm(message, fields, { title: "เปิดกิจกรรมอีกครั้ง", okText: "เปิดอีกครั้ง" });
  if (!v) return false;
  try {
    const r = await call("setActivityStatus", { id: a.id, action: "reopen", reason: v.reason, ...(over ? { keepOpenDays: Number(v.keep) } : {}) }, { timeout: 300_000 });
    toast(r.reopenUntil ? `เปิดกิจกรรมแล้ว ครูบันทึกแทนได้ถึง ${thaiDateTime(r.reopenUntil)}` : "เปิดกิจกรรมแล้ว นักเรียนเช็กอินและเช็กเอาต์ต่อได้", "ok", 7000);
    return true;
  } catch (e) {
    toast(errorText(e), "bad", 8000);
    return false;
  }
}

/** ยกเลิกกิจกรรมที่ยังไม่ปิด → true เมื่อสำเร็จ */
export async function cancelActivity(a) {
  const reason = await askReason(`${a.name}\n\nนักเรียนจะเช็กอินกิจกรรมนี้ไม่ได้ และไม่นับเป็นกิจกรรมที่ต้องเข้า${a.status === "published" ? "\nระบบจะแจ้งเหตุผลนี้ให้นักเรียนกลุ่มเป้าหมายทราบ" : ""}`, {
    title: "ยกเลิกกิจกรรม?",
    okText: "ยกเลิกกิจกรรม",
    cancelText: "ไม่ยกเลิก",
    danger: true,
  });
  if (!reason) return false;
  try {
    await call("setActivityStatus", { id: a.id, action: "cancel", reason });
    toast("ยกเลิกกิจกรรมแล้ว", "ok");
    return true;
  } catch (e) {
    toast(errorText(e), "bad", 8000);
    return false;
  }
}

async function purge(a, what, { title, okText, doneText }) {
  try {
    const found = await call("purgeActivity", { id: a.id, what, preview: true });
    if (what === "attendance" && !hasRecords(found)) {
      toast("กิจกรรมนี้ยังไม่มีผลการเช็กอิน", "warn");
      return false;
    }
    const v = await askForm(purgeMessage(what, a, found), purgeFields(found), { title, okText, danger: true });
    if (!v) return false;
    toast("กำลังลบและคำนวณผลใหม่ กรุณารอสักครู่", "info", 6000);
    await call("purgeActivity", { id: a.id, what, reason: purgeReason(v), checkedIn: found.checkedIn }, { timeout: 540_000 });
    toast(doneText, "ok", 6000);
    return true;
  } catch (e) {
    toast(errorText(e), "bad", 8000);
    return false;
  }
}

/** ลบกิจกรรมพร้อมข้อมูลที่ผูกอยู่ทั้งหมด (ทดสอบ/ลงซ้ำ) → true เมื่อสำเร็จ */
export const deleteActivity = (a) => purge(a, "activity", { title: "ลบกิจกรรมนี้?", okText: "ลบกิจกรรม", doneText: "ลบกิจกรรมแล้ว" });

/** ล้างผลการเช็กอินทั้งกิจกรรม โดยกิจกรรมยังอยู่ → true เมื่อสำเร็จ */
export const clearAttendance = (a) => purge(a, "attendance", { title: "ล้างผลการเช็กอินทั้งกิจกรรม?", okText: "ล้างผลการเช็กอิน", doneText: "ล้างผลการเช็กอินแล้ว" });

/** ย่อภาพถ่ายจากมือถือก่อนส่ง (ส่งเร็วขึ้น ใช้ในรายงาน A4 ได้ และตัดพิกัดที่ฝังมากับภาพออก) */
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error(`เปิดไฟล์ ${file.name} ไม่ได้ กรุณาใช้ไฟล์ JPG หรือ PNG`);
    });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    [c.width, c.height] = [Math.max(1, Math.round(img.naturalWidth * k)), Math.max(1, Math.round(img.naturalHeight * k))];
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("ย่อภาพไม่สำเร็จ กรุณาลองใหม่"))), "image/jpeg", 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** ส่งภาพกิจกรรมจากช่องเลือกไฟล์ (หลายภาพได้) */
export async function uploadActivityPhotos(id, input) {
  const files = [...(input.files ?? [])];
  input.value = "";
  let done = 0;
  for (const file of files) {
    try {
      const path = `activities/${id}/photos/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
      await uploadBytes(ref(storage, path), await shrinkPhoto(file), { contentType: "image/jpeg" });
      await call("addActivityPhoto", { activityId: id, path });
      done++;
    } catch (e) {
      toast(errorText(e), "bad", 7000);
    }
  }
  if (done) toast(`ส่งภาพแล้ว ${done} ภาพ`, "ok");
}
