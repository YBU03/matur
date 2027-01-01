#!/usr/bin/env node
// Pengganti `psql -At` untuk server tanpa psql (Hostinger). SQL dibaca dari stdin.
// Sesi dipaksa READ ONLY: semua perintah tulis ke Supabase DITOLAK database.
// Alamat koneksi (Session pooler URI, password ter-URL-encode) dibaca dari ~/migrasi-supabase.txt — tidak pernah dicetak.
// Butuh: npm install pg@8.16.3 pg-copy-streams@7.0.0
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import pg from "pg";
import { to as copyTo } from "pg-copy-streams";
const url = readFileSync(process.env.SUPABASE_URI_FILE ?? homedir() + "/migrasi-supabase.txt", "utf8").trim();
let sql = ""; for await (const c of process.stdin) sql += c;
sql = sql.trim().replace(/;\s*$/, "");
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false }, types: { getTypeParser: () => (v) => v }, application_name: "matoer-migrasi-baca" });
try {
  await c.connect();
  await c.query("SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY");
  await c.query("SET statement_timeout = '10min'");
  if (/^copy\s/i.test(sql)) {
    await new Promise((ok, gagal) => { const s = c.query(copyTo(sql)); s.on("error", gagal); s.on("end", ok); s.pipe(process.stdout, { end: false }); });
  } else {
    const r = await c.query({ text: sql, rowMode: "array" });
    const out = (r.rows ?? []).map((row) => row.map((v) => (v == null ? "" : String(v))).join("|")).join("\n");
    process.stdout.write(out ? out + "\n" : "");
  }
  await c.end();
} catch (e) {
  process.stderr.write("ERROR: " + String(e?.message ?? e).replace(/postgres(ql)?:\/\/[^\s]+/g, "[alamat]") + "\n");
  process.exit(1);
}
