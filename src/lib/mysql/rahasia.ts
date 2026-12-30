// Pengganti Supabase Vault: enkripsi AES-256-GCM di aplikasi. Kunci 32 byte (base64) di MATOER_KUNCI_RAHASIA.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";

function kunci() {
  const k = Buffer.from(process.env.MATOER_KUNCI_RAHASIA ?? "", "base64");
  if (k.length !== 32) throw new Error("MATOER_KUNCI_RAHASIA belum diatur (32 byte base64)");
  return k;
}
export function enkripsi(teks: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", kunci(), iv);
  const isi = Buffer.concat([c.update(teks, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), isi]).toString("base64");
}
export function dekripsi(sandi: string) {
  const b = Buffer.from(sandi, "base64");
  const d = createDecipheriv("aes-256-gcm", kunci(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
/** vault.create_secret */
export async function buatRahasia(c: PoolConnection, nilai: string, nama: string, ket: string | null) {
  const id = randomUUID();
  await c.query("INSERT INTO rahasia_app (id, nama, keterangan, sandi) VALUES (?, ?, ?, ?)", [id, nama, ket, enkripsi(nilai)]);
  return id;
}
/** vault.update_secret */
export async function ubahRahasia(c: PoolConnection, id: string, nilai: string) {
  await c.query("UPDATE rahasia_app SET sandi = ?, diubah_at = UTC_TIMESTAMP(6) WHERE id = ?", [enkripsi(nilai), id]);
}
/** vault.decrypted_secrets */
export async function bacaRahasia(c: PoolConnection, id: string | null | undefined) {
  if (!id) return null;
  const [r] = await c.query<RowDataPacket[]>("SELECT sandi FROM rahasia_app WHERE id = ?", [id]);
  return r[0] ? dekripsi(r[0].sandi as string) : null;
}
