#!/usr/bin/env node
// Generate MySQL 8.4 DDL from the PostgreSQL catalog snapshot (database/mysql/reports/katalog-postgres.json).
// Offline: no database credentials. Output: database/mysql/schema/001_tables.sql, 002_foreign_keys.sql,
// plus reports/ddl-catatan.md (every construct that could not be translated 1:1, so nothing is silently lost).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const katalog = JSON.parse(readFileSync(resolve(root, "database/mysql/reports/katalog-postgres.json"), "utf8"));

/** MySQL has no schemas inside one database: public.x → x, other_schema.x → other_schema__x. */
export const namaTabel = (schema, table) => (schema === "public" ? table : `${schema}__${table}`);
const q = (s) => "`" + s.replace(/`/g, "``") + "`";
const catatan = [];
const note = (t, s) => catatan.push(`- \`${t}\`: ${s}`);

/** Columns used in a key/index must have bounded length in MySQL. */
function kolomTerindeks(t) {
  const s = new Set();
  for (const c of t.constraints ?? []) for (const k of c.cols ?? []) if (["p", "u", "f"].includes(c.type)) s.add(k);
  for (const i of t.indexes ?? []) if (!i.partial && !i.expr && i.method === "btree") for (const k of i.cols ?? []) s.add(k);
  return s;
}

/** Type decision table (M0). Returns [mysqlType, note|null]. */
export function petaTipe(col, terindeks) {
  const ty = col.type;
  if (col.enum) return [`ENUM(${col.enum.map((e) => `'${e.replace(/'/g, "''")}'`).join(",")})`, null];
  if (ty.endsWith("[]")) return ["JSON", "array PostgreSQL → JSON array (urutan dipertahankan)"];
  const base = ty.replace(/\(.*\)/, "").trim();
  const args = (ty.match(/\(([^)]*)\)/) ?? [])[1];
  switch (base) {
    case "uuid": return ["CHAR(36) CHARACTER SET ascii COLLATE ascii_bin", null];
    case "text": case "character varying": case "citext":
      return terindeks ? ["VARCHAR(255)", "teks terindeks dibatasi 255 karakter (perlu cek panjang data saat gladi)"] : ["LONGTEXT", null];
    case "character": return [`CHAR(${args ?? 1})`, null];
    case "bigint": return ["BIGINT", null];
    case "integer": return ["INT", null];
    case "smallint": return ["SMALLINT", null];
    case "boolean": return ["BOOLEAN", null];
    case "numeric": return args ? [`DECIMAL(${args})`, null] : ["DECIMAL(38,10)", "numeric tanpa presisi → DECIMAL(38,10); gladi wajib membuktikan tidak ada nilai terpotong"];
    case "real": return ["FLOAT", "real (non-uang, mis. akurasi GPS)"];
    case "double precision": return ["DOUBLE", "double (non-uang, mis. koordinat)"];
    case "date": return ["DATE", null];
    case "timestamp with time zone": return ["DATETIME(6)", null]; // stored as UTC
    case "timestamp without time zone": return ["DATETIME(6)", null];
    case "time without time zone": return ["TIME(6)", null];
    case "jsonb": case "json": return ["JSON", null];
    case "bytea": return ["LONGBLOB", null];
    case "inet": return ["VARCHAR(45)", null];
    case "interval": return ["VARCHAR(64)", "interval disimpan teks ISO; aritmetika dipindah ke aplikasi"];
    default: return ["LONGTEXT", `tipe ${ty} belum dikenal → LONGTEXT (PERLU KEPUTUSAN)`];
  }
}

/** Translate a column default. Returns [sql|null, note|null]. */
export function petaDefault(def, mysqlType) {
  if (def == null) return [null, null];
  const d = def.trim();
  if (/^now\(\)$|^clock_timestamp\(\)$|^CURRENT_TIMESTAMP$/i.test(d)) return [mysqlType.startsWith("DATETIME") ? "CURRENT_TIMESTAMP(6)" : null, mysqlType.startsWith("DATETIME") ? null : `default ${d} diisi aplikasi`];
  if (/^gen_random_uuid\(\)$|^extensions\.uuid_generate_v4\(\)$/.test(d)) return ["(uuid())", null];
  if (/^(true|false)$/.test(d)) return [d.toUpperCase(), null];
  if (/^-?\d+(\.\d+)?$/.test(d)) return [d, null];
  const lit = d.match(/^'((?:[^']|'')*)'::[\w ."]+$/);
  if (lit) {
    if (mysqlType === "JSON" || mysqlType.endsWith("LONGTEXT")) return [`(${sqlString(lit[1])})`, null];
    return [sqlString(lit[1]), null];
  }
  if (/^'\{\}'::/.test(d) && mysqlType === "JSON") return ["(JSON_ARRAY())", null];
  if (/^ARRAY\[\]::/.test(d)) return ["(JSON_ARRAY())", null];
  if (/^\(?'\[\]'::jsonb\)?$/.test(d)) return ["(JSON_ARRAY())", null];
  if (/^CURRENT_DATE$/i.test(d)) return ["(CURRENT_DATE)", null];
  return [null, `default \`${d}\` tidak diterjemahkan → wajib diisi oleh service backend`];
}
const sqlString = (s) => "'" + s.replace(/\\/g, "\\\\").replace(/'/g, "''") + "'";

/** `col = ANY (ARRAY['a'::text, ...])` → `col IN ('a',...)`; simple comparisons pass through; others noted. */
export function petaCheck(def) {
  let s = def.replace(/^CHECK \(/, "").replace(/\)( NOT VALID)?$/, "");
  s = s.replace(/\(\((\w+) = ANY \(ARRAY\[(.*?)\]\)\)\)/g, (_, c, arr) => `(${q(c)} IN (${arr.replace(/::[\w ]+/g, "")}))`);
  s = s.replace(/\((\w+) = ANY \(ARRAY\[(.*?)\]\)\)/g, (_, c, arr) => `(${q(c)} IN (${arr.replace(/::[\w ]+/g, "")}))`);
  // Ekspresi PG umum → padanan MariaDB/MySQL (fungsi deterministik yang diizinkan di CHECK).
  // MariaDB menolak REGEXP_LIKE di CHECK: pakai operator REGEXP (PCRE) + flag (?-i)/(?i) = ~ / ~* PG.
  const strMy = (lit) => "'" + lit.replace(/\\/g, "\\\\") + "'"; // isi literal PG (tanpa escape backslash) → literal MySQL
  s = s.replace(/(?:\((\w+)\)|\b(\w+)) (~\*?) '((?:[^']|'')*)'::text/g, (_, c1, c2, op, pat) => `(${q(c1 ?? c2)} REGEXP ${strMy((op === "~*" ? "(?i)" : "(?-i)") + pat)})`);
  s = s.replace(/(?:\((\w+)\)|\b(\w+)) ~~ '((?:[^']|'')*)'::text/g, (_, c1, c2, pat) => `(${q(c1 ?? c2)} LIKE ${strMy(pat)})`);
  s = s.replace(/length\(TRIM\(BOTH FROM (\w+)\)\)/g, (_, c) => `CHAR_LENGTH(TRIM(${q(c)}))`);
  s = s.replace(/octet_length\(\((\w+)\)::text\)/g, (_, c) => `LENGTH(CAST(${q(c)} AS CHAR))`);
  s = s.replace(/length\(array_to_string\((\w+), ''::text\)\)/g, (_, c) => `CHAR_LENGTH(CONCAT_WS('', ${[0, 1, 2, 3].map((i) => `JSON_UNQUOTE(JSON_EXTRACT(${q(c)}, '$[${i}]'))`).join(", ")}))`);
  s = s.replace(/\b(char_length|length)\((\w+)\)/g, (_, f, c) => `CHAR_LENGTH(${q(c)})`);
  s = s.replace(/jsonb_typeof\((\w+)\) = '(object|array)'::text/g, (_, c, t) => `JSON_TYPE(${q(c)}) = '${t.toUpperCase()}'`);
  s = s.replace(/jsonb_array_length\((\w+)\)/g, (_, c) => `JSON_LENGTH(${q(c)})`);
  s = s.replace(/cardinality\((\w+)\)/g, (_, c) => `JSON_LENGTH(${q(c)})`);
  s = s.replace(/\(\((\w+) ->> '(\w+)'::text\)\)::integer/g, (_, c, k) => `CAST(JSON_UNQUOTE(JSON_EXTRACT(${q(c)}, '$.${k}')) AS SIGNED)`);
  s = s.replace(/EXTRACT\(day FROM (\w+)\) = \((\d+)\)::numeric/g, (_, c, n) => `DAY(${q(c)}) = ${n}`);
  s = s.replace(/(?:\((\w+)\)|\b(\w+)) <@ ARRAY\[(.*?)\]/g, (_, c1, c2, arr) => `JSON_SCHEMA_VALID('${JSON.stringify({ type: "array", items: { enum: [...arr.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1]) } })}', ${q(c1 ?? c2)})`);
  s = s.replace(/array_position\((\w+), NULL::text\) IS NULL/g, (_, c) => `JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', ${q(c)})`);
  s = s.replace(/::(text|bigint|integer|numeric|date|smallint|character varying|uuid|peran)\b/g, "");
  if (/^\(?\w+\)?$/.test(s.trim())) return `(${q(s.replace(/[()]/g, "").trim())} = TRUE)`; // singleton CHECK (id)
  const tanpaLiteral = s.replace(/'(?:[^']|'')*'/g, "''");
  if (/::|~|->|&&|\bANY\b|\bALL\b|jsonb|array_|cardinality|now\(\)|<@|@>|\|\||btrim|(?<![A-Z_])length\(|lower\(|\bIS DISTINCT\b|date_trunc|extract\(/.test(tanpaLiteral.replace(/REGEXP_LIKE/g, ""))) return null;
  return s;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buat();
function buat() {
const tabel = [], fk = [];
for (const t of katalog.tables) {
  const nama = namaTabel(t.schema, t.table);
  const idx = kolomTerindeks(t);
  const baris = [];
  const autoKey = [];
  for (const c of t.columns) {
    const [tipe, n1] = petaTipe(c, idx.has(c.name));
    if (n1) note(`${nama}.${c.name}`, n1);
    let s = `  ${q(c.name)} ${tipe}`;
    if (c.generated === "s") { note(`${nama}.${c.name}`, `kolom generated: ${c.default} → dihitung backend`); }
    else {
      const [def, n2] = petaDefault(c.default, tipe);
      if (n2) note(`${nama}.${c.name}`, n2);
      if (c.identity) { s += " AUTO_INCREMENT"; if (!(t.constraints ?? []).some((k) => k.type === "p" && k.cols.length === 1 && k.cols[0] === c.name)) autoKey.push(c.name); }
      if (c.notnull) s += " NOT NULL";
      if (def != null) s += ` DEFAULT ${def}`;
    }
    baris.push(s);
  }
  for (const c of t.constraints ?? []) {
    if (c.type === "p") baris.push(`  PRIMARY KEY (${c.cols.map(q).join(", ")})`);
    else if (c.type === "u") baris.push(`  UNIQUE KEY ${q(c.name.slice(0, 64))} (${c.cols.map(q).join(", ")})`);
    else if (c.type === "c") {
      const m = petaCheck(c.def);
      if (m) baris.push(`  CONSTRAINT ${q((nama + "_" + c.name).slice(0, 64))} CHECK ${m.startsWith("(") ? m : `(${m})`}`);
      else note(nama, `CHECK \`${c.name}\` (${c.def}) → dipindah ke validasi service backend`);
    } else if (c.type === "f") {
      if (c.ref_schema === "auth") { note(nama, `FK ${c.name} → auth.${c.ref_table}: diganti tabel akun pengganti Supabase Auth (M1)`); continue; }
      if (c.ref_schema === "vault") { note(nama, `FK ${c.name} → vault.${c.ref_table}: rahasia pindah ke secret store server (bukan tabel DB)`); continue; }
      if (c.ref_schema === "storage") { note(nama, `FK ${c.name} → storage.${c.ref_table}: diganti metadata file (M5)`); continue; }
      const del = { c: " ON DELETE CASCADE", n: " ON DELETE SET NULL", r: " ON DELETE RESTRICT", a: "", d: " ON DELETE SET DEFAULT" }[c.on_delete] ?? "";
      fk.push(`ALTER TABLE ${q(nama)} ADD CONSTRAINT ${q(c.name.slice(0, 64))} FOREIGN KEY (${c.cols.map(q).join(", ")}) REFERENCES ${q(namaTabel(c.ref_schema, c.ref_table))} (${c.ref_cols.map(q).join(", ")})${del};`);
    } else if (c.type === "x") note(nama, `EXCLUDE ${c.name} (${c.def}) → dijaga service backend dengan lock`);
  }
  for (const k of autoKey) baris.push(`  UNIQUE KEY ${q((k + "_auto").slice(0, 64))} (${q(k)})`);
  for (const i of t.indexes ?? []) {
    if (i.primary) continue;
    if ((t.constraints ?? []).some((c) => c.name === i.name)) continue;
    if (i.partial || i.expr || i.method !== "btree") { note(nama, `indeks ${i.name} (${i.def.replace(/^CREATE (UNIQUE )?INDEX \S+ ON \S+ USING /, "")}) → ${i.unique ? "KEUNIKAN WAJIB dijaga service backend" : "indeks penuh/fungsional dipertimbangkan saat uji beban"}`); continue; }
    baris.push(`  ${i.unique ? "UNIQUE " : ""}KEY ${q(i.name.slice(0, 64))} (${i.cols.map(q).join(", ")})`);
  }
  if (t.rls) note(nama, "RLS aktif → otorisasi pindah ke service backend (M1, uji negatif lintas outlet)");
  tabel.push(`CREATE TABLE IF NOT EXISTS ${q(nama)} (\n${baris.join(",\n")}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;`);
}

mkdirSync(resolve(root, "database/mysql/schema"), { recursive: true });
const kepala = `-- DIBUAT OTOMATIS oleh scripts/migration/generate-mysql-ddl.mjs dari katalog PostgreSQL. Jangan edit manual.\n-- Sandbox saja; bukan skema produksi sebelum M1–M6 lulus.\n`;
writeFileSync(resolve(root, "database/mysql/schema/001_tables.sql"), kepala + "SET NAMES utf8mb4;\n\n" + tabel.join("\n\n") + "\n");
writeFileSync(resolve(root, "database/mysql/schema/002_foreign_keys.sql"), kepala + fk.join("\n") + "\n");
writeFileSync(resolve(root, "database/mysql/reports/ddl-catatan.md"), `# Catatan konversi DDL (otomatis)\n\nSetiap butir di bawah adalah bagian PostgreSQL yang tidak bisa diterjemahkan 1:1 ke MySQL dan harus ditangani service backend atau keputusan manual. Total ${catatan.length} butir.\n\n` + catatan.join("\n") + "\n");
console.log(JSON.stringify({ tabel: tabel.length, fk: fk.length, catatan: catatan.length }));
}
