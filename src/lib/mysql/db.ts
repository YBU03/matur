// M1: koneksi MySQL untuk service backend (pengganti klien Supabase). Hanya dipakai di server.
// Setiap pemakaian koneksi menetapkan @uid (pengguna login) supaya filter akses (kebijakan.json) berlaku,
// dan zona waktu sesi UTC (kolom DATETIME(6) menyimpan UTC, sama seperti timestamptz).
import mysql, { type Pool, type PoolConnection } from "mysql2/promise";

let pool: Pool | null = null;

export function ambilPool(url = process.env.MYSQL_URL): Pool {
  if (pool) return pool;
  if (!url) throw new Error("MYSQL_URL belum diatur");
  pool = mysql.createPool({
    uri: url,
    connectionLimit: Number(process.env.MYSQL_POOL ?? 8),
    charset: "utf8mb4_0900_ai_ci", // wajib utf8mb4: tanpa ini emoji/kutip lengkung rusak (temuan gladi M6)
    timezone: "Z",
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
    decimalNumbers: false, // DECIMAL dikembalikan string agar presisi tidak hilang
    namedPlaceholders: true,
    // TLS: "wajib" = verifikasi sertifikat (produksi lintas jaringan); "sandbox" = sertifikat self-signed lokal; kosong = tanpa TLS (localhost)
    ssl: process.env.MYSQL_SSL === "wajib" ? { rejectUnauthorized: true } : process.env.MYSQL_SSL === "sandbox" ? { rejectUnauthorized: false } : undefined,
  });
  pool.on("connection", (c) => {
    c.query("SET time_zone = '+00:00', SESSION group_concat_max_len = 16777216");
  });
  return pool;
}

export async function tutupPool() {
  await pool?.end();
  pool = null;
}

/** Jalankan fn dengan koneksi ber-@uid. uid null = tamu tanpa login. @uid selalu direset sebelum koneksi kembali ke pool. */
export async function denganPengguna<T>(uid: string | null, fn: (c: PoolConnection) => Promise<T>): Promise<T> {
  const c = await ambilPool().getConnection();
  try {
    await c.query("SET @uid = ?", [uid]);
    return await fn(c);
  } finally {
    await c.query("SET @uid = NULL").catch(() => {});
    c.release();
  }
}

/** Transaksi database dengan @uid; rollback otomatis bila error (pengganti fungsi plpgsql yang atomik). */
export async function transaksiPengguna<T>(uid: string | null, fn: (c: PoolConnection) => Promise<T>): Promise<T> {
  return denganPengguna(uid, async (c) => {
    await c.beginTransaction();
    try {
      const hasil = await fn(c);
      await c.commit();
      return hasil;
    } catch (e) {
      await c.rollback();
      throw e;
    }
  });
}
