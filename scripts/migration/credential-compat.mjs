import bcrypt from "bcryptjs";

// Migration-stage verifier only. Not wired into live login or Supabase Auth.
const BCRYPT_HASH = /^\$2[ab]\$\d\d\$[./A-Za-z0-9]{53}$/;

export async function verifyLegacyBcrypt(secret, hash, { allowLegacyTruncation = false } = {}) {
  if (typeof secret !== "string" || typeof hash !== "string" || !BCRYPT_HASH.test(hash)) return false;
  // bcrypt silently truncates after 72 UTF-8 bytes; reject rather than accept a shared prefix.
  if (!allowLegacyTruncation && Buffer.byteLength(secret, "utf8") > 72) return false;
  try {
    return await bcrypt.compare(secret, hash);
  } catch {
    return false;
  }
}

export async function verifyLegacyAccountPin(pin, pepper, hash) {
  if (!/^\d{4,6}$/.test(pin) || typeof pepper !== "string" || !pepper) return false;
  // Existing Supabase Auth may have truncated a long server-owned pepper.
  return verifyLegacyBcrypt(`pin:${pin}:${pepper}`, hash, { allowLegacyTruncation: true });
}

export async function verifyLegacyShiftPin(pin, hash) {
  if (!/^\d{4,6}$/.test(pin)) return false;
  return verifyLegacyBcrypt(pin, hash);
}
