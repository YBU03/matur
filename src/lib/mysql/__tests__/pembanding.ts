// Alat uji pembanding: jalankan fungsi PostgreSQL di salinan lokal (sebagai pengguna tertentu, RLS aktif)
// dan port TypeScript di MySQL pada data yang sama. Dipakai oleh *.mysql.test.ts.
import { spawnSync } from "node:child_process";

const PG = (process.env.PG_CMD ?? "docker exec -i supabase_db_sblocal psql -U postgres -X -q").split(" ");

/** Jalankan SQL di PostgreSQL sebagai pengguna (auth.uid() = uid, role authenticated). Selalu ROLLBACK. Kembalikan baris pertama kolom-kolomnya. */
export function pgSebagai(uid: string | null, sql: string, opsi: { superuser?: boolean } = {}): string[] {
  const klaim = uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : "";
  const skrip = `begin;
select set_config('request.jwt.claims', '${klaim}', true), set_config('request.jwt.claim.sub', '${uid ?? ""}', true) \\g /dev/null
${opsi.superuser ? "" : "set local role authenticated;"}
${sql}
rollback;`;
  const r = spawnSync(PG[0], [...PG.slice(1), "-At", "-F", "\u001f", "-v", "ON_ERROR_STOP=1"], { input: skrip, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status) throw new Error(r.stderr);
  const baris = r.stdout.split("\n").filter((l) => l.length);
  return (baris.at(-1) ?? "").split("\u001f");
}

/** Galat PostgreSQL (pesan) atau null bila sukses. */
export function pgGalat(uid: string | null, sql: string): string | null {
  try { pgSebagai(uid, sql); return null; } catch (e) { return String((e as Error).message).match(/ERROR:\s+(.*)/)?.[1] ?? String(e); }
}

/** Urutkan objek & (opsional) array tertentu supaya perbandingan tidak bergantung urutan yang memang tidak ditentukan di aslinya. */
export function urut(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(urut);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, urut((v as Record<string, unknown>)[k])]));
  return v;
}
export const urutArray = <T>(a: T[] | undefined, kunci: (x: T) => string) => (a ? [...a].sort((x, y) => (kunci(x) < kunci(y) ? -1 : kunci(x) > kunci(y) ? 1 : 0)) : a);

/** Normalisasi timestamptz jsonb PostgreSQL ("…+00:00") ke bentuk yang dikeluarkan port (waktuPg). */
export const waktuNormal = (s: string | null) => (s == null ? null : new Date(s).toISOString());
