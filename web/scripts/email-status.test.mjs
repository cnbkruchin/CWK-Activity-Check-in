// สถานะการยืนยันอีเมลข้างชื่อผู้ใช้ (web/src/lib/emailStatus.js)
import test from "node:test";
import assert from "node:assert/strict";
import { EMAIL_STATUS, emailInfo } from "../src/lib/emailStatus.js";

const status = (kind, d) => emailInfo(kind, d).status;

test("นักเรียน: ไม่มีอีเมล → รอกดลิงก์ → ยืนยันแล้ว", () => {
  assert.equal(status("student", { schoolEmail: null, personalEmail: null }), "none");
  assert.equal(status("student", null), "none");
  assert.equal(status("student", { emailPending: { address: "a@b.c" } }), "pending");
  assert.equal(status("student", { schoolEmail: "s@b.c" }), "unverified");
  assert.equal(status("student", { schoolEmail: "s@b.c", verifiedEmails: ["s@b.c"] }), "verified");
  // Gmail ที่ผูกไว้ก่อนมีระบบนี้ ยืนยันผ่าน Google มาแล้ว
  assert.equal(status("student", { schoolEmail: "s@b.c", personalEmail: "me@b.c" }), "verified");
});

test("ครู: ผู้ดูแลระบบเปลี่ยนอีเมลให้ ต้องยืนยันใหม่ · กำลังเปลี่ยนเองยังถือว่าอีเมลเดิมยืนยันแล้ว", () => {
  assert.equal(status("teacher", { email: "t@b.c" }), "unverified");
  assert.equal(status("teacher", { email: "t@b.c", verifiedEmails: ["t@b.c"] }), "verified");
  assert.equal(status("teacher", { email: "new@b.c", verifiedEmails: ["t@b.c"] }), "unverified");
  const changing = emailInfo("teacher", { email: "t@b.c", verifiedEmails: ["t@b.c"], emailPending: { address: "new@b.c" } });
  assert.deepEqual([changing.status, changing.pending], ["verified", "new@b.c"]);
});

test("ทุกสถานะมีข้อความและสี", () => {
  assert.deepEqual(Object.values(EMAIL_STATUS).map((s) => s.tone), ["bad", "bad", "warn", "ok"]);
  assert.ok(Object.values(EMAIL_STATUS).every((s) => s.text && s.short && s.mark));
});
