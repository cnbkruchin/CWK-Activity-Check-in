// กลุ่มผู้ใช้ 3 กลุ่ม: นักเรียน / ครูที่ปรึกษา / ผู้ดูแลระบบ (web/src/lib/groups.js) และความสอดคล้องกับสิทธิ์ของแต่ละหน้าใน router.js
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { defaultGroup, groupForPage, GROUPS, groupsOf, mobileTabs, navSections, rolesInGroup } from "../src/lib/groups.js";

const TEACHER_ROLES = ["homeroom", "activity_owner", "affairs", "executive", "admin"];
const itemsOf = (group, ctx) => navSections(group, ctx).flatMap((s) => s.items);

test("ทุกบทบาทอยู่ในกลุ่มเดียวเท่านั้น", () => {
  for (const r of ["student", ...TEACHER_ROLES]) assert.equal(Object.values(GROUPS).filter((g) => g.roles.includes(r)).length, 1, r);
});

test("กลุ่มของบัญชีมาจากบทบาท", () => {
  assert.deepEqual(groupsOf(["student"]), ["student"]);
  assert.deepEqual(groupsOf(["homeroom"]), ["advisor"]);
  assert.deepEqual(groupsOf(["activity_owner"]), ["advisor"]);
  assert.deepEqual(groupsOf(["executive"]), ["admin"]);
  assert.deepEqual(groupsOf(["admin", "homeroom"]), ["advisor", "admin"]);
  assert.deepEqual(groupsOf([]), []);
});

test("หลังเข้าสู่ระบบ: ใช้กลุ่มที่เลือกถ้ามีสิทธิ์ ไม่มีสิทธิ์จะไม่ได้กลุ่มนั้น", () => {
  assert.equal(defaultGroup(["admin", "homeroom"], "advisor"), "advisor");
  assert.equal(defaultGroup(["admin", "homeroom"], "admin"), "admin");
  assert.equal(defaultGroup(["admin", "homeroom"], null), "admin");
  assert.equal(defaultGroup(["homeroom"], "admin"), "advisor");
  assert.equal(defaultGroup(["student"], "admin"), "student");
  assert.equal(defaultGroup([], "admin"), null);
});

test("บทบาทที่มีผลจำกัดตามกลุ่มที่ใช้งาน", () => {
  assert.deepEqual(rolesInGroup("advisor", ["admin", "homeroom"]), ["homeroom"]);
  assert.deepEqual(rolesInGroup("admin", ["admin", "homeroom"]), ["admin"]);
  assert.deepEqual(rolesInGroup(null, ["admin"]), []);
});

test("เปิดหน้าข้ามกลุ่ม: สลับให้เฉพาะเมื่อมีสิทธิ์", () => {
  const both = { roles: ["homeroom", "admin"], group: "advisor", classes: ["m1-1"] };
  assert.equal(groupForPage({ roles: ["admin"] }, both), "admin");
  assert.equal(groupForPage({ roles: ["homeroom", "affairs", "admin"], classId: "m1-1" }, both), "advisor");
  // ห้องที่ไม่ใช่ของตน ต้องเปิดในฐานะผู้ดูแลระบบ
  assert.equal(groupForPage({ roles: ["homeroom", "affairs", "admin"], classId: "m2-1" }, both), "admin");
  const advisor = { roles: ["homeroom"], group: "advisor", classes: ["m1-1"] };
  assert.equal(groupForPage({ roles: ["admin"] }, advisor), null);
  assert.equal(groupForPage({ roles: ["homeroom", "affairs", "admin"], classId: "m2-1" }, advisor), null);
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

test("ทุกเมนูที่แสดงต้องเปิดได้จริงด้วยบทบาทในกลุ่มนั้น (ทุกชุดบทบาทที่เป็นไปได้)", () => {
  const routes = routeRoles();
  assert.ok(routes.length > 25);
  let checked = 0;
  for (let bits = 1; bits < 2 ** TEACHER_ROLES.length; bits++) {
    const roles = TEACHER_ROLES.filter((_, i) => bits & (1 << i));
    const classes = roles.includes("homeroom") ? ["m1-1", "m3-2"] : [];
    for (const group of groupsOf(roles)) {
      const items = itemsOf(group, { roles, classes });
      assert.equal(items[0].to, GROUPS[group].home);
      for (const i of items) {
        const route = routes.find((r) => r.re.test(i.to));
        assert.ok(route, `ไม่มีหน้า ${i.to}`);
        const classId = i.to.match(/^\/t\/class\/(.+)$/)?.[1];
        assert.equal(groupForPage({ roles: route.roles, classId }, { roles, group, classes }), group, `${roles} · ${group} · ${i.to}`);
        checked++;
      }
      const tos = items.map((i) => i.to);
      assert.equal(new Set(tos).size, tos.length, "เมนูซ้ำ");
    }
  }
  for (const i of itemsOf("student", { roles: ["student"] })) assert.deepEqual(routes.find((r) => r.re.test(i.to)).roles, ["student"]);
  assert.ok(checked > 200);
});

test("เมนูครูที่ปรึกษาไม่มีหน้าของผู้ดูแลระบบ แม้บัญชีนั้นเป็นผู้ดูแลระบบด้วย", () => {
  const items = itemsOf("advisor", { roles: TEACHER_ROLES, classes: ["m1-1"] });
  assert.ok(items.some((i) => i.to === "/t/class/m1-1"));
  assert.ok(!items.some((i) => i.to.startsWith("/t/admin") || ["/t/approvals", "/t/results", "/t/semesters", "/t/certificates"].includes(i.to)));
});

test("ผู้บริหารเห็นเฉพาะเมนูดูข้อมูล", () => {
  assert.deepEqual(itemsOf("admin", { roles: ["executive"] }).map((i) => i.to), ["/t/admin", "/t/dashboard", "/t/executive", "/led", "/t/activities", "/t/reports", "/t/devices"]);
});

test("แถบล่างบนมือถือไม่เกิน 4 รายการ และเริ่มที่หน้าแรกของกลุ่ม", () => {
  for (const [group, roles] of [["student", ["student"]], ["advisor", ["homeroom", "activity_owner"]], ["advisor", ["activity_owner"]], ["admin", ["admin"]], ["admin", ["executive"]]]) {
    const tabs = mobileTabs(group, navSections(group, { roles, classes: ["m1-1"] }));
    assert.ok(tabs.length >= 2 && tabs.length <= 4, `${group} ${roles}`);
    assert.equal(tabs[0].to, GROUPS[group].home);
  }
});
