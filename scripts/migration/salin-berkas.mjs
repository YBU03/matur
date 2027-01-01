#!/usr/bin/env node
// M7: salin ISI file Supabase Storage → disk server (MATOER_BERKAS_DIR/<bucket>/<nama>), idempoten.
// Metadata (tabel storage.objects) sudah ikut salin-data.mjs; skrip ini hanya memindahkan byte file.
// Pemakaian (di server Hostinger):
//   PG_CMD="node ~/migrasi/psql-baca.mjs" SUPABASE_URL="https://<ref>.supabase.co" \
//   KUNCI_FILE=~/migrasi-kunci-storage.txt MATOER_BERKAS_DIR=/home/<user>/berkas node scripts/migration/salin-berkas.mjs
// KUNCI_FILE berisi secret key (service role) Supabase, satu baris; tidak pernah dicetak. Hapus file itu sesudahnya.
import { spawnSync } from "node:child_process";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

const PG = (process.env.PG_CMD ?? "").split(" ").filter(Boolean);
const url = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
const akar = resolve(process.env.MATOER_BERKAS_DIR ?? "");
if (!PG.length || !url || !process.env.KUNCI_FILE || !process.env.MATOER_BERKAS_DIR) throw new Error("PG_CMD, SUPABASE_URL, KUNCI_FILE, MATOER_BERKAS_DIR wajib");
const kunci = (await readFile(process.env.KUNCI_FILE, "utf8")).trim();

const r = spawnSync(PG[0], PG.slice(1), { input: "copy (select bucket_id, name, coalesce(metadata->>'size','')::text from storage.objects order by 1, 2) to stdout;", encoding: "utf8", maxBuffer: 1 << 28 });
if (r.status !== 0) throw new Error("daftar objek gagal: " + r.stderr);
const daftar = r.stdout.split("\n").filter(Boolean).map((l) => l.split("\t"));

const aman = (n) => n.length > 0 && n.length <= 1024 && !/[\\\u0000]/.test(n) && n.split("/").every((s) => s !== "" && s !== "." && s !== "..");
const hasil = { total: daftar.length, disalin: 0, sudah_ada: 0, gagal: [] };
for (const [bucket, nama, ukuran] of daftar) {
  try {
    if (!aman(bucket) || !aman(nama)) throw new Error("nama tidak aman");
    const p = resolve(akar, bucket, ...nama.split("/"));
    if (!p.startsWith(join(akar, bucket) + sep)) throw new Error("jalur keluar folder");
    const ada = await stat(p).catch(() => null);
    if (ada && ukuran !== "" && ada.size === Number(ukuran)) { hasil.sudah_ada++; continue; }
    const res = await fetch(`${url}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${nama.split("/").map(encodeURIComponent).join("/")}`, {
      headers: { authorization: `Bearer ${kunci}`, apikey: kunci }, signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const isi = Buffer.from(await res.arrayBuffer());
    if (ukuran !== "" && isi.length !== Number(ukuran)) throw new Error(`ukuran ${isi.length} ≠ ${ukuran}`);
    await mkdir(dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.tmp`;
    await writeFile(tmp, isi);
    await rename(tmp, p);
    hasil.disalin++;
  } catch (e) {
    hasil.gagal.push({ bucket, nama, galat: String(e?.message ?? e) });
  }
}
console.log(JSON.stringify(hasil, null, 1));
process.exit(hasil.gagal.length ? 1 : 0);
