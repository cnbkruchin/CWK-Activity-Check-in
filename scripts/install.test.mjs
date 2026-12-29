// ทดสอบตัวติดตั้งด้วย Firebase CLI / Google API จำลอง (ไม่แตะเครือข่าย)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BILLED_APIS,
  callableServices,
  detectProject,
  FREE_APIS,
  INSTALL_CONFIG,
  defaultBudget,
  functionsEnvFile,
  installConfig,
  INVOKER_ROLE,
  isValidProjectId,
  openCallableCommand,
  openCallables,
  parseArgs,
  projectNumberFromAppId,
  REFRESH_BATCH,
  RELEASE_ENV,
  runInstall,
  staleFunctions,
  TOKEN_SIGNER_ROLE,
  tokenSignerCommand,
  webEnvFile,
  withIamMember,
} from "./install.mjs";

const P = "cwk-checkin-test";
const APP = { appId: "1:123456789:web:abc123", displayName: "CWK Check-in" };
const SDK = { apiKey: "AIza-test", authDomain: `${P}.firebaseapp.com`, projectId: P, storageBucket: `${P}.firebasestorage.app`, messagingSenderId: "123456789", appId: APP.appId };

/** โปรเจกต์จำลอง: fresh = ยังไม่มีอะไรเลย */
function fakeProject({ fresh = true, blazeAfterPause = true, projects = [{ projectId: P, displayName: "CWK" }], dbType = "FIRESTORE_NATIVE" } = {}) {
  const s = {
    billing: !fresh,
    apps: fresh ? [] : [APP],
    firestore: !fresh,
    rtdb: fresh ? [] : [{ name: `${P}-default-rtdb`, type: "DEFAULT_DATABASE", databaseUrl: `https://${P}-default-rtdb.asia-southeast1.firebasedatabase.app` }],
    bucket: fresh ? null : `${P}.firebasestorage.app`,
    sites: fresh ? [] : [{ name: `projects/${P}/sites/${P}`, type: "DEFAULT_SITE" }],
    secret: !fresh,
    budget: !fresh,
    signer: !fresh,
  };
  const calls = [];
  const files = { "firebase.json": JSON.stringify({ hosting: { public: "web/dist" }, functions: [{ source: "functions" }] }) };
  const out = [];
  const io = {
    log: (m) => out.push(m),
    ok: (m) => out.push(`ok ${m}`),
    warn: (m) => out.push(`warn ${m}`),
    fail: (m) => out.push(`fail ${m}`),
    setProject: () => undefined,
    interactive: true,
    envProjects: () => [],
    ask: async (_q, def) => def,
    pause: async () => {
      calls.push(["pause"]);
      if (blazeAfterPause) s.billing = true;
    },
    needsInstall: () => false,
    npmCi: async (d) => calls.push(["npmCi", d]),
    readFile: (p) => files[p],
    writeFile: (p, c) => (files[p] = c),
    sleep: async () => undefined,
    account: async () => "teacher@gmail.com",
    enableApis: async (_p, apis) => calls.push(["enableApis", apis.length]),
    billingInfo: async () => ({ billingEnabled: s.billing, billingAccountName: s.billing ? "billingAccounts/0000-1111" : "" }),
    billingCurrency: async () => "THB",
    rtdb: {
      list: async () => s.rtdb,
      createDefault: async (p) => {
        calls.push(["rtdb.create", p]);
        s.rtdb.push({ type: "DEFAULT_DATABASE", databaseUrl: `https://${p}-default-rtdb.asia-southeast1.firebasedatabase.app` });
        return s.rtdb[0];
      },
    },
    storageBucket: async () => s.bucket,
    createStorageBucket: async (p) => {
      calls.push(["storage.create", p]);
      s.bucket = `${p}.firebasestorage.app`;
      return s.bucket;
    },
    setupAppCheck: async (p, appId) => {
      calls.push(["appcheck", p, appId]);
      return "6LcTestSiteKey";
    },
    ensureBudget: async (_p, account, amount) => {
      calls.push(["budget", account, amount]);
      if (s.budget) return false;
      s.budget = true;
      return true;
    },
    allowTokenSigning: async (p, appId) => {
      calls.push(["tokenSigning", p, appId]);
      const changed = !s.signer;
      s.signer = true;
      return { email: "123456789-compute@developer.gserviceaccount.com", changed };
    },
    functionsDigest: () => s.source ?? "source-1",
    staleFunctions: async (p, release) => {
      calls.push(["staleFunctions", p, release]);
      return { total: 89, stale: (s.stale ?? []).map((name) => ({ name, reason: "" })), unknown: [] };
    },
    openCallables: async (p) => {
      calls.push(["openCallables", p]);
      const fixed = s.closed ?? [];
      s.closed = [];
      return { total: 86, fixed, failed: [] };
    },
    fb: (args, opts = {}) => {
      calls.push(["fb", args.join(" "), opts]);
      const [cmd] = args;
      const ok = (result) => ({ ok: true, result });
      const err = (e) => ({ ok: false, error: e });
      switch (cmd) {
        case "projects:list":
          return ok(projects);
        case "projects:addfirebase":
          projects.push({ projectId: args[1] });
          return { ok: true };
        case "apps:list":
          return ok(s.apps);
        case "apps:create":
          s.apps.push(APP);
          return ok(APP);
        case "apps:sdkconfig":
          return ok({ fileName: "firebase-js-config.json", fileContents: JSON.stringify(SDK) });
        case "firestore:databases:get":
          return s.firestore ? ok({ type: dbType, locationId: "asia-southeast1" }) : err("not found");
        case "firestore:databases:create":
          s.firestore = true;
          return ok({});
        case "hosting:sites:list":
          return ok({ sites: s.sites });
        case "hosting:sites:create":
          s.sites.push({ type: "DEFAULT_SITE" });
          return ok({});
        case "functions:secrets:get":
          return s.secret ? ok({}) : err("not found");
        case "functions:secrets:set":
          s.secret = true;
          return { ok: true, out: "" };
        case "deploy":
          // ฟังก์ชันที่ค้างอัปเดตได้เฉพาะเมื่อระบุชื่อ เหมือน firebase deploy จริง
          for (const m of args.join(" ").matchAll(/functions:(\w+)/g)) s.stale = (s.stale ?? []).filter((n) => n !== m[1] || s.stuck?.includes(n));
          return { ok: true };
        default:
          return err(`unexpected ${cmd}`);
      }
    },
  };
  return { s, io, calls, files, out };
}

const created = (calls) =>
  calls.filter((c) => (c[0] === "fb" && /^(apps:create|firestore:databases:create|hosting:sites:create|functions:secrets:set)/.test(c[1])) || ["rtdb.create", "storage.create"].includes(c[0]));

test("ติดตั้งบนโปรเจกต์ใหม่: สร้างทุกอย่าง เขียนไฟล์ค่า และ deploy", async () => {
  const { io, calls, files } = fakeProject({ fresh: true });
  const r = await runInstall(parseArgs([]), io);
  assert.equal(r.project, P);
  assert.equal(r.url, `https://${P}.web.app`);
  assert.equal(r.adminEmail, "teacher@gmail.com");
  assert.ok(calls.some((c) => c[0] === "pause"), "ต้องหยุดรอให้เปิด Blaze");
  assert.deepEqual(
    created(calls).map((c) => (c[0] === "fb" ? c[1].split(" ")[0] : c[0])),
    ["apps:create", "firestore:databases:create", "rtdb.create", "storage.create", "hosting:sites:create", "functions:secrets:set"],
  );
  const secretCall = calls.find((c) => c[0] === "fb" && c[1].startsWith("functions:secrets:set"));
  assert.ok(secretCall[2].input.length >= 60, "secret ต้องสุ่มยาวพอ");
  assert.ok(calls.some((c) => c[0] === "budget" && c[2] === 300));

  const web = files["web/.env.production.local"];
  assert.match(web, /VITE_FIREBASE_API_KEY=AIza-test/);
  assert.match(web, new RegExp(`VITE_FIREBASE_AUTH_DOMAIN=${P}\\.web\\.app`));
  assert.match(web, new RegExp(`VITE_FIREBASE_DATABASE_URL=https://${P}-default-rtdb\\.asia-southeast1\\.firebasedatabase\\.app`));
  assert.match(web, /VITE_RECAPTCHA_ENTERPRISE_KEY=6LcTestSiteKey/);
  assert.match(web, /VITE_USE_EMULATORS=false/);
  const fn = files[`functions/.env.${P}`];
  assert.match(fn, new RegExp(`APP_URL=https://${P}\\.web\\.app`));
  assert.match(fn, /BOOTSTRAP_ADMIN_EMAIL=teacher@gmail\.com/);
  assert.match(fn, /ENFORCE_APP_CHECK=true/);
  const cfg = JSON.parse(files[INSTALL_CONFIG]);
  assert.equal(cfg.auth.providers.emailPassword, true);
  assert.equal(cfg.auth.providers.googleSignIn.supportEmail, "teacher@gmail.com");
  assert.equal(cfg.hosting.public, "web/dist");

  const deploys = calls.filter((c) => c[0] === "fb" && c[1].startsWith("deploy"));
  assert.equal(deploys.length, 2);
  assert.match(deploys[0][1], /--only auth/);
  for (const d of deploys) {
    assert.match(d[1], new RegExp(`--config ${INSTALL_CONFIG}`));
    assert.match(d[1], /--force/);
    // ห้าม --non-interactive ตอน deploy เพราะจะข้ามการให้สิทธิ์ IAM ของ Storage rules แบบ cross-service
    assert.doesNotMatch(d[1], /--non-interactive/);
  }
  assert.ok(r.todo.some((t) => t.includes("Web Push")));
  assert.ok(r.todo.some((t) => t.includes("Owner")));
});

test("รันซ้ำบนโปรเจกต์ที่ติดตั้งแล้ว: ไม่สร้างซ้ำ และไม่เปลี่ยน secret", async () => {
  const { io, calls } = fakeProject({ fresh: false });
  await runInstall(parseArgs(["--project", P, "--yes"]), io);
  assert.deepEqual(created(calls), []);
  assert.ok(!calls.some((c) => c[0] === "pause"));
});

test("ไม่มีหน้าจอให้ตอบ และยังไม่เปิด Blaze: หยุดพร้อมบอกวิธีแก้", async () => {
  const { io } = fakeProject({ fresh: true, blazeAfterPause: false });
  io.interactive = false;
  await assert.rejects(runInstall(parseArgs(["--project", P, "--yes"]), io), /Blaze/);
});

test("App Check ล้มเหลว: ยังติดตั้งต่อได้ แต่ไม่บังคับ App Check", async () => {
  const { io, files } = fakeProject({ fresh: false });
  io.setupAppCheck = async () => {
    throw new Error("permission denied");
  };
  const r = await runInstall(parseArgs(["--project", P, "--yes"]), io);
  assert.match(files[`functions/.env.${P}`], /ENFORCE_APP_CHECK=false/);
  assert.match(files["web/.env.production.local"], /VITE_RECAPTCHA_ENTERPRISE_KEY=\n/);
  assert.ok(r.todo.some((t) => t.includes("App Check")));
});

test("deploy ล้มเหลวครั้งแรก (สิทธิ์บริการยังไม่พร้อม): ลองใหม่จนสำเร็จ", async () => {
  const { io, calls } = fakeProject({ fresh: false });
  let n = 0;
  const orig = io.fb;
  io.fb = (args, opts) => (args[0] === "deploy" && !args.includes("auth") && ++n === 1 ? { ok: false } : orig(args, opts));
  const r = await runInstall(parseArgs(["--project", P, "--yes"]), io);
  assert.equal(n, 2, "deploy ทั้งระบบควรถูกเรียก 2 ครั้ง (ล้มเหลว 1 + สำเร็จ 1)");
  assert.ok(r.done.some((d) => d.startsWith("deploy")));
  assert.ok(!calls.some((c) => c[0] === "pause"));
});

test("ให้สิทธิ์ออก token เข้าสู่ระบบของนักเรียนหลัง deploy ทุกครั้ง", async () => {
  const { io, calls } = fakeProject({ fresh: true });
  const r = await runInstall(parseArgs(["--auto"]), io);
  const signing = calls.findIndex((c) => c[0] === "tokenSigning");
  const lastDeploy = calls.findLastIndex((c) => c[0] === "fb" && c[1].startsWith("deploy"));
  assert.deepEqual(calls[signing], ["tokenSigning", P, APP.appId]);
  assert.ok(signing > lastDeploy, "ต้องให้สิทธิ์หลัง deploy (ฟังก์ชันและ service account มีแล้ว)");
  assert.ok(r.done.some((d) => d.includes("token")));
  // ติดตั้งซ้ำ: ตรวจอีกครั้งแต่ไม่รายงานว่าเปลี่ยน
  const again = await runInstall(parseArgs(["--auto"]), io);
  assert.ok(!again.done.some((d) => d.includes("token")));
});

test("ให้สิทธิ์ออก token ไม่สำเร็จ: ติดตั้งจบ แต่แจ้งเป็นสิ่งที่ต้องทำพร้อมคำสั่ง", async () => {
  const { io } = fakeProject({ fresh: false });
  io.allowTokenSigning = async () => {
    throw new Error("permission denied");
  };
  const r = await runInstall(parseArgs(["--project", P, "--yes"]), io);
  assert.ok(r.todo.some((t) => t.startsWith("(จำเป็น)") && t.includes(tokenSignerCommand(P))));
});

test("เติมสิทธิ์เรียกใช้ฟังก์ชันที่ขาดหลัง deploy ทุกครั้ง และบอกเฉพาะเมื่อเติมจริง", async () => {
  const { s, io, calls } = fakeProject({ fresh: true });
  s.closed = ["reviewActivityRequest"];
  const r = await runInstall(parseArgs(["--auto"]), io);
  const opened = calls.findIndex((c) => c[0] === "openCallables");
  assert.ok(opened > calls.findLastIndex((c) => c[0] === "fb" && c[1].startsWith("deploy")));
  assert.ok(r.done.some((d) => d.includes("สิทธิ์เรียกใช้ฟังก์ชัน 1 รายการ")));
  const again = await runInstall(parseArgs(["--auto"]), io);
  assert.ok(!again.done.some((d) => d.includes("สิทธิ์เรียกใช้ฟังก์ชัน")));
});

test("เติมสิทธิ์เรียกใช้ไม่สำเร็จ: ติดตั้งจบ และบอกคำสั่งที่ต้องรันเอง", async () => {
  const { io } = fakeProject({ fresh: false });
  io.openCallables = async () => ({ total: 2, fixed: [], failed: [{ name: "saveActivityRequest", error: "denied" }] });
  const r = await runInstall(parseArgs(["--project", P, "--yes"]), io);
  assert.ok(r.todo.some((t) => t.startsWith("(จำเป็น)") && t.includes(openCallableCommand(P, "saveActivityRequest"))));
  io.openCallables = async () => {
    throw new Error("network");
  };
  assert.ok((await runInstall(parseArgs(["--project", P, "--yes"]), io)).url);
});

test("ฟังก์ชันที่ค้างเป็นรุ่นก่อน: อัปเดตเฉพาะตัวที่ค้างทีละชุดหลัง deploy ทั้งระบบ", async () => {
  const { s, io, calls } = fakeProject({ fresh: false });
  s.stale = Array.from({ length: REFRESH_BATCH + 3 }, (_, i) => `fn${i}`);
  const r = await runInstall(parseArgs(["--project", P, "--yes"]), io);
  const only = calls.filter((c) => c[0] === "fb" && c[1].includes("--only functions:")).map((c) => c[1].match(/functions:\w+/g).length);
  assert.deepEqual(only, [REFRESH_BATCH, 3]);
  assert.ok(r.done.some((d) => d.includes(`รุ่นก่อน ${REFRESH_BATCH + 3} รายการ`)));
  assert.ok(!r.todo.some((t) => t.includes("รุ่นก่อน")));
  assert.ok(calls.findIndex((c) => c[0] === "openCallables") > calls.findLastIndex((c) => c[0] === "staleFunctions"), "ตรวจสิทธิ์หลังอัปเดตครบ");
});

test("ฟังก์ชันที่อัปเดตไม่ผ่านซ้ำ ๆ: ลองจำกัดรอบ แล้วแจ้งชื่อเป็นสิ่งที่ต้องทำ", async () => {
  const { s, io, calls } = fakeProject({ fresh: false });
  s.stale = ["serverTime", "saveSettings"];
  s.stuck = ["serverTime"];
  const r = await runInstall(parseArgs(["--project", P, "--yes"]), io);
  assert.equal(calls.filter((c) => c[0] === "fb" && c[1].includes("functions:serverTime")).length, 3);
  assert.equal(calls.filter((c) => c[0] === "fb" && c[1].includes("functions:saveSettings")).length, 1);
  assert.ok(r.todo.some((t) => t.startsWith("(จำเป็น)") && t.includes("serverTime") && !t.includes("saveSettings")));
  io.staleFunctions = async () => {
    throw new Error("network");
  };
  assert.ok((await runInstall(parseArgs(["--project", P, "--yes"]), io)).url, "ตรวจไม่ได้ก็ติดตั้งจนจบ");
});

test("ตัวระบุรุ่นของฟังก์ชัน: เท่าเดิมเมื่อไม่มีอะไรเปลี่ยน เปลี่ยนเมื่อโค้ดเปลี่ยน", async () => {
  const { s, io, files } = fakeProject({ fresh: false });
  const mark = async () => {
    await runInstall(parseArgs(["--project", P, "--yes"]), io);
    return files[`functions/.env.${P}`].match(new RegExp(`^${RELEASE_ENV}=([0-9a-f]{12})$`, "m"))[1];
  };
  const a = await mark();
  assert.equal(await mark(), a);
  s.source = "source-2";
  assert.notEqual(await mark(), a);
});

test("staleFunctions: ดูจาก revision ที่รับงานอยู่จริง ไม่ใช่ป้ายบนฟังก์ชัน", async () => {
  const fn = (name, labels = { "deployment-tool": "cli-firebase" }) => ({ name: `projects/${P}/locations/r/functions/${name}`, state: "ACTIVE", labels, serviceConfig: { service: `svc/${name}` } });
  const env = (v) => ({ containers: [{ env: [{ name: "APP_URL", value: "x" }, ...(v ? [{ name: RELEASE_ENV, value: v }] : [])] }] });
  const latest = (revision) => [{ type: "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST", percent: 100, ...(revision ? { revision } : {}) }];
  const api = {
    "/svc/good": { latestReadyRevision: "svc/good/revisions/g2", trafficStatuses: latest() },
    "/svc/good/revisions/g2": env("new"),
    // อัปเดตไม่ผ่าน: revision ใหม่ไม่พร้อม งานยังไปที่ตัวเดิม
    "/svc/failed": { latestCreatedRevision: "f2", latestReadyRevision: "svc/failed/revisions/f1", trafficStatuses: latest("f1"), terminalCondition: { state: "CONDITION_FAILED", message: "Quota exceeded" } },
    "/svc/failed/revisions/f1": env("old"),
    // revision ใหม่พร้อมแล้ว แต่งานยังถูกส่งไปตัวเก่า
    "/svc/pinned": { latestReadyRevision: "svc/pinned/revisions/p2", trafficStatuses: [{ revision: "p1", percent: 100 }, { revision: "p2", tag: "t" }] },
    "/svc/pinned/revisions/p1": env(null),
    "/svc/never": {},
  };
  const gapi = async (service, _m, path) => {
    if (service === "functions") return { functions: [fn("pinned"), fn("good"), fn("failed"), fn("never"), fn("denied"), fn("byHand", {}), fn("other", { "deployment-tool": "cli-firebase", "firebase-functions-codebase": "shop" })] };
    if (!api[path]) throw new Error("denied");
    return api[path];
  };
  assert.deepEqual(await staleFunctions(gapi, P, "new"), {
    total: 5,
    stale: [{ name: "failed", reason: "Quota exceeded" }, { name: "never", reason: "" }, { name: "pinned", reason: "" }],
    unknown: [{ name: "denied", error: "denied" }],
  });
});

test("callableServices: เฉพาะฟังก์ชันที่แอปเรียก ไม่เปิดงานตั้งเวลาหรือฟังก์ชันของระบบอื่น", () => {
  const fn = (name, labels, service = `projects/p/locations/r/services/${name.toLowerCase()}`) => ({ name: `projects/p/locations/r/functions/${name}`, labels, serviceConfig: { service } });
  const on = { "deployment-callable": "true" };
  assert.deepEqual(callableServices([fn("saveX", on), fn("dailyCleanup", { "deployment-scheduled": "true" }), fn("other", { ...on, "firebase-functions-codebase": "shop" }), fn("half", on, null), fn("plain")]), [
    { name: "saveX", service: "projects/p/locations/r/services/savex" },
  ]);
  assert.deepEqual(callableServices(undefined), []);
});

test("openCallables: อ่านครบทุกหน้า เติมเฉพาะตัวที่ขาด คงสิทธิ์เดิม และรายงานตัวที่ทำไม่ได้", async () => {
  const fn = (name) => ({ name: `projects/${P}/locations/r/functions/${name}`, labels: { "deployment-callable": "true" }, serviceConfig: { service: `svc/${name}` } });
  const open = { role: INVOKER_ROLE, members: ["allUsers"] };
  const kept = { role: "roles/run.viewer", members: ["user:a@b.c"] };
  const policies = { "svc/a": { bindings: [open] }, "svc/b": { etag: "x", bindings: [kept] }, "svc/c": {}, "svc/d": null };
  const sets = [];
  const gapi = async (service, method, path, { query, body } = {}) => {
    if (service === "functions") return query.pageToken ? { functions: [fn("c"), fn("d")] } : { functions: [fn("a"), fn("b")], nextPageToken: "2" };
    const [name, action] = path.slice(1).split(":");
    if (!policies[name]) throw new Error("denied");
    if (action === "getIamPolicy") return policies[name];
    sets.push([name, body.policy]);
    return {};
  };
  assert.deepEqual(await openCallables(gapi, P), { total: 4, fixed: ["b", "c"], failed: [{ name: "d", error: "denied" }] });
  assert.deepEqual(sets.sort(), [["svc/b", { etag: "x", bindings: [kept, open] }], ["svc/c", { bindings: [open] }]]);
});

test("withIamMember: เพิ่มสิทธิ์โดยไม่ลบสิทธิ์เดิม", () => {
  const me = "serviceAccount:1-compute@developer.gserviceaccount.com";
  assert.deepEqual(withIamMember({ etag: "x" }, TOKEN_SIGNER_ROLE, me), { etag: "x", bindings: [{ role: TOKEN_SIGNER_ROLE, members: [me] }] });
  const other = { role: "roles/iam.serviceAccountUser", members: ["user:a@b.c"] };
  const conditional = { role: TOKEN_SIGNER_ROLE, members: [me], condition: { expression: "false" } };
  const before = { etag: "x", version: 3, bindings: [other, conditional, { role: TOKEN_SIGNER_ROLE, members: ["user:a@b.c"] }] };
  const after = withIamMember(before, TOKEN_SIGNER_ROLE, me);
  assert.deepEqual(after, { etag: "x", version: 3, bindings: [other, conditional, { role: TOKEN_SIGNER_ROLE, members: ["user:a@b.c", me] }] });
  assert.equal(withIamMember(after, TOKEN_SIGNER_ROLE, me), null);
});

test("Project ID ผิดหรือไม่มีสิทธิ์: แจ้งข้อความภาษาไทยที่แก้ได้", async () => {
  const { io } = fakeProject({ fresh: false });
  io.billingInfo = async () => {
    throw new Error("Permission denied");
  };
  await assert.rejects(runInstall(parseArgs(["--project", "wrong-project-1", "--yes"]), io), /ตรวจว่า Project ID ถูกต้อง/);
});

const noAsk = async (q) => {
  throw new Error(`ไม่ควรถาม: ${q}`);
};

test("--auto: ใช้โปรเจกต์และฐานข้อมูลที่สร้างไว้แล้ว ไม่ถามอะไรเลย", async () => {
  const { io, calls, files } = fakeProject({ fresh: false, projects: [{ projectId: "other-proj-1" }, { projectId: P }] });
  io.ask = noAsk;
  io.envProjects = () => ["not-firebase-1", P];
  const r = await runInstall(parseArgs(["--auto"]), io);
  assert.equal(r.project, P);
  assert.equal(r.adminEmail, "teacher@gmail.com");
  assert.deepEqual(created(calls), []);
  assert.ok(!calls.some((c) => c[0] === "fb" && c[1].startsWith("projects:addfirebase")));
  assert.match(files[`functions/.env.${P}`], /BOOTSTRAP_ADMIN_EMAIL=teacher@gmail\.com/);
});

test("--auto: มีโปรเจกต์ Firebase เดียว ใช้โปรเจกต์นั้น และสร้างบริการที่ยังไม่มี", async () => {
  const { io, calls } = fakeProject({ fresh: true });
  io.ask = noAsk;
  const r = await runInstall(parseArgs(["--auto"]), io);
  assert.equal(r.project, P);
  assert.equal(created(calls).length, 6);
});

test("--auto: หลายโปรเจกต์และระบุไม่ได้ (ไม่มีหน้าจอ) ให้ระบุ --project", async () => {
  const { io } = fakeProject({ fresh: false, projects: [{ projectId: "aaa-proj-1" }, { projectId: "bbb-proj-2" }] });
  io.ask = noAsk;
  io.interactive = false;
  await assert.rejects(runInstall(parseArgs(["--auto"]), io), /--project.*aaa-proj-1, bbb-proj-2/);
});

test("--project ที่ยังไม่ได้เปิด Firebase: เพิ่ม Firebase ให้อัตโนมัติ", async () => {
  const { io, calls } = fakeProject({ fresh: false, projects: [] });
  await runInstall(parseArgs(["--project", P, "--auto"]), io);
  assert.ok(calls.some((c) => c[0] === "fb" && c[1] === `projects:addfirebase ${P}`));
});

test("ฐานข้อมูลเดิมเป็น Datastore mode: หยุดพร้อมเหตุผล", async () => {
  const { io } = fakeProject({ fresh: false, dbType: "DATASTORE_MODE" });
  await assert.rejects(runInstall(parseArgs(["--auto"]), io), /Datastore mode/);
});

test("ตัวช่วย: ตรวจค่าและสร้างข้อความไฟล์", () => {
  assert.deepEqual(detectProject([{ projectId: "a-proj-1" }, { projectId: "b-proj-2" }], ["x", "b-proj-2"]).project, "b-proj-2");
  assert.equal(detectProject([{ projectId: "a-proj-1" }], []).project, "a-proj-1");
  assert.equal(detectProject([{ projectId: "a-proj-1" }, { projectId: "b-proj-2" }], ["zzz"]), null);
  assert.ok(isValidProjectId("cwk-checkin-2569"));
  assert.ok(!isValidProjectId("CWK"));
  assert.ok(!isValidProjectId("a"));
  assert.equal(projectNumberFromAppId("1:987654:web:x"), "987654");
  assert.equal(projectNumberFromAppId("bad"), null);
  assert.equal(defaultBudget("THB"), 300);
  assert.equal(defaultBudget("USD"), 10);
  assert.deepEqual(parseArgs(["--project", "x-y-z-1", "--no-budget", "--yes"]).budget, false);
  assert.throws(() => parseArgs(["--unknown"]), /ไม่รู้จัก/);
  assert.throws(() => parseArgs(["--project"]), /ต้องมีค่า/);
  assert.match(functionsEnvFile({ projectId: P, adminEmail: "a@b.c", enforceAppCheck: false }), /ENFORCE_APP_CHECK=false/);
  assert.match(webEnvFile({ ...SDK, storageBucket: "" }), new RegExp(`STORAGE_BUCKET=${P}\\.firebasestorage\\.app`));
  const c = installConfig({ firestore: {} }, { projectId: P, schoolName: "รร", supportEmail: "a@b.c" });
  assert.deepEqual(c.auth.providers.googleSignIn.authorizedRedirectUris, [`https://${P}.firebaseapp.com/__/auth/handler`, `https://${P}.web.app/__/auth/handler`]);
  assert.ok(FREE_APIS.length <= 20 && BILLED_APIS.length <= 20);
});
