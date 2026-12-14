import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { verifyLegacyBcrypt, verifyLegacyAccountPin, verifyLegacyShiftPin } from "../credential-compat.mjs";

// libcrypt's $2a$ is independent from bcryptjs, matching PostgreSQL pgcrypto's bf format.
function externalHash(value) {
  const code = "import crypt,sys; salt=crypt.mksalt(crypt.METHOD_BLOWFISH).replace('$2b$','$2a$'); print(crypt.crypt(sys.argv[1],salt))";
  return execFileSync("python3", ["-W", "ignore::DeprecationWarning", "-c", code, value], { encoding: "utf8" }).trim();
}

test("legacy $2a$ password hash verifies across implementations and rejects wrong password", async () => {
  const hash = externalHash("Sandi-Uji-2026");
  assert.match(hash, /^\$2a\$/);
  assert.equal(await verifyLegacyBcrypt("Sandi-Uji-2026", hash), true);
  assert.equal(await verifyLegacyBcrypt("Sandi-Uji-2027", hash), false);
  assert.equal(await verifyLegacyBcrypt("Sandi-Uji-2026", "bad hash"), false);
});

test("account PIN requires server pepper while shift PIN hashes raw PIN", async () => {
  const account = externalHash("pin:2468:synthetic-pepper");
  const shift = externalHash("2468");
  assert.equal(await verifyLegacyAccountPin("2468", "synthetic-pepper", account), true);
  assert.equal(await verifyLegacyAccountPin("2468", "wrong-pepper", account), false);
  assert.equal(await verifyLegacyAccountPin("2468", "synthetic-pepper", shift), false);
  assert.equal(await verifyLegacyShiftPin("2468", shift), true);
  assert.equal(await verifyLegacyShiftPin("2468", account), false);
  assert.equal(await verifyLegacyShiftPin("24", shift), false);
  const longPepper = "p".repeat(100);
  const longAccount = externalHash(`pin:2468:${longPepper}`);
  assert.equal(await verifyLegacyAccountPin("2468", longPepper, longAccount), true);
  assert.equal(await verifyLegacyAccountPin("2469", longPepper, longAccount), false);
});

test("long UTF-8 secret is rejected before bcrypt's 72-byte truncation", async () => {
  const prefix = "a".repeat(72);
  const hash = externalHash(prefix);
  assert.equal(await verifyLegacyBcrypt(prefix, hash), true);
  assert.equal(await verifyLegacyBcrypt(prefix + "b", hash), false);
  assert.equal(await verifyLegacyBcrypt("é".repeat(37), hash), false);
});
