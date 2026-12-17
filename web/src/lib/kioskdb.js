// ที่เก็บข้อมูลบน iPad ส่วนกลาง (IndexedDB)
// - กุญแจลงลายมือชื่อเครื่อง (ECDSA P-256, private key ส่งออกไม่ได้)
// - แพ็กเกจ descriptor ของกิจกรรม เข้ารหัส AES-GCM (กุญแจใหม่ทุกครั้งที่เปิดกิจกรรม และลบเมื่อปิด)
// - คิวการเช็กอินที่ลงเวลาและลายมือชื่อเครื่องไว้ (ส่งเมื่อเน็ตกลับ)

const DB_NAME = "cwk-kiosk";
let dbp = null;

function open() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore("kv");
      d.createObjectStore("queue", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    const r = fn(s);
    if (r && "onsuccess" in r) r.onsuccess = () => (out = r.result);
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const kvGet = (key) => tx("kv", "readonly", (s) => s.get(key));
export const kvSet = (key, value) => tx("kv", "readwrite", (s) => s.put(value, key));
export const kvDel = (key) => tx("kv", "readwrite", (s) => s.delete(key));

export const queueAll = () => tx("queue", "readonly", (s) => s.getAll());
export const queuePut = (item) => tx("queue", "readwrite", (s) => s.put(item));
export const queueDel = (id) => tx("queue", "readwrite", (s) => s.delete(id));

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** คู่กุญแจของเครื่อง (สร้างครั้งแรกตอนจับคู่) */
export async function signingKey() {
  let pair = await kvGet("signKey");
  if (!pair) {
    pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    await kvSet("signKey", pair);
  }
  return pair;
}

export async function newSigningKey() {
  await kvDel("signKey");
  return signingKey();
}

export async function publicJwk() {
  const pair = await signingKey();
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
}

export function canonical(i) {
  return [i.id, i.activityId, i.studentId, i.kind, i.method, i.descriptor ?? "", i.cardToken ?? "", i.at, i.offline ? 1 : 0].join("|");
}

/** ลงลายมือชื่อรายการด้วยกุญแจของเครื่อง */
export async function signItem(item) {
  const pair = await signingKey();
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(canonical(item)));
  return { ...item, sig: b64u(sig) };
}

/** เก็บแพ็กเกจ descriptor แบบเข้ารหัส */
export async function savePackage(pkg) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(pkg)));
  await kvSet("pkgKey", key);
  await kvSet("pkg", { iv, data, activityId: pkg.activity.id, savedAt: Date.now() });
}

export async function loadPackage() {
  const [key, blob] = await Promise.all([kvGet("pkgKey"), kvGet("pkg")]);
  if (!key || !blob) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: blob.iv }, key, blob.data);
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}

/** ลบแพ็กเกจและกุญแจ (เมื่อปิดกิจกรรม/ออกจากโหมด) */
export async function clearPackage() {
  await kvDel("pkg");
  await kvDel("pkgKey");
}

/** ตรวจ PIN ออกจากโหมด kiosk แบบออฟไลน์ (PBKDF2-SHA256) */
export async function verifyExitPin(pin, spec) {
  if (!spec?.salt || !spec?.hash) return false;
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64ToBytes(spec.salt), iterations: spec.iterations }, base, 256);
  const got = btoa(String.fromCharCode(...new Uint8Array(bits)));
  return got === spec.hash;
}

export async function resetAll() {
  await clearPackage();
  await kvDel("config");
}
