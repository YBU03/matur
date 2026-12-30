-- Port MySQL 8.4 dari public.omzet_hari_ini (M2 contoh). Dijalankan oleh service backend sebagai query berparameter:
--   @p_outlet (CHAR(36) atau NULL), @p_mode ('asli'/'simulasi'), @sekarang (DATETIME(6) UTC; default NOW(6)).
-- Otorisasi (RLS boleh_outlet) WAJIB dicek service sebelum query ini; MySQL tidak punya RLS.
-- WIB = UTC+7 tetap (Indonesia tanpa DST). Tutup buku: perusahaan.jam_tutup_buku (default 3) berlaku sejak tutup_buku_mulai 2026-11-02.
SET @sekarang = COALESCE(@sekarang, UTC_TIMESTAMP(6));
SET @jam_tb = COALESCE((SELECT jam_tutup_buku FROM perusahaan LIMIT 1), 3);
SET @mulai_tb = DATE '2026-11-02';
SET @wib = @sekarang + INTERVAL 7 HOUR;
SET @hari = IF(@sekarang < TIMESTAMP(@mulai_tb) - INTERVAL 7 HOUR, DATE(@wib), DATE(@wib - INTERVAL @jam_tb HOUR));
SET @awal = IF(@hari < @mulai_tb, TIMESTAMP(@hari), TIMESTAMP(@hari) + INTERVAL @jam_tb HOUR) - INTERVAL 7 HOUR;

WITH t AS (
  SELECT tr.outlet_id, tr.total, tr.created_at, tr.created_at >= @awal AS kini
  FROM transaksi tr
  WHERE tr.status = 'lunas' AND tr.mode = @p_mode
    AND (@p_outlet IS NULL OR tr.outlet_id = @p_outlet)
    AND (@p_outlet IS NOT NULL OR EXISTS (SELECT 1 FROM outlet od WHERE od.id = tr.outlet_id AND od.tampil_dashboard_pos))
    AND tr.created_at >= @awal - INTERVAL 1 DAY
    AND tr.created_at <= @sekarang
    AND (tr.created_at >= @awal OR tr.created_at <= @sekarang - INTERVAL 1 DAY)
)
SELECT JSON_OBJECT(
  'hari', DATE_FORMAT(@hari, '%Y-%m-%d'),
  'omzet', COALESCE((SELECT SUM(total) FROM t WHERE kini), 0),
  'trx', (SELECT COUNT(*) FROM t WHERE kini),
  'terakhir', (SELECT DATE_FORMAT(MAX(created_at), '%Y-%m-%d %H:%i:%s.%f') FROM t WHERE kini),
  'kemarin_omzet', COALESCE((SELECT SUM(total) FROM t WHERE NOT kini), 0),
  'kemarin_trx', (SELECT COUNT(*) FROM t WHERE NOT kini),
  'outlet', COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('outlet_id', outlet_id, 'nama', nama, 'omzet', omzet, 'trx', trx)) FROM (
      SELECT t.outlet_id, o.nama, SUM(t.total) omzet, COUNT(*) trx FROM t JOIN outlet o ON o.id = t.outlet_id
      WHERE t.kini GROUP BY t.outlet_id, o.nama ORDER BY omzet DESC, t.outlet_id) x), JSON_ARRAY()),
  'jam', COALESCE((SELECT JSON_ARRAYAGG(JSON_OBJECT('jam', jam, 'trx', trx)) FROM (
      SELECT HOUR(created_at + INTERVAL 7 HOUR) jam, COUNT(*) trx FROM t WHERE kini
      GROUP BY jam ORDER BY (jam + 24 - @jam_tb) % 24) x), JSON_ARRAY())
) AS hasil;
