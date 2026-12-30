#!/usr/bin/env node
// M1 uji kesetaraan akses: untuk SETIAP kebijakan RLS × SETIAP pengguna uji (+ tamu tanpa login), bandingkan baris yang
// lolos ekspresi asli di PostgreSQL dengan ekspresi terjemahan di MySQL. Data harus sudah disalin (salin-data.mjs).
// Juga memeriksa filter gabungan per perintah (SELECT/INSERT/UPDATE/DELETE) valid di MySQL.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { namaTabel } from "./generate-mysql-ddl.mjs";
import { filter } from "./terjemah-kebijakan.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PG = (process.env.PG_CMD ?? "docker exec -i supabase_db_sblocal psql -U postgres -X -q").split(" ");
const MY = (process.env.MY_CMD ?? "docker exec -i matoer-mysql mysql --default-character-set=utf8mb4 -uroot -psandbox-lokal matoer").split(" ");
const jalan = (cmd, input) => { const r = spawnSync(cmd[0], cmd.slice(1), { input, encoding: "utf8", maxBuffer: 1 << 30 }); if (r.status) throw new Error(r.stderr.slice(0, 2000)); return r.stdout; };
const katalog = JSON.parse(readFileSync(resolve(root, "database/mysql/reports/katalog-postgres.json"), "utf8")).tables;
const kebijakan = JSON.parse(readFileSync(resolve(root, "database/mysql/akses/kebijakan.json"), "utf8"));

const pengguna = jalan([...PG, "-At"], "select id||'|'||nama||'|'||coalesce((select string_agg(peran::text,'+') from penugasan where pengguna_id=p.id),'-')||'|'||status from pengguna p order by nama;").trim().split("\n").map((l) => { const [id, nama, peran, status] = l.split("|"); return { id, nama, peran, status }; });
pengguna.push({ id: null, nama: "(tamu tanpa login)", peran: "-", status: "-" });

const kasus = [];
for (const t of katalog) {
  const nama = namaTabel(t.schema, t.table);
  const pk = (t.constraints ?? []).find((c) => c.type === "p").cols;
  for (const k of kebijakan[nama]?.kebijakan ?? []) for (const bagian of ["using", "check"]) {
    if (!k[bagian]) continue;
    kasus.push({ id: kasus.length, tabel: nama, kebijakan: k.nama, bagian, pg: `select ${kasus.length}, string_agg(concat_ws('~', ${pk.map((c) => t.columns.find((x) => x.name === c).type === "boolean" ? `(case when "${c}" then '1' else '0' end)` : `"${c}"::text`).join(",")}), ',') from "${t.schema}"."${t.table}" where ${k["asli_" + bagian]};`, my: `SELECT ${kasus.length}, IFNULL(GROUP_CONCAT(CONCAT_WS('~', ${pk.map((c) => `\`${c}\``).join(",")}) SEPARATOR ','), '') FROM \`${nama}\` WHERE ${k[bagian]};` });
  }
}
const baca = (txt) => { const m = new Map(); for (const l of txt.split("\n")) { const i = l.indexOf("\t"); if (i < 0) continue; m.set(Number(l.slice(0, i)), new Set(l.slice(i + 1).split(",").filter(Boolean))); } return m; };

const beda = [], terlihat = { ada_baris: new Set() };
for (const u of pengguna) {
  const claims = u.id ? `{"sub":"${u.id}","role":"authenticated"}` : "";
  const pg = baca(jalan([...PG, "-At", "-F", "\t", "-v", "ON_ERROR_STOP=1"], `select set_config('request.jwt.claims', '${claims}', false), set_config('request.jwt.claim.sub', '${u.id ?? ""}', false) \\g /dev/null\n` + kasus.map((k) => k.pg).join("\n")));
  const my = baca(jalan([...MY, "-N", "-B", "--raw"], `SET SESSION group_concat_max_len = 1073741824; SET @uid = ${u.id ? `'${u.id}'` : "NULL"};\n` + kasus.map((k) => k.my).join("\n")));
  for (const k of kasus) {
    const a = pg.get(k.id) ?? new Set(), b = my.get(k.id) ?? new Set();
    if (a.size) terlihat.ada_baris.add(k.id);
    const kurang = [...a].filter((x) => !b.has(x)), lebih = [...b].filter((x) => !a.has(x));
    if (kurang.length || lebih.length) beda.push({ pengguna: `${u.nama} (${u.peran})`, tabel: k.tabel, kebijakan: k.kebijakan, bagian: k.bagian, hanya_pg: kurang.length, hanya_mysql: lebih.length });
  }
}
// filter gabungan per perintah harus valid SQL MySQL
const gabungan = [];
for (const [tabel, v] of Object.entries(kebijakan)) for (const [cmd, bagian] of [["SELECT", "using"], ["INSERT", "check"], ["UPDATE", "using"], ["UPDATE", "check"], ["DELETE", "using"]]) gabungan.push(`SELECT COUNT(*) FROM \`${tabel}\` WHERE ${filter(v, cmd, bagian)};`);
jalan([...MY, "-N", "-B"], "SET @uid = NULL;\n" + gabungan.join("\n"));

const hasil = { pengguna: pengguna.length, kebijakan_x_bagian: kasus.length, perbandingan: kasus.length * pengguna.length, teruji_dengan_baris: terlihat.ada_baris.size, beda: beda.length, filter_gabungan_valid: gabungan.length, contoh_beda: beda.slice(0, 40) };
writeFileSync(resolve(root, "database/mysql/reports/uji-akses.json"), JSON.stringify(hasil, null, 2) + "\n");
console.log(JSON.stringify({ ...hasil, contoh_beda: undefined }));
for (const b of beda.slice(0, 15)) console.log("✗", JSON.stringify(b));
process.exit(beda.length ? 1 : 0);
