// แก้ไข/คัดลอกกิจกรรมเดิมในฟอร์ม (web/src/lib/activityForm.js)
import test from "node:test";
import assert from "node:assert/strict";
import { copyOfForm, formOfActivity, isEnded, keepOpenOptions, replaceMissingGroups } from "../src/lib/activityForm.js";

const spec = { all: false, grades: [], classes: ["m1-1"], students: [], groups: ["g1", "g2"] };
const act = {
  name: "อบรม", type: "อบรมคุณธรรม", semesterId: "2568-2",
  start: Date.parse("2026-01-10T08:30:00+07:00"), end: Date.parse("2026-01-10T11:30:00+07:00"),
  hours: 3, points: null, owners: ["t1", "t2"], location: { lat: 19.4, lng: 100.1, name: "หอประชุม" }, radiusM: 40, modes: ["A", "D"],
  windows: { openBeforeMin: 20, extendInMin: 15, extendOutMin: 30 }, targets: ["m1-1", "m2-1"], targetStudents: ["10009"],
  targetGroupNames: { g1: "นักกีฬา", g2: "สภานักเรียน" }, status: "closed", noPhones: true, kioskSpare: 0,
};

test("แก้ไข: ฟอร์มได้ค่าเดิมครบ รวมค่า 0 และวันเวลาไทย", () => {
  const f = formOfActivity(act, spec, { windows: { openBeforeMin: 30, onTimeMin: 10 } });
  assert.deepEqual([f.date, f.startTime, f.endTime], ["2026-01-10", "08:30", "11:30"]);
  assert.deepEqual(f.windows, { openBeforeMin: 20, onTimeMin: 10, extendInMin: 15, extendOutMin: 30 });
  assert.deepEqual([f.status, f.points, f.kioskSpare, f.noPhones, f.locationName], ["closed", "", 0, true, "หอประชุม"]);
  assert.ok(isEnded(act) && isEnded({ status: "cancelled" }) && !isEnded({ status: "published" }) && !isEnded(null));
});

test("คัดลอก: วันที่ว่างให้เลือกใหม่ เป็นฉบับร่างของภาคเรียนปัจจุบัน และไม่แตะกิจกรรมเดิม", () => {
  const form = formOfActivity(act, spec);
  const { form: c, droppedOwners } = copyOfForm(form, { semesterId: "2569-1", ownerIds: ["t2", "t3"] });
  assert.deepEqual([c.date, c.startTime, c.endTime, c.status, c.semesterId], ["", "08:30", "11:30", "draft", "2569-1"]);
  assert.deepEqual([c.name, c.hours, c.radiusM, c.modes], ["อบรม", 3, 40, ["A", "D"]]);
  assert.deepEqual([c.windows.openBeforeMin, c.windows.extendInMin, c.windows.extendOutMin], [20, 0, 0]);
  assert.deepEqual([c.owners, droppedOwners], [["t2"], ["t1"]]);
  assert.deepEqual([form.date, form.owners, act.owners], ["2026-01-10", ["t1", "t2"], ["t1", "t2"]]);
  assert.equal(copyOfForm(form, { semesterId: "", ownerIds: [] }).form.semesterId, "2568-2");
});

test("ใช้คิดชั่วโมงสาธารณประโยชน์: กิจกรรมเดิมที่ไม่เคยตั้งไว้ = ใช้ · กิจกรรมซ่อมคัดลอกข้ามภาคเรียนต้องเลือกกิจกรรมที่ซ่อมใหม่", () => {
  assert.deepEqual([formOfActivity(act, spec).countsHours, formOfActivity({ ...act, countsHours: false }, spec).countsHours], [true, false]);
  const form = formOfActivity({ ...act, isRemedial: true, remedialFor: "old" }, spec);
  assert.equal(form.remedialFor, "old");
  assert.equal(copyOfForm(form, { semesterId: "2568-2", ownerIds: [] }).form.remedialFor, "old");
  assert.equal(copyOfForm(form, { semesterId: "2569-1", ownerIds: [] }).form.remedialFor, "");
});

test("กลุ่มที่ถูกลบแล้ว ใช้ห้องและรายชื่อเดิมแทน กลุ่มที่ยังอยู่คงไว้", () => {
  assert.deepEqual(replaceMissingGroups(spec, act, ["g1", "g2"]), { spec, missing: [] });
  assert.deepEqual(replaceMissingGroups(spec, act, ["g1"]), {
    spec: { all: false, grades: [], classes: ["m1-1", "m2-1"], students: ["10009"], groups: ["g1"] },
    missing: ["สภานักเรียน"],
  });
});

test("ตัวเลือกเปิดไว้ถึงเมื่อไร นับวันตามเวลาไทย", () => {
  const o = keepOpenOptions(Date.parse("2026-12-28T00:30:00+07:00"));
  assert.deepEqual(o.map((x) => x.value), ["0", "1", "3", "7"]);
  assert.match(o[0].label, /สิ้นวันนี้ \(28 ธ\.ค\./);
  assert.match(o[2].label, /อีก 3 วัน \(31 ธ\.ค\./);
});
