#!/usr/bin/env node
// Data uji SINTETIS untuk tabel ber-RLS yang masih kosong di sandbox lokal (agar uji akses punya baris).
// Nilai FK diambil dari baris yang ada; outlet/pengguna/status divariasikan. Tiap insert dibungkus penanganan error → yang melanggar CHECK dilewati.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PG = (process.env.PG_CMD ?? "docker exec -i supabase_db_sblocal psql -U postgres -X -q").split(" ");
const jalan = (sql) => { const r = spawnSync(PG[0], [...PG.slice(1), "-At"], { input: sql, encoding: "utf8", maxBuffer: 1 << 28 }); return r.stdout + r.stderr; };
const kat = JSON.parse(readFileSync(resolve(root, "database/mysql/reports/katalog-postgres.json"), "utf8")).tables;
const kosong = new Set(jalan("select schemaname||'.'||relname from pg_stat_user_tables where n_live_tup=0;").trim().split("\n"));
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
let sql = "set session_replication_role = replica;\n";
const pilihanCheck = (t, kol) => { // nilai dari CHECK (kol = ANY (ARRAY['a','b']))
  for (const c of t.constraints ?? []) if (c.type === "c" && c.def.includes(kol)) { const m = c.def.match(new RegExp(`\\b${kol}\\b[^A]*ANY \\(ARRAY\\[([^\\]]*)\\]`)); if (m) return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]); }
  return null;
};
for (const t of kat) {
  if (!t.rls || !kosong.has(`${t.schema}.${t.table}`)) continue;
  const fk = Object.fromEntries((t.constraints ?? []).filter((c) => c.type === "f" && c.cols.length === 1).map((c) => [c.cols[0], c]));
  for (let i = 0; i < 6; i++) {
    const kol = [], nil = [];
    for (const c of t.columns) {
      if (c.identity || c.generated === "s") continue;
      const ty = c.type, f = fk[c.name];
      let v = null;
      if (f) v = `(select ${f.ref_cols[0]} from "${f.ref_schema}"."${f.ref_table}" order by ${f.ref_cols[0]} offset ${i} % greatest((select count(*) from "${f.ref_schema}"."${f.ref_table}"),1) limit 1)`;
      else if (c.default != null && !/^'/.test(c.default) && c.name === "id") continue;
      else if (c.enum) v = `${q(c.enum[i % c.enum.length])}::${ty}`;
      else if (pilihanCheck(t, c.name)) { const p = pilihanCheck(t, c.name); v = q(p[i % p.length]); }
      else if (!c.notnull && c.default == null && i % 2) v = "null";
      else if (c.default != null && i % 3 === 0) continue;
      else if (ty === "uuid") v = "gen_random_uuid()";
      else if (ty === "text") v = q(`uji ${c.name} ${i}`);
      else if (/^(bigint|integer|smallint|numeric|real|double)/.test(ty)) v = String(1000 * (i + 1));
      else if (ty === "boolean") v = i % 2 ? "true" : "false";
      else if (ty === "date") v = `current_date - ${i}`;
      else if (ty.startsWith("timestamp")) v = `now() - interval '${i} hours'`;
      else if (ty.startsWith("time")) v = "'08:00'";
      else if (ty === "jsonb" || ty === "json") v = "'{}'";
      else if (ty.endsWith("[]")) v = `'{}'::${ty}`;
      else continue;
      kol.push(`"${c.name}"`); nil.push(v);
    }
    sql += `do $$ begin insert into "${t.schema}"."${t.table}"(${kol.join(",")}) values (${nil.join(",")}); exception when others then raise notice 'lewat ${t.table}: %', sqlerrm; end $$;\n`;
  }
}
const out = jalan(sql);
const lewat = new Set([...out.matchAll(/lewat (\w+)/g)].map((m) => m[1]));
const sisa = jalan("select count(*) filter (where n_live_tup=0) from pg_stat_user_tables where schemaname='public' or schemaname like '%\\_internal';");
console.log(JSON.stringify({ tabel_kosong_awal: [...kosong].length, tabel_gagal_sebagian: lewat.size, contoh: [...lewat].slice(0, 8) }), "sisa kosong (stat):", sisa.trim());
