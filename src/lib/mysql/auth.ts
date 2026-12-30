// M1: pengganti Supabase Auth di MySQL (tabel akun/sesi_login/kode_otp/percobaan_login).
// - Password & PIN lama tetap berlaku: hash bcrypt disalin dari auth.users apa adanya.
// - PIN = password "pin:<PIN>:<PIN_PEPPER>" (sama dengan alur sekarang di actions.ts/pos-actions.ts).
// - Token sesi acak 32 byte; DB hanya menyimpan SHA-256-nya.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import type { RowDataPacket } from "mysql2/promise";
import { ambilPool } from "./db";

const UMUR_SESI_HARI = Number(process.env.SESI_HARI ?? 30);
const BATAS_GAGAL_EMAIL = 5; // per 15 menit
const BATAS_GAGAL_IP = 30; // per 15 menit
const BIAYA_BCRYPT = 10; // sama dengan GoTrue

export class GalatAuth extends Error {
  constructor(public kode: "kredensial_salah" | "email_belum_konfirmasi" | "diblokir" | "terlalu_banyak" | "sesi_tidak_valid" | "otp_salah", pesan: string) { super(pesan); }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const normalEmail = (e: string) => e.trim().toLowerCase();

async function terlaluBanyak(kunci: string, batas: number) {
  const [r] = await ambilPool().query<RowDataPacket[]>("SELECT COUNT(*) n FROM percobaan_login WHERE kunci = ? AND NOT berhasil AND waktu > UTC_TIMESTAMP(6) - INTERVAL 15 MINUTE", [kunci]);
  return Number(r[0].n) >= batas;
}
async function catat(kunci: string, berhasil: boolean) {
  await ambilPool().query("INSERT INTO percobaan_login (kunci, berhasil) VALUES (?, ?)", [kunci, berhasil]);
}

export type HasilMasuk = { token: string; akunId: string; kedaluwarsa: string };

/** Setara supabase.auth.signInWithPassword. */
export async function masuk(email: string, password: string, info: { ip?: string; userAgent?: string } = {}): Promise<HasilMasuk> {
  const e = normalEmail(email);
  const kE = `email:${e}`, kI = `ip:${info.ip ?? "-"}`;
  if ((await terlaluBanyak(kE, BATAS_GAGAL_EMAIL)) || (info.ip && (await terlaluBanyak(kI, BATAS_GAGAL_IP)))) throw new GalatAuth("terlalu_banyak", "Terlalu banyak percobaan. Coba lagi 15 menit lagi.");
  const [rows] = await ambilPool().query<RowDataPacket[]>("SELECT id, encrypted_password, email_confirmed_at, banned_until, deleted_at FROM akun WHERE email = ? LIMIT 1", [e]);
  const a = rows[0];
  // bandingkan selalu (juga saat akun tidak ada) agar waktu respons tidak membocorkan email terdaftar
  const hash = a?.encrypted_password || "$2b$10$1IWahW3XurO5pto/6D015ebUup6Lyc5243LVMNREOh6A6dEdZN8K6";
  const cocok = await bcrypt.compare(password, hash);
  if (!a || !cocok || a.deleted_at) {
    await catat(kE, false); if (info.ip) await catat(kI, false);
    throw new GalatAuth("kredensial_salah", "Invalid login credentials");
  }
  if (!a.email_confirmed_at) throw new GalatAuth("email_belum_konfirmasi", "Email not confirmed");
  if (a.banned_until && new Date(a.banned_until + "Z") > new Date()) throw new GalatAuth("diblokir", "User is banned");
  await catat(kE, true);
  const token = randomBytes(32).toString("base64url");
  const kedaluwarsa = new Date(Date.now() + UMUR_SESI_HARI * 864e5).toISOString().replace("T", " ").replace("Z", "");
  await ambilPool().query("INSERT INTO sesi_login (id, akun_id, token_hash, kedaluwarsa_at, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?)", [randomUUID(), a.id, sha256(token), kedaluwarsa, info.userAgent?.slice(0, 255) ?? null, info.ip ?? null]);
  await ambilPool().query("UPDATE akun SET last_sign_in_at = UTC_TIMESTAMP(6) WHERE id = ?", [a.id]);
  return { token, akunId: a.id, kedaluwarsa };
}

/** Login PIN kasir/barista: format password sama dengan sekarang. */
export function masukPin(email: string, pin: string, pepper = process.env.PIN_PEPPER, info?: { ip?: string; userAgent?: string }) {
  if (!pepper) throw new Error("PIN_PEPPER belum diatur");
  return masuk(email, `pin:${pin}:${pepper}`, info);
}

/** Setara supabase.auth.getUser: id akun bila token sah. Perpanjang otomatis (sliding) bila sudah > 1 jam. */
export async function cekSesi(token: string | undefined | null): Promise<string | null> {
  if (!token) return null;
  const [rows] = await ambilPool().query<RowDataPacket[]>(
    "SELECT s.id, s.akun_id, s.terakhir_at < UTC_TIMESTAMP(6) - INTERVAL 1 HOUR AS basi FROM sesi_login s JOIN akun a ON a.id = s.akun_id WHERE s.token_hash = ? AND s.dicabut_at IS NULL AND s.kedaluwarsa_at > UTC_TIMESTAMP(6) AND a.deleted_at IS NULL AND (a.banned_until IS NULL OR a.banned_until < UTC_TIMESTAMP(6)) LIMIT 1",
    [sha256(token)],
  );
  const s = rows[0];
  if (!s) return null;
  if (Number(s.basi)) await ambilPool().query(`UPDATE sesi_login SET terakhir_at = UTC_TIMESTAMP(6), kedaluwarsa_at = UTC_TIMESTAMP(6) + INTERVAL ${UMUR_SESI_HARI} DAY WHERE id = ?`, [s.id]);
  return s.akun_id as string;
}

/** Setara signOut: cabut sesi ini (atau semua sesi akun). */
export async function keluar(token: string, semua = false) {
  const h = sha256(token);
  if (semua) await ambilPool().query("UPDATE sesi_login SET dicabut_at = UTC_TIMESTAMP(6) WHERE akun_id = (SELECT akun_id FROM (SELECT akun_id FROM sesi_login WHERE token_hash = ?) x) AND dicabut_at IS NULL", [h]);
  else await ambilPool().query("UPDATE sesi_login SET dicabut_at = UTC_TIMESTAMP(6) WHERE token_hash = ? AND dicabut_at IS NULL", [h]);
}

/** Setara updateUser({password}). Sesi lain dicabut agar perangkat lama harus login ulang. */
export async function gantiPassword(akunId: string, baru: string, kecualiToken?: string) {
  if (baru.length < 6) throw new Error("Password minimal 6 karakter");
  const hash = await bcrypt.hash(baru, BIAYA_BCRYPT);
  await ambilPool().query("UPDATE akun SET encrypted_password = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [hash, akunId]);
  await ambilPool().query("UPDATE sesi_login SET dicabut_at = UTC_TIMESTAMP(6) WHERE akun_id = ? AND dicabut_at IS NULL AND token_hash <> ?", [akunId, kecualiToken ? sha256(kecualiToken) : ""]);
}

/** Buat akun baru (pengganti auth.admin.createUser / insert ke auth.users di RPC buat_pengguna & daftar_akun). */
export async function buatAkun(p: { id?: string; email: string; password: string; nama?: string; konfirmasi?: boolean }) {
  const id = p.id ?? randomUUID();
  await ambilPool().query(
    "INSERT INTO akun (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) VALUES (?, ?, ?, ?, ?, ?)",
    [id, normalEmail(p.email), await bcrypt.hash(p.password, BIAYA_BCRYPT), p.konfirmasi === false ? null : new Date().toISOString().replace("T", " ").replace("Z", ""), JSON.stringify({ nama: p.nama ?? null }), JSON.stringify({ provider: "email", providers: ["email"] })],
  );
  return id;
}

/** Kode OTP 6 digit (dikirim pemanggil lewat email Brevo). Kode lama jenis sama dibatalkan. */
export async function buatOtp(email: string, jenis: "recovery" | "email" | "signup"): Promise<string | null> {
  const [rows] = await ambilPool().query<RowDataPacket[]>("SELECT id FROM akun WHERE email = ? AND deleted_at IS NULL", [normalEmail(email)]);
  if (!rows[0]) return null; // pemanggil tetap menampilkan pesan netral
  const kode = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await ambilPool().query("UPDATE kode_otp SET dipakai_at = UTC_TIMESTAMP(6) WHERE akun_id = ? AND jenis = ? AND dipakai_at IS NULL", [rows[0].id, jenis]);
  await ambilPool().query("INSERT INTO kode_otp (id, akun_id, jenis, kode_hash, kedaluwarsa_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(6) + INTERVAL 10 MINUTE)", [randomUUID(), rows[0].id, jenis, sha256(kode)]);
  return kode;
}

/** Setara verifyOtp: sekali pakai, maks 5 percobaan, 10 menit. Berhasil → sesi baru. */
export async function verifikasiOtp(email: string, kode: string, jenis: "recovery" | "email" | "signup", info?: { ip?: string; userAgent?: string }): Promise<HasilMasuk> {
  const [rows] = await ambilPool().query<RowDataPacket[]>(
    "SELECT o.id, o.akun_id, o.kode_hash FROM kode_otp o JOIN akun a ON a.id = o.akun_id WHERE a.email = ? AND o.jenis = ? AND o.dipakai_at IS NULL AND o.kedaluwarsa_at > UTC_TIMESTAMP(6) AND o.percobaan < 5 ORDER BY o.dibuat_at DESC LIMIT 1",
    [normalEmail(email), jenis],
  );
  const o = rows[0];
  const ok = o && timingSafeEqual(Buffer.from(o.kode_hash), Buffer.from(sha256(kode.trim())));
  if (!o || !ok) {
    if (o) await ambilPool().query("UPDATE kode_otp SET percobaan = percobaan + 1 WHERE id = ?", [o.id]);
    throw new GalatAuth("otp_salah", "Token has expired or is invalid");
  }
  await ambilPool().query("UPDATE kode_otp SET dipakai_at = UTC_TIMESTAMP(6) WHERE id = ?", [o.id]);
  if (jenis !== "recovery") await ambilPool().query("UPDATE akun SET email_confirmed_at = COALESCE(email_confirmed_at, UTC_TIMESTAMP(6)) WHERE id = ?", [o.akun_id]);
  const token = randomBytes(32).toString("base64url");
  const kedaluwarsa = new Date(Date.now() + UMUR_SESI_HARI * 864e5).toISOString().replace("T", " ").replace("Z", "");
  await ambilPool().query("INSERT INTO sesi_login (id, akun_id, token_hash, kedaluwarsa_at, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?)", [randomUUID(), o.akun_id, sha256(token), kedaluwarsa, info?.userAgent?.slice(0, 255) ?? null, info?.ip ?? null]);
  return { token, akunId: o.akun_id, kedaluwarsa };
}
