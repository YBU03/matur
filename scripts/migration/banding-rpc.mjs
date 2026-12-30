#!/usr/bin/env node
// Uji pembanding RPC: jalankan fungsi PostgreSQL (definisi produksi) dan port MySQL pada data yang sama & waktu "sekarang" yang sama,
// lalu bandingkan JSON hasilnya. Contoh: node scripts/migration/banding-rpc.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PG = (process.env.PG_CMD ?? "docker exec -i supabase_db_sblocal psql -U postgres -X -q").split(" ");
const MY = (process.env.MY_CMD ?? "docker exec -i matoer-mysql mysql --default-character-set=utf8mb4 -uroot -psandbox-lokal matoer").split(" ");
const jalan = (cmd, input) => { const r = spawnSync(cmd[0], cmd.slice(1), { input, encoding: "utf8", maxBuffer: 1 << 28 }); if (r.status) throw new Error(r.stderr); return r.stdout.trim(); };
const urut = (v) => Array.isArray(v) ? v.map(urut) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, urut(v[k])])) : v;

const outlets = jalan([...PG, "-At"], "select id from outlet order by nama;").split("\n");
const kasus = [null, ...outlets].flatMap((o) => ["asli", "simulasi"].map((m) => ({ outlet: o, mode: m })));
const hasil = [];
for (const k of kasus) {
  const [sekarang, pgJson] = jalan([...PG, "-At", "-F", "\t"], `select to_char(now() at time zone 'UTC','YYYY-MM-DD HH24:MI:SS.US'), omzet_hari_ini(${k.outlet ? `'${k.outlet}'` : "null"}, '${k.mode}');`).split("\t");
  const a = JSON.parse(pgJson);
  const sql = `SET @p_outlet=${k.outlet ? `'${k.outlet}'` : "NULL"}, @p_mode='${k.mode}', @sekarang='${sekarang}';\n` + readFileSync(resolve(root, "database/mysql/rpc/omzet_hari_ini.sql"), "utf8");
  const b = JSON.parse(jalan([...MY, "-N", "-B", "--raw"], sql).split("\n").at(-1));
  // normalisasi: 'sekarang' hanya gema jam server; 'terakhir' beda format zona → bandingkan sebagai instan
  delete a.sekarang;
  a.terakhir = a.terakhir ? new Date(a.terakhir).toISOString() : null;
  b.terakhir = b.terakhir ? new Date(b.terakhir.replace(" ", "T") + "Z").toISOString() : null;
  // urutan outlet dengan omzet seri tidak ditentukan di fungsi asli → samakan dengan pemutus seri outlet_id
  for (const x of [a, b]) x.outlet?.sort((p, q) => q.omzet - p.omzet || (p.outlet_id < q.outlet_id ? -1 : 1));
  const sama = JSON.stringify(urut(a)) === JSON.stringify(urut(b));
  hasil.push({ ...k, sama, omzet: a.omzet, trx: a.trx, kemarin_omzet: a.kemarin_omzet, ...(sama ? {} : { pg: a, mysql: b }) });
  console.log(`${sama ? "✓" : "✗"} outlet=${k.outlet ?? "semua"} mode=${k.mode} omzet=${a.omzet}/${b.omzet} trx=${a.trx}/${b.trx} kemarin=${a.kemarin_omzet}/${b.kemarin_omzet}`);
}
writeFileSync(resolve(root, "database/mysql/reports/banding-omzet-hari-ini.json"), JSON.stringify(hasil, null, 2) + "\n");
process.exit(hasil.every((h) => h.sama) ? 0 : 1);
