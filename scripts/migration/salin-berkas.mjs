#!/usr/bin/env node
// M7: salin ISI file Supabase Storage → disk server (MATOER_BERKAS_DIR/<bucket>/<nama>), idempoten.
// Pemakaian (di server Hostinger):
//   PG_CMD="node ~/migrasi/psql-baca.mjs" SUPABASE_URL="https://<ref>.supabase.co" \
//   KUNCI_FILE=~/migrasi-kunci-storage.txt MATOER_BERKAS_DIR=/home/<user>/berkas \
//   MY_CMD="mariadb --defaults-file=~/migrasi/my.cnf u382922861_matoer" node scripts/migration/salin-berkas.mjs
// Sesudah file tersalin, baris metadata storage.objects → storage__objects (dipakai retensi foto absen & cek bukti).
// KUNCI_FILE berisi secret key (service role) Supabase, satu baris; tidak pernah dicetak. Hapus file itu sesudahnya.
import { spawnSync } from "node:child_process";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

const PG = (process.env.PG_CMD ?? "").split(" ").filter(Boolean);
const MY = (process.env.MY_CMD ?? "").split(" ").filter(Boolean);
const url = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
const akar = resolve(process.env.MATOER_BERKAS_DIR ?? "");
if (!PG.length || !MY.length || !url || !process.env.KUNCI_FILE || !process.env.MATOER_BERKAS_DIR) throw new Error("PG_CMD, MY_CMD, SUPABASE_URL, KUNCI_FILE, MATOER_BERKAS_DIR wajib");
const kunci = (await readFile(process.env.KUNCI_FILE, "utf8")).trim();

const r = spawnSync(PG[0], PG.slice(1), { input: "copy (select bucket_id, name, coalesce(metadata->>'size',''), id::text, owner::text, metadata->>'mimetype', metadata::text, to_char(created_at at time zone 'UTC','YYYY-MM-DD HH24:MI:SS.US'), to_char(coalesce(updated_at, created_at) at time zone 'UTC','YYYY-MM-DD HH24:MI:SS.US') from storage.objects order by 1, 2) to stdout;", encoding: "utf8", maxBuffer: 1 << 28 });
if (r.status !== 0) throw new Error("daftar objek gagal: " + r.stderr);
const unescape = (v) => v === "\\N" ? null : v.replace(/\\(.)/g, (_, x) => ({ t: "\t", n: "\n", r: "\r", "\\": "\\" })[x] ?? x);
const daftar = r.stdout.split("\n").filter(Boolean).map((l) => l.split("\t").map(unescape));
const lit = (v) => v == null ? "NULL" : "'" + v.replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/\r/g, "\\r").replace(/\n/g, "\\n") + "'";
const meta = [];

const aman = (n) => n.length > 0 && n.length <= 1024 && !/[\\\u0000]/.test(n) && n.split("/").every((s) => s !== "" && s !== "." && s !== "..");
const hasil = { total: daftar.length, disalin: 0, sudah_ada: 0, gagal: [] };
for (const [bucket, nama, ukuranAsli, id, owner, mime, metadata, dibuat, diubah] of daftar) {
  const ukuran = ukuranAsli ?? "";
  const barisMeta = `(${lit(id)},${lit(bucket)},${lit(nama)},${lit(owner)},${ukuran === "" ? "NULL" : Number(ukuran)},${lit(mime)},${lit(metadata)},${lit(dibuat)},${lit(diubah)})`;
  try {
    if (!aman(bucket) || !aman(nama)) throw new Error("nama tidak aman");
    const p = resolve(akar, bucket, ...nama.split("/"));
    if (!p.startsWith(join(akar, bucket) + sep)) throw new Error("jalur keluar folder");
    const ada = await stat(p).catch(() => null);
    if (ada && ukuran !== "" && ada.size === Number(ukuran)) { hasil.sudah_ada++; meta.push(barisMeta); continue; }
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
    meta.push(barisMeta);
  } catch (e) {
    hasil.gagal.push({ bucket, nama, galat: String(e?.message ?? e) });
  }
}
// Metadata hanya untuk file yang benar-benar ada di disk (file gagal tidak dicatat, agar aplikasi tidak menunjuk file hilang).
for (let i = 0; i < meta.length; i += 200) {
  const m = spawnSync(MY[0], MY.slice(1), { input: `SET time_zone='+00:00'; SET NAMES utf8mb4;\nREPLACE INTO storage__objects (id, bucket_id, name, owner, ukuran, mimetype, metadata, created_at, updated_at) VALUES ${meta.slice(i, i + 200).join(",")};`, encoding: "utf8" });
  if (m.status !== 0) throw new Error("tulis storage__objects gagal: " + m.stderr);
}
hasil.metadata = meta.length;
console.log(JSON.stringify(hasil, null, 1));
process.exit(hasil.gagal.length ? 1 : 0);
