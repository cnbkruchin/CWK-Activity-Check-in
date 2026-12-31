// เปิด/ปิดโมดูล: รหัสและกติกาตรงกับเซิร์ฟเวอร์ เมนูและหน้าของโมดูลที่ปิดหายไปพร้อมกัน
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { GROUP_IDS, mobileTabs, navSections } from "../src/lib/groups.js";
import { allows, isOn, MODULE_GROUPS, MODULE_IDS, MODULES, usableModes } from "../src/lib/moduleList.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const router = read("../src/router.js");
const server = read("../../functions/src/lib/modules.ts");
const ctx = { classes: ["m1-1"] };
const itemsOf = (g, modules = {}) => navSections(g, { ...ctx, modules }).flatMap((s) => s.items);
const only = (id) => Object.fromEntries(MODULE_IDS.map((m) => [m, m === id]));
const allOff = only("");

/** โมดูลของแต่ละหน้าใน router.js */
const routeModule = (to) => {
  const line = router.split("\n").find((l) => l.includes(`{ path: "${to}",`));
  assert.ok(line, `ไม่มีหน้า ${to}`);
  const m = line.match(/module: (\[[^\]]*\]|"[^"]+")/);
  return m ? JSON.parse(m[1]) : undefined;
};

test("รหัสและชื่อโมดูลตรงกับเซิร์ฟเวอร์ และทุกโมดูลมีคำอธิบายครบ", () => {
  const body = server.match(/MODULE_LABEL = \{([\s\S]*?)\} as const/)[1];
  const labels = Object.fromEntries([...body.matchAll(/(\w+): "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(labels, Object.fromEntries(MODULE_IDS.map((id) => [id, MODULES[id].label])));
  assert.deepEqual(MODULE_GROUPS.flatMap((g) => g.ids).sort(), [...MODULE_IDS].sort());
  for (const id of MODULE_IDS) assert.ok(MODULES[id].desc && MODULES[id].off, id);
});

test("งานที่ใช้อยู่แสดงเฉพาะที่มีจำนวน และรหัสที่อ่านต้องเป็นค่าที่เซิร์ฟเวอร์ส่ง", () => {
  const usage = [...read("../../functions/src/handlers/modules.ts").match(/return \{ (faceActivities: [^}]+) \};/)[1].matchAll(/(\w+)(?::|,|$)/g)].map((m) => m[1]);
  const seen = new Set();
  const u = new Proxy({}, { get: (_, k) => (seen.add(k), 2) });
  for (const id of MODULE_IDS) for (const t of MODULES[id].work?.(u) ?? []) assert.match(t, /2/);
  for (const k of seen) assert.ok(usage.includes(k), `เซิร์ฟเวอร์ไม่ได้ส่ง ${k}`);
  for (const id of MODULE_IDS) assert.deepEqual((MODULES[id].work?.({}) ?? []).filter(Boolean), []);
});

test("ไม่เคยตั้งค่า = เปิด · หน้าที่ใช้หลายโมดูลเปิดได้เมื่อเปิดอยู่อย่างน้อยหนึ่ง", () => {
  assert.equal(isOn(undefined, "led"), true);
  assert.equal(isOn({ led: false }, "led"), false);
  assert.equal(allows(allOff, undefined), true);
  assert.equal(allows(only("leaves"), ["requests", "leaves"]), true);
  assert.equal(allows(allOff, ["requests", "leaves"]), false);
});

test("รูปแบบเช็กอินที่ใช้ได้จริง: ปิดแล้วมีครูสแกนบัตรแทนเสมอ (ตรงกับเซิร์ฟเวอร์ทุกกรณี)", () => {
  const fromServer = createRequire(import.meta.url)("typescript").transpile(server.slice(server.indexOf("export const isOn"), server.indexOf("export const moduleOn")) + server.slice(server.indexOf("export function usableModes")));
  const exports = {};
  new Function("exports", fromServer)(exports);
  const all = ["A", "B", "C", "D"];
  for (let bits = 1; bits < 16; bits++) {
    const modes = all.filter((_, i) => bits & (1 << i));
    for (const face of [true, false])
      for (const kiosk of [true, false]) {
        const got = usableModes(modes, { face, kiosk });
        assert.deepEqual(got, exports.usableModes(modes, { modules: { face, kiosk } }));
        assert.ok(got.length, "ต้องเช็กอินได้เสมอ");
        if (face && kiosk) assert.deepEqual(got, modes);
      }
  }
  assert.deepEqual(usableModes(["A", "D"], { face: false }), ["D", "C"]);
  assert.deepEqual(usableModes(["C"], { face: false, kiosk: false }), ["C"]);
  assert.deepEqual(usableModes(undefined, {}), []);
});

test("เมนูกับหน้าใช้โมดูลเดียวกัน พิมพ์ที่อยู่เองก็เข้าหน้าที่ปิดไม่ได้", () => {
  let tagged = 0;
  for (const g of GROUP_IDS) {
    for (const i of itemsOf(g)) {
      const to = i.to.replace(/^\/t\/class\/.+$/, "/t/class/:classId");
      assert.deepEqual(i.module, routeModule(to), `${g} ${to}`);
      if (i.module) tagged++;
    }
  }
  assert.ok(tagged > 15);
  // หน้าย่อยที่ไม่มีในเมนู
  assert.equal(routeModule("/s/onboarding"), "face");
  for (const p of ["/t/requests/new", "/t/requests/:id/edit"]) assert.equal(routeModule(p), "requests");
  // หน้าที่ต้องเข้าได้เสมอ: ตรวจเกียรติบัตร จอ iPad (ส่งคิวที่ค้าง) และหน้าโมดูลเอง
  for (const p of ["/kiosk", "/verify/:code?", "/t/admin/modules"]) assert.equal(routeModule(p), undefined);
  for (const m of router.matchAll(/module: (\[[^\]]*\]|"[^"]+")/g)) for (const id of [JSON.parse(m[1])].flat()) assert.ok(MODULE_IDS.includes(id), id);
});

test("ปิดทุกโมดูล ทุกหน้าที่ยังทำงานหลักได้ และไม่มีหมวดว่าง", () => {
  for (const g of GROUP_IDS) {
    const sections = navSections(g, { ...ctx, modules: allOff });
    assert.ok(sections.every((s) => s.items.length), g);
    assert.ok(itemsOf(g, allOff).every((i) => !i.module), g);
    const tabs = mobileTabs(g, sections);
    assert.ok(tabs.length >= 2 && tabs.length <= 5 && tabs.every(Boolean), g);
  }
  assert.deepEqual(itemsOf("student", allOff).map((i) => i.to), ["/s", "/s/history", "/s/profile"]);
  assert.ok(itemsOf("admin", allOff).some((i) => i.to === "/t/admin/modules"));
});

test("ชื่อเมนูเรื่องรอพิจารณาตรงกับโมดูลที่เปิด", () => {
  const label = (modules) => itemsOf("affairs", modules).find((i) => i.to === "/t/approvals")?.label;
  assert.equal(label({}), "คำขอ คำร้อง และใบลา");
  assert.equal(label({ leaves: false }), "คำขอจัดกิจกรรม");
  assert.equal(label({ requests: false }), "คำร้องและใบลา");
  assert.equal(label({ requests: false, leaves: false }), undefined);
});
