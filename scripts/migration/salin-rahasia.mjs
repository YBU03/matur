#!/usr/bin/env node
// M7: pindahkan isi Supabase Vault (vault.decrypted_secrets) → tabel rahasia_app MariaDB, dienkripsi AES-256-GCM
// dengan MATOER_KUNCI_RAHASIA (HARUS sama dengan env aplikasi). Nilai rahasia tidak pernah dicetak; hanya jumlah.
// Pemakaian: PG_CMD="node ~/migrasi/psql-baca.mjs" MY_CMD="mariadb --defaults-file=~/migrasi/my.cnf u382922861_matoer" \
//   MATOER_KUNCI_RAHASIA="<base64 32 byte>" node scripts/migration/salin-rahasia.mjs
import { spawnSync } from "node:child_process";
import { createCipheriv, randomBytes } from "node:crypto";

const PG = (process.env.PG_CMD ?? "").split(" ").filter(Boolean);
const MY = (process.env.MY_CMD ?? "").split(" ").filter(Boolean);
const k = Buffer.from(process.env.MATOER_KUNCI_RAHASIA ?? "", "base64");
if (!PG.length || !MY.length || k.length !== 32) throw new Error("PG_CMD, MY_CMD, MATOER_KUNCI_RAHASIA (32 byte base64) wajib");
const enkripsi = (t) => { const iv = randomBytes(12); const c = createCipheriv("aes-256-gcm", k, iv); const isi = Buffer.concat([c.update(t, "utf8"), c.final()]); return Buffer.concat([iv, c.getAuthTag(), isi]).toString("base64"); };
const unescape = (v) => v === "\\N" ? null : v.replace(/\\(.)/g, (_, x) => ({ t: "\t", n: "\n", r: "\r", "\\": "\\" })[x] ?? x);
const lit = (v) => v == null ? "NULL" : "'" + v.replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/\r/g, "\\r").replace(/\n/g, "\\n") + "'";

const r = spawnSync(PG[0], PG.slice(1), { input: "copy (select id::text, coalesce(name, id::text), description, decrypted_secret, to_char(created_at at time zone 'UTC','YYYY-MM-DD HH24:MI:SS.US'), to_char(updated_at at time zone 'UTC','YYYY-MM-DD HH24:MI:SS.US') from vault.decrypted_secrets order by id) to stdout;", encoding: "utf8", maxBuffer: 1 << 26 });
if (r.status !== 0) throw new Error("baca vault gagal: " + r.stderr);
const baris = r.stdout.split("\n").filter(Boolean).map((l) => l.split("\t").map(unescape));
const nilai = baris.filter((b) => b[3] != null).map(([id, nama, ket, isi, dibuat, diubah]) =>
  `(${lit(id)},${lit(nama.slice(0, 255))},${lit(ket ? ket.slice(0, 255) : null)},${lit(enkripsi(isi))},${lit(dibuat)},${lit(diubah)})`);
if (nilai.length) {
  const m = spawnSync(MY[0], MY.slice(1), { input: `SET time_zone='+00:00'; SET NAMES utf8mb4;\nREPLACE INTO rahasia_app (id, nama, keterangan, sandi, dibuat_at, diubah_at) VALUES ${nilai.join(",")};\nSELECT COUNT(*) FROM rahasia_app;`, encoding: "utf8" });
  if (m.status !== 0) throw new Error("tulis rahasia_app gagal: " + m.stderr);
  console.log(JSON.stringify({ vault: baris.length, disalin: nilai.length, rahasia_app: Number(m.stdout.trim().split("\n").at(-1)) }));
} else console.log(JSON.stringify({ vault: baris.length, disalin: 0 }));
