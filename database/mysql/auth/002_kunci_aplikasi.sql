-- Pengganti pg_advisory_xact_lock: 4096 baris kunci; SELECT … FOR UPDATE pada baris crc32(nama) % 4096
-- ditahan sampai COMMIT/ROLLBACK (semantik sama dengan advisory lock tingkat transaksi). Tabrakan hash hanya menambah antrean.
CREATE TABLE IF NOT EXISTS kunci_aplikasi (slot SMALLINT UNSIGNED NOT NULL PRIMARY KEY) ENGINE=InnoDB;
SET SESSION cte_max_recursion_depth = 5000;
INSERT IGNORE INTO kunci_aplikasi (slot)
  WITH RECURSIVE s(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM s WHERE n < 4095) SELECT n FROM s;
