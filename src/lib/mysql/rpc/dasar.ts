// Infrastruktur port RPC PostgreSQL → TypeScript + MySQL.
// Prinsip: hasil JSON harus sama bentuk & nilainya dengan fungsi PostgreSQL (diuji oleh __tests__/rpc-*.mysql.test.ts),
// supaya kode aplikasi bisa mengganti supabase.rpc(nama, args) dengan panggil(nama, args) tanpa mengubah tampilan.
import type { PoolConnection, QueryValues, RowDataPacket } from "mysql2/promise";
import { filterAkses } from "../akses";

/** alasanLepas = set_config('matoer.alasan_lepas') lokal transaksi (dipakai log reservasi promo). */
export type Konteks = { c: PoolConnection; uid: string | null; alasanLepas?: string; /** set_config('matur.biaya_final','1') */ biayaFinal?: boolean;
  /** Pemicu DEFERRABLE INITIALLY DEFERRED: dijalankan di akhir panggilRpc (setara saat COMMIT di PG). */
  tunda?: Map<string, (k: Konteks) => Promise<void>>;
  /** Penulisan dari dalam pemicu lain (pg_trigger_depth() > 1). */
  dalamPemicu?: boolean;
  /** Peran service_role (tugas terjadwal/fungsi server tepercaya): lolos hak eksekusi RPC & kebijakan file. */
  layanan?: boolean };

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

/** Teks timestamptz (ISO/PG, dengan/tanpa zona; tanpa zona = UTC seperti sesi Supabase) → DATETIME(6) UTC MySQL, presisi mikrodetik. */
export function keUtcMikro(v: unknown): string | null {
  if (v == null) return null;
  const m = String(v).trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6})\d*)?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i);
  if (!m) throw new GalatRpc(`invalid input syntax for type timestamp with time zone: "${String(v)}"`);
  const [, tgl, hh = "00", mm = "00", ss = "00", frac = "", zona = "Z"] = m;
  let menit = 0;
  if (zona.toUpperCase() !== "Z") { const z = zona.replace(":", ""); menit = (z[0] === "-" ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(3, 5) || 0)); }
  const ms = Date.parse(`${tgl}T${hh}:${mm}:${ss}Z`) - menit * 60000;
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ") + "." + frac.padEnd(6, "0");
}

/** Ekspresi SQL MySQL setara public.tgl_op(kolom) (kolom DATETIME UTC). */
export function tglOpSql(kol: string, a: { jam: number; mulai: string }): string {
  const mulaiUtc = mysqlDt(tambahJam(`${a.mulai}T00:00:00Z`, -WIB_JAM));
  return `DATE(${kol} + INTERVAL 7 HOUR - INTERVAL IF(${kol} < '${mulaiUtc}', 0, ${Number(a.jam)}) HOUR)`;
}
/** Tengah malam WIB tanggal `tgl` sebagai DATETIME UTC ((tgl)::timestamp at time zone 'Asia/Jakarta'). */
export const tengahMalamWib = (tgl: string) => mysqlDt(tambahJam(`${tgl}T00:00:00Z`, -WIB_JAM));
/** (now() at time zone 'Asia/Jakarta')::date */
export const hariIniWib = () => tglStr(tambahJam(new Date().toISOString(), WIB_JAM));
/** date_trunc('month', d)::date dan awal bulan berikutnya */
export const awalBulan = (d: string) => `${d.slice(0, 7)}-01`;
export const bulanDepan = (d: string) => { const [y, m] = d.slice(0, 7).split("-").map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`; };
/** selisih hari b - a (tanggal) */
export const selisihHari = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
