import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../src/lib/firebase";
import { IdentityError, mailErrorText, passwordUpdatedAt, sendPasswordResetMail } from "../../src/lib/identity";
import { newTempPassword, unknownPassword } from "../../src/lib/tempPassword";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const refused = (message: string) => reply(400, { error: { message } });
const fetchMock = vi.fn();
const sent = (i: number) => {
  const [url, init] = fetchMock.mock.calls[i] as [string, { headers: Record<string, string>; body: string }];
  return { url, headers: init.headers, body: JSON.parse(init.body) };
};

beforeEach(() => {
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("รหัสผ่านชั่วคราว", () => {
  it("ตัวอักษร 5 ตัว ขีด ตัวเลข 5 ตัว ไม่มีตัวที่อ่านสับสน และไม่ซ้ำกัน", () => {
    const list = Array.from({ length: 2000 }, newTempPassword);
    for (const p of list) expect(p).toMatch(/^[a-hjkmnp-z]{5}-[2-9]{5}$/);
    expect(new Set(list).size).toBe(list.length);
    expect(unknownPassword()).toHaveLength(40);
  });
});

describe("ให้ Firebase ส่งอีเมลตั้งรหัสผ่านใหม่", () => {
  it("ขออีเมลภาษาไทย พร้อมลิงก์กลับเข้าแอป", async () => {
    fetchMock.mockResolvedValueOnce(reply(200, {}));
    await sendPasswordResetMail("kru@demo-cwk.test", "https://demo.web.app/login");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sent(0).url).toMatch(/accounts:sendOobCode$/);
    expect(sent(0).headers["X-Firebase-Locale"]).toBe("th");
    // ไม่ขอ returnOobLink: ถ้าขอ Firebase จะคืนลิงก์มาแทนการส่งอีเมล
    expect(sent(0).body).toEqual({ requestType: "PASSWORD_RESET", email: "kru@demo-cwk.test", continueUrl: "https://demo.web.app/login" });
  });

  it("โดเมนของแอปยังไม่ได้รับอนุญาต → ส่งใหม่โดยไม่มีลิงก์กลับ · ข้อผิดพลาดอื่นไม่ส่งซ้ำ", async () => {
    fetchMock.mockResolvedValueOnce(refused("UNAUTHORIZED_DOMAIN : Domain not allowlisted by project")).mockResolvedValueOnce(reply(200, {}));
    await sendPasswordResetMail("kru@demo-cwk.test", "https://x.example/login");
    expect(sent(1).body).toEqual({ requestType: "PASSWORD_RESET", email: "kru@demo-cwk.test" });

    fetchMock.mockReset().mockResolvedValueOnce(refused("QUOTA_EXCEEDED : Exceeded daily quota for password reset."));
    await expect(sendPasswordResetMail("kru@demo-cwk.test", "https://x.example/login")).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("บอกสาเหตุเป็นภาษาไทย", () => {
    expect(mailErrorText(new IdentityError("RESET_PASSWORD_EXCEED_LIMIT"))).toMatch(/ครบจำนวน/);
    expect(mailErrorText(new IdentityError("TOO_MANY_ATTEMPTS_TRY_LATER"))).toMatch(/ครบจำนวน/);
    expect(mailErrorText(new IdentityError("OPERATION_NOT_ALLOWED"))).toMatch(/ยังไม่ได้เปิด/);
    expect(mailErrorText(new Error("fetch failed"))).toBe("ส่งอีเมลไม่สำเร็จ");
  });

  it("อ่านเวลาที่ตั้งรหัสผ่านล่าสุด (Google ส่งเป็นตัวเลขหรือข้อความ)", async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { users: [{ passwordUpdatedAt: "1767000000000" }] })).mockResolvedValueOnce(reply(200, {}));
    expect(await passwordUpdatedAt("u1")).toBe(1767000000000);
    expect(await passwordUpdatedAt("u2")).toBeNull();
  });
});
