#!/usr/bin/env node
// Generates a copy-only MySQL 8.4 staging schema from reviewed source metadata.
// No service connections, secrets, or business rows are read by this script.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = path.join(root, "database/mysql/reports/pos-core-catalog.json");
const target = path.join(root, "database/mysql/schema/001_pos_core_staging.sql");
const order = ["outlet", "sesi_kas", "transaksi", "item_transaksi"];
const uuid = "CHAR(36) CHARACTER SET ascii COLLATE ascii_bin";
const enumValues = (catalog, type) => catalog.enums
  .filter((row) => row.typname === type)
  .sort((a, b) => a.enumsortorder - b.enumsortorder)
  .map((row) => row.enumlabel);

export function generatePosCore(catalog) {
  if (!Array.isArray(catalog?.columns) || !Array.isArray(catalog?.enums))
    throw new Error("Source catalog is incomplete.");
  const statements = [
    "-- COPY-ONLY staging schema. Never point the production app here.",
    "-- IDs and money values are copied exactly; DATETIME(6) must contain UTC.",
    "-- External FKs (pengguna, menu, brand, etc.) and business RPCs are pending.",
    "-- MySQL 8.4, InnoDB, utf8mb4. No automatic UUID/amount defaults.",
    "USE matoer_mysql_sandbox;",
    "",
  ];
  for (const table of order) {
    const cols = catalog.columns.filter((x) => x.table_name === table)
      .sort((a, b) => a.ordinal_position - b.ordinal_position);
    if (!cols.length) throw new Error(`Missing source table: ${table}`);
    const lines = [];
    const enumChecks = [];
    for (const col of cols) {
      let type;
      switch (col.data_type) {
        case "uuid": type = uuid; break;
        case "text": type = "LONGTEXT"; break;
        case "integer": type = "INT"; break;
        case "bigint": type = "BIGINT"; break;
        case "date": type = "DATE"; break;
        case "timestamp with time zone": type = "DATETIME(6)"; break;
        case "boolean": type = "BOOLEAN"; break;
        case "double precision": type = "DOUBLE"; break; // outlet GPS only
        case "jsonb": case "ARRAY": type = "JSON"; break;
        case "USER-DEFINED": {
          const values = enumValues(catalog, col.udt_name);
          if (!values.length || values.some((v) => !/^[a-z_]+$/.test(v)))
            throw new Error(`Unreviewed enum ${col.udt_name}`);
          type = "VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";
          enumChecks.push(`  CONSTRAINT \`ck_${table}_${col.column_name}\` CHECK (\`${col.column_name}\` IN (${values.map((v) => `'${v}'`).join(", ")}))`);
          break;
        }
        default: throw new Error(`Unreviewed type ${table}.${col.column_name}: ${col.data_type}`);
      }
      lines.push(`  \`${col.column_name}\` ${type} ${col.is_nullable === "NO" ? "NOT NULL" : "NULL"}`);
    }
    lines.push("  PRIMARY KEY (`id`)");
    lines.push(...enumChecks);
    if (table === "sesi_kas") {
      lines.push("  KEY `ix_sesi_outlet_dibuka` (`outlet_id`, `dibuka_at`)");
      lines.push("  CONSTRAINT `ck_sesi_rekap_status` CHECK (`rekap_status` IN ('sementara', 'final'))");
      lines.push("  CONSTRAINT `ck_sesi_pending_offline` CHECK (`pending_offline` >= 0)");
      lines.push("  CONSTRAINT `fk_sesi_outlet` FOREIGN KEY (`outlet_id`) REFERENCES `outlet` (`id`)");
    }
    if (table === "transaksi") {
      lines.push("  UNIQUE KEY `uq_transaksi_client_id` (`client_id`)");
      lines.push("  KEY `ix_transaksi_outlet_created` (`outlet_id`, `created_at`)");
      lines.push("  KEY `ix_transaksi_sesi` (`sesi_kas_id`)");
      lines.push("  CONSTRAINT `ck_transaksi_status` CHECK (`status` IN ('lunas', 'void', 'dihapus'))");
      lines.push("  CONSTRAINT `ck_transaksi_tipe` CHECK (`tipe` IN ('dine_in', 'take_away'))");
      lines.push("  CONSTRAINT `ck_transaksi_status_sebelum` CHECK (`status_sebelum` IS NULL OR `status_sebelum` IN ('lunas', 'void'))");
      lines.push("  CONSTRAINT `fk_transaksi_outlet` FOREIGN KEY (`outlet_id`) REFERENCES `outlet` (`id`)");
      lines.push("  CONSTRAINT `fk_transaksi_sesi` FOREIGN KEY (`sesi_kas_id`) REFERENCES `sesi_kas` (`id`)");
    }
    if (table === "item_transaksi") {
      lines.push("  KEY `ix_item_transaksi` (`transaksi_id`)");
      lines.push("  CONSTRAINT `ck_item_qty` CHECK (`qty` > 0)");
      lines.push("  CONSTRAINT `ck_item_varian_array` CHECK (JSON_TYPE(`varian_ids`) = 'ARRAY')");
      lines.push("  CONSTRAINT `fk_item_transaksi` FOREIGN KEY (`transaksi_id`) REFERENCES `transaksi` (`id`) ON DELETE CASCADE");
    }
    statements.push(`CREATE TABLE \`${table}\` (\n${lines.join(",\n")}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;`, "");
  }
  return statements.join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const catalog = JSON.parse(await readFile(source, "utf8"));
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, generatePosCore(catalog));
  console.log(`Generated ${target} from ${catalog.columns.length} source columns.`);
}
