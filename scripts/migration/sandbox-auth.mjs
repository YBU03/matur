import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { canUseSession } from "./authz.mjs";
import { verifyLegacyBcrypt } from "./credential-compat.mjs";

// Isolated service contract. Repository methods must be backed by SQL transactions.
// Never import this from a production route before the MySQL backend is complete.
export function createSandboxAuth({ repository, otpKey, now = () => new Date() }) {
  if (!repository || !Buffer.isBuffer(otpKey) || otpKey.length < 32) throw new Error("Sandbox Auth needs a repository and 32-byte OTP key");
  const tokenHash = (token) => createHash("sha256").update(token).digest("hex");
  const codeHash = (id, code) => createHmac("sha256", otpKey).update(`${id}:${code}`).digest("hex");

  async function issueSession(userId) {
    const user = await repository.getUser(userId);
    if (user?.status !== "aktif") return null;
    const token = randomBytes(32).toString("base64url");
    const createdAt = now().toISOString();
    const expiresAt = new Date(Date.parse(createdAt) + 12 * 60 * 60 * 1000).toISOString();
    await repository.createSession({ id: randomUUID(), userId, tokenHash: tokenHash(token), createdAt, expiresAt, revokedAt: null });
    return { token, expiresAt };
  }

  async function loginWithPassword(email, password) {
    if (typeof email !== "string" || typeof password !== "string") return null;
    const normalized = email.trim().toLowerCase();
    if (!normalized || normalized.endsWith("@pin.matur.id")) return null;
    const user = await repository.getUserByEmail(normalized);
    if (user?.status !== "aktif" || user.passwordScheme !== "bcrypt-pg") return null;
    if (!(await verifyLegacyBcrypt(password, user.passwordHash))) return null;
    return issueSession(user.id);
  }

  async function inspectSession(token) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const session = await repository.findSessionByHash(tokenHash(token));
    if (!session) return null;
    const user = await repository.getUser(session.userId);
    return canUseSession({ user, session, now: now().toISOString() }) ? { user, session } : null;
  }

  async function revokeSession(token) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
    return repository.revokeSessionByHash(tokenHash(token), now().toISOString());
  }

  async function issueOtp(userId, purpose = "login") {
    if (!["login", "reset"].includes(purpose)) return null;
    const user = await repository.getUser(userId);
    if (user?.status !== "aktif") return null;
    const id = randomUUID();
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const createdAt = now().toISOString();
    const expiresAt = new Date(Date.parse(createdAt) + 10 * 60 * 1000).toISOString();
    await repository.createOtp({ id, userId, purpose, codeHash: codeHash(id, code), createdAt, expiresAt, attempts: 0, consumedAt: null });
    return { id, code, expiresAt }; // Caller must send code through an approved channel; never log/store plaintext.
  }

  async function redeemOtp(userId, challengeId, code, purpose = "login") {
    if (typeof code !== "string" || !/^\d{6}$/.test(code) || !/^[0-9a-f-]{36}$/.test(challengeId ?? "")) return false;
    if (!["login", "reset"].includes(purpose)) return false;
    const user = await repository.getUser(userId);
    if (user?.status !== "aktif") return false;
    // consumeOtp must lock the challenge row and atomically check attempts,
    // expiry, purpose, user, hash, and consumed_at before updating it.
    const consumed = await repository.consumeOtp({ userId, challengeId, purpose, codeHash: codeHash(challengeId, code), now: now().toISOString() });
    if (!consumed) return false;
    return purpose === "login" ? issueSession(userId) : true;
  }

  return { loginWithPassword, inspectSession, revokeSession, issueOtp, redeemOtp };
}
