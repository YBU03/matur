// Infrastruktur port RPC PostgreSQL → TypeScript + MySQL.
// Prinsip: hasil JSON harus sama bentuk & nilainya dengan fungsi PostgreSQL (diuji oleh __tests__/rpc-*.mysql.test.ts),
// supaya kode aplikasi bisa mengganti supabase.rpc(nama, args) dengan panggil(nama, args) tanpa mengubah tampilan.
import type { PoolConnection, QueryValues, RowDataPacket } from "mysql2/promise";
import { filterAkses } from "../akses";

export type Konteks = { c: PoolConnection; uid: string | null };

export class GalatRpc extends Error {}

/**
 * Tabel dengan filter akses pemanggil (untuk port fungsi LANGUAGE sql/plpgsql TANPA security definer — di PostgreSQL
 * fungsi itu tunduk RLS). Fungsi SECURITY DEFINER memakai nama tabel langsung + cek izin eksplisit.
 */
export const aman = (tabel: string) => `(SELECT * FROM \`${tabel}\` WHERE ${filterAkses(tabel, "SELECT")})`;

export async function q<T = RowDataPacket>(k: Konteks, sql: string, params: unknown[] | Record<string, unknown> = []): Promise<T[]> {
  const [rows] = await k.c.query<RowDataPacket[]>(sql, params as QueryValues);
  return rows as T[];
}
export async function satu<T = RowDataPacket>(k: Konteks, sql: string, params: unknown[] | Record<string, unknown> = []): Promise<T | undefined> {
  return (await q<T>(k, sql, params))[0];
}

/** Angka dari SUM/COUNT MySQL (DECIMAL → string) ke number, seperti jsonb PostgreSQL. */
export const n = (v: unknown): number => (v == null ? 0 : Number(v));
export const nNull = (v: unknown): number | null => (v == null ? null : Number(v));

/** DATETIME(6) UTC dari MySQL → format timestamptz di jsonb PostgreSQL ("2026-12-30T14:05:40.413233+00:00"). */
export function waktuPg(v: string | null | undefined): string | null {
  if (v == null) return null;
  const [d, t] = v.split(" ");
  const [hms, frac = ""] = t.split(".");
  const f = frac.replace(/0+$/, "");
  return `${d}T${hms}${f ? "." + f : ""}+00:00`;
}

// ---- hari operasional (tutup buku) — setara public.tgl_op / awal_op / jam_tutup_buku ----
export const WIB_JAM = 7; // Indonesia tanpa DST
export async function aturanTutupBuku(k: Konteks): Promise<{ jam: number; mulai: string }> {
  const r = await satu<{ jam: number | null }>(k, "SELECT jam_tutup_buku AS jam FROM perusahaan LIMIT 1");
  // tutup_buku_mulai() di PostgreSQL bernilai tetap 2026-11-02 (lihat docs/hari-operasional-2026-11-03.md)
  return { jam: r?.jam == null ? 3 : Number(r.jam), mulai: "2026-11-02" };
}
const tambahJam = (iso: string, jam: number) => new Date(new Date(iso).getTime() + jam * 36e5);
const tglStr = (d: Date) => d.toISOString().slice(0, 10);
const mysqlDt = (d: Date) => d.toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
/** tgl_op(sekarang) */
export function tglOp(sekarangUtc: Date, a: { jam: number; mulai: string }): string {
  const lokal = tambahJam(sekarangUtc.toISOString(), WIB_JAM);
  const mulaiUtc = tambahJam(`${a.mulai}T00:00:00Z`, -WIB_JAM);
  return sekarangUtc < mulaiUtc ? tglStr(lokal) : tglStr(tambahJam(lokal.toISOString(), -a.jam));
}
/** awal_op(tanggal) sebagai DATETIME UTC string */
export function awalOp(tgl: string, a: { jam: number; mulai: string }): string {
  const base = `${tgl}T00:00:00Z`;
  return mysqlDt(tambahJam(base, (tgl < a.mulai ? 0 : a.jam) - WIB_JAM));
}
export const tambahHari = (tgl: string, h: number) => tglStr(new Date(new Date(`${tgl}T00:00:00Z`).getTime() + h * 864e5));
export const sekarangMysql = (d: Date) => mysqlDt(d);
