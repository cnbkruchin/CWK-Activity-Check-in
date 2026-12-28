// เลขเวอร์ชันต้องถูกต้อง ตรงกันทุกไฟล์ และขึ้นเลขทุกครั้งที่ระบบเปลี่ยน
import { test } from "node:test";
import assert from "node:assert/strict";
import { changelog, missingBump, problems, readReleases, sinceMain, staleFiles } from "./release.mjs";
import { backendStatus, backendVersion, compareVersions, isNextVersion } from "../web/src/lib/semver.js";

const rel = (version, extra = {}) => ({ version, date: "2026-12-28", title: "ทดสอบ", backend: false, added: ["ก"], ...extra });

test("รายการเวอร์ชันจริงถูกต้อง และทุกไฟล์ใช้เลขเดียวกัน", () => {
  const releases = readReleases();
  assert.deepEqual(problems(releases), []);
  assert.deepEqual(staleFiles(releases), [], "รัน npm run release แล้ว commit ไฟล์ที่เปลี่ยน");
});

test("แก้ระบบแล้วต้องขึ้นเลขเวอร์ชัน (เทียบกับ main)", (t) => {
  const d = sinceMain();
  if (!d) return t.skip("ไม่มีประวัติ git ให้เทียบ");
  assert.equal(missingBump(d.files, d.releases, readReleases()), null);
});

test("เปรียบเทียบเลขเวอร์ชันเป็นตัวเลข ไม่ใช่ตัวอักษร", () => {
  assert.ok(compareVersions("1.10.0", "1.9.9") > 0);
  assert.ok(compareVersions("1.9.0", "2.0.0") < 0);
  assert.equal(compareVersions("1.8.0", "1.8.0"), 0);
  assert.ok(compareVersions(null, "1.0.0") < 0);
});

test("เลขถัดไปขึ้นทีละ 1 และตัวทางขวากลับเป็น 0", () => {
  for (const v of ["1.8.1", "1.9.0", "2.0.0"]) assert.ok(isNextVersion("1.8.0", v), v);
  for (const v of ["1.8.0", "1.8.2", "1.9.1", "2.1.0", "1.7.0", "1.9", "v1.9.0", "01.9.0"]) assert.ok(!isNextVersion("1.8.0", v), v);
});

test("จับรายการที่ผิด: ข้ามเลข วันที่ย้อน ไม่บอกว่าเปลี่ยนอะไร", () => {
  assert.deepEqual(problems([rel("1.1.0"), rel("1.0.0")]), []);
  assert.match(problems([rel("1.2.0"), rel("1.0.0")]).join(), /ไม่ใช่เลขถัดจาก/);
  assert.match(problems([rel("1.1.0", { date: "2026-12-01" }), rel("1.0.0")]).join(), /วันที่อยู่ก่อน/);
  assert.match(problems([rel("1.0.0", { date: "2026-02-30" })]).join(), /วันที่ต้องเป็น/);
  assert.match(problems([rel("1.0.0", { added: [] })]).join(), /ไม่ได้บอกว่าเปลี่ยนอะไร/);
  assert.match(problems([rel("1.0.0", { backend: undefined })]).join(), /backend/);
});

test("ลืมขึ้นเลข หรือลืมบอกว่าแก้ระบบหลังบ้าน", () => {
  const base = [rel("1.0.0")];
  assert.match(missingBump(["web/src/App.vue"], base, base), /ยังเป็น 1\.0\.0/);
  assert.equal(missingBump(["web/src/App.vue"], base, [rel("1.0.1"), ...base]), null);
  assert.match(missingBump(["functions/src/index.ts"], base, [rel("1.0.1"), ...base]), /backend/);
  assert.match(missingBump(["firestore.rules"], base, [rel("1.0.1"), ...base]), /backend/);
  assert.equal(missingBump(["functions/src/index.ts"], base, [rel("1.0.1", { backend: true }), ...base]), null);
  // เอกสาร ชุดทดสอบ และไฟล์ที่สคริปต์สร้างเอง ไม่ต้องขึ้นเลข
  assert.equal(missingBump(["docs/a.md", "tests/a.test.js", "functions/src/version.ts"], base, base), null);
  assert.equal(missingBump(["web/src/App.vue"], null, base), null);
});

test("ระบบหลังบ้านเทียบกับรุ่นล่าสุดที่แก้หลังบ้าน ไม่ใช่เลขของหน้าเว็บ", () => {
  const need = backendVersion([rel("1.2.1"), rel("1.2.0", { backend: true }), rel("1.1.0", { backend: true })]);
  assert.equal(need, "1.2.0");
  assert.equal(backendStatus("1.2.0", need), "ok");
  assert.equal(backendStatus("1.1.0", need), "old");
  assert.equal(backendStatus(null, need), "old");
  assert.equal(backendStatus("1.3.0", need), "newer");
  assert.equal(backendStatus(undefined, need), "unknown");
});

test("บันทึกการเปลี่ยนแปลงมีครบทุกหมวดที่ใช้", () => {
  const md = changelog([rel("1.1.0", { backend: true, fixed: ["ข"] }), rel("1.0.0")]);
  assert.match(md, /## \[1\.1\.0\] - 2026-12-28\n\n\*\*ทดสอบ\*\* · ต้องรันคำสั่งติดตั้งบน Cloud Shell\n\n### เพิ่มใหม่\n\n- ก\n\n### แก้ไข\n\n- ข/);
});
