-- Kolom GENERATED dari PostgreSQL yang belum ikut DDL awal (ditemukan saat port M5b).
-- PG: jumlah bigint GENERATED ALWAYS AS (round(qty * harga_satuan::numeric)::bigint) STORED
ALTER TABLE belanja_proyek_item MODIFY jumlah BIGINT GENERATED ALWAYS AS (CAST(ROUND(qty * harga_satuan) AS SIGNED)) STORED;
