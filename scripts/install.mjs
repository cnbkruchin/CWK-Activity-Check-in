#!/usr/bin/env node
// ติดตั้งระบบ CWK Activity Check-in ลงโปรเจกต์ Firebase แบบอัตโนมัติ (รันซ้ำได้ ขั้นที่ทำแล้วจะข้าม)
//
//   node scripts/install.mjs                 ถามทีละข้อ
//   node scripts/install.mjs --project ID --admin you@gmail.com --yes
//
// สิ่งที่ทำให้อัตโนมัติ: ติดตั้ง dependencies, เลือก/สร้างโปรเจกต์, ตรวจแพ็กเกจ Blaze, เปิด API,
// สร้าง Web app, Firestore, Realtime Database, Storage, Hosting site, secret ของ QR, App Check,
// Budget alert, เปิด Google/อีเมล Sign-in, เขียนไฟล์ค่า .env และ deploy ทั้งระบบ
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const REGION = "asia-southeast1";
export const APP_DISPLAY_NAME = "CWK Check-in";
export const BUDGET_NAME = "CWK Activity Check-in";
export const RECAPTCHA_NAME = "CWK Check-in App Check";
export const INSTALL_CONFIG = "firebase.install.json";

/** API ที่เปิดได้โดยไม่ต้องมีบัญชีเรียกเก็บเงิน */
export const FREE_APIS = [
  "serviceusage.googleapis.com",
  "cloudresourcemanager.googleapis.com",
  "iam.googleapis.com",
  "iamcredentials.googleapis.com", // ลงลายมือชื่อ token เข้าสู่ระบบของนักเรียนและ iPad ส่วนกลาง
  "firebase.googleapis.com",
  "cloudbilling.googleapis.com",
  "firestore.googleapis.com",
  "firebasedatabase.googleapis.com",
  "firebasestorage.googleapis.com",
  "storage.googleapis.com",
  "identitytoolkit.googleapis.com",
  "firebasehosting.googleapis.com",
  "firebaserules.googleapis.com",
  "firebaseappcheck.googleapis.com",
  "fcm.googleapis.com",
  "fcmregistrations.googleapis.com",
  "firebaseinstallations.googleapis.com",
];
/** API ที่ต้องเปิดหลังเปิดแพ็กเกจ Blaze */
export const BILLED_APIS = [
  "cloudfunctions.googleapis.com",
  "cloudbuild.googleapis.com",
  "artifactregistry.googleapis.com",
  "run.googleapis.com",
  "eventarc.googleapis.com",
  "pubsub.googleapis.com",
  "cloudscheduler.googleapis.com",
  "secretmanager.googleapis.com",
  "recaptchaenterprise.googleapis.com",
  "billingbudgets.googleapis.com",
];

/** สิทธิ์ที่ Cloud Functions ต้องมีบน service account ของตัวเองเพื่อออก custom token (iam.serviceAccounts.signBlob) */
export const TOKEN_SIGNER_ROLE = "roles/iam.serviceAccountTokenCreator";

// ---------------------------------------------------------------- ส่วนที่ทดสอบได้ (ไม่แตะเครือข่าย)

/** เพิ่มสมาชิกในสิทธิ์ของ IAM policy โดยคงสิทธิ์เดิมทั้งหมดไว้ · คืน null เมื่อมีสิทธิ์นี้อยู่แล้ว */
export function withIamMember(policy, role, member) {
  const bindings = policy?.bindings ?? [];
  const found = bindings.find((b) => b.role === role && !b.condition);
  if (found?.members?.includes(member)) return null;
  return {
    ...policy,
    bindings: found
      ? bindings.map((b) => (b === found ? { ...b, members: [...(b.members ?? []), member] } : b))
      : [...bindings, { role, members: [member] }],
  };
}

/**
 * ฟังก์ชันที่แอปเรียก (callable) จากรายการ Cloud Functions ของโปรเจกต์ → [{ name, service }]
 * ฟังก์ชันพวกนี้ต้องเรียกได้จากทุกที่ แล้วตรวจผู้ใช้และบทบาทในโค้ดเอง
 */
export const callableServices = (functions) =>
  (functions ?? [])
    .filter((f) => f.labels?.["deployment-callable"] === "true" && (f.labels["firebase-functions-codebase"] ?? "default") === "default" && f.serviceConfig?.service)
    .map((f) => ({ name: f.name.split("/").pop(), service: f.serviceConfig.service }));

export const INVOKER_ROLE = "roles/run.invoker";
export const openCallableCommand = (project, name) =>
  `gcloud functions add-invoker-policy-binding ${name} --region=${REGION} --member=allUsers --project=${project}`;

/** อ่านรายการครบทุกหน้าของ Google API */
async function listAll(gapi, service, path, key, pageSize) {
  const all = [];
  let pageToken;
  do {
    const r = await gapi(service, "GET", path, { query: { pageSize, ...(pageToken ? { pageToken } : {}) } });
    all.push(...(r[key] ?? []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return all;
}

/** ทำงานกับทุกรายการ พร้อมกันไม่เกิน size รายการ */
async function pool(items, size, work) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) await work(queue.shift());
  };
  await Promise.all(Array.from({ length: size }, worker));
}

/** ตัวแปรที่ติดไปกับทุกฟังก์ชัน ใช้ดูว่ารุ่นที่รับงานอยู่จริงมาจากการติดตั้งครั้งใด */
export const RELEASE_ENV = "CWK_RELEASE";
/** ตัวระบุรุ่นจากโค้ดและค่าตั้งค่า: เปลี่ยนเมื่ออย่างใดอย่างหนึ่งเปลี่ยน */
export const releaseMarker = (...parts) => createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 12);

/**
 * ฟังก์ชันที่ Cloud Run ยังส่งงานให้โค้ดรุ่นก่อน → { total, stale: [{ name, reason }], unknown: [{ name, error }] }
 * ดูจาก revision ที่รับงานอยู่จริง เพราะเมื่ออัปเดตล้มเหลวกลางทาง ตัวฟังก์ชันจะติดป้ายรุ่นใหม่และสถานะ ACTIVE ทั้งที่ยังทำงานด้วยโค้ดเดิม
 */
export async function staleFunctions(gapi, project, release) {
  const list = (await listAll(gapi, "functions", `/projects/${project}/locations/${REGION}/functions`, "functions", "200")).filter(
    (f) => f.labels?.["deployment-tool"]?.startsWith("cli-firebase") && (f.labels["firebase-functions-codebase"] ?? "default") === "default",
  );
  const stale = [];
  const unknown = [];
  await pool(list, 8, async (f) => {
    const name = f.name.split("/").pop();
    try {
      const path = f.serviceConfig?.service;
      const s = path ? await gapi("run2", "GET", `/${path}`) : {};
      // revision ที่รับงาน: ถ้าตั้งให้ใช้ตัวล่าสุด Cloud Run อาจไม่บอกชื่อ จึงใช้ latestReadyRevision แทน
      const serving = [...new Set((s.trafficStatuses ?? []).filter((t) => t.percent > 0).map((t) => t.revision || s.latestReadyRevision))];
      if (!serving.length) serving.push(s.latestReadyRevision);
      for (const r of serving) {
        const rev = r && (await gapi("run2", "GET", `/${path}/revisions/${r.split("/").pop()}`));
        const mark = (rev?.containers ?? []).flatMap((c) => c.env ?? []).find((e) => e.name === RELEASE_ENV)?.value;
        if (mark === release) continue;
        const why = s.terminalCondition?.state === "CONDITION_FAILED" ? s.terminalCondition.message : f.stateMessages?.find((m) => m.severity === "ERROR")?.message;
        stale.push({ name, reason: why ?? "" });
        break;
      }
    } catch (e) {
      unknown.push({ name, error: e.message });
    }
  });
  const byName = (a, b) => a.name.localeCompare(b.name);
  return { total: list.length, stale: stale.sort(byName), unknown: unknown.sort(byName) };
}

/** จำนวนฟังก์ชันที่อัปเดตพร้อมกันตอนซ่อม: deploy ทั้งระบบเริ่มพร้อมกัน 40 ตัว ซึ่งชนโควตา CPU ของโปรเจกต์ใหม่ได้ */
export const REFRESH_BATCH = 12;

/**
 * อัปเดตฟังก์ชันที่ยังเป็นโค้ดรุ่นก่อนให้ครบ โดยระบุชื่อใน --only
 * (firebase deploy ทั้งระบบจะข้ามฟังก์ชันที่ติดป้ายรุ่นใหม่แล้ว รันซ้ำกี่ครั้งก็ไม่อัปเดตให้)
 */
export async function refreshFunctions(io, project, release, rounds = 3) {
  let r = await io.staleFunctions(project, release);
  const before = r.stale.length;
  for (let round = 1; round <= rounds && r.stale.length; round++) {
    if (round > 1) await io.sleep(60_000);
    io.warn(`${r.stale.length} จาก ${r.total} ฟังก์ชันยังทำงานด้วยโค้ดรุ่นก่อน กำลังอัปเดตครั้งละ ${REFRESH_BATCH} รายการ (รอบที่ ${round})`);
    for (let i = 0; i < r.stale.length; i += REFRESH_BATCH) {
      const only = r.stale.slice(i, i + REFRESH_BATCH).map((f) => `functions:${f.name}`).join(",");
      io.fb(["deploy", "--only", only, "--config", INSTALL_CONFIG, "--project", project, "--force"], { inherit: true });
    }
    r = await io.staleFunctions(project, release);
  }
  return { ...r, fixed: before - r.stale.length };
}

/** ตรวจว่าแอปเรียกใช้ callable ได้ทุกตัว ตัวที่ขาดสิทธิ์เติมให้โดยไม่แตะสิทธิ์อื่น */
export async function openCallables(gapi, project) {
  const list = callableServices(await listAll(gapi, "functions", `/projects/${project}/locations/${REGION}/functions`, "functions", "200"));
  const fixed = [];
  const failed = [];
  await pool(list, 5, async (f) => {
    try {
      const next = withIamMember(await gapi("run", "GET", `/${f.service}:getIamPolicy`), INVOKER_ROLE, "allUsers");
      if (!next) return;
      await gapi("run", "POST", `/${f.service}:setIamPolicy`, { body: { policy: next } });
      fixed.push(f.name);
    } catch (e) {
      failed.push({ name: f.name, error: e.message });
    }
  });
  return { total: list.length, fixed: fixed.sort(), failed };
}

/** คำสั่งให้สิทธิ์ลงลายมือชื่อ token ด้วยตนเอง (ใช้เมื่อตัวติดตั้งทำให้ไม่สำเร็จ) */
export function tokenSignerCommand(project) {
  return (
    `gcloud services enable iamcredentials.googleapis.com --project ${project} && ` +
    `SA="$(gcloud projects describe ${project} --format='value(projectNumber)')-compute@developer.gserviceaccount.com" && ` +
    `gcloud iam service-accounts add-iam-policy-binding "$SA" --member="serviceAccount:$SA" --role=${TOKEN_SIGNER_ROLE} --condition=None --project ${project}`
  );
}

export function parseArgs(argv) {
  const o = { yes: false, appCheck: true, budget: true, deploy: true, enforceAppCheck: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`ตัวเลือก ${a} ต้องมีค่า`);
      return v;
    };
    if (a === "--project" || a === "-p") o.project = next();
    else if (a === "--admin") o.admin = next();
    else if (a === "--budget") o.budgetAmount = next();
    else if (a === "--vapid") o.vapid = next();
    else if (a === "--yes" || a === "-y") o.yes = true;
    else if (a === "--auto") o.yes = o.auto = true;
    else if (a === "--no-app-check") o.appCheck = false;
    else if (a === "--app-check-monitor") o.enforceAppCheck = false;
    else if (a === "--no-budget") o.budget = false;
    else if (a === "--skip-deploy") o.deploy = false;
    else if (a === "--help" || a === "-h") o.help = true;
    else throw new Error(`ไม่รู้จักตัวเลือก ${a} (ดู --help)`);
  }
  return o;
}

export const HELP = `ติดตั้งระบบ CWK Activity Check-in ลง Firebase

  node scripts/install.mjs [ตัวเลือก]

ตัวเลือก
  --project <id>         Project ID ของ Firebase (ไม่ใส่ = เลือกจากรายการ หรือสร้างใหม่)
  --admin <email>        Gmail ของผู้ดูแลระบบคนแรก (ไม่ใส่ = บัญชีที่เข้าสู่ระบบอยู่)
  --budget <จำนวน>       งบแจ้งเตือนรายเดือน ในสกุลเงินของบัญชีเรียกเก็บเงิน (ค่าเริ่มต้น 300 บาท)
  --vapid <key>          Web Push key pair (ใส่ภายหลังได้ด้วยการรันซ้ำ)
  --auto                 ไม่ถามอะไรเลย: หาโปรเจกต์เอง ใช้บัญชีที่เข้าสู่ระบบเป็นผู้ดูแลระบบ และใช้ค่าเริ่มต้นทุกข้อ
  --yes                  ใช้ค่าเริ่มต้นสำหรับคำถาม (ยังถามเลือกโปรเจกต์ถ้าหาเองไม่ได้)
  --no-app-check         ไม่ตั้งค่า App Check
  --app-check-monitor    ตั้ง App Check แต่ยังไม่บังคับใน Cloud Functions
  --no-budget            ไม่สร้าง Budget alert
  --skip-deploy          ตั้งค่าทุกอย่างแต่ยังไม่ deploy
`;

export function isValidProjectId(id) {
  return typeof id === "string" && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id);
}

export const isValidEmail = (e) => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export function rtdbUrl(projectId) {
  return `https://${projectId}-default-rtdb.${REGION}.firebasedatabase.app`;
}

export function projectNumberFromAppId(appId) {
  const n = String(appId ?? "").split(":")[1];
  return /^\d+$/.test(n ?? "") ? n : null;
}

/** web/.env.production.local */
export function webEnvFile(cfg, { recaptchaKey = "", vapidKey = "" } = {}) {
  const p = cfg.projectId;
  const lines = {
    VITE_USE_EMULATORS: "false",
    VITE_FIREBASE_API_KEY: cfg.apiKey,
    // ใช้โดเมน Hosting เพื่อให้ Google Sign-In แบบ redirect ทำงานบน iPhone
    VITE_FIREBASE_AUTH_DOMAIN: `${p}.web.app`,
    VITE_FIREBASE_PROJECT_ID: p,
    VITE_FIREBASE_STORAGE_BUCKET: cfg.storageBucket || `${p}.firebasestorage.app`,
    VITE_FIREBASE_MESSAGING_SENDER_ID: cfg.messagingSenderId,
    VITE_FIREBASE_APP_ID: cfg.appId,
    VITE_FIREBASE_DATABASE_URL: cfg.databaseURL || rtdbUrl(p),
    VITE_RECAPTCHA_ENTERPRISE_KEY: recaptchaKey,
    VITE_FCM_VAPID_KEY: vapidKey,
  };
  return `# สร้างโดย scripts/install.mjs (${new Date().toISOString().slice(0, 10)})\n${Object.entries(lines)
    .map(([k, v]) => `${k}=${v ?? ""}`)
    .join("\n")}\n`;
}

/** functions/.env.<projectId> */
export function functionsEnvFile({ projectId, adminEmail, enforceAppCheck, release }) {
  return [
    "# สร้างโดย scripts/install.mjs",
    `APP_URL=https://${projectId}.web.app`,
    `BOOTSTRAP_ADMIN_EMAIL=${adminEmail}`,
    `ENFORCE_APP_CHECK=${enforceAppCheck ? "true" : "false"}`,
    ...(release ? [`${RELEASE_ENV}=${release}`] : []),
    "",
  ].join("\n");
}

/** firebase.json + ส่วน auth (เปิด Google และอีเมล/รหัสผ่าน) สำหรับ deploy ครั้งนี้ */
export function installConfig(base, { projectId, schoolName, supportEmail }) {
  return {
    ...base,
    auth: {
      providers: {
        emailPassword: true,
        googleSignIn: {
          oAuthBrandDisplayName: schoolName,
          supportEmail,
          authorizedRedirectUris: [`https://${projectId}.firebaseapp.com/__/auth/handler`, `https://${projectId}.web.app/__/auth/handler`],
        },
      },
    },
  };
}

/**
 * หาโปรเจกต์ที่สร้างไว้แล้วโดยอัตโนมัติ
 * ลำดับ: โปรเจกต์ที่ Cloud Shell/gcloud เลือกอยู่ (ต้องเป็นโปรเจกต์ Firebase) → ถ้ามีโปรเจกต์ Firebase เพียงโปรเจกต์เดียวใช้โปรเจกต์นั้น
 */
export function detectProject(projects, envCandidates) {
  const ids = projects.map((p) => p.projectId);
  for (const c of envCandidates) {
    if (c && ids.includes(c)) return { project: c, reason: "โปรเจกต์ที่เลือกอยู่ใน Cloud Shell" };
  }
  if (ids.length === 1) return { project: ids[0], reason: "โปรเจกต์ Firebase เพียงโปรเจกต์เดียวในบัญชี" };
  return null;
}

export function defaultBudget(currency) {
  return { THB: 300, USD: 10, EUR: 10, JPY: 1500 }[currency] ?? 300;
}

// ---------------------------------------------------------------- ขั้นตอนติดตั้ง

/**
 * io: { log, ok, warn, fail, ask(q, def), pause(msg), fb(args, opts), account(), enableApis, billingInfo,
 *       billingCurrency, rtdb: { list, createDefault }, storageBucket, createStorageBucket, setupAppCheck,
 *       ensureBudget, readFile, writeFile, needsInstall(dir), npmCi(dir), sleep,
 *       functionsDigest(), staleFunctions(project, release), openCallables(project), allowTokenSigning(project, appId) }
 */
export async function runInstall(o, io) {
  const todo = [];
  const done = [];
  const total = 12;
  let n = 0;
  const step = (title) => io.log(`\n[${++n}/${total}] ${title}`);

  // 1) dependencies
  step("ติดตั้งโปรแกรมที่ระบบต้องใช้");
  for (const dir of [".", "functions", "web"]) {
    if (io.needsInstall(dir)) await io.npmCi(dir);
  }
  io.ok("พร้อม");

  // 2) เข้าสู่ระบบ Google
  step("ตรวจบัญชี Google");
  const accountEmail = await io.account();
  io.ok(accountEmail ? `ใช้บัญชี ${accountEmail}` : "เข้าสู่ระบบแล้ว");

  // 3) โปรเจกต์
  step("เลือกโปรเจกต์ Firebase");
  const list = io.fb(["projects:list"], { json: true });
  const projects = list.ok ? list.result ?? [] : [];
  let project = o.project;
  if (!project && o.yes) {
    const found = detectProject(projects, io.envProjects());
    if (found) {
      project = found.project;
      io.ok(`ใช้ ${project} (${found.reason})`);
    }
  }
  if (project && !isValidProjectId(project)) throw new Error(`Project ID "${project}" ไม่ถูกต้อง (ดูได้ที่ Firebase Console → ⚙ Project settings)`);
  if (project && list.ok && !projects.some((p) => p.projectId === project)) {
    // โปรเจกต์ Google Cloud ที่ยังไม่ได้เพิ่ม Firebase
    io.log(`โปรเจกต์ ${project} ยังไม่ได้เปิด Firebase กำลังเพิ่ม Firebase ให้…`);
    if (!io.fb(["projects:addfirebase", project], { inherit: true }).ok) {
      throw new Error(`เพิ่ม Firebase ให้โปรเจกต์ ${project} ไม่สำเร็จ ตรวจ Project ID หรือเพิ่มเองที่ https://console.firebase.google.com`);
    }
    done.push(`เพิ่ม Firebase ให้โปรเจกต์ ${project}`);
  }
  if (!project) {
    if (!io.interactive) {
      throw new Error(`หาโปรเจกต์อัตโนมัติไม่ได้ (มี ${projects.length} โปรเจกต์) ระบุด้วย --project <project-id>: ${projects.map((p) => p.projectId).join(", ")}`);
    }
    if (projects.length) {
      io.log("โปรเจกต์ที่มีอยู่:");
      projects.forEach((p, i) => io.log(`  ${i + 1}) ${p.projectId}  (${p.displayName ?? ""})`));
    }
    const ans = await io.ask(
      projects.length ? "พิมพ์หมายเลขโปรเจกต์ หรือพิมพ์ Project ID ใหม่เพื่อสร้าง" : "พิมพ์ Project ID ที่ต้องการสร้าง (a-z ตัวเลข และ - ยาว 6–30 ตัว เช่น cwk-checkin-2569)",
      projects.length === 1 ? "1" : "",
    );
    const idx = Number(ans);
    project = Number.isInteger(idx) && idx >= 1 && idx <= projects.length ? projects[idx - 1].projectId : ans.trim();
    if (!projects.some((p) => p.projectId === project)) {
      if (!isValidProjectId(project)) throw new Error("Project ID ไม่ถูกต้อง (ใช้ a-z ตัวเลข และ - ยาว 6–30 ตัว ขึ้นต้นด้วยตัวอักษร)");
      io.log(`กำลังสร้างโปรเจกต์ ${project} …`);
      const r = io.fb(["projects:create", project, "--display-name", "CWK Activity Check-in"], { inherit: true });
      if (!r.ok) {
        throw new Error(
          "สร้างโปรเจกต์ไม่สำเร็จ ให้สร้างที่ https://console.firebase.google.com (Add project) แล้วรันคำสั่งนี้อีกครั้ง",
        );
      }
      done.push(`สร้างโปรเจกต์ ${project}`);
    }
  }
  if (!isValidProjectId(project)) throw new Error(`Project ID "${project}" ไม่ถูกต้อง`);
  io.setProject?.(project);
  io.ok(`โปรเจกต์ ${project}`);

  // 4) แพ็กเกจ Blaze
  step("ตรวจแพ็กเกจ Blaze (จำเป็นสำหรับ Cloud Functions)");
  await io.enableApis(project, FREE_APIS).catch((e) => io.warn(`เปิด API พื้นฐานไม่สำเร็จ: ${e.message}`));
  const readBilling = () =>
    io.billingInfo(project).catch((e) => {
      throw new Error(`อ่านข้อมูลโปรเจกต์ ${project} ไม่ได้ (${e.message}) ตรวจว่า Project ID ถูกต้อง และบัญชีที่ใช้เป็น Owner ของโปรเจกต์`);
    });
  let billing = await readBilling();
  while (!billing.billingEnabled) {
    io.warn("โปรเจกต์นี้ยังไม่ได้เปิดแพ็กเกจ Blaze");
    io.log(`  เปิดลิงก์นี้ → Modify plan → Blaze → ผูกบัตร/บัญชีเรียกเก็บเงิน:\n  https://console.firebase.google.com/project/${project}/usage/details`);
    if (!io.interactive) throw new Error("ต้องเปิดแพ็กเกจ Blaze ก่อน แล้วรันคำสั่งนี้อีกครั้ง");
    await io.pause("เปิด Blaze เสร็จแล้วกด Enter เพื่อตรวจอีกครั้ง");
    billing = await readBilling();
  }
  io.ok("เปิดแพ็กเกจ Blaze แล้ว");

  // คำถามทั้งหมดถามตอนนี้ แล้วปล่อยให้ทำงานอัตโนมัติจนจบ
  let asked = false;
  const ask = (q, def) => ((asked = true), io.ask(q, def));
  const adminEmail = o.admin ?? (o.yes && accountEmail ? accountEmail : await ask("Gmail ของผู้ดูแลระบบคนแรก (ใช้เข้าสู่ระบบด้วย Google ครั้งแรก)", accountEmail ?? ""));
  if (!isValidEmail(adminEmail)) throw new Error("อีเมลผู้ดูแลระบบไม่ถูกต้อง");
  let budgetAmount = null;
  let currency = "";
  if (o.budget && billing.billingAccountName) {
    currency = (await io.billingCurrency(billing.billingAccountName).catch(() => "")) || "";
    const def = String(o.budgetAmount ?? defaultBudget(currency));
    const ans = o.budgetAmount ?? (o.yes ? def : await ask(`งบแจ้งเตือนค่าใช้จ่ายรายเดือน (${currency || "สกุลเงินของบัญชี"}) — แจ้งเตือนทางอีเมลที่ 50%, 90%, 100%`, def));
    budgetAmount = Number(ans);
    if (!(budgetAmount > 0)) budgetAmount = null;
  }
  const vapidKey =
    o.vapid ??
    (o.yes
      ? ""
      : await ask(
          `(ไม่บังคับ) Web Push key สำหรับการแจ้งเตือน — คัดลอกจาก https://console.firebase.google.com/project/${project}/settings/cloudmessaging (Web Push certificates → Generate key pair) หรือกด Enter เพื่อข้าม`,
          "",
        ));
  io.log(`\n${asked ? "ตอบคำถามครบแล้ว " : ""}ต่อจากนี้ระบบทำงานเองประมาณ 10–20 นาที (ผู้ดูแลระบบคนแรก: ${adminEmail})\n`);

  // 5) เปิด API
  step("เปิดบริการที่จำเป็น");
  await io.enableApis(project, BILLED_APIS).then(
    () => io.ok("เปิดแล้ว"),
    (e) => io.warn(`เปิดบางบริการไม่สำเร็จ (${e.message}) การ deploy จะลองเปิดให้อีกครั้ง`),
  );

  // 6) Web app
  step("สร้าง Web app และอ่านค่าตั้งค่า");
  let apps = io.fb(["apps:list", "WEB", "--project", project], { json: true });
  let app = (apps.result ?? []).find((a) => a.displayName === APP_DISPLAY_NAME) ?? (apps.result ?? [])[0];
  if (!app) {
    const c = io.fb(["apps:create", "WEB", APP_DISPLAY_NAME, "--project", project, "--non-interactive"], { json: true });
    if (!c.ok) throw new Error(`สร้าง Web app ไม่สำเร็จ: ${c.error}`);
    app = c.result;
    done.push("สร้าง Web app");
  }
  io.ok(`Web app ${app.appId}`);

  // 7) Firestore
  step("ฐานข้อมูล Firestore");
  const existingDb = io.fb(["firestore:databases:get", "(default)", "--project", project], { json: true });
  if (existingDb.ok) {
    if (existingDb.result?.type === "DATASTORE_MODE") {
      throw new Error("ฐานข้อมูล (default) ของโปรเจกต์นี้เป็น Datastore mode ซึ่งระบบใช้ไม่ได้ (ต้องเป็น Firestore Native mode) กรุณาใช้โปรเจกต์ใหม่");
    }
    io.ok(`ใช้ฐานข้อมูลที่สร้างไว้แล้ว${existingDb.result?.locationId ? ` (${existingDb.result.locationId})` : ""} ข้อมูลเดิมไม่ถูกลบ`);
    io.warn("Security Rules ของ Firestore / Realtime Database / Storage จะถูกแทนด้วยของระบบนี้ตอน deploy");
  } else {
    const r = io.fb(["firestore:databases:create", "(default)", "--location", REGION, "--project", project], { json: true });
    if (r.ok) {
      io.ok("สร้างแล้ว");
      done.push("สร้าง Firestore");
    } else {
      throw new Error(`สร้าง Firestore ไม่สำเร็จ: ${r.error}\nสร้างเองได้ที่ https://console.firebase.google.com/project/${project}/firestore (เลือก ${REGION}) แล้วรันอีกครั้ง`);
    }
  }

  // 8) Realtime Database (นับเครื่องที่ออนไลน์)
  step("Realtime Database (นับเครื่องที่ออนไลน์)");
  const instances = await io.rtdb.list(project).catch((e) => {
    io.warn(`อ่านรายการ Realtime Database ไม่ได้ (${e.original?.message ?? e.message})`);
    return [];
  });
  let databaseURL = instances.find((i) => i.type === "DEFAULT_DATABASE" || i.type === "default_database")?.databaseUrl ?? instances[0]?.databaseUrl;
  if (databaseURL) {
    io.ok(`มีอยู่แล้ว ${databaseURL}`);
  } else {
    try {
      const inst = await io.rtdb.createDefault(project);
      databaseURL = inst?.databaseUrl ?? rtdbUrl(project);
      io.ok(`สร้างแล้ว ${databaseURL}`);
      done.push("สร้าง Realtime Database");
    } catch (e) {
      io.warn(`สร้างอัตโนมัติไม่สำเร็จ (${e.message})`);
      io.log(`  เปิด https://console.firebase.google.com/project/${project}/database → Create database → Singapore (${REGION}) → Locked mode`);
      if (!io.interactive) throw new Error("ต้องสร้าง Realtime Database ก่อน แล้วรันอีกครั้ง");
      await io.pause("สร้างเสร็จแล้วกด Enter");
      databaseURL = rtdbUrl(project);
    }
  }

  // 9) Storage
  step("Cloud Storage");
  let bucket = await io.storageBucket(project).catch(() => null);
  if (!bucket) {
    bucket = await io.createStorageBucket(project).catch((e) => {
      io.warn(`สร้างอัตโนมัติไม่สำเร็จ (${e.message})`);
      return null;
    });
    if (bucket) done.push("เปิด Cloud Storage");
  }
  while (!bucket) {
    io.log(`  เปิด https://console.firebase.google.com/project/${project}/storage → Get started → Production mode → location ${REGION.toUpperCase()}`);
    if (!io.interactive) throw new Error("ต้องเปิด Cloud Storage ก่อน แล้วรันอีกครั้ง");
    await io.pause("เปิดเสร็จแล้วกด Enter");
    bucket = await io.storageBucket(project).catch(() => null);
  }
  io.ok(`bucket ${bucket}`);

  // 10) Hosting site + secret
  step("เตรียม Hosting และ secret สำหรับลงลายมือชื่อ QR");
  const sites = io.fb(["hosting:sites:list", "--project", project], { json: true });
  if (!(sites.result?.sites ?? []).some((s) => s.type === "DEFAULT_SITE")) {
    const r = io.fb(["hosting:sites:create", project, "--project", project, "--non-interactive"], { json: true });
    if (r.ok) done.push(`สร้าง Hosting site ${project}.web.app`);
    else io.warn("สร้าง Hosting site ไม่สำเร็จ ตอน deploy ระบบจะถามชื่อเว็บไซต์ให้ตั้งเอง");
  }
  if (io.fb(["functions:secrets:get", "QR_HMAC_SECRET", "--project", project], { json: true }).ok) {
    io.ok("มี secret QR_HMAC_SECRET แล้ว (ไม่เปลี่ยน เพื่อให้บัตร QR เดิมใช้ได้)");
  } else {
    const r = io.fb(["functions:secrets:set", "QR_HMAC_SECRET", "--project", project, "--data-file", "-", "--non-interactive"], {
      input: randomBytes(48).toString("base64url"),
    });
    if (!r.ok) throw new Error(`ตั้ง secret ไม่สำเร็จ: ${r.err || r.out}`);
    io.ok("สร้าง secret QR_HMAC_SECRET แล้ว");
    done.push("สร้าง secret ของ QR");
  }

  // 11) App Check + Budget
  step("ตั้งค่า App Check และการแจ้งเตือนค่าใช้จ่าย");
  let recaptchaKey = "";
  if (o.appCheck) {
    try {
      recaptchaKey = await io.setupAppCheck(project, app.appId);
      io.ok(`App Check (reCAPTCHA Enterprise) site key ${recaptchaKey}`);
      done.push("ตั้งค่า App Check");
    } catch (e) {
      io.warn(`ตั้ง App Check ไม่สำเร็จ (${e.message}) ระบบยังใช้งานได้ แต่จะยังไม่บังคับ App Check`);
      todo.push(`ตั้ง App Check ภายหลังตามคู่มือติดตั้งหัวข้อ 5.5 แล้วรันคำสั่งติดตั้งซ้ำ`);
    }
  }
  if (budgetAmount && billing.billingAccountName) {
    try {
      const created = await io.ensureBudget(project, billing.billingAccountName, budgetAmount);
      io.ok(created ? `สร้าง Budget alert ${budgetAmount} ${currency}/เดือน` : "มี Budget alert อยู่แล้ว");
      if (created) done.push(`Budget alert ${budgetAmount} ${currency}/เดือน`);
    } catch (e) {
      io.warn(`สร้าง Budget alert ไม่สำเร็จ (${e.message})`);
      todo.push("ตั้ง Budget alert เองที่ https://console.cloud.google.com/billing/budgets (คู่มือติดตั้งหัวข้อ 4)");
    }
  }

  // 12) เขียนค่าตั้งค่าและ deploy
  step("เขียนค่าตั้งค่าและ deploy ทั้งระบบ");
  const cfgRes = io.fb(["apps:sdkconfig", "WEB", app.appId, "--project", project], { json: true });
  if (!cfgRes.ok) throw new Error(`อ่านค่าตั้งค่า Web app ไม่สำเร็จ: ${cfgRes.error}`);
  const sdk = typeof cfgRes.result?.fileContents === "string" ? JSON.parse(cfgRes.result.fileContents) : cfgRes.result?.sdkConfig ?? {};
  sdk.projectId ??= project;
  sdk.appId ??= app.appId;
  sdk.databaseURL ??= databaseURL;
  sdk.storageBucket ||= bucket;
  const enforce = !!recaptchaKey && o.enforceAppCheck;
  io.writeFile("web/.env.production.local", webEnvFile(sdk, { recaptchaKey, vapidKey }));
  const fnEnv = { projectId: project, adminEmail, enforceAppCheck: enforce };
  const release = releaseMarker(io.functionsDigest(), functionsEnvFile(fnEnv));
  io.writeFile(`functions/.env.${project}`, functionsEnvFile({ ...fnEnv, release }));
  const base = JSON.parse(io.readFile("firebase.json"));
  io.writeFile(INSTALL_CONFIG, `${JSON.stringify(installConfig(base, { projectId: project, schoolName: "โรงเรียนจุนวิทยาคม", supportEmail: accountEmail || adminEmail }), null, 2)}\n`);
  io.ok(`เขียน web/.env.production.local, functions/.env.${project}, ${INSTALL_CONFIG}`);

  if (!o.deploy) {
    io.warn("ข้ามการ deploy (--skip-deploy)");
  } else {
    const authDeploy = io.fb(["deploy", "--only", "auth", "--config", INSTALL_CONFIG, "--project", project, "--force"], { inherit: true });
    if (authDeploy.ok) done.push("เปิด Google Sign-In และอีเมล/รหัสผ่าน");
    else todo.push(`เปิดการเข้าสู่ระบบด้วย Google และ Email/Password ที่ https://console.firebase.google.com/project/${project}/authentication/providers`);

    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      if (attempt > 1) {
        io.warn(`deploy ครั้งที่ ${attempt - 1} ไม่สำเร็จ (โปรเจกต์ใหม่มักต้องรอให้สิทธิ์ของบริการพร้อม) รอ 90 วินาทีแล้วลองใหม่…`);
        await io.sleep(90_000);
      }
      ok = io.fb(["deploy", "--config", INSTALL_CONFIG, "--project", project, "--force"], { inherit: true }).ok;
    }
    if (!ok) throw new Error("deploy ไม่สำเร็จ 3 ครั้ง อ่านข้อความผิดพลาดด้านบน แก้ไขแล้วรันคำสั่งติดตั้งอีกครั้ง (ขั้นที่เสร็จแล้วจะถูกข้าม)");
    done.push("deploy Cloud Functions, Rules, Indexes และหน้าเว็บ");

    // deploy ที่จบว่าสำเร็จอาจข้ามฟังก์ชันที่ครั้งก่อนอัปเดตไม่ผ่าน จึงตรวจโค้ดที่ทำงานอยู่จริงทุกตัว
    try {
      const r = await refreshFunctions(io, project, release);
      if (r.fixed) done.push(`อัปเดตฟังก์ชันที่ค้างเป็นรุ่นก่อน ${r.fixed} รายการ`);
      if (r.stale.length) {
        for (const f of r.stale) io.warn(`${f.name} ยังเป็นรุ่นก่อน${f.reason ? `: ${f.reason}` : ""}`);
        todo.push(`(จำเป็น) ${r.stale.length} ฟังก์ชันยังทำงานด้วยโค้ดรุ่นก่อน (${r.stale.map((f) => f.name).join(", ")}) รอ 10 นาทีแล้วรันคำสั่งติดตั้งอีกครั้ง ระบบจะทำเฉพาะตัวที่ค้าง`);
      } else if (!r.unknown.length) io.ok(`ฟังก์ชันทั้ง ${r.total} รายการทำงานด้วยโค้ดรุ่นนี้แล้ว`);
      if (r.unknown.length) io.warn(`ตรวจรุ่นของ ${r.unknown.length} ฟังก์ชันไม่สำเร็จ (${r.unknown[0].error}): ${r.unknown.map((f) => f.name).join(", ")}`);
    } catch (e) {
      io.warn(`ตรวจรุ่นของฟังก์ชันที่ทำงานอยู่ไม่สำเร็จ (${e.message}) ดูเลขระบบหลังบ้านได้ที่หน้า "เวอร์ชันของระบบ" ในแอป`);
    }

    // firebase deploy ตั้งสิทธิ์เรียกใช้เฉพาะตอนสร้างฟังก์ชัน ถ้าพลาดครั้งนั้น deploy ซ้ำก็ไม่แก้ให้ ปุ่มในแอปจะขึ้นข้อผิดพลาดตลอด
    try {
      const r = await io.openCallables(project);
      if (r.fixed.length) {
        io.ok(`เติมสิทธิ์เรียกใช้ฟังก์ชันที่ขาดอยู่: ${r.fixed.join(", ")}`);
        done.push(`เติมสิทธิ์เรียกใช้ฟังก์ชัน ${r.fixed.length} รายการ`);
      } else if (!r.failed.length) io.ok(`แอปเรียกใช้ฟังก์ชันได้ครบ ${r.total} รายการ`);
      for (const f of r.failed) {
        io.warn(`เติมสิทธิ์เรียกใช้ ${f.name} ไม่สำเร็จ (${f.error})`);
        todo.push(`(จำเป็น) เปิดให้แอปเรียกใช้ ${f.name}: รันใน Cloud Shell ด้วยบัญชี Owner: ${openCallableCommand(project, f.name)}`);
      }
    } catch (e) {
      io.warn(`ตรวจสิทธิ์เรียกใช้ฟังก์ชันไม่สำเร็จ (${e.message}) ถ้าปุ่มใดในแอปขึ้นข้อผิดพลาด ให้รันคำสั่งติดตั้งอีกครั้ง`);
    }

    // ไม่มีสิทธิ์นี้ นักเรียนเข้าสู่ระบบด้วยรหัสประจำตัวและจับคู่ iPad ไม่ได้ (ขึ้น "เกิดข้อผิดพลาดภายในระบบ")
    try {
      const r = await io.allowTokenSigning(project, app.appId);
      io.ok(r.changed ? `ให้สิทธิ์ออก token เข้าสู่ระบบแก่ ${r.email} แล้ว (มีผลภายใน 2–5 นาที)` : "มีสิทธิ์ออก token เข้าสู่ระบบอยู่แล้ว");
      if (r.changed) done.push("ให้สิทธิ์ออก token สำหรับการเข้าสู่ระบบของนักเรียนและ iPad");
    } catch (e) {
      io.warn(`ให้สิทธิ์ออก token เข้าสู่ระบบไม่สำเร็จ (${e.message}) นักเรียนจะเข้าสู่ระบบด้วยรหัสประจำตัวไม่ได้จนกว่าจะให้สิทธิ์`);
      todo.push(`(จำเป็น) ให้สิทธิ์ออก token เข้าสู่ระบบของนักเรียน: เปิด Cloud Shell ด้วยบัญชี Owner แล้วรัน: ${tokenSignerCommand(project)}`);
    }
  }

  if (!vapidKey) todo.push(`(ไม่บังคับ) เปิดการแจ้งเตือน Web Push: คัดลอก key จาก https://console.firebase.google.com/project/${project}/settings/cloudmessaging แล้วรัน: npm run install:firebase -- --project ${project} --vapid <key>`);
  todo.push(`(แนะนำ) เพิ่มบัญชีโรงเรียนเป็น Owner คนที่สอง: https://console.firebase.google.com/project/${project}/settings/iam`);

  return { project, url: `https://${project}.web.app`, adminEmail, done, todo };
}

// ---------------------------------------------------------------- การเชื่อมต่อจริง (Firebase CLI + Google APIs)

const SERVICES = {
  serviceusage: ["https://serviceusage.googleapis.com", "v1"],
  billing: ["https://cloudbilling.googleapis.com", "v1"],
  budgets: ["https://billingbudgets.googleapis.com", "v1"],
  storage: ["https://firebasestorage.googleapis.com", "v1alpha"],
  recaptcha: ["https://recaptchaenterprise.googleapis.com", "v1"],
  appcheck: ["https://firebaseappcheck.googleapis.com", "v1"],
  iam: ["https://iam.googleapis.com", "v1"],
  functions: ["https://cloudfunctions.googleapis.com", "v2"],
  run: ["https://run.googleapis.com", "v1"], // สิทธิ์เรียกใช้
  run2: ["https://run.googleapis.com", "v2"], // revision ที่รับงานอยู่
};

function realIo(o) {
  const color = (c, s) => (process.stdout.isTTY ? `\x1b[${c}m${s}\x1b[0m` : s);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const req = createRequire(join(ROOT, "package.json"));
  const ft = (m) => req(`firebase-tools/lib/${m}`);
  const FIREBASE = join(ROOT, "node_modules/firebase-tools/lib/bin/firebase.js");
  let project = o.project;
  let usingAdc = false;

  const fb = (args, { json = false, input, inherit = false } = {}) => {
    const full = [FIREBASE, ...args, ...(json ? ["--json"] : [])];
    if (inherit) {
      const r = spawnSync(process.execPath, full, { cwd: ROOT, stdio: "inherit" });
      return { ok: r.status === 0 };
    }
    const r = spawnSync(process.execPath, full, { cwd: ROOT, input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (!json) return { ok: r.status === 0, out: r.stdout, err: r.stderr };
    let parsed = null;
    try {
      parsed = JSON.parse(r.stdout);
    } catch {
      /* ไม่ใช่ JSON */
    }
    return { ok: r.status === 0 && parsed?.status === "success", result: parsed?.result, error: parsed?.error ?? (r.stderr || r.stdout).trim() };
  };

  const gapi = async (service, method, path, { body, query } = {}) => {
    const { Client } = ft("apiv2");
    const [urlPrefix, apiVersion] = SERVICES[service];
    const client = new Client({ urlPrefix, apiVersion, auth: true });
    const send = (quota) =>
      client.request({ method, path, body, queryParams: query, resolveOnHTTPError: true, headers: quota && project ? { "x-goog-user-project": project } : undefined });
    let res = await send(false);
    const text = JSON.stringify(res.body ?? "");
    // บาง API ต้องระบุโปรเจกต์สำหรับโควตาเมื่อเรียกด้วยบัญชีผู้ใช้
    if (res.status === 403 && /quota project|SERVICE_DISABLED|has not been used|USER_PROJECT_DENIED/i.test(text)) res = await send(true);
    if (res.status >= 400) {
      const e = new Error(res.body?.error?.message ?? `HTTP ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return res.body ?? {};
  };

  const waitOperation = async (service, op) => {
    for (let i = 0; i < 90 && op && !op.done; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      op = await gapi(service, "GET", `/${op.name}`);
    }
    if (op?.error) throw new Error(op.error.message);
    return op?.response ?? op;
  };

  return {
    log: (m) => console.log(m),
    ok: (m) => console.log(color(32, `  ✔ ${m}`)),
    warn: (m) => console.log(color(33, `  ⚠ ${m}`)),
    fail: (m) => console.error(color(31, `\n✖ ${m}`)),
    setProject: (p) => {
      project = p;
      // บัญชีของ Cloud Shell / gcloud (ไม่ได้ firebase login): บาง API เช่น Realtime Database และ Identity Toolkit
      // ปฏิเสธคำขอถ้าไม่ระบุโปรเจกต์สำหรับโควตา จึงให้ firebase-tools (รวมคำสั่ง deploy ที่รันต่อ) ใช้โปรเจกต์นี้
      if (usingAdc && !process.env.GOOGLE_CLOUD_QUOTA_PROJECT) process.env.GOOGLE_CLOUD_QUOTA_PROJECT = p;
    },
    interactive: !!process.stdin.isTTY,
    envProjects: () => {
      const g = spawnSync("gcloud", ["config", "get-value", "project"], { encoding: "utf8" });
      return [
        process.env.CWK_PROJECT,
        process.env.GOOGLE_CLOUD_PROJECT,
        process.env.DEVSHELL_PROJECT_ID,
        process.env.CLOUDSDK_CORE_PROJECT,
        g.status === 0 ? g.stdout.trim() : "",
      ].filter(Boolean);
    },
    ask: async (q, def = "") => {
      const a = (await rl.question(`\n? ${q}${def ? ` [${def}]` : ""}: `)).trim();
      return a || def;
    },
    pause: async (m) => {
      await rl.question(`\n⏸  ${m} `);
    },
    close: () => rl.close(),
    exists: (p) => existsSync(join(ROOT, p)),
    // ติดตั้งใหม่เมื่อยังไม่มี node_modules หรือ package-lock.json ใหม่กว่า (หลังอัปเดตโค้ด)
    needsInstall: (dir) => {
      const marker = join(ROOT, dir, "node_modules/.package-lock.json");
      if (!existsSync(marker)) return true;
      return statSync(join(ROOT, dir, "package-lock.json")).mtimeMs > statSync(marker).mtimeMs;
    },
    readFile: (p) => readFileSync(join(ROOT, p), "utf8"),
    writeFile: (p, s) => writeFileSync(join(ROOT, p), s, { mode: 0o600 }),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    npmCi: async (dir) => {
      console.log(`  ติดตั้ง npm packages ใน ${dir} (ครั้งแรกใช้เวลา 1–3 นาที)…`);
      const r = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["ci", "--no-audit", "--no-fund"], {
        cwd: join(ROOT, dir),
        stdio: "inherit",
        shell: process.platform === "win32",
      });
      if (r.status !== 0) throw new Error(`npm ci ใน ${dir} ไม่สำเร็จ`);
    },
    account: async () => {
      const auth = ft("auth");
      const { requireAuth } = ft("requireAuth");
      const tryAuth = async () => {
        const account = auth.selectAccount(undefined, ROOT);
        usingAdc = !account && !process.env.FIREBASE_TOKEN;
        const email = await requireAuth({ project, projectRoot: ROOT, ...(account ? { user: account.user, tokens: account.tokens } : {}) });
        return email ?? account?.user?.email ?? null;
      };
      let email;
      try {
        email = await tryAuth();
      } catch {
        console.log("  ยังไม่ได้เข้าสู่ระบบ Firebase CLI กำลังเปิดหน้าเข้าสู่ระบบ…");
        const r = spawnSync(process.execPath, [FIREBASE, "login", ...(process.env.CLOUD_SHELL ? ["--no-localhost"] : [])], { cwd: ROOT, stdio: "inherit" });
        if (r.status !== 0) throw new Error("เข้าสู่ระบบไม่สำเร็จ");
        email = await tryAuth();
      }
      if (!email) {
        // Google Cloud Shell: ใช้บัญชีของ gcloud
        const g = spawnSync("gcloud", ["config", "get-value", "account"], { encoding: "utf8" });
        if (g.status === 0 && isValidEmail(g.stdout.trim())) email = g.stdout.trim();
      }
      return email;
    },
    enableApis: async (p, apis) => {
      for (let i = 0; i < apis.length; i += 20) {
        const op = await gapi("serviceusage", "POST", `/projects/${p}/services:batchEnable`, { body: { serviceIds: apis.slice(i, i + 20) } });
        await waitOperation("serviceusage", op);
      }
    },
    billingInfo: (p) => gapi("billing", "GET", `/projects/${p}/billingInfo`),
    billingCurrency: async (account) => (await gapi("billing", "GET", `/${account}`)).currencyCode ?? "",
    rtdb: {
      list: async (p) => {
        const db = ft("management/database");
        const list = await db.listDatabaseInstances(p, db.DatabaseLocation.ANY);
        return list.map((i) => ({ ...i, type: String(i.type ?? "").toUpperCase() }));
      },
      createDefault: async (p) => {
        const db = ft("management/database");
        return db.createInstance(p, `${p}-default-rtdb`, db.DatabaseLocation.ASIA_SOUTHEAST1, db.DatabaseInstanceType.DEFAULT_DATABASE);
      },
    },
    storageBucket: async (p) => {
      try {
        const b = await gapi("storage", "GET", `/projects/${p}/defaultBucket`);
        return b?.bucket?.name?.split("/").pop() ?? null;
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    createStorageBucket: async (p) => {
      const b = await gapi("storage", "POST", `/projects/${p}/defaultBucket`, { body: { location: REGION.toUpperCase() } });
      return b?.bucket?.name?.split("/").pop() ?? `${p}.firebasestorage.app`;
    },
    setupAppCheck: async (p, appId) => {
      const domains = [`${p}.web.app`, `${p}.firebaseapp.com`];
      const keys = (await gapi("recaptcha", "GET", `/projects/${p}/keys`)).keys ?? [];
      let key = keys.find((k) => k.displayName === RECAPTCHA_NAME);
      if (!key) {
        key = await gapi("recaptcha", "POST", `/projects/${p}/keys`, {
          body: { displayName: RECAPTCHA_NAME, webSettings: { allowedDomains: domains, integrationType: "SCORE", allowAmpTraffic: false } },
        });
      }
      const siteKey = key.name.split("/").pop();
      const number = projectNumberFromAppId(appId) ?? p;
      await gapi("appcheck", "PATCH", `/projects/${number}/apps/${appId}/recaptchaEnterpriseConfig`, {
        query: { updateMask: "siteKey" },
        body: { siteKey },
      });
      return siteKey;
    },
    allowTokenSigning: async (p, appId) => {
      // service account ที่ฟังก์ชันเข้าสู่ระบบใช้จริง (ปกติคือ default compute service account)
      const fn = await gapi("functions", "GET", `/projects/${p}/locations/${REGION}/functions/studentLogin`).catch(() => null);
      const number = projectNumberFromAppId(appId);
      const email = fn?.serviceConfig?.serviceAccountEmail ?? (number ? `${number}-compute@developer.gserviceaccount.com` : null);
      if (!email) throw new Error("หา service account ของ Cloud Functions ไม่พบ");
      // ให้สิทธิ์เฉพาะบน service account ตัวเอง ไม่ให้ทั้งโปรเจกต์
      const path = `/projects/${p}/serviceAccounts/${email}`;
      const policy = await gapi("iam", "POST", `${path}:getIamPolicy`, { query: { "options.requestedPolicyVersion": "3" } });
      const next = withIamMember(policy, TOKEN_SIGNER_ROLE, `serviceAccount:${email}`);
      if (next) await gapi("iam", "POST", `${path}:setIamPolicy`, { body: { policy: next } });
      return { email, changed: !!next };
    },
    openCallables: (p) => openCallables(gapi, p),
    staleFunctions: (p, release) => staleFunctions(gapi, p, release),
    functionsDigest: () => {
      const walk = (d) =>
        readdirSync(join(ROOT, d), { withFileTypes: true })
          .sort((a, b) => (a.name < b.name ? -1 : 1))
          .flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
      const h = createHash("sha256");
      for (const f of [...walk("functions/src"), ...walk("functions/assets"), "functions/package.json", "functions/package-lock.json", "functions/tsconfig.json"]) h.update(`${f}\0`).update(readFileSync(join(ROOT, f)));
      return h.digest("hex");
    },
    ensureBudget: async (p, account, amount) => {
      const list = (await gapi("budgets", "GET", `/${account}/budgets`)).budgets ?? [];
      if (list.some((b) => b.displayName === BUDGET_NAME)) return false;
      const apps = fb(["apps:list", "WEB", "--project", p], { json: true });
      const number = projectNumberFromAppId(apps.result?.[0]?.appId);
      await gapi("budgets", "POST", `/${account}/budgets`, {
        body: {
          displayName: BUDGET_NAME,
          budgetFilter: { projects: [`projects/${number ?? p}`] },
          amount: { specifiedAmount: { units: String(Math.round(amount)) } },
          thresholdRules: [
            { thresholdPercent: 0.5 },
            { thresholdPercent: 0.9 },
            { thresholdPercent: 1.0 },
            { thresholdPercent: 1.0, spendBasis: "FORECASTED_SPEND" },
          ],
        },
      });
      return true;
    },
    fb,
  };
}

async function main() {
  let o;
  try {
    o = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  if (o.help) {
    console.log(HELP);
    return;
  }
  const [maj, min] = process.versions.node.split(".").map(Number);
  if (maj < 20 || (maj === 20 && min < 19)) {
    console.error(`ต้องใช้ Node.js 22 (ตอนนี้ ${process.versions.node}) — บน Cloud Shell รัน: nvm install 22`);
    process.exit(1);
  }
  const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  console.log(`\n══ ติดตั้งระบบ CWK Activity Check-in เวอร์ชัน ${version} (โรงเรียนจุนวิทยาคม) ══`);
  // ต้องมี firebase-tools ก่อนจึงเชื่อมต่อ Google ได้
  if (!existsSync(join(ROOT, "node_modules/firebase-tools"))) {
    console.log("\nติดตั้ง Firebase CLI ของโปรเจกต์…");
    const r = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["ci", "--no-audit", "--no-fund"], { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
    if (r.status !== 0) process.exit(1);
  }
  const io = realIo(o);
  try {
    const r = await runInstall(o, io);
    console.log(`\n══ ติดตั้งเสร็จแล้ว · เวอร์ชัน ${version} ══\n`);
    r.done.forEach((d) => io.ok(d));
    console.log(`\nเปิดระบบ: ${r.url}`);
    console.log(`เข้าสู่ระบบครั้งแรก: กลุ่ม “ผู้ดูแลระบบ” → “เข้าสู่ระบบด้วย Google” ด้วย ${r.adminEmail} (จะได้สิทธิ์ผู้ดูแลระบบ)`);
    console.log("จากนั้นทำในเว็บ: ตั้งค่า → บันทึก · ภาคเรียน → สร้าง · ครู → เพิ่ม · นักเรียน → นำเข้า Excel");
    if (r.todo.length) {
      console.log("\nสิ่งที่เหลือ (ทำเมื่อพร้อม):");
      r.todo.forEach((t) => console.log(`  • ${t}`));
    }
  } catch (e) {
    io.fail(e.message);
    console.error("\nแก้ไขแล้วรันคำสั่งเดิมอีกครั้งได้เลย ขั้นที่ทำเสร็จแล้วจะถูกข้าม");
    process.exitCode = 1;
  } finally {
    io.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
