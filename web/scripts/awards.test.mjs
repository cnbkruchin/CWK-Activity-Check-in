// คะแนนห้องและรางวัล: เกณฑ์ ตารางส่งออก และข้อความบนเกียรติบัตรรางวัล
import test from "node:test";
import assert from "node:assert/strict";
import { A4 } from "../src/lib/paper.js";
import { awardData, awardTemplate, buildCertificate, defaultTemplate, isAwardTemplate, sampleAward, unknownVariables } from "../src/lib/certificate.js";
import { awardNote, awardSheets, DEFAULT_RULES, overQuota, proposalStates, KINDS, METRIC_HINT, METRICS, OUT_LABEL, rankOf, rowNote, rulesOf, SCOPE_LABEL, SCOPES, weightSum } from "../src/lib/awards.js";
import { measure } from "./measure.mjs";

const award = (o) => ({ ...sampleAward(), date: "2027-03-20", title: "รางวัล", ...o });
const texts = (page) => page.items.filter((i) => i.k === "text");
const joined = (page) => texts(page).map((i) => i.t).join("").replace(/\s/g, "");
const page = (a, signs = {}, t = awardTemplate()) => buildCertificate(t, awardData(a, "โรงเรียนจุนวิทยาคม"), { measure, image: null, logo: { src: "x", w: 10, h: 10 }, signs });

test("เกณฑ์เริ่มต้น: น้ำหนักรวม 100 และมีคำอธิบายครบทุกข้อ", () => {
  for (const k of KINDS) {
    assert.equal(weightSum(DEFAULT_RULES.weights[k]), 100, k);
    assert.deepEqual(Object.keys(DEFAULT_RULES.weights[k]), Object.keys(METRICS[k]));
    assert.deepEqual(Object.keys(METRIC_HINT[k]), Object.keys(METRICS[k]));
    assert.ok(SCOPES[k].includes(DEFAULT_RULES.quota[k].scope));
    for (const s of SCOPES[k]) assert.ok(SCOPE_LABEL[s]);
  }
  assert.deepEqual(rulesOf(null), DEFAULT_RULES);
  const r = rulesOf({ minScore: 70, weights: { room: { join: 50 } }, updatedAt: 1 });
  assert.equal(r.minScore, 70);
  assert.deepEqual(r.weights.room, { join: 50, steady: 0, full: 0, onTime: 0 }); // ตั้งน้ำหนักเองแล้ว ข้อที่เพิ่มภายหลังเป็น 0
  assert.equal(DEFAULT_RULES.weights.room.join, 40); // แก้ในฟอร์มไม่กระทบค่าเริ่มต้น
  assert.ok(!("updatedAt" in r));
});

test("เกียรติบัตรรางวัล: ชื่อผู้รับและตำแหน่งตรงตามประเภทรางวัล", () => {
  const d = (o) => awardData(award(o), "รร");
  assert.deepEqual([d({}).ชื่อ, d({}).ตำแหน่ง], ["เด็กหญิงตัวอย่าง รักเรียน", "นักเรียนชั้นมัธยมศึกษาปีที่ 1/3"]);
  const room = d({ kind: "room", name: "ม.1/3", advisors: ["ครู ก", "ครู ข"] });
  assert.deepEqual([room.ชื่อ, room.ตำแหน่ง], ["นักเรียนชั้นมัธยมศึกษาปีที่ 1/3", "ครูที่ปรึกษา ครู ก และ ครู ข"]);
  assert.equal(d({ kind: "advisor", classId: null, rooms: ["m1-3", "m2-1"], name: "ครู ก" }).ตำแหน่ง, "ครูที่ปรึกษาชั้นมัธยมศึกษาปีที่ 1/3 และ มัธยมศึกษาปีที่ 2/1");
  assert.equal(d({ kind: "organizer", classId: null, name: "ครู ก", position: "", department: "กลุ่มสาระฯ ภาษาไทย" }).ตำแหน่ง, "ครู กลุ่มสาระฯ ภาษาไทย");
  assert.equal(d({}).วันที่, "20 มีนาคม พ.ศ. 2570");
});

test("แบบรางวัลมาตรฐาน: เติมข้อมูลครบ เลขไทย อยู่ในกระดาษ และข้อความไม่ทับกัน", () => {
  const long = "ผู้มีผลงานดีเด่นด้านการเข้าร่วมกิจกรรมพัฒนาผู้เรียนและบำเพ็ญประโยชน์อย่างต่อเนื่องตลอดภาคเรียน";
  for (const a of [award({}), award({ ...sampleAward(true), title: long }), award({ kind: "room", advisors: ["นางสาวกมลวรรณพรรษา ศรีสุวรรณรุ่งเรืองกิจเจริญ", "นายธนวัฒน์พงศ์ศักดิ์ วงศ์สุวรรณไพศาล"] })]) {
    const p = page(a);
    for (const it of texts(p)) assert.ok(it.x >= 20 && it.x + measure(it.t, it.size, it.bold) <= A4.landscape.w - 20 && it.y < A4.landscape.h - 20, it.t);
    assert.doesNotMatch(joined(p), /[0-9{}]/);
    assert.match(joined(p), /ได้รับรางวัล/);
    assert.match(joined(p), /เลขที่๑๒\/๒๕๖๙/);
    const order = ["school", "lead", "name", "class", "award", "body", "date", "sign1"].map((k) => p.boxes[k]);
    for (let i = 1; i < order.length; i++) assert.ok(order[i].y >= order[i - 1].y + order[i - 1].h - 8, `ข้อความที่ ${i} ทับกัน`);
  }
});

test("ลายเซ็นวาดตามสัดส่วนภาพ · ไม่มีภาพเว้นช่องไว้", () => {
  const t = awardTemplate();
  t.blocks.push({ ...t.blocks[1], id: "g1", kind: "sign", text: "", x: 200, y: 410, w: 100 });
  const has = page(award({}), { g1: { src: "s", w: 200, h: 80 } }, t);
  assert.deepEqual(has.items.filter((i) => i.block === "g1").map((i) => [i.k, i.x, i.y, i.w, i.h]), [["image", 200, 410, 100, 40]]);
  const none = page(award({}), {}, t);
  assert.equal(none.items.filter((i) => i.block === "g1").length, 0);
  assert.ok(none.boxes.g1);
});

test("แยกแบบรางวัลออกจากแบบผู้ผ่านเกณฑ์ และเตือนข้อมูลที่ใช้กับแบบนั้นไม่ได้", () => {
  assert.ok(isAwardTemplate(awardTemplate()) && !isAwardTemplate(defaultTemplate()));
  assert.deepEqual(unknownVariables(awardTemplate()), []);
  const a = awardTemplate();
  a.blocks.find((b) => b.id === "body").text = "{ชั่วโมง}";
  assert.deepEqual(unknownVariables(a), ["ชั่วโมง"]);
  const d = defaultTemplate();
  d.blocks.find((b) => b.id === "body").text = "{เลขที่เกียรติบัตร}";
  assert.deepEqual(unknownVariables(d), ["เลขที่เกียรติบัตร"]);
});

test("คะแนนเท่ากันเกินจำนวนรางวัล: ให้ฝ่ายกิจการฯ เลือกเอง และหยุดเสนอเมื่ออนุมัติครบ", () => {
  const r = (id, classId, score, proposed = true) => ({ id, classId, grade: Number(classId[1]), score, proposed });
  const rows = [r("a", "m1-1", 100), r("b", "m1-1", 95), r("c", "m1-1", 95), r("d", "m1-1", 60, false), r("e", "m1-2", 90)];
  const st = (quota, done = []) => Object.fromEntries(proposalStates(rows, quota, (x) => done.includes(x.id)));
  assert.deepEqual(st({ scope: "class", count: 2 }), { a: "clear", b: "tied", c: "tied", e: "clear" });
  assert.deepEqual(st({ scope: "class", count: 3 }), { a: "clear", b: "clear", c: "clear", e: "clear" });
  assert.deepEqual(st({ scope: "class", count: 2 }, ["a", "b"]), { c: "filled", e: "clear" });
  assert.deepEqual(st({ scope: "class", count: 2 }, ["a"]), { b: "tied", c: "tied", e: "clear" });
  const over = (picked, quota, done = []) => overQuota(rows, picked, quota, (x) => done.includes(x.id));
  assert.deepEqual(over(["a", "b"], { scope: "class", count: 2 }), []);
  assert.deepEqual(over(["b", "c", "e"], { scope: "class", count: 2 }, ["a"]), ["ม.1/1 (3/2)"]);
  assert.deepEqual(over(["e"], { scope: "class", count: 2 }, ["a", "b", "c"]), []); // ห้องอื่นที่เกินอยู่แล้วไม่ต้องเตือนซ้ำ
  assert.deepEqual(over(["a", "e"], { scope: "grade", count: 1 }), ["ม.1 (2/1)"]);
  assert.deepEqual(over(["a", "e"], { scope: "school", count: 1 }), ["ทั้งโรงเรียน (2/1)"]);
});

test("ครูที่ปรึกษาร่วมของห้องเดียวกันนับเป็น 1 รางวัล", () => {
  const t = (id, rooms, gradeRank, proposed = true) => ({ id, rooms, grade: 1, score: 90, gradeRank, proposed });
  const rows = [t("a", ["m1-1"], 1), t("b", ["m1-1"], 1), t("c", ["m1-2"], 2, false)];
  const quota = { scope: "grade", count: 1 };
  assert.deepEqual([...proposalStates(rows, quota)], [["a", "clear"], ["b", "clear"]]);
  assert.deepEqual([...proposalStates(rows, quota, (x) => x.id === "a")], [["b", "clear"]]); // อนุมัติไปคนเดียว อีกคนยังรับร่วมได้
  assert.deepEqual(overQuota(rows, ["a", "b"], quota), []);
  assert.deepEqual(overQuota(rows, ["a", "c"], quota), ["ม.1 (2/1)"]);
});

test("คะแนนเท่ากันแต่เกณฑ์ตัดสินต่างกัน: ระบบเลือกได้เอง ไม่ต้องให้คนเลือก", () => {
  const r = (id, classRank) => ({ id, classId: "m1-1", grade: 1, score: 95, classRank, proposed: classRank === 1 });
  assert.deepEqual([...proposalStates([r("a", 1), r("b", 2)], { scope: "class", count: 1 })], [["a", "clear"]]);
});

test("ตารางส่งออก: ทุกแถวมีจำนวนช่องเท่าหัวตาราง และแสดงสถานะการอนุมัติ", () => {
  const base = { score: 90, rank: 1, gradeRank: 1, classRank: 1, grade: 1, proposed: true, out: null };
  const rows = {
    room: [{ ...base, id: "m1-1", name: "ม.1/1", students: 30, acts: 4, goodActs: 3, parts: { join: 90, steady: 75, full: 90, onTime: null } }],
    student: [{ ...base, id: "1", name: "ก", classId: "m1-1", number: 1, came: 3, acts: 4, parts: {} }, { ...base, id: "2", name: "ข", classId: "m1-1", number: 2, came: 0, acts: 1, parts: {}, rank: null, gradeRank: null, proposed: false, out: "few" }],
    advisor: [{ ...base, id: "t1", name: "ครู", rooms: ["m1-1"], parts: {} }],
    organizer: [],
  };
  const awards = [{ id: "s_student_1", kind: "student", classId: "m1-1", number: 1, name: "ก", title: "ด", certNo: "3/2569", score: 90, date: "2027-03-20", note: "" }];
  const sheets = awardSheets(rows, awards, "s");
  assert.deepEqual(sheets.map((s) => s.name), ["คะแนนห้อง", "นักเรียนดีเด่น", "ครูที่ปรึกษาดีเด่น", "อนุมัติแล้ว"]);
  for (const s of sheets) for (const r of s.rows) assert.equal(r.length, s.widths.length, s.name);
  assert.equal(sheets[1].rows[1].at(-1), "อนุมัติแล้ว เลขที่ 3/2569");
  assert.equal(sheets[1].rows[2].at(-1), OUT_LABEL.few);
  assert.equal(sheets[0].rows[1].at(-1), "ระบบเสนอ");
  assert.equal(rankOf(rows.student[1], "class"), 1);
  assert.match(rowNote("student", rows.student[0]), /ม.1\/1 เลขที่ 1 · มา 3\/4/);
  assert.equal(awardNote(awards[0]), "ม.1/1 เลขที่ 1");
});
