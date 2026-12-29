import { onCall } from "firebase-functions/v2/https";
import { callOpts } from "../config";
import { ctxOf, requireTeacher } from "../lib/ctx";
import { obj } from "../lib/validate";
import { backfillRegister, readCode, registerRef, type CertRecord } from "../lib/certRegister";
import { getSettings } from "../lib/settings";
import { toMs } from "../lib/time";

/**
 * ตรวจสอบเกียรติบัตรจากรหัสหรือ QR บนใบ (ไม่ต้องเข้าสู่ระบบ ผู้ปกครองหรือโรงเรียนอื่นตรวจได้)
 * ตอบเฉพาะข้อความที่พิมพ์อยู่บนเกียรติบัตรใบนั้น · ค้นด้วยเลขที่หรือชื่อไม่ได้ เพื่อไม่ให้ไล่ดูรายชื่อนักเรียน
 */
export const verifyCertificate = onCall(callOpts(), async (req) => {
  const code = readCode(obj(req.data).code);
  const school = (await getSettings()).schoolName;
  const c = code ? ((await registerRef(code).get()).data() as CertRecord | undefined) : undefined;
  if (!c) return { found: false, school };
  return {
    found: true,
    school,
    code,
    valid: c.status === "valid",
    revokedAt: c.revokedAt ? toMs(c.revokedAt) : null,
    certNo: c.certNo,
    kind: c.kind,
    title: c.title,
    name: c.name,
    classId: c.classId,
    rooms: c.rooms,
    advisors: c.advisors,
    position: c.position,
    department: c.department,
    semesterLabel: c.semesterLabel,
    date: c.date,
  };
});

/** นำเกียรติบัตรที่ออกก่อนมีทะเบียนเข้าทะเบียนให้ครบ (หน้าทะเบียนเรียกให้เองเมื่อพบใบที่ยังไม่มีรหัส) */
export const syncCertRegister = onCall(callOpts({ timeoutSeconds: 300, memory: "512MiB" }), async (req) => {
  await requireTeacher(ctxOf(req), "affairs", "admin");
  return { ok: true, added: await backfillRegister() };
});
