import test from "node:test";
import assert from "node:assert/strict";
import { namaTabel, petaTipe, petaDefault, petaCheck } from "../generate-mysql-ddl.mjs";

test("nama tabel skema non-public diberi awalan", () => {
  assert.equal(namaTabel("public", "transaksi"), "transaksi");
  assert.equal(namaTabel("promo_internal", "pesanan"), "promo_internal__pesanan");
});

test("keputusan tipe M0", () => {
  assert.match(petaTipe({ type: "uuid" }, false)[0], /^CHAR\(36\) CHARACTER SET ascii COLLATE ascii_bin$/);
  assert.equal(petaTipe({ type: "timestamp with time zone" }, false)[0], "DATETIME(6)");
  assert.equal(petaTipe({ type: "uuid[]" }, false)[0], "JSON");
  assert.equal(petaTipe({ type: "jsonb" }, false)[0], "JSON");
  assert.equal(petaTipe({ type: "numeric(14,4)" }, false)[0], "DECIMAL(14,4)");
  assert.equal(petaTipe({ type: "numeric" }, false)[0], "DECIMAL(38,10)");
  assert.equal(petaTipe({ type: "text" }, true)[0], "VARCHAR(255)");
  assert.equal(petaTipe({ type: "mode_data", enum: ["asli", "simulasi"] }, false)[0], "ENUM('asli','simulasi')");
});

test("default dan check diterjemahkan atau dicatat", () => {
  assert.equal(petaDefault("now()", "DATETIME(6)")[0], "CURRENT_TIMESTAMP(6)");
  assert.equal(petaDefault("gen_random_uuid()", "CHAR(36)")[0], "(uuid())");
  assert.equal(petaDefault("'asli'::mode_data", "ENUM('asli')")[0], "'asli'");
  assert.equal(petaDefault("public.tgl_op(now())", "DATE")[0], null);
  assert.equal(petaCheck("CHECK ((jenis = ANY (ARRAY['a'::text, 'b'::text])))"), "(`jenis` IN ('a', 'b'))");
  assert.equal(petaCheck("CHECK ((jumlah > 0))"), "(jumlah > 0)");
  assert.equal(petaCheck("CHECK ((cardinality(x) > 0))"), "(JSON_LENGTH(`x`) > 0)");
  assert.equal(petaCheck("CHECK (((nik IS NULL) OR (nik ~ '^[0-9]{16}$'::text)))"), "((nik IS NULL) OR (REGEXP_LIKE(`nik`, '^[0-9]{16}$', 'c')))");
  assert.equal(petaCheck("CHECK ((bulan ~ '^\\d{4}-\\d{2}$'::text))"), "(REGEXP_LIKE(`bulan`, '^\\\\d{4}-\\\\d{2}$', 'c'))");
  assert.equal(petaCheck("CHECK ((x && y))"), null);
});
