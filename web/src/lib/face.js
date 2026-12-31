// การจดจำใบหน้าบนเครื่อง (face-api.js) — ส่งเฉพาะ descriptor ไม่ส่งรูป
let faceapi = null;
const MODELS = `${import.meta.env.BASE_URL}models`;
let loading = null;

let used = false; // เริ่มสแกนใบหน้าจริงแล้ว ไม่ต้องเตรียมต่อ

/** โหลดโมเดลเพื่อสแกนใบหน้าทันที (~6.8 MB ครั้งแรก จากนั้น Service Worker แคชไว้) */
export function loadFaceModels() {
  used = true;
  return load();
}

function load() {
  if (faceapi) return Promise.resolve(faceapi);
  loading ??= (async () => {
    const fa = await import("@vladmandic/face-api");
    try {
      await fa.tf.setBackend("webgl");
    } catch {
      await fa.tf.setBackend("cpu");
    }
    await fa.tf.ready();
    await Promise.all([
      fa.nets.tinyFaceDetector.loadFromUri(MODELS),
      fa.nets.faceLandmark68Net.loadFromUri(MODELS),
      fa.nets.faceRecognitionNet.loadFromUri(MODELS),
    ]);
    faceapi = fa;
    return fa;
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

/**
 * โหลดโมเดลและให้เครื่องคำนวณเปล่า 1 รอบไว้ก่อนถึงขั้นสแกนใบหน้า (รอบแรกของเครื่องช้ากว่าปกติหลายเท่า)
 * เว้นจังหวะให้ภาพจากกล้องเดินต่อระหว่างแต่ละส่วน และหยุดทันทีเมื่อเริ่มสแกนจริง
 * ล้มเหลวได้โดยไม่กระทบอะไร เพราะตอนสแกนจริงจะโหลดใหม่
 */
export async function prepareFace() {
  try {
    const fa = await load();
    const blank = document.createElement("canvas");
    blank.width = 640; // ขนาดเดียวกับภาพจากกล้อง (openCamera) เครื่องจึงใช้ผลเตรียมซ้ำได้
    blank.height = 480;
    const steps = [
      () => fa.tinyFaceDetector(blank, options()),
      () => fa.nets.faceLandmark68Net.detectLandmarks(blank),
      () => fa.nets.faceRecognitionNet.computeFaceDescriptor(blank),
    ];
    for (const step of steps) {
      await new Promise((r) => setTimeout(r, 60));
      if (used) return;
      await step();
    }
  } catch (e) {
    console.warn("เตรียมโมเดลใบหน้าไม่สำเร็จ", e);
  }
}

const options = () => new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });

export async function detectAll(input) {
  return faceapi.detectAllFaces(input, options()).withFaceLandmarks();
}

export async function detectWithDescriptor(input) {
  return faceapi.detectSingleFace(input, options()).withFaceLandmarks().withFaceDescriptor();
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Eye Aspect Ratio เฉลี่ยสองตา (ต่ำ = หลับตา) */
export function eyeAspectRatio(landmarks) {
  const ear = (e) => (dist(e[1], e[5]) + dist(e[2], e[4])) / (2 * dist(e[0], e[3]));
  return (ear(landmarks.getLeftEye()) + ear(landmarks.getRightEye())) / 2;
}

/**
 * อัตราส่วนตำแหน่งปลายจมูกระหว่างขอบแก้มซ้าย-ขวา ในภาพจากกล้อง (ไม่กลับด้าน)
 * ~0.5 = หน้าตรง, มากกว่า = หันไปทางซ้ายของผู้ใช้, น้อยกว่า = หันไปทางขวาของผู้ใช้
 */
export function yawRatio(landmarks) {
  const jaw = landmarks.getJawOutline();
  const nose = landmarks.getNose();
  const w = jaw[16].x - jaw[0].x;
  return w === 0 ? 0.5 : (nose[3].x - jaw[0].x) / w;
}

export function euclidean(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

export const CHALLENGE_TEXT = {
  blink: "กะพริบตา 1 ครั้ง",
  left: "หันหน้าไปทางซ้ายช้า ๆ แล้วกลับมาตรง",
  right: "หันหน้าไปทางขวาช้า ๆ แล้วกลับมาตรง",
};

export function randomChallenge(exclude) {
  const list = ["blink", "left", "right"].filter((c) => c !== exclude);
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return list[arr[0] % list.length];
}

/** ตรวจ liveness แบบสุ่ม: กะพริบตา หรือหันหน้าซ้าย/ขวา */
export class Liveness {
  constructor(challenge) {
    this.challenge = challenge;
    this.base = 0;
    this.closed = false;
    this.done = false;
  }
  update(landmarks) {
    if (this.done) return true;
    if (this.challenge === "blink") {
      const ear = eyeAspectRatio(landmarks);
      this.base = Math.max(ear, this.base * 0.995);
      if (!this.closed && this.base > 0 && ear < this.base * 0.72) this.closed = true;
      else if (this.closed && ear > this.base * 0.88) this.done = true;
    } else {
      const r = yawRatio(landmarks);
      if (this.challenge === "left" && r > 0.64) this.done = true;
      if (this.challenge === "right" && r < 0.36) this.done = true;
    }
    return this.done;
  }
}

export const isFrontal = (landmarks) => {
  const r = yawRatio(landmarks);
  return r > 0.4 && r < 0.6;
};

/** ตัดภาพย่อใบหน้า (JPEG ขนาดเล็ก) สำหรับให้ครูตรวจ */
export function cropThumbnail(video, box, size = 160) {
  const margin = 0.35;
  const sx = Math.max(0, box.x - box.width * margin);
  const sy = Math.max(0, box.y - box.height * margin);
  const sw = Math.min(video.videoWidth - sx, box.width * (1 + 2 * margin));
  const sh = Math.min(video.videoHeight - sy, box.height * (1 + 2 * margin));
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  c.getContext("2d").drawImage(video, sx, sy, sw, sh, 0, 0, size, size);
  return c.toDataURL("image/jpeg", 0.8);
}

export function toBase64(desc) {
  const bytes = new Uint8Array(new Float32Array(desc).buffer);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

export async function openCamera(video, facingMode = "user") {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("อุปกรณ์นี้ไม่รองรับการใช้กล้องผ่านเว็บ");
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    video.srcObject = stream;
    video.setAttribute("playsinline", "");
    video.muted = true;
    await video.play();
    return stream;
  } catch (e) {
    stopCamera(stream);
    if (e?.name === "NotAllowedError") throw new Error("ไม่ได้รับอนุญาตให้ใช้กล้อง กรุณาอนุญาตการใช้กล้องแล้วลองใหม่");
    throw new Error("เปิดกล้องไม่ได้ กรุณาปิดแอปอื่นที่ใช้กล้องแล้วลองใหม่");
  }
}

export function stopCamera(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}
