// เลขเวอร์ชันของระบบ: เขียนที่เดียวใน web/src/releases.json (รุ่นใหม่สุดอยู่บนสุด) แล้วรัน  npm run release
// สร้าง CHANGELOG.md และใส่เลขเวอร์ชันใน package.json กับ Cloud Functions ให้ตรงกัน
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { backendVersion, isNextVersion, parseVersion } from "../web/src/lib/semver.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const SOURCE = "web/src/releases.json";
export const KINDS = { added: "เพิ่มใหม่", changed: "ปรับปรุง", fixed: "แก้ไข", removed: "นำออก", security: "ความปลอดภัย" };
const read = (p) => readFileSync(join(ROOT, p), "utf8");
export const readReleases = () => JSON.parse(read(SOURCE));

/** ตรวจรายการเวอร์ชัน คืนข้อผิดพลาดทั้งหมด */
export function problems(releases) {
  const out = [];
  releases.forEach((r, i) => {
    const at = `เวอร์ชัน ${r.version}`;
    if (!parseVersion(r.version)) out.push(`${at}: ต้องเป็นเลข 3 ชุด เช่น 1.8.0`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? "") || new Date(r.date).toJSON()?.slice(0, 10) !== r.date) out.push(`${at}: วันที่ต้องเป็น ปปปป-ดด-วว (ค.ศ.)`);
    if (!r.title?.trim()) out.push(`${at}: ไม่มีชื่อรุ่น`);
    if (typeof r.backend !== "boolean") out.push(`${at}: ระบุ backend เป็น true (แก้ระบบหลังบ้าน) หรือ false`);
    if (!Object.keys(KINDS).some((k) => r[k]?.length)) out.push(`${at}: ไม่ได้บอกว่าเปลี่ยนอะไร`);
    const older = releases[i + 1];
    if (!older) return;
    if (!isNextVersion(older.version, r.version)) out.push(`${at}: ไม่ใช่เลขถัดจาก ${older.version}`);
    if (r.date < older.date) out.push(`${at}: วันที่อยู่ก่อนรุ่น ${older.version}`);
  });
  return out;
}

export function changelog(releases) {
  const body = releases.map((r) => {
    const parts = Object.entries(KINDS).filter(([k]) => r[k]?.length).map(([k, label]) => `### ${label}\n\n${r[k].map((t) => `- ${t}`).join("\n")}`);
    return `## [${r.version}] - ${r.date}\n\n**${r.title}**${r.backend ? " · ต้องรันคำสั่งติดตั้งบน Cloud Shell" : ""}\n\n${parts.join("\n\n")}`;
  });
  return `# บันทึกการเปลี่ยนแปลง (Changelog)

<!-- สร้างจาก ${SOURCE} ด้วย npm run release ห้ามแก้ไฟล์นี้โดยตรง -->

รูปแบบตาม [Keep a Changelog](https://keepachangelog.com/) และเลขเวอร์ชันตาม [Semantic Versioning](https://semver.org/)
เลขเวอร์ชัน 1.0.0 ถึง 1.7.0 กำหนดย้อนหลังตามประวัติการปรับปรุงระบบ

${body.join("\n\n")}
`;
}

/** ไฟล์ที่ต้องมีเลขเวอร์ชันตรงกับรายการล่าสุด → { ที่อยู่ไฟล์: เนื้อหาที่ถูกต้อง } */
export function expectedFiles(releases) {
  const version = releases[0].version;
  // เลขเวอร์ชันอยู่ถัดจากชื่อเสมอ ตามลำดับที่ npm เขียน
  const withVersion = (o) => ({ name: o.name, version, ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== "name" && k !== "version")) });
  const json = (o) => `${JSON.stringify(o, null, 2)}\n`;
  const lock = withVersion(JSON.parse(read("package-lock.json")));
  lock.packages[""] = withVersion(lock.packages[""]);
  return {
    "package.json": json(withVersion(JSON.parse(read("package.json")))),
    "package-lock.json": json(lock),
    // เปลี่ยนเฉพาะรุ่นที่แก้ระบบหลังบ้าน รุ่นที่แก้หน้าเว็บอย่างเดียวจึงไม่ต้อง deploy ฟังก์ชันทั้งหมดใหม่
    "functions/src/version.ts": `// สร้างจาก ${SOURCE} ด้วย npm run release ห้ามแก้ไฟล์นี้โดยตรง\n/** เวอร์ชันล่าสุดที่แก้ระบบหลังบ้าน หน้าเว็บใช้ตรวจว่าติดตั้งตรงรุ่นกันหรือไม่ */\nexport const VERSION = "${backendVersion(releases)}";\n`,
    "CHANGELOG.md": changelog(releases),
  };
}
export const staleFiles = (releases) => Object.entries(expectedFiles(releases)).filter(([p, want]) => {
  try {
    return read(p) !== want;
  } catch {
    return true;
  }
}).map(([p]) => p);

const BACKEND = /^(functions\/src\/|firestore\.rules$|firestore\.indexes\.json$|database\.rules\.json$|storage\.rules$)/;
const WEB = /^web\/(src|public)\/|^web\/(index\.html|vite\.config\.js)$/;
const GENERATED = ["functions/src/version.ts"];

/** ระบบเปลี่ยนจากรุ่นที่ใช้งานอยู่ (base) แต่ยังไม่ได้ขึ้นเลขเวอร์ชันใช่ไหม · คืนข้อความ หรือ null */
export function missingBump(files, baseReleases, releases) {
  const real = files.filter((f) => !GENERATED.includes(f) && (BACKEND.test(f) || WEB.test(f)));
  if (!real.length || !baseReleases) return null;
  const i = releases.findIndex((r) => r.version === baseReleases[0].version);
  const fresh = i < 0 ? releases : releases.slice(0, i);
  if (!fresh.length) return `ระบบมีการแก้ไข แต่เวอร์ชันยังเป็น ${releases[0].version} ให้เพิ่มรุ่นใหม่ใน ${SOURCE} แล้วรัน npm run release (ไฟล์ที่แก้: ${real.slice(0, 5).join(", ")})`;
  const back = real.find((f) => BACKEND.test(f));
  if (back && !fresh.some((r) => r.backend)) return `แก้ระบบหลังบ้าน (${back}) ต้องใส่ "backend": true ในรุ่น ${fresh[0].version}`;
  return null;
}

/** เทียบกับ origin/main · คืน null เมื่อไม่มีประวัติ git ให้เทียบ */
export function sinceMain() {
  const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 26 });
  try {
    const base = git("merge-base", "HEAD", "origin/main").trim();
    const files = `${git("-c", "core.quotePath=false", "diff", "--name-only", base)}${git("ls-files", "--others", "--exclude-standard")}`.split("\n").filter(Boolean);
    let releases = null;
    try {
      releases = JSON.parse(git("show", `${base}:${SOURCE}`));
    } catch {
      // รุ่นนั้นยังไม่มีไฟล์เวอร์ชัน
    }
    return { files, releases };
  } catch {
    return null;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const releases = readReleases();
  const bad = problems(releases);
  if (bad.length) {
    console.error(bad.join("\n"));
    process.exit(1);
  }
  const stale = staleFiles(releases);
  const files = expectedFiles(releases);
  for (const p of stale) writeFileSync(join(ROOT, p), files[p]);
  console.log(`เวอร์ชัน ${releases[0].version} (ระบบหลังบ้าน ${backendVersion(releases)}) · ${stale.length ? `ปรับไฟล์: ${stale.join(", ")}` : "ทุกไฟล์ตรงกันแล้ว"}`);
}
