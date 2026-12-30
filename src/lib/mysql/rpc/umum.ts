// Fungsi bantu bersama untuk port RPC (setara fungsi kecil PostgreSQL).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { satu, type Konteks } from "./dasar";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Serialisasi teks jsonb PostgreSQL (jsonb::text): kunci objek diurutkan menurut panjang lalu byte,
 * pemisah ", " dan ": ". Dipakai untuk hash payload POS (pos_payload_hash) agar retry transaksi lama tetap dikenali.
 * Catatan: angka desimal dengan nol di belakang (1.50) tidak bisa dipertahankan dari JSON.parse — payload POS hanya berisi bilangan bulat.
 */
export function jsonbTeks(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return "[" + v.map(jsonbTeks).join(", ") + "]";
  if (typeof v === "object") {
    const k = Object.keys(v as object).filter((x) => (v as Record<string, unknown>)[x] !== undefined);
    k.sort((a, b) => { const ba = Buffer.from(a), bb = Buffer.from(b); return ba.length - bb.length || Buffer.compare(ba, bb); });
    return "{" + k.map((x) => JSON.stringify(x) + ": " + jsonbTeks((v as Record<string, unknown>)[x])).join(", ") + "}";
  }
  return JSON.stringify(v);
}

/** pg_advisory_xact_lock(hashtext(nama)) → kunci baris kunci_aplikasi sampai transaksi selesai. */
export async function kunci(k: Konteks, nama: string) {
  await k.c.query("SELECT slot FROM kunci_aplikasi WHERE slot = CRC32(?) % 4096 FOR UPDATE", [nama]);
}

/** public.peran_di_outlet(o, peran[]) untuk @uid (tablet dihitung kasir/barista). */
export async function peranDiOutlet(k: Konteks, outlet: string, peran: string[]) {
  if (!k.uid) return false;
  const tablet = peran.some((p) => p === "kasir" || p === "barista");
  const r = await satu(k, `SELECT EXISTS (SELECT 1 FROM penugasan t JOIN pengguna u ON u.id = t.pengguna_id WHERE t.pengguna_id = ? AND u.status = 'aktif' AND t.outlet_id = ?
    AND (t.peran IN (?)${tablet ? " OR t.peran = 'tablet'" : ""})) ok`, [k.uid, outlet, peran]);
  return Boolean(Number(r?.ok));
}

/** usaha_internal.menu_boleh(o, m) */
export async function menuBoleh(k: Konteks, outlet: string, menu: string) {
  const r = await satu(k, `SELECT EXISTS (SELECT 1 FROM menu x JOIN outlet ot ON ot.id = ? WHERE x.id = ? AND x.mode = ot.mode AND ot.deleted_at IS NULL
    AND (x.outlet_id = ? OR (x.outlet_id IS NULL AND ot.katalog_bersama AND (x.outlet_ids IS NULL OR JSON_CONTAINS(x.outlet_ids, JSON_QUOTE(?)))))) ok`, [outlet, menu, outlet, outlet]);
  return Boolean(Number(r?.ok));
}

/** matur_internal.jumlah_varian(v, ids) */
export const jumlahVarian = (v: string, ids: string[]) => ids.filter((x) => x === v).length;

/** to_jsonb(baris) untuk log_aktivitas: objek baris apa adanya (tanggal sudah string UTC). */
export const barisJson = (b: Record<string, unknown> | undefined | null) => (b ? JSON.stringify(b) : null);

/** log_aktivitas (pengganti trigger catat_log / catat_log_sdm / insert manual). */
export async function catatLog(k: Konteks, aksi: string, entitas: string, entitasId: string | null, lama: unknown, baru: unknown) {
  await k.c.query("INSERT INTO log_aktivitas (pengguna_id, aksi, entitas, entitas_id, nilai_lama, nilai_baru) VALUES (?, ?, ?, ?, ?, ?)",
    [k.uid, aksi, entitas, entitasId, lama == null ? null : JSON.stringify(lama), baru == null ? null : JSON.stringify(baru)]);
}

// ---------- to_jsonb(baris) setara PostgreSQL ----------


let tipeKolom: Map<string, Map<string, string>> | null = null;
function tipe(tabel: string) {
  if (!tipeKolom) {
    const kat = JSON.parse(readFileSync(path.join(process.cwd(), "database/mysql/reports/katalog-postgres.json"), "utf8")).tables as { schema: string; table: string; columns: { name: string; type: string }[] }[];
    tipeKolom = new Map(kat.map((t) => [t.schema === "public" ? t.table : `${t.schema}__${t.table}`, new Map(t.columns.map((c) => [c.name, c.type]))]));
  }
  return tipeKolom.get(tabel) ?? new Map<string, string>();
}
/** Ubah baris MySQL menjadi objek seperti to_jsonb(baris) di PostgreSQL (urutan kolom tabel, tipe sesuai PG). */
export function keJsonPg(tabel: string, baris: Record<string, unknown>): Record<string, unknown> {
  const t = tipe(tabel);
  const out: Record<string, unknown> = {};
  for (const [kol, ty] of t) {
    const v = baris[kol];
    if (v === undefined) continue;
    if (v === null) out[kol] = null;
    else if (ty === "boolean") out[kol] = v === 1 || v === true || v === "1";
    else if (/^timestamp/.test(ty)) out[kol] = /with time zone/.test(ty) ? waktuPgJson(String(v)) : waktuPgJson(String(v)).replace(/\+00:00$/, "");
    else if (/^time /.test(ty)) out[kol] = String(v).replace(/\.?0+$/, (m) => (m.startsWith(".") ? "" : m)).replace(/(\.\d*?)0+$/, "$1");
    else if (/^(jsonb?|.*\[\])$/.test(ty)) out[kol] = typeof v === "string" ? JSON.parse(v) : v;
    else if (/^(numeric|integer|bigint|smallint|real|double)/.test(ty)) out[kol] = Number(v);
    else out[kol] = String(v);
  }
  return out;
}
/** DATETIME(6) UTC → teks timestamptz jsonb PostgreSQL ("2026-12-30T14:33:43.19267+00:00"). */
export function waktuPgJson(s: string) {
  const [tgl, jam] = s.split(" ");
  const [hms, frac = ""] = jam.split(".");
  const f = frac.replace(/0+$/, "");
  return `${tgl}T${hms}${f ? "." + f : ""}+00:00`;
}

/** Urutan teks setara collation en_US.UTF-8 PostgreSQL (tanda baca/spasi diabaikan di tingkat pertama). */
const kolator = new Intl.Collator("en-US", { ignorePunctuation: true, sensitivity: "variant" });
export const urutNama = (a: unknown, b: unknown) => kolator.compare(String(a ?? ""), String(b ?? "")) || (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
