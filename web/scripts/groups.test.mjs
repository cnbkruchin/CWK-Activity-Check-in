// กลุ่มผู้ใช้ 6 กลุ่ม: นักเรียน และครู 5 หน้าที่ (web/src/lib/groups.js) และความสอดคล้องกับสิทธิ์ของแต่ละหน้าใน router.js
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activeRole, defaultGroup, groupForPage, GROUP_IDS, GROUPS, groupsOf, mobileTabs, navSections, STAFF_GROUPS } from "../src/lib/groups.js";
import { TEACHER_ROLES } from "../src/lib/labels.js";

const itemsOf = (group, ctx) => navSections(group, ctx).flatMap((s) => s.items);
const pathsOf = (group, ctx) => itemsOf(group, ctx).map((i) => i.to);

test("1 หน้าที่ = 1 กลุ่ม มีหน้าแรกของตัวเองและบอกหน้าที่ชัดเจน", () => {
  assert.deepEqual(GROUP_IDS, ["student", "advisor", "owner", "affairs", "executive", "admin"]);
  assert.deepEqual(STAFF_GROUPS.map((g) => GROUPS[g].role).sort(), [...TEACHER_ROLES].sort());
  assert.equal(new Set(GROUP_IDS.map((g) => GROUPS[g].home)).size, GROUP_IDS.length);
  for (const g of GROUP_IDS) assert.ok(GROUPS[g].label && GROUPS[g].desc && GROUPS[g].duties.length >= 3, g);
});

test("ผู้สำเร็จการศึกษา: กลุ่มแยกที่เห็นเฉพาะผลของตน และไม่อยู่ในตัวเลือกหน้าเข้าสู่ระบบ", () => {
  assert.deepEqual(groupsOf(["alumni"]), ["alumni"]);
  assert.equal(defaultGroup(["alumni"], "student"), "alumni");
  assert.ok(!GROUP_IDS.includes("alumni"));
  assert.deepEqual(pathsOf("alumni"), ["/s/history", "/s/profile"]);
  assert.equal(groupForPage({ roles: ["student"] }, { roles: ["alumni"], group: "alumni" }), null);
});

test("กลุ่มของบัญชีมาจากหน้าที่ที่เลือกไว้เท่านั้น", () => {
  assert.deepEqual(groupsOf(["student"]), ["student"]);
  assert.deepEqual(groupsOf(["homeroom"]), ["advisor"]);
  assert.deepEqual(groupsOf(["activity_owner"]), ["owner"]);
  assert.deepEqual(groupsOf(["admin"]), ["admin"]);
  assert.deepEqual(groupsOf(TEACHER_ROLES), STAFF_GROUPS);
  assert.deepEqual(groupsOf([]), []);
});

test("หลังเข้าสู่ระบบ: ใช้กลุ่มที่เลือกถ้ามีสิทธิ์ ไม่มีสิทธิ์จะไม่ได้กลุ่มนั้น", () => {
  assert.equal(defaultGroup(["admin", "homeroom"], "advisor"), "advisor");
  assert.equal(defaultGroup(["admin", "homeroom"], "admin"), "admin");
  assert.equal(defaultGroup(["admin", "homeroom"], null), "admin");
  assert.equal(defaultGroup(["affairs"], "admin"), "affairs");
  assert.equal(defaultGroup(["activity_owner"], "advisor"), "owner");
  assert.equal(defaultGroup(["student"], "admin"), "student");
  assert.equal(defaultGroup([], "admin"), null);
  // ทุกบทบาทต้องมีกลุ่มให้เสมอ
  for (const r of ["student", ...TEACHER_ROLES]) assert.ok(defaultGroup([r], null), r);
});

test("บทบาทที่มีผลมีเพียงบทบาทของกลุ่มที่กำลังใช้", () => {
  assert.equal(activeRole("advisor", ["admin", "homeroom"]), "homeroom");
  assert.equal(activeRole("admin", ["admin", "homeroom"]), "admin");
  assert.equal(activeRole("affairs", ["admin"]), null);
  assert.equal(activeRole(null, ["admin"]), null);
});

test("เปิดหน้าข้ามกลุ่ม: สลับให้เฉพาะเมื่อมีสิทธิ์", () => {
  const both = { roles: ["homeroom", "affairs"], group: "advisor", classes: ["m1-1"] };
  assert.equal(groupForPage({ roles: ["affairs"] }, both), "affairs");
  assert.equal(groupForPage({ roles: ["homeroom", "affairs"], classId: "m1-1" }, both), "advisor");
  // ห้องที่ไม่ใช่ของตน ต้องเปิดในฐานะฝ่ายกิจการฯ
  assert.equal(groupForPage({ roles: ["homeroom", "affairs"], classId: "m2-1" }, both), "affairs");
  const advisor = { roles: ["homeroom"], group: "advisor", classes: ["m1-1"] };
  assert.equal(groupForPage({ roles: ["admin"] }, advisor), null);
  assert.equal(groupForPage({ roles: ["homeroom", "affairs"], classId: "m2-1" }, advisor), null);
  assert.equal(groupForPage({ roles: ["homeroom"] }, { roles: ["student"], group: "student" }), null);
});

/** สิทธิ์ของแต่ละหน้าจาก router.js */
function routeRoles() {
  const src = readFileSync(new URL("../src/router.js", import.meta.url), "utf8");
  const consts = {};
  for (const m of src.matchAll(/^const ([A-Z_]+) = (\[[^\]]*\]);$/gm)) consts[m[1]] = JSON.parse(m[2]);
  const list = [];
  for (const m of src.matchAll(/\{ path: "([^"]+)".*?roles: (\[[^\]]*\]|[A-Z_]+)/g)) {
    const roles = consts[m[2]] ?? m[2].slice(1, -1).split(",").map((x) => x.trim()).filter(Boolean).flatMap((x) => (x.startsWith("...") ? consts[x.slice(3)] : [JSON.parse(x)]));
    list.push({ re: new RegExp(`^${m[1].replace(/:[A-Za-z]+/g, "[^/]+")}$`), path: m[1], roles });
  }
  return list;
}

test("ทุกเมนูที่แสดงต้องเปิดได้จริงในกลุ่มนั้น (ทุกชุดหน้าที่ที่เป็นไปได้)", () => {
  const routes = routeRoles();
  assert.ok(routes.length > 25);
  let checked = 0;
  for (let bits = 1; bits < 2 ** TEACHER_ROLES.length; bits++) {
    const roles = TEACHER_ROLES.filter((_, i) => bits & (1 << i));
    const classes = roles.includes("homeroom") ? ["m1-1", "m3-2"] : [];
    for (const group of groupsOf(roles)) {
      const tos = pathsOf(group, { classes });
      assert.equal(tos[0], GROUPS[group].home);
      for (const to of tos) {
        const route = routes.find((r) => r.re.test(to));
        assert.ok(route, `ไม่มีหน้า ${to}`);
        const classId = to.match(/^\/t\/class\/(.+)$/)?.[1];
        assert.equal(groupForPage({ roles: route.roles, classId }, { roles, group, classes }), group, `${roles} · ${group} · ${to}`);
        checked++;
      }
      assert.equal(new Set(tos).size, tos.length, "เมนูซ้ำ");
    }
  }
  for (const to of pathsOf("student")) assert.deepEqual(routes.find((r) => r.re.test(to)).roles.filter((r) => r !== "alumni"), ["student"]);
  for (const to of pathsOf("alumni")) assert.ok(routes.find((r) => r.re.test(to)).roles.includes("alumni"), to);
  assert.ok(checked > 200);
});

test("ทุกหน้าที่กลุ่มใดเปิดได้ ต้องไปถึงได้จากเมนูของกลุ่มนั้น", () => {
  const under = { "/t/class/:classId": "/t/classes", "/s/onboarding": "/s", "/s/checkin/:id": "/s" }; // เปิดจากปุ่มในหน้านี้
  for (const r of routeRoles()) {
    for (const g of GROUP_IDS.filter((x) => r.roles.includes(GROUPS[x].role))) {
      const tos = pathsOf(g, { classes: ["m1-1"] });
      const from = under[r.path] ?? r.path;
      assert.ok(tos.some((to) => r.re.test(to) || from === to || (to.split("/").length > 2 && from.startsWith(`${to}/`))), `${g} ไม่มีทางไป ${r.path}`);
    }
  }
});

test("เมนูแต่ละหน้าที่ไม่ปนกัน", () => {
  const ctx = { classes: ["m1-1"] };
  assert.ok(pathsOf("admin").every((to) => to.startsWith("/t/admin") || to === "/t/devices"));
  for (const g of GROUP_IDS.filter((x) => x !== "admin")) assert.ok(!pathsOf(g, ctx).some((to) => to.startsWith("/t/admin")), g);
  const affairsOnly = ["/t/approvals", "/t/semesters", "/t/results", "/t/certificates", "/t/classes", "/t/groups", "/t/kiosks"];
  for (const g of GROUP_IDS.filter((x) => x !== "affairs")) assert.ok(!pathsOf(g, ctx).some((to) => affairsOnly.includes(to)), g);
  // iPad ส่วนกลางอยู่ในเมนูของทั้ง 2 กลุ่ม คนละที่อยู่ จึงไม่สลับหน้าที่ให้เอง
  assert.ok(pathsOf("affairs").includes("/t/kiosks") && pathsOf("admin").includes("/t/admin/kiosks"));
  assert.deepEqual(pathsOf("advisor", ctx), ["/t", "/t/requests", "/t/contest", "/t/class/m1-1", "/t/reports", "/t/consent-letter", "/t/devices"]);
  assert.deepEqual(pathsOf("owner"), ["/t/owner", "/t/activities", "/t/requests", "/t/reports", "/t/contest", "/t/devices"]);
  assert.deepEqual(pathsOf("executive"), ["/t/overview", "/t/dashboard", "/t/executive", "/t/reports", "/t/registration", "/t/contest", "/t/awards", "/t/certificate-register", "/t/activities", "/t/request-register", "/led", "/t/devices"]);
});

test("แถบล่างบนมือถือไม่เกิน 5 ปุ่ม และเริ่มที่หน้าแรกของกลุ่ม", () => {
  for (const group of GROUP_IDS) {
    const tabs = mobileTabs(group, navSections(group, { classes: ["m1-1"] }));
    // ครูมีปุ่ม "เมนู" เป็นปุ่มที่ 5 · นักเรียนไม่มีปุ่มเมนู ทุกหน้าจึงต้องอยู่บนแถบล่าง
    assert.equal(tabs.length, group === "student" ? pathsOf("student").length : 4, group);
    assert.ok(tabs.length <= 5);
    assert.equal(tabs[0].to, GROUPS[group].home);
  }
  assert.ok(mobileTabs("advisor", navSections("advisor", { classes: [] })).length >= 2);
});
