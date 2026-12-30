// M1: pengganti RLS. Filter WHERE per tabel & perintah dari database/mysql/akses/kebijakan.json
// (hasil terjemahan otomatis pg_policies; diuji setara PostgreSQL oleh scripts/migration/uji-akses.mjs).
// Aturan sama dengan PostgreSQL: permissive digabung OR, restrictive digabung AND, tanpa kebijakan = ditolak.
import type { PoolConnection, QueryValues, RowDataPacket } from "mysql2/promise";
import kebijakanJson from "../../../database/mysql/akses/kebijakan.json";

type Kebijakan = { nama: string; cmd: "ALL" | "SELECT" | "INSERT" | "UPDATE" | "DELETE"; permissive: boolean; using: string | null; check: string | null };
const KEBIJAKAN = kebijakanJson as unknown as Record<string, { rls: boolean; kebijakan: Kebijakan[] }>;
export type Perintah = "SELECT" | "INSERT" | "UPDATE" | "DELETE";

const NAMA_AMAN = /^[a-z_][a-z0-9_]*$/;

export function filterAkses(tabel: string, cmd: Perintah, bagian: "using" | "check" = "using"): string {
  const t = KEBIJAKAN[tabel];
  if (!t) throw new Error(`Tabel tidak dikenal: ${tabel}`);
  const k = t.kebijakan
    .filter((x) => x.cmd === cmd || x.cmd === "ALL")
    .map((x) => ({ ...x, expr: bagian === "check" ? (x.check ?? x.using) : x.using }))
    .filter((x) => x.expr != null);
  const per = k.filter((x) => x.permissive).map((x) => `(${x.expr})`);
  const res = k.filter((x) => !x.permissive).map((x) => `(${x.expr})`);
  if (!per.length) return "FALSE";
  return [`(${per.join(" OR ")})`, ...res].join(" AND ");
}

/** SELECT terlindungi (setara `supabase.from(tabel).select()` dengan RLS). Kondisi tambahan memakai placeholder bernama. */
export async function baca<T = RowDataPacket>(c: PoolConnection, tabel: string, opsi: { kolom?: string[]; where?: string; params?: Record<string, unknown>; urut?: string; batas?: number } = {}): Promise<T[]> {
  if (!NAMA_AMAN.test(tabel)) throw new Error("Nama tabel tidak valid");
  const kolom = opsi.kolom?.length ? opsi.kolom.map((k) => { if (!NAMA_AMAN.test(k)) throw new Error("Nama kolom tidak valid"); return `\`${k}\``; }).join(", ") : "*";
  const sql = `SELECT ${kolom} FROM \`${tabel}\` WHERE ${filterAkses(tabel, "SELECT")}${opsi.where ? ` AND (${opsi.where})` : ""}${opsi.urut ? ` ORDER BY ${opsi.urut}` : ""}${opsi.batas ? ` LIMIT ${Math.trunc(opsi.batas)}` : ""}`;
  const [rows] = await c.query<RowDataPacket[]>(sql, (opsi.params ?? {}) as QueryValues);
  return rows as T[];
}

/** Cek baris baru lolos WITH CHECK sebelum disimpan (dievaluasi pada nilai baris lewat tabel turunan). */
export async function bolehTulis(c: PoolConnection, tabel: string, cmd: "INSERT" | "UPDATE", baris: Record<string, unknown>): Promise<boolean> {
  if (!NAMA_AMAN.test(tabel)) throw new Error("Nama tabel tidak valid");
  if (Object.keys(baris).some((k) => !NAMA_AMAN.test(k))) throw new Error("Nama kolom tidak valid");
  // baris lengkap: kolom yang tidak diisi = NULL (pemanggil mengisi default sebelum cek, seperti PostgreSQL)
  const kol = await kolomTabel(c, tabel);
  for (const k of Object.keys(baris)) if (!kol.includes(k)) throw new Error(`Kolom ${k} tidak ada di ${tabel}`);
  const nilai = kol.map((k) => (k in baris ? `:v_${k}` : "NULL") + ` AS \`${k}\``).join(", ");
  const params = Object.fromEntries(Object.keys(baris).map((k) => [`v_${k}`, baris[k]]));
  // ekspresi kebijakan memakai nama tabel sebagai kualifikasi → alias tabel turunan = nama tabel
  const [rows] = await c.query<RowDataPacket[]>(`SELECT (${filterAkses(tabel, cmd, "check")}) AS boleh FROM (SELECT ${nilai}) AS \`${tabel}\``, params as QueryValues);
  return Boolean(Number(rows[0]?.boleh));
}

const cacheKolom = new Map<string, string[]>();
async function kolomTabel(c: PoolConnection, tabel: string): Promise<string[]> {
  if (!cacheKolom.has(tabel)) {
    const [r] = await c.query<RowDataPacket[]>("SELECT column_name AS k FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position", [tabel]);
    cacheKolom.set(tabel, r.map((x) => x.k as string));
  }
  return cacheKolom.get(tabel)!;
}
