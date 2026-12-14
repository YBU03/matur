#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const data = JSON.parse(
  await readFile(
    path.join(root, "database/mysql/reports/active-catalog.json"),
    "utf8",
  ),
);
function map(c) {
  const [schema, table, column, type, , nullable, p, s, length] = c;
  let candidate = null,
    gate = "manual";
  const scalar = {
    uuid: "CHAR(36) ASCII COLLATE ascii_bin",
    boolean: "BOOLEAN",
    smallint: "SMALLINT",
    integer: "INT",
    bigint: "BIGINT",
    text: "LONGTEXT",
    date: "DATE",
    json: "JSON",
    jsonb: "JSON",
  };
  if (
    type === "numeric" &&
    Number.isInteger(p) &&
    Number.isInteger(s) &&
    p >= 1 &&
    p <= 65 &&
    s >= 0 &&
    s <= 30 &&
    s <= p
  ) {
    candidate = `DECIMAL(${p},${s})`;
    gate = "exact-fit-validation";
  } else if (scalar[type]) {
    candidate = scalar[type];
    gate =
      type === "uuid"
        ? "stable-id-validation"
        : type === "bigint"
          ? "string-transport-validation"
          : ["json", "jsonb"].includes(type)
            ? "json-numeric-and-query-review"
            : "semantic-and-data-validation";
  } else if (type === "character varying" && length) {
    candidate = `VARCHAR(${length})`;
    gate = "collation-index-row-size-review";
  } else if (type === "timestamp with time zone") {
    candidate = "DATETIME(6)";
    gate = "utc-conversion-and-date-range-review";
  } else if (type === "timestamp without time zone") {
    candidate = "DATETIME(6)";
    gate = "wall-clock-semantics-and-range-review";
  }
  return {
    source: `${schema}.${table}.${column}`,
    type,
    nullable: nullable === "YES",
    candidate,
    gate,
  };
}
const mappings = data.core_columns.map(map),
  blocked = data.numeric_columns.filter(
    (c) =>
      c[3] !== "numeric" ||
      c[4] === null ||
      c[5] === null ||
      c[4] > 65 ||
      c[5] > 30 ||
      c[5] < 0 ||
      c[5] > c[4],
  );
const text = `# Plan skema inti MySQL — belum DDL siap produksi\n\nSumber: active-catalog.json (${data.captured_on}). Setiap kandidat masih perlu validasi nilai, constraint, indeks, kolasi dan izin. Tidak ada tabel bisnis dibuat oleh alat ini.\n\n## Kolom inti\n\n| Sumber | Tipe sumber | Kandidat MySQL | Gate |\n|---|---|---|---|\n${mappings.map((r) => `| ${r.source} | ${r.type} | ${r.candidate ?? "BELUM DIPUTUSKAN"} | ${r.gate} |`).join("\n")}\n\n## Numerik yang wajib pemeriksaan lanjutan (seluruh schema aplikasi)\n\n${blocked.map((c) => `- ${c[0]}.${c[1]}.${c[2]}: ${c[3]} (${c[4] ?? "unbounded"},${c[5] ?? "unbounded"})`).join("\n")}\n\nNUMERIC tanpa precision/scale tidak dipaksa menjadi DECIMAL default. FLOAT/REAL tidak dianggap nominal eksak. Profil nilai aktual dan aturan bisnis harus diputuskan sebelum DDL/import. Enum/array dan tipe khusus tetap manual; default/FK/trigger/RLS/RPC belum dikonversi.\n`;
await writeFile(path.join(root, "database/mysql/reports/schema-plan.md"), text);
console.log(
  JSON.stringify({
    coreColumns: mappings.length,
    manualType: mappings.filter((r) => !r.candidate).length,
    numericReview: blocked.length,
  }),
);
