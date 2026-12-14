import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generatePosCore } from "../generate-pos-core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const catalog = JSON.parse(await readFile(path.join(root, "database/mysql/reports/pos-core-catalog.json"), "utf8"));

test("staging schema retains every reviewed POS column and exact money types", async () => {
  const sql = generatePosCore(catalog);
  const saved = await readFile(path.join(root, "database/mysql/schema/001_pos_core_staging.sql"), "utf8");
  assert.equal(sql, saved, "generated SQL must be committed with its source catalog");
  for (const table of ["outlet", "sesi_kas", "transaksi", "item_transaksi"]) {
    const block = sql.match(new RegExp(`CREATE TABLE \\x60${table}\\x60 \\(([\\s\\S]*?)\\) ENGINE=InnoDB`));
    assert.ok(block, `missing ${table}`);
    const names = [...block[1].matchAll(/^  `([^`]+)` /gm)].map((m) => m[1]);
    const expected = catalog.columns.filter((c) => c.table_name === table)
      .sort((a, b) => a.ordinal_position - b.ordinal_position).map((c) => c.column_name);
    assert.deepEqual(names, expected, `column drift in ${table}`);
  }
  for (const col of ["subtotal", "diskon", "total", "hpp_teoritis", "modal_laci", "setoran", "harga"])
    assert.match(sql, new RegExp(`\\x60${col}\\x60 BIGINT`));
  assert.match(sql, /UNIQUE KEY `uq_transaksi_client_id` \(`client_id`\)/);
  assert.match(sql, /FOREIGN KEY \(`transaksi_id`\) REFERENCES `transaksi` \(`id`\)/);
});

test("unknown source type cannot silently become a MySQL column", () => {
  const changed = structuredClone(catalog);
  changed.columns.find((c) => c.table_name === "transaksi" && c.column_name === "total").data_type = "numeric";
  assert.throws(() => generatePosCore(changed), /Unreviewed type transaksi.total/);
});
