// Tambahkan CHECK dari schema/001_tables.sql yang belum ada di database MySQL (idempoten, tanpa memuat ulang data).
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const MY = (process.env.MY_CMD ?? "docker exec -i matoer-mysql mysql -uroot -psandbox-lokal --default-character-set=utf8mb4 matoer").split(" ");
const my = (sql) => { const r = spawnSync(MY[0], [...MY.slice(1), "-N", "-B"], { input: sql, encoding: "utf8" }); return { out: r.stdout, err: (r.stderr ?? "").split("\n").filter((l) => l && !/Using a password/.test(l)).join("\n") }; };
const ddl = readFileSync("database/mysql/schema/001_tables.sql", "utf8");
const ada = new Set(my("SELECT CONSTRAINT_NAME FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE();").out.split("\n").filter(Boolean));
let tambah = 0, gagal = 0;
for (const blok of ddl.split(/\nCREATE TABLE IF NOT EXISTS /).slice(1)) {
  const tabel = blok.match(/^`([^`]+)`/)[1];
  for (const m of blok.matchAll(/^  CONSTRAINT `([^`]+)` CHECK (.*?),?$/gm)) {
    if (ada.has(m[1])) continue;
    const r = my(`ALTER TABLE \`${tabel}\` ADD CONSTRAINT \`${m[1]}\` CHECK ${m[2]};`);
    if (r.err) { gagal++; console.error(`${tabel}.${m[1]}: ${r.err}`); } else tambah++;
  }
}
console.log(JSON.stringify({ tambah, gagal }));
process.exitCode = gagal ? 1 : 0;
