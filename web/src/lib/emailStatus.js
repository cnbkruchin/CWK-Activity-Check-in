/**
 * สถานะการยืนยันอีเมลของบัญชี (ไม่พึ่ง Firebase จึงทดสอบได้)
 * ครู: อีเมลเข้าสู่ระบบ · นักเรียน: อีเมลส่วนตัว (ผูกได้หลังยืนยันเท่านั้น) ถ้าไม่มีใช้อีเมลโรงเรียน
 */
export function emailInfo(kind, d) {
  const seen = d?.verifiedEmails ?? [];
  const row = (key, label, address, verified = seen.includes(address)) => ({ key, label, address, verified: !!address && verified });
  const rows =
    kind === "teacher"
      ? [row("login", "อีเมลเข้าสู่ระบบ", d?.email ?? "")]
      : [row("school", "อีเมลโรงเรียน", d?.schoolEmail ?? ""), row("personal", "อีเมลส่วนตัว", d?.personalEmail ?? "", true)];
  const pending = d?.emailPending?.address ?? "";
  const status = rows.some((r) => r.verified) ? "verified" : pending ? "pending" : rows.some((r) => r.address) ? "unverified" : "none";
  return { rows, pending, status };
}

/** ข้อความและสี: แดง = ต้องทำ · ส้ม = รอกดลิงก์ · เขียว = เรียบร้อย */
export const EMAIL_STATUS = {
  none: { text: "ยังไม่มีอีเมล", short: "ยังไม่มีอีเมล", tone: "bad", mark: "!" },
  unverified: { text: "ยังไม่ยืนยันอีเมล", short: "ยังไม่ยืนยัน", tone: "bad", mark: "!" },
  pending: { text: "รอกดลิงก์ยืนยันในอีเมล", short: "รอยืนยัน", tone: "warn", mark: "…" },
  verified: { text: "ยืนยันอีเมลแล้ว", short: "ยืนยันแล้ว", tone: "ok", mark: "✓" },
};
