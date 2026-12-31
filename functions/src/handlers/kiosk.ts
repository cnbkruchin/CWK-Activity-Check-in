import { onCall } from "firebase-functions/v2/https";
import { createPublicKey, pbkdf2Sync, randomBytes, randomInt, timingSafeEqual, verify as cryptoVerify, type KeyObject } from "node:crypto";
import { APP_URL, callOpts, QR_SECRET } from "../config";
import { auth, db, FieldValue, Timestamp } from "../lib/firebase";
import { isOn, requireModule } from "../lib/modules";
import { fail } from "../lib/errors";
import { ctxOf, requireKiosk, requireTeacher, type StudentDoc } from "../lib/ctx";
import { getSettings } from "../lib/settings";
import { bool, classLabel, num, obj, RE, str } from "../lib/validate";
import { writeAudit } from "../lib/audit";
import { haversineM, isValidLatLng } from "../lib/geo";
import { bestDistance, decodeDescriptor, encodeDescriptor } from "../lib/face";
import { verifyCardToken } from "../lib/qr";
import { isTargeted, loadActivity, timesOf, type ActivityDoc } from "../lib/activity";
import { recordAttendance } from "../lib/attendance";
import { recomputeResults } from "../lib/results";
import { refreshRooms } from "../lib/awardScores";
import { classifyCheckIn, classifyCheckOut } from "../lib/windows";

const PBKDF2_ITER = 120_000;

function hashPin(pin: string, salt = randomBytes(16)) {
  return {
    salt: salt.toString("base64"),
    iterations: PBKDF2_ITER,
    hash: pbkdf2Sync(pin, salt, PBKDF2_ITER, 32, "sha256").toString("base64"),
  };
}

function newPairingCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 8; i++) s += alphabet[randomInt(0, alphabet.length)];
  return s;
}

const PAIRING_TTL_MS = 15 * 60_000;

/** รหัสจับคู่ที่ยังไม่ถูกใช้ของเครื่องนี้ (ใช้ลบทิ้งเมื่อออกรหัสใหม่/จับคู่สำเร็จ/ยกเลิกเครื่อง) */
const pairingCodesOf = (kioskId: string) => db.collection("kioskPairings").where("kioskId", "==", kioskId);

async function cancelPairingCodes(kioskId: string): Promise<number> {
  const snap = await pairingCodesOf(kioskId).get();
  if (snap.empty) return 0;
  const b = db.batch();
  snap.docs.forEach((d) => b.delete(d.ref));
  await b.commit();
  return snap.size;
}

/**
 * ออกรหัสจับคู่ใหม่ทุกครั้ง: รหัสเดิมที่ยังไม่ถูกใช้ของเครื่องนี้ถูกยกเลิกทันที (ใช้ได้เพียงรหัสล่าสุด)
 * รหัสใช้ได้ครั้งเดียว ภายใน 15 นาที
 */
async function issuePairing(kioskId: string, issuedBy: string): Promise<{ code: string; expiresAt: number; url: string; pairGen: number }> {
  await cancelPairingCodes(kioskId);
  const code = newPairingCode();
  const expiresAt = Date.now() + PAIRING_TTL_MS;
  await db.doc(`kioskPairings/${code}`).set({ kioskId, expiresAt: Timestamp.fromMillis(expiresAt), issuedBy, issuedAt: FieldValue.serverTimestamp() });
  // บนเอกสารเครื่องเก็บเฉพาะเวลา (ไม่เก็บตัวรหัส เพราะครูทุกคนอ่านเอกสารเครื่องได้)
  await db.doc(`kiosks/${kioskId}`).update({ pairing: { issuedAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(expiresAt), issuedBy } });
  const k = await db.doc(`kiosks/${kioskId}`).get();
  const base = APP_URL.value().replace(/\/$/, "");
  return { code, expiresAt, url: `${base}/kiosk?pair=${code}`, pairGen: (k.get("pairGen") as number | undefined) ?? 0 };
}

async function assertKioskQuota(): Promise<void> {
  const settings = await getSettings();
  const active = await db.collection("kiosks").where("status", "in", ["active", "unpaired"]).count().get();
  if (active.data().count >= settings.maxKiosks) {
    fail("resource-exhausted", `มีเครื่องครบ ${settings.maxKiosks} เครื่องตามที่ตั้งค่าไว้แล้ว (ยกเลิกเครื่องที่ไม่ใช้ก่อน หรือให้ผู้ดูแลระบบเพิ่มจำนวนที่หน้าตั้งค่าระบบ)`);
  }
}

/** ฝ่ายกิจการฯ หรือผู้ดูแลระบบสร้างเครื่อง iPad ส่วนกลาง (ไม่เกิน settings.maxKiosks ซึ่งผู้ดูแลระบบกำหนด) */
export const createKiosk = onCall(callOpts(), async (req) => {
  await requireModule("kiosk");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const name = str(d.name, "ชื่อเครื่อง", { max: 40 });
  const exitPin = str(d.exitPin, "PIN ออกจากโหมด kiosk", { pattern: RE.pin });
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `kiosk-${Date.now()}`;
  if (!RE.docId.test(id)) fail("invalid-argument", "ชื่อเครื่องต้องเป็นภาษาอังกฤษหรือตัวเลข เช่น iPad-01");
  const ref = db.doc(`kiosks/${id}`);
  const existing = await ref.get();
  if (existing.exists) {
    fail(
      "already-exists",
      existing.get("status") === "revoked"
        ? `มีเครื่อง ${id} อยู่แล้ว (ยกเลิกไว้) หากเป็นเครื่องเดิม ให้กด “ใช้เครื่องเดิมอีกครั้ง” ที่รายการเครื่อง ระบบจะออกรหัสจับคู่ใหม่ให้`
        : `มีเครื่อง ${id} อยู่แล้ว หากต้องการจับคู่ใหม่ ให้กด “ออกรหัสจับคู่ใหม่” ที่รายการเครื่อง`,
    );
  }
  await assertKioskQuota();
  await ref.set({ name, status: "unpaired", pairGen: 0, createdAt: FieldValue.serverTimestamp(), createdBy: t.id, measuredRate: {}, stats: {} });
  await db.doc(`kioskSecrets/${id}`).set({ exitPin: hashPin(exitPin) });
  const pairing = await issuePairing(id, t.id);
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "create_kiosk", target: `kiosks/${id}` });
  return { kioskId: id, ...pairing };
});

/**
 * ออกรหัสจับคู่ใหม่ (ใช้เครื่องเดิมได้เสมอ แต่ทุกการจับคู่ต้องใช้รหัสที่ออกใหม่)
 * - เครื่องที่ใช้งานอยู่: เครื่องเดิมยังทำงานต่อได้จนกว่าจะจับคู่ด้วยรหัสใหม่สำเร็จ แล้วเครื่องเดิมจะหลุดทันที
 * - เครื่องที่ยกเลิกแล้ว: นำกลับมาใช้ชื่อ/ประวัติเดิมได้ (นับรวมใน maxKiosks)
 * - ตั้ง PIN ออกจากโหมด kiosk ใหม่ได้ (เว้นว่าง = ใช้ PIN เดิม)
 */
export const newKioskPairingCode = onCall(callOpts(), async (req) => {
  await requireModule("kiosk");
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const kioskId = str(d.kioskId, "เครื่อง", { pattern: RE.docId });
  const ref = db.doc(`kiosks/${kioskId}`);
  const k = await ref.get();
  if (!k.exists) fail("not-found", "ไม่พบเครื่องนี้");
  const exitPin = d.exitPin ? str(d.exitPin, "PIN ออกจากโหมด kiosk", { pattern: RE.pin }) : null;
  const reactivated = k.get("status") === "revoked";
  if (reactivated) {
    await assertKioskQuota();
    await ref.update({ status: "unpaired", reactivatedAt: FieldValue.serverTimestamp() });
  }
  if (exitPin) await db.doc(`kioskSecrets/${kioskId}`).set({ exitPin: hashPin(exitPin) }, { merge: true });
  const pairing = await issuePairing(kioskId, t.id);
  await writeAudit({
    actorUid: ctx.uid,
    actorName: t.data.name,
    action: reactivated ? "reactivate_kiosk" : "new_kiosk_pairing_code",
    target: `kiosks/${kioskId}`,
    after: { reactivated, newExitPin: !!exitPin, expiresAt: pairing.expiresAt },
  });
  return { ...pairing, reactivated };
});

/** iPad สแกน QR จับคู่ครั้งเดียว → custom token (claim kiosk ที่ไม่ผูกกับผู้ใช้) */
export const kioskPair = onCall(callOpts(), async (req) => {
  await requireModule("kiosk");
  const d = obj(req.data);
  const code = str(d.code, "รหัสจับคู่", { pattern: /^[A-Z0-9]{8}$/ }).toUpperCase();
  const jwk = obj(d.publicKeyJwk);
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string") {
    fail("invalid-argument", "กุญแจของเครื่องไม่ถูกต้อง");
  }
  try {
    createPublicKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, format: "jwk" });
  } catch {
    fail("invalid-argument", "กุญแจของเครื่องไม่ถูกต้อง");
  }
  const deviceLabel = str(d.deviceLabel, "ชื่ออุปกรณ์", { optional: true, max: 80 }) ?? null;
  const pRef = db.doc(`kioskPairings/${code}`);
  const { kioskId, gen } = await db.runTransaction(async (tx) => {
    const p = await tx.get(pRef);
    if (!p.exists) fail("not-found", "รหัสจับคู่ไม่ถูกต้อง ถูกใช้ไปแล้ว หรือถูกแทนที่ด้วยรหัสใหม่ กรุณาใช้รหัสล่าสุดจากฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบ");
    if ((p.get("expiresAt") as Timestamp).toMillis() < Date.now()) {
      tx.delete(pRef);
      return { kioskId: "", gen: -1 };
    }
    const id = p.get("kioskId") as string;
    const kRef = db.doc(`kiosks/${id}`);
    const k = await tx.get(kRef);
    const others = await tx.get(pairingCodesOf(id));
    if (!k.exists || k.get("status") === "revoked") {
      fail("failed-precondition", "เครื่องนี้ถูกยกเลิกแล้ว กรุณาให้ฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบกด “ใช้เครื่องเดิมอีกครั้ง” เพื่อออกรหัสใหม่");
    }
    // รหัสนี้และรหัสอื่นที่ค้างของเครื่องนี้ใช้ไม่ได้อีก — การจับคู่ครั้งถัดไปต้องออกรหัสใหม่
    tx.delete(pRef);
    others.docs.forEach((x) => tx.delete(x.ref));
    const next = ((k.get("pairGen") as number | undefined) ?? 0) + 1;
    tx.update(kRef, {
      status: "active",
      publicKeyJwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y },
      pairedAt: FieldValue.serverTimestamp(),
      pairGen: next,
      pairing: FieldValue.delete(),
      deviceLabel,
    });
    return { kioskId: id, gen: next };
  });
  if (gen < 0) fail("deadline-exceeded", "รหัสจับคู่หมดอายุแล้ว กรุณาให้ฝ่ายกิจการนักเรียนหรือผู้ดูแลระบบออกรหัสใหม่");
  const uid = `kiosk_${kioskId}`;
  try {
    const u = await auth.getUser(uid);
    if (u.disabled) await auth.updateUser(uid, { disabled: false });
    await auth.revokeRefreshTokens(uid);
  } catch {
    await auth.createUser({ uid, displayName: kioskId });
  }
  // kg = รอบการจับคู่ เครื่อง/เซสชันจากการจับคู่ครั้งก่อนจะใช้งานไม่ได้ทันที (ตรวจทั้งใน Cloud Functions และ Security Rules)
  const claims = { roles: ["kiosk"], kiosk: kioskId, kg: gen };
  await auth.setCustomUserClaims(uid, claims);
  const token = await auth.createCustomToken(uid, claims);
  const secrets = await db.doc(`kioskSecrets/${kioskId}`).get();
  const k = await db.doc(`kiosks/${kioskId}`).get();
  await writeAudit({ actorUid: uid, actorName: String(k.get("name") ?? kioskId), action: "pair_kiosk", target: `kiosks/${kioskId}`, after: { pairGen: gen, deviceLabel } });
  return { token, kioskId, name: k.get("name"), exitPin: secrets.get("exitPin"), pairGen: gen };
});

/** ฝ่ายกิจการฯ หรือผู้ดูแลระบบยกเลิกเครื่องได้ทันที */
export const revokeKiosk = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  const t = await requireTeacher(ctx, "affairs", "admin");
  const d = obj(req.data);
  const kioskId = str(d.kioskId, "เครื่อง", { pattern: RE.docId });
  const reason = str(d.reason, "เหตุผล", { min: 3, max: 300 });
  const ref = db.doc(`kiosks/${kioskId}`);
  if (!(await ref.get()).exists) fail("not-found", "ไม่พบเครื่องนี้");
  // ยกเลิกรหัสจับคู่ที่ค้างอยู่ด้วย (รหัสเก่าจะนำเครื่องกลับมาใช้ไม่ได้)
  await cancelPairingCodes(kioskId);
  await ref.update({ status: "revoked", publicKeyJwk: null, pairing: FieldValue.delete(), revokedAt: FieldValue.serverTimestamp() });
  try {
    await auth.revokeRefreshTokens(`kiosk_${kioskId}`);
    await auth.updateUser(`kiosk_${kioskId}`, { disabled: true });
  } catch {
    // ยังไม่เคยจับคู่
  }
  await writeAudit({ actorUid: ctx.uid, actorName: t.data.name, action: "revoke_kiosk", target: `kiosks/${kioskId}`, reason });
  return { ok: true };
});

/**
 * ครูเปิดกิจกรรมบน iPad ด้วย PIN
 * - บันทึกพิกัดจุดตั้งเครื่องครั้งแรก
 * - ส่ง descriptor เฉพาะนักเรียนกลุ่มเป้าหมายที่ยินยอมและได้รับอนุมัติแล้ว (iPad เก็บแบบเข้ารหัสใน IndexedDB)
 */
export const kioskOpenActivity = onCall(callOpts({ memory: "1GiB", timeoutSeconds: 120 }), async (req) => {
  await requireModule("kiosk");
  const ctx = ctxOf(req);
  const k = await requireKiosk(ctx);
  const d = obj(req.data);
  const activityId = str(d.activityId, "กิจกรรม", { pattern: RE.docId });
  const pin = str(d.pin, "PIN", { pattern: RE.pin });
  const lockRef = db.doc(`loginAttempts/kpin_${k.id}`);
  const lock = await lockRef.get();
  const until = lock.get("lockedUntil") as Timestamp | undefined;
  if (until && until.toMillis() > Date.now()) fail("resource-exhausted", "ใส่ PIN ผิดหลายครั้ง กรุณารอ 15 นาที");
  const a = await loadActivity(activityId);
  if (a.status !== "published") fail("failed-precondition", "กิจกรรมนี้ไม่ได้เปิดอยู่");
  if (!a.modes.includes("D")) fail("failed-precondition", "กิจกรรมนี้ไม่ได้เปิดใช้ iPad ส่วนกลาง (รูปแบบ D)");
  const secret = await db.doc(`activities/${activityId}/private/secrets`).get();
  const expected = String(secret.get("kioskPin") ?? "");
  const ok = expected.length === pin.length && timingSafeEqual(Buffer.from(expected), Buffer.from(pin));
  if (!ok) {
    const fails = ((lock.get("fails") as number) ?? 0) + 1;
    await lockRef.set(fails >= 5 ? { fails: 0, lockedUntil: Timestamp.fromMillis(Date.now() + 15 * 60_000) } : { fails, lockedUntil: null });
    fail("permission-denied", "PIN ไม่ถูกต้อง");
  }
  await lockRef.delete();

  const siteRef = db.doc(`activities/${activityId}/kioskSites/${k.id}`);
  const site = await siteRef.get();
  let siteDistance: number | null = null;
  if (!site.exists && d.lat !== undefined) {
    const lat = num(d.lat, "ละติจูด");
    const lng = num(d.lng, "ลองจิจูด");
    if (isValidLatLng(lat, lng)) {
      siteDistance = Math.round(haversineM({ lat, lng }, a.location));
      await siteRef.set({ lat, lng, accuracy: num(d.accuracy ?? 0, "ความแม่นยำ", { min: 0 }), distanceM: siteDistance, at: FieldValue.serverTimestamp() });
    }
  } else if (site.exists) {
    siteDistance = (site.get("distanceM") as number) ?? null;
  }

  // รายชื่อกลุ่มเป้าหมาย + descriptor ของผู้ที่ยินยอมและได้รับอนุมัติ
  const students: StudentDoc[] = [];
  for (let i = 0; i < a.targets.length; i += 30) {
    const s = await db.collection("students").where("classId", "in", a.targets.slice(i, i + 30)).where("status", "==", "active").get();
    s.forEach((x) => students.push(x.data() as StudentDoc));
  }
  const extra = (a.targetStudents ?? []).filter((id) => !students.some((s) => s.studentId === id));
  for (let i = 0; i < extra.length; i += 100) {
    (await db.getAll(...extra.slice(i, i + 100).map((x) => db.doc(`students/${x}`)))).forEach((x) => {
      if (x.exists && x.get("status") === "active") students.push(x.data() as StudentDoc);
    });
  }
  // ปิดโมดูลใบหน้า: ไม่ส่งข้อมูลใบหน้าลงเครื่อง ใช้บัตร QR อย่างเดียว
  const settings = await getSettings();
  const faces = isOn(settings, "face");
  const approved = faces ? students.filter((s) => s.faceStatus === "approved").map((s) => s.studentId) : [];
  const profiles = new Map<string, string[]>();
  for (let i = 0; i < approved.length; i += 100) {
    const snaps = await db.getAll(...approved.slice(i, i + 100).map((x) => db.doc(`faceProfiles/${x}`)));
    snaps.forEach((p) => {
      if (p.exists && p.get("status") === "approved") {
        profiles.set(p.id, ((p.get("descriptors") as { v: number[] }[]) ?? []).map((x) => encodeDescriptor(x.v)));
      }
    });
  }
  await db.doc(`kiosks/${k.id}`).update({ "stats.activityId": activityId, "stats.openedAt": FieldValue.serverTimestamp() });
  return {
    activity: {
      id: activityId,
      name: a.name,
      location: a.location,
      start: a.start.toMillis(),
      end: a.end.toMillis(),
      times: timesOf(a, settings),
      kioskMethod: faces ? a.kioskMethod : "qr",
      noPhones: a.noPhones,
    },
    serverNow: Date.now(),
    siteDistance,
    thresholds: { oneToMany: settings.face.kioskThreshold, oneToOne: settings.face.threshold },
    students: students
      .sort((x, y) => x.classId.localeCompare(y.classId, "en", { numeric: true }) || x.number - y.number)
      .map((s) => ({
        sid: s.studentId,
        name: s.fullName,
        classLabel: classLabel(s.classId),
        number: s.number,
        d: profiles.get(s.studentId) ?? [],
      })),
  };
});

interface KioskItem {
  id: string;
  activityId: string;
  studentId: string;
  kind: "in" | "out";
  method: "face" | "face_code" | "card";
  descriptor?: string;
  cardToken?: string;
  at: number;
  offline: boolean;
  sig: string;
}

export function canonicalItem(i: Omit<KioskItem, "sig">): string {
  return [i.id, i.activityId, i.studentId, i.kind, i.method, i.descriptor ?? "", i.cardToken ?? "", i.at, i.offline ? 1 : 0].join("|");
}

function verifySig(key: KeyObject, i: KioskItem): boolean {
  try {
    return cryptoVerify("sha256", Buffer.from(canonicalItem(i)), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(i.sig, "base64url"));
  } catch {
    return false;
  }
}

/**
 * รับรายการเช็กอิน/เช็กเอาต์จาก iPad (ทั้งออนไลน์และคิวออฟไลน์ที่ลงเวลาและลายมือชื่อเครื่องไว้)
 * ตรวจลายมือชื่อเครื่อง ตรวจใบหน้าซ้ำกับข้อมูลที่ลงทะเบียน และกันบันทึกซ้ำด้วยรหัสรายการ
 */
export const kioskSubmit = onCall(callOpts({ secrets: [QR_SECRET], memory: "512MiB", timeoutSeconds: 120 }), async (req) => {
  const ctx = ctxOf(req);
  const k = await requireKiosk(ctx);
  const jwk = k.data.publicKeyJwk as Record<string, string> | null;
  if (!jwk) fail("failed-precondition", "เครื่องนี้ยังไม่ได้จับคู่");
  const key = createPublicKey({ key: jwk, format: "jwk" });
  const d = obj(req.data);
  if (!Array.isArray(d.items) || d.items.length === 0 || d.items.length > 100) fail("invalid-argument", "รายการไม่ถูกต้อง (ส่งได้ครั้งละ 1–100 รายการ)");
  const settings = await getSettings();
  const now = Date.now();
  const acts = new Map<string, ActivityDoc>();
  const sites = new Map<string, number | null>();
  const toRecompute = new Map<string, { students: Set<string>; rooms: Set<string> }>();
  const results: { id: string; ok: boolean; message: string; code?: string; name?: string }[] = [];

  for (const raw of d.items as Record<string, unknown>[]) {
    const item = raw as unknown as KioskItem;
    const id = typeof item?.id === "string" && RE.uuid.test(item.id) ? item.id : "";
    const done = (ok: boolean, message: string, code?: string, name?: string) => {
      results.push({ id, ok, message, code, name });
      return { ok, message, code, name };
    };
    if (!id || typeof item.sig !== "string" || !RE.docId.test(String(item.activityId)) || !RE.studentId.test(String(item.studentId)) || !["in", "out"].includes(item.kind) || !["face", "face_code", "card"].includes(item.method) || typeof item.at !== "number") {
      done(false, "รายการไม่ถูกต้อง", "invalid");
      continue;
    }
    if (!verifySig(key, item)) {
      done(false, "ลายมือชื่อเครื่องไม่ถูกต้อง", "bad_signature");
      continue;
    }
    const itemRef = db.doc(`kioskItems/${id}`);
    const prev = await itemRef.get();
    if (prev.exists) {
      const r = prev.get("result") as { ok: boolean; message: string; code?: string; name?: string };
      done(r.ok, r.message, r.code, r.name);
      continue;
    }
    let outcome: { ok: boolean; message: string; code?: string; name?: string };
    try {
      let a = acts.get(item.activityId);
      if (!a) {
        a = await loadActivity(item.activityId);
        acts.set(item.activityId, a);
      }
      if (!(a.status === "published" || (a.status === "closed" && item.offline))) fail("failed-precondition", "กิจกรรมนี้ไม่ได้เปิดอยู่");
      const sSnap = await db.doc(`students/${item.studentId}`).get();
      if (!sSnap.exists) fail("not-found", "ไม่พบนักเรียน");
      const s = sSnap.data() as StudentDoc;
      if (s.status !== "active") fail("failed-precondition", "นักเรียนไม่อยู่ในสถานะใช้งาน");
      if (!isTargeted(a, item.studentId, s)) fail("failed-precondition", "นักเรียนไม่อยู่ในกลุ่มเป้าหมาย");
      if (item.offline && item.at > now + 60_000) fail("invalid-argument", "เวลาในรายการไม่ถูกต้อง");
      if (item.offline && item.at <= (a.attendanceClearedAt?.toMillis() ?? 0)) fail("failed-precondition", "ผลการเช็กอินช่วงนี้ถูกล้างไปแล้ว");
      const times = timesOf(a, settings);
      const at = item.offline ? Math.min(item.at, now) : now;
      const flags: string[] = item.offline ? ["offline_sync"] : [];
      let faceScore: number | null = null;

      if (item.method === "card") {
        const v = verifyCardToken(QR_SECRET.value(), String(item.cardToken ?? ""));
        if (!v.ok || v.studentId !== item.studentId) fail("permission-denied", "QR บนบัตรไม่ถูกต้อง");
        flags.push("card_visual_check");
      } else {
        const probe = decodeDescriptor(item.descriptor);
        if (!probe) fail("invalid-argument", "ข้อมูลใบหน้าไม่ถูกต้อง");
        const p = await db.doc(`faceProfiles/${item.studentId}`).get();
        if (!p.exists || p.get("status") !== "approved") fail("failed-precondition", "นักเรียนยังไม่มีใบหน้าที่อนุมัติ");
        const dist = bestDistance(probe, ((p.get("descriptors") as { v: number[] }[]) ?? []).map((x) => x.v));
        const limit = item.method === "face" ? settings.face.kioskThreshold : settings.face.threshold;
        if (!(dist <= limit)) fail("permission-denied", "ใบหน้าไม่ตรงกับข้อมูลที่ลงทะเบียน");
        faceScore = Math.round(dist * 1000) / 1000;
        if (item.method === "face_code") flags.push("face_1to1");
      }
      if (!sites.has(item.activityId)) {
        const site = await db.doc(`activities/${item.activityId}/kioskSites/${k.id}`).get();
        sites.set(item.activityId, site.exists ? ((site.get("distanceM") as number) ?? null) : null);
      }
      const siteDist = sites.get(item.activityId) ?? null;
      if (siteDist !== null && siteDist > a.radiusM * 2) flags.push("kiosk_far_from_site");

      const r = await recordAttendance({
        activityId: item.activityId,
        activity: a,
        studentId: item.studentId,
        student: s,
        kind: item.kind,
        mode: "D",
        at,
        times,
        settings,
        recordedBy: `kiosk:${k.id}`,
        enforceWindow: true,
        kioskId: k.id,
        faceScore,
        distanceM: siteDist,
        flags,
      });
      outcome = { ok: true, message: `${s.fullName} ${r.message}`, name: s.fullName };
      if (a.status === "closed") {
        const late = toRecompute.get(a.semesterId) ?? { students: new Set<string>(), rooms: new Set<string>() };
        late.students.add(item.studentId);
        late.rooms.add(s.classId);
        toRecompute.set(a.semesterId, late);
      }
    } catch (e) {
      const err = e as { message?: string; code?: string };
      outcome = { ok: false, message: err.message ?? "บันทึกไม่สำเร็จ", code: err.code ?? "error" };
    }
    // เก็บผลไว้กันส่งซ้ำ (ยกเว้นข้อผิดพลาดชั่วคราว)
    if (outcome.ok || ["already-exists", "permission-denied", "failed-precondition", "invalid-argument", "not-found"].includes(outcome.code ?? "")) {
      await itemRef.set({ kioskId: k.id, result: outcome, at: FieldValue.serverTimestamp() });
    }
    done(outcome.ok, outcome.message, outcome.code, outcome.name);
  }
  for (const [sem, { students, rooms }] of toRecompute) {
    await recomputeResults(sem, { studentIds: [...students] });
    await refreshRooms(sem, [...rooms].slice(0, 30));
  }
  await db.doc(`kiosks/${k.id}`).update({ "stats.lastSyncAt": FieldValue.serverTimestamp() });
  return { serverNow: Date.now(), results };
});

/** สถานะช่วงเวลา (ใช้บน iPad เพื่อแสดงว่าตอนนี้เป็นช่วงเช็กอินหรือเช็กเอาต์) */
export const kioskStatus = onCall(callOpts(), async (req) => {
  const ctx = ctxOf(req);
  await requireKiosk(ctx);
  const d = obj(req.data);
  const a = await loadActivity(str(d.activityId, "กิจกรรม", { pattern: RE.docId }));
  const settings = await getSettings();
  const now = Date.now();
  const t = timesOf(a, settings);
  return { serverNow: now, status: a.status, inState: classifyCheckIn(now, t), outState: classifyCheckOut(now, t), times: t, includePhones: bool(!a.noPhones) };
});
