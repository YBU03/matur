import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { createSandboxAuth } from "../sandbox-auth.mjs";

function fixture() {
  let clock = new Date("2026-12-14T03:00:00.000Z");
  const user = { id: "u1", email: "demo@example.invalid", status: "aktif", passwordScheme: "bcrypt-pg", passwordHash: bcrypt.hashSync("Sandi-Uji-2026", 4) };
  const sessions = new Map();
  const challenges = new Map();
  const repository = {
    async getUser(id) { return id === user.id ? { ...user } : null; },
    async getUserByEmail(email) { return email === user.email ? { ...user } : null; },
    async createSession(session) { sessions.set(session.tokenHash, { ...session }); },
    async findSessionByHash(hash) { return sessions.get(hash) ?? null; },
    async revokeSessionByHash(hash, time) {
      const session = sessions.get(hash);
      if (!session || session.revokedAt) return false;
      session.revokedAt = time;
      return true;
    },
    async createOtp(challenge) { challenges.set(challenge.id, { ...challenge }); },
    async consumeOtp({ userId, challengeId, purpose, codeHash, now }) {
      const challenge = challenges.get(challengeId);
      if (!challenge || challenge.userId !== userId || challenge.purpose !== purpose || challenge.consumedAt || challenge.attempts >= 5 || now >= challenge.expiresAt) return false;
      if (codeHash !== challenge.codeHash) { challenge.attempts += 1; return false; }
      challenge.consumedAt = now;
      return true;
    },
  };
  const auth = createSandboxAuth({ repository, otpKey: randomBytes(32), now: () => clock });
  return { auth, user, sessions, challenges, advance: (ms) => { clock = new Date(clock.getTime() + ms); } };
}

test("password login stores only a hashed random session token and logout revokes it", async () => {
  const f = fixture();
  assert.equal(await f.auth.loginWithPassword(f.user.email, "wrong"), null);
  assert.equal(f.sessions.size, 0);
  const issued = await f.auth.loginWithPassword(f.user.email.toUpperCase(), "Sandi-Uji-2026");
  assert.match(issued.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(f.sessions.size, 1);
  assert.equal([...f.sessions.values()][0].tokenHash === issued.token, false);
  assert.equal((await f.auth.inspectSession(issued.token))?.user.id, f.user.id);
  assert.equal(await f.auth.revokeSession(issued.token), true);
  assert.equal(await f.auth.inspectSession(issued.token), null);
  assert.equal(await f.auth.revokeSession(issued.token), false);
});

test("disabled account and expired session fail even with valid token", async () => {
  const f = fixture();
  const issued = await f.auth.loginWithPassword(f.user.email, "Sandi-Uji-2026");
  f.user.status = "nonaktif";
  assert.equal(await f.auth.inspectSession(issued.token), null);
  assert.equal(await f.auth.loginWithPassword(f.user.email, "Sandi-Uji-2026"), null);
  f.user.status = "aktif";
  f.advance(12 * 60 * 60 * 1000);
  assert.equal(await f.auth.inspectSession(issued.token), null);
});

test("OTP is purpose-bound, one use, 10-minute expiry, and has five attempts", async () => {
  const f = fixture();
  const otp = await f.auth.issueOtp(f.user.id);
  assert.equal(otp.code.length, 6);
  assert.equal(f.challenges.get(otp.id).code, undefined);
  assert.equal(await f.auth.redeemOtp(f.user.id, otp.id, otp.code, "reset"), false);
  assert.equal(await f.auth.redeemOtp(f.user.id, otp.id, "000000" === otp.code ? "111111" : "000000"), false);
  const result = await f.auth.redeemOtp(f.user.id, otp.id, otp.code);
  assert.match(result.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await f.auth.redeemOtp(f.user.id, otp.id, otp.code), false);
  const locked = await f.auth.issueOtp(f.user.id);
  const wrong = "000000" === locked.code ? "111111" : "000000";
  for (let i = 0; i < 5; i++) assert.equal(await f.auth.redeemOtp(f.user.id, locked.id, wrong), false);
  assert.equal(await f.auth.redeemOtp(f.user.id, locked.id, locked.code), false);
  const expired = await f.auth.issueOtp(f.user.id);
  f.advance(10 * 60 * 1000);
  assert.equal(await f.auth.redeemOtp(f.user.id, expired.id, expired.code), false);
});

test("disabled user cannot issue or redeem OTP", async () => {
  const f = fixture();
  const otp = await f.auth.issueOtp(f.user.id);
  f.user.status = "nonaktif";
  assert.equal(await f.auth.issueOtp(f.user.id), null);
  assert.equal(await f.auth.redeemOtp(f.user.id, otp.id, otp.code), false);
});

test("reset OTP cannot create a login session", async () => {
  const f = fixture();
  const otp = await f.auth.issueOtp(f.user.id, "reset");
  assert.equal(await f.auth.redeemOtp(f.user.id, otp.id, otp.code, "login"), false);
  assert.equal(await f.auth.redeemOtp(f.user.id, otp.id, otp.code, "reset"), true);
  assert.equal(f.sessions.size, 0);
});
