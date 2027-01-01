#!/usr/bin/env node
// M6 gladi: salin data PostgreSQL → MySQL per tabel, bertahap (chunk), idempoten, lalu rekonsiliasi baris per baris.
//
//   PG_CMD="psql <dsn>"  MY_CMD="mysql -h ... -u ... matoer"  node scripts/migration/salin-data.mjs [--hanya t1,t2] [--chunk 5000]
//
// Default PG_CMD/MY_CMD menunjuk sandbox Docker lokal. Kredensial produksi TIDAK pernah ditulis di file ini.
// - Ekspor: COPY ... TO STDOUT (format teks; escape \t \n \\ \N).
// - Muat: REPLACE INTO … VALUES per ±4 MB (ulang = menimpa nilai yang sama → idempoten), FK dicek setelah semua tabel.
//   Tidak memakai LOAD DATA LOCAL INFILE: di hosting Hostinger (MariaDB) local-infile dimatikan.
// - Rekonsiliasi: ekspor ulang dari MySQL lalu dibandingkan per PK & per kolom dengan normalisasi tipe; plus jumlah baris,
//   jumlah total kolom uang (bigint) dan cek yatim FK. Hasil ke tabel migration_* dan reports/gladi-m6.json.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { namaTabel } from "./generate-mysql-ddl.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const PG = (process.env.PG_CMD ?? "docker exec -i supabase_db_sblocal psql -U postgres -X -q").split(" ");
const MY = (process.env.MY_CMD ?? "docker exec -i matoer-maria mariadb --default-character-set=utf8mb4 -uroot -psandbox-lokal matoer").split(" ");
const CHUNK = Number(arg("--chunk", "5000"));
const hanya = arg("--hanya", "")?.split(",").filter(Boolean);
const katalog = JSON.parse(readFileSync(resolve(root, "database/mysql/reports/katalog-postgres.json"), "utf8")).tables;
// Entitas tambahan di luar skema aplikasi: akun login Supabase (auth.users) → tabel `akun` (M1). Hanya kolom yang dipakai.
const kolomAkun = [["id", "uuid"], ["email", "text"], ["encrypted_password", "text"], ["email_confirmed_at", "timestamp with time zone"], ["banned_until", "timestamp with time zone"], ["last_sign_in_at", "timestamp with time zone"], ["raw_user_meta_data", "jsonb"], ["raw_app_meta_data", "jsonb"], ["created_at", "timestamp with time zone"], ["updated_at", "timestamp with time zone"], ["deleted_at", "timestamp with time zone"]];
const TAMBAHAN = [{ schema: "auth", table: "users", target: "akun", columns: kolomAkun.map(([name, type]) => ({ name, type })), constraints: [{ type: "p", cols: ["id"] }] }];

function jalan(cmd, input) {
  const r = spawnSync(cmd[0], cmd.slice(1), { input, maxBuffer: 1 << 30, encoding: "utf8" });
  const err = (r.stderr ?? "").split("\n").filter((l) => l && !/Using a password/.test(l)).join("\n");
  if (r.status !== 0 || /ERROR/.test(err)) throw new Error(`${cmd[0]} gagal: ${err || r.status}`);
  return r.stdout;
}
const pg = (sql) => jalan([...PG, "-At", "-v", "ON_ERROR_STOP=1"], sql);
const my = (sql) => jalan([...MY, "-N", "-B", "--raw"], sql);
const pid = (s) => '"' + s.replace(/"/g, '""') + '"';
const mid = (s) => "`" + s.replace(/`/g, "``") + "`";

const jenis = (c) => {
  if (c.enum) return "enum";
  if (c.type.endsWith("[]")) return "array";
  const b = c.type.replace(/\(.*\)/, "");
  if (b === "timestamp with time zone") return "tstz";
  if (b === "timestamp without time zone") return "ts";
  if (b === "boolean") return "bool";
  if (b === "jsonb" || b === "json") return "json";
  if (b === "numeric") return "decimal";
  if (b === "double precision" || b === "real") return "float";
  if (b === "time without time zone") return "time";
  return "teks";
};
function pgEkspr(c) {
  const k = pid(c.name);
  switch (jenis(c)) {
    case "tstz": return `to_char(${k} at time zone 'UTC','YYYY-MM-DD HH24:MI:SS.US')`;
    case "ts": return `to_char(${k},'YYYY-MM-DD HH24:MI:SS.US')`;
    case "bool": return `case when ${k} then 1 when not ${k} then 0 end`;
    case "array": return `to_json(${k})::text`;
    default: return `${k}::text`;
  }
}
function myEkspr(c) {
  const k = mid(c.name);
  let e;
  switch (jenis(c)) {
    case "tstz": case "ts": e = `DATE_FORMAT(${k},'%Y-%m-%d %H:%i:%s.%f')`; break;
    case "time": e = `TIME_FORMAT(${k},'%H:%i:%s.%f')`; break;
    case "bool": e = `CAST(${k} AS SIGNED)`; break;
    case "json": case "array": e = `CAST(${k} AS CHAR)`; break;
    default: e = `CAST(${k} AS CHAR)`;
  }
  return `IFNULL(REPLACE(REPLACE(REPLACE(REPLACE(${e},'\\\\','\\\\\\\\'),'\\t','\\\\t'),'\\n','\\\\n'),'\\r','\\\\r'),'\\\\N')`;
}
const unescape = (v) => v === "\\N" ? null : v.replace(/\\(.)/g, (_, x) => ({ t: "\t", n: "\n", r: "\r", b: "\b", f: "\f", v: "\v", "\\": "\\" })[x] ?? x);
const urutJson = (v) => Array.isArray(v) ? v.map(urutJson) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, urutJson(v[k])])) : v;
function normal(c, v) {
  if (v == null) return null;
  switch (jenis(c)) {
    case "json": case "array": return JSON.stringify(urutJson(JSON.parse(v)));
    case "decimal": return v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v;
    case "float": return String(Number(v));
    case "time": return v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v;
    default: return v;
  }
}
// MySQL JSON stores numbers as double: report numeric JSON values whose decimal text cannot round-trip.
function presisiJsonHilang(c, v) {
  if (v == null || jenis(c) !== "json") return false;
  return (v.replace(/"(?:[^"\\]|\\.)*"/g, '""').match(/-?\d+\.\d+(e[+-]?\d+)?|-?\d{16,}/gi) ?? []).some((n) => String(Number(n)) !== n.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""));
}

// Literal SQL dari satu sel COPY (\N = NULL). Semua nilai dikirim sebagai string; MariaDB/MySQL mengonversi
// ke tipe kolom (angka, tanggal, JSON) — sama seperti LOAD DATA sebelumnya, tanpa pembulatan JavaScript.
const literal = (v) => (v === null ? "NULL" : "'" + v.replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/\0/g, "\\0").replace(/\r/g, "\\r").replace(/\n/g, "\\n") + "'");
const BATAS_PERNYATAAN = 4 << 20; // ±4 MB per pernyataan, di bawah max_allowed_packet hosting bersama
function muat(nama, kol, rows) {
  const pakai = kol.map((c, i) => [c, i]).filter(([c]) => !KOLOM_TURUNAN[nama]?.includes(c.name));
  const kepala = `REPLACE INTO ${mid(nama)} (${pakai.map(([c]) => mid(c.name)).join(",")}) VALUES `;
  const awal = "SET FOREIGN_KEY_CHECKS=0; SET time_zone='+00:00'; SET NAMES utf8mb4;\n";
  let sql = awal, isi = [], ukuran = 0;
  const kirim = () => { if (isi.length) { sql += kepala + isi.join(",") + ";\n"; isi = []; ukuran = 0; } };
  for (const r of rows) {
    const v = r.split("\t").map(unescape);
    const t = "(" + pakai.map(([, i]) => literal(v[i])).join(",") + ")";
    if (ukuran + t.length > BATAS_PERNYATAAN) kirim();
    isi.push(t); ukuran += t.length;
  }
  kirim();
  jalan(MY, sql);
}

const pkOf = (t) => (t.constraints ?? []).find((c) => c.type === "p").cols;
const baris = (txt) => txt.split("\n").filter((l) => l.length);

const runId = randomUUID();
my(readFileSync(resolve(root, "database/mysql/control/001_migration_control.sql"), "utf8").replace(/^(CREATE DATABASE|USE)\b.*$/gim, "").replace(/CREATE TABLE /g, "CREATE TABLE IF NOT EXISTS "));
my(`INSERT INTO migration_run(id, source_revision, status) VALUES ('${runId}', 'gladi-lokal', 'running');`);
const hasil = { run_id: runId, mulai: new Date().toISOString(), tabel: [], fk_yatim: [], ringkas: {} };
// Kolom GENERATED di MySQL (schema/005_kolom_turunan.sql): nilainya dihitung MySQL, data sumber dibuang ke variabel.
const KOLOM_TURUNAN = { belanja_proyek_item: ["jumlah"] };
const t0 = Date.now();

for (const t of [...TAMBAHAN, ...katalog]) {
  const nama = t.target ?? namaTabel(t.schema, t.table);
  if (hanya.length && !hanya.includes(nama)) continue;
  const kol = t.columns, pk = pkOf(t);
  const src = `${pid(t.schema)}.${pid(t.table)}`;
  let disalin = 0, kunci = null;
  // keyset chunk on the full PK (row-value comparison works for composite keys too)
  for (;;) {
    const where = kunci ? `where (${pk.map(pid).join(",")}) > (${kunci.map((v) => `'${v.replace(/'/g, "''")}'`).join(",")})` : "";
    const data = pg(`copy (select ${kol.map(pgEkspr).join(", ")} from ${src} ${where} order by ${pk.map((k) => `${src}.${pid(k)}`).join(",")} limit ${CHUNK}) to stdout;`);
    const rows = baris(data);
    if (!rows.length) break;
    // Muat dengan REPLACE … VALUES bertahap (hosting Hostinger mematikan local-infile, jadi LOAD DATA tidak dipakai).
    muat(nama, kol, rows);
    disalin += rows.length;
    const last = rows.at(-1).split("\t");
    kunci = pk.map((k) => unescape(last[kol.findIndex((c) => c.name === k)]));
    my(`INSERT INTO migration_checkpoint(run_id, entity, last_source_key, copied_rows) VALUES ('${runId}','${nama}','${JSON.stringify(kunci).replace(/'/g, "''").slice(0, 255)}',${disalin}) ON DUPLICATE KEY UPDATE last_source_key=VALUES(last_source_key), copied_rows=VALUES(copied_rows);`);
    if (rows.length < CHUNK) break;
  }

  // reconciliation: full re-read from both sides, compare per PK and per column
  const sumber = new Map(), target = new Map();
  for (const l of baris(pg(`copy (select ${kol.map(pgEkspr).join(", ")} from ${src}) to stdout;`))) { const v = l.split("\t").map(unescape); sumber.set(JSON.stringify(pk.map((k) => v[kol.findIndex((c) => c.name === k)])), v); }
  for (const l of baris(my(`SELECT CONCAT_WS('\\t', ${kol.map(myEkspr).join(", ")}) FROM ${mid(nama)};`))) { const v = l.split("\t").map(unescape); target.set(JSON.stringify(pk.map((k) => v[kol.findIndex((c) => c.name === k)])), v); }
  const beda = [];
  let presisi = 0;
  for (const [k, a] of sumber) {
    const b = target.get(k);
    if (!b) { beda.push({ pk: k, masalah: "tidak ada di MySQL" }); continue; }
    kol.forEach((c, i) => {
      if (presisiJsonHilang(c, a[i])) presisi++;
      if (normal(c, a[i]) !== normal(c, b[i])) beda.push({ pk: k, kolom: c.name, pg: a[i]?.slice(0, 80), mysql: b[i]?.slice(0, 80) });
    });
  }
  // Baris yang sudah dihapus di sumber sejak salinan sebelumnya (REPLACE tidak menghapus): buang dari target agar identik.
  const lebih = [...target.keys()].filter((k) => !sumber.has(k));
  for (let i = 0; i < lebih.length; i += 500) {
    const kunciSql = lebih.slice(i, i + 500).map((k) => "(" + JSON.parse(k).map((v) => v == null ? "NULL" : "'" + String(v).replace(/\\/g, "\\\\").replace(/'/g, "''") + "'").join(",") + ")").join(",");
    my(`SET FOREIGN_KEY_CHECKS=0; DELETE FROM ${mid(nama)} WHERE (${pk.map(mid).join(",")}) IN (${kunciSql});`);
  }
  for (const k of lebih) target.delete(k);
  if (lebih.length) console.log(`  ${nama}: ${lebih.length} baris yang sudah dihapus di sumber ikut dihapus di target`);
  const uang = kol.filter((c) => c.type === "bigint").map((c) => c.name);
  const totalPg = uang.length ? pg(`select ${uang.map((u) => `coalesce(sum(${pid(u)}),0)::text`).join("||'|'||")} from ${src};`).trim() : "";
  const totalMy = uang.length ? my(`SELECT CONCAT_WS('|', ${uang.map((u) => `CAST(COALESCE(SUM(${mid(u)}),0) AS CHAR)`).join(",")}) FROM ${mid(nama)};`).trim() : "";
  const r = { tabel: nama, baris_pg: sumber.size, baris_mysql: target.size, disalin, beda: beda.length, contoh_beda: beda.slice(0, 5), json_presisi_berisiko: presisi, total_bigint_sama: totalPg === totalMy, kolom_bigint: uang.length };
  hasil.tabel.push(r);
  for (const [metric, s, d] of [["baris", sumber.size, target.size], ["total_bigint", totalPg || "-", totalMy || "-"], ["beda_sel", 0, beda.length]]) {
    my(`REPLACE INTO migration_reconciliation(run_id, entity, period_key, metric, source_value, target_value) VALUES ('${runId}','${nama}','semua','${metric}','${String(s).slice(0, 2000)}','${String(d).slice(0, 2000)}');`);
  }
  process.stdout.write(`${r.beda || !r.total_bigint_sama ? "✗" : "✓"} ${nama} ${sumber.size}/${target.size}${r.beda ? ` beda=${r.beda}` : ""}${presisi ? ` json-presisi=${presisi}` : ""}\n`);
}

// Samakan penghitung AUTO_INCREMENT dengan sequence PostgreSQL (identity/serial): ID baru sesudah cutover melanjutkan
// nomor Supabase, bukan max(id)+1 (PG bisa sudah melompat karena baris terhapus/rollback).
hasil.urutan = [];
for (const t of katalog) for (const c of t.columns) {
  if (!c.identity && !/nextval\(/.test(c.default ?? "")) continue;
  if (hanya.length && !hanya.includes(namaTabel(t.schema, t.table))) continue;
  const seq = pg(`select pg_get_serial_sequence('${pid(t.schema)}.${pid(t.table)}', '${c.name}');`).trim();
  if (!seq) continue;
  const [nilai, dipanggil] = pg(`select last_value, is_called from ${seq};`).trim().split("|");
  const lanjut = BigInt(nilai) + (dipanggil === "t" ? 1n : 0n);
  const nama = namaTabel(t.schema, t.table);
  const maks = BigInt(my(`SELECT COALESCE(MAX(${mid(c.name)}), 0) FROM ${mid(nama)};`).trim() || "0");
  const target = lanjut > maks ? lanjut : maks + 1n;
  my(`ALTER TABLE ${mid(nama)} AUTO_INCREMENT = ${target};`);
  hasil.urutan.push({ tabel: nama, kolom: c.name, auto_increment: String(target) });
}

// FK orphan check (FKs were disabled while loading). Semua hitungan dalam SATU koneksi MySQL:
// hosting bersama menolak ratusan koneksi beruntun (ERROR 2002 saat gladi 1 Jan 2027).
const cekFk = [];
for (const t of katalog) for (const c of t.constraints ?? []) {
  if (c.type !== "f" || ["auth", "storage", "vault"].includes(c.ref_schema)) continue;
  if (hanya.length && !hanya.includes(namaTabel(t.schema, t.table))) continue;
  cekFk.push({ t, c, a: namaTabel(t.schema, t.table), b: namaTabel(c.ref_schema, c.ref_table) });
}
const jumlahFk = cekFk.length ? my(cekFk.map(({ c, a, b }, i) => {
  const on = c.cols.map((k, j) => `x.${mid(k)} = y.${mid(c.ref_cols[j])}`).join(" AND ");
  return `SELECT ${i}, COUNT(*) FROM ${mid(a)} x LEFT JOIN ${mid(b)} y ON ${on} WHERE ${c.cols.map((k) => `x.${mid(k)} IS NOT NULL`).join(" AND ")} AND y.${mid(c.ref_cols[0])} IS NULL;`;
}).join("\n")).split("\n").filter(Boolean).map((l) => l.split("\t").map(Number)) : [];
for (const [i, n] of jumlahFk) {
  if (!n) continue;
  const { t, c, a } = cekFk[i];
  // yatim yang memang sudah ada di sumber (data lama/uji) bukan kesalahan salin; laporkan terpisah
  const onPg = c.cols.map((k, j) => `x.${pid(k)} = y.${pid(c.ref_cols[j])}`).join(" AND ");
  const nPg = Number(pg(`select count(*) from ${pid(t.schema)}.${pid(t.table)} x left join ${pid(c.ref_schema)}.${pid(c.ref_table)} y on ${onPg} where ${c.cols.map((k) => `x.${pid(k)} is not null`).join(" and ")} and y.${pid(c.ref_cols[0])} is null;`).trim());
  (n === nPg ? hasil.fk_yatim_sumber ??= [] : hasil.fk_yatim).push({ tabel: a, fk: c.name, yatim: n, yatim_sumber: nPg });
}
if (jumlahFk.length !== cekFk.length) throw new Error(`cek FK tidak lengkap: ${jumlahFk.length}/${cekFk.length}`);
const ok = hasil.tabel.every((r) => !r.beda && r.total_bigint_sama && r.baris_pg === r.baris_mysql) && !hasil.fk_yatim.length;
hasil.ringkas = { tabel: hasil.tabel.length, baris: hasil.tabel.reduce((s, r) => s + r.baris_pg, 0), tabel_beda: hasil.tabel.filter((r) => r.beda || !r.total_bigint_sama).length, json_presisi_berisiko: hasil.tabel.reduce((s, r) => s + r.json_presisi_berisiko, 0), fk_yatim: hasil.fk_yatim.length, detik: Math.round((Date.now() - t0) / 1000), lulus: ok };
my(`UPDATE migration_run SET status='${ok ? "verified" : "failed"}', completed_at=CURRENT_TIMESTAMP(6) WHERE id='${runId}';`);
writeFileSync(resolve(root, "database/mysql/reports/gladi-m6.json"), JSON.stringify(hasil, null, 2) + "\n");
console.log(JSON.stringify(hasil.ringkas));
process.exit(ok ? 0 : 1);
