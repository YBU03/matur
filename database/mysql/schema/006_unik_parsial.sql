-- M5d: 11 indeks UNIK PARSIAL PostgreSQL (CREATE UNIQUE INDEX … WHERE …) sebagai indeks fungsional MySQL 8.
-- Pola: ekspresi bernilai NULL bila baris di luar WHERE (NULL tidak pernah bentrok di indeks unik MySQL,
-- sama seperti PG yang tidak mengindeks baris itu); CONCAT menghasilkan NULL bila salah satu kolom NULL,
-- setara "NULL selalu berbeda" di PG. Kolaborasi utf8mb4_bin agar perbandingan persis seperti teks PG.
-- Nama indeks = nama PG, sehingga galat 1062 diterjemahkan galat.ts menjadi pesan PG yang sama.

CREATE UNIQUE INDEX sesi_kas_terbuka ON sesi_kas ((CAST(IF(ditutup_at IS NULL, CONCAT(outlet_id, '|', kasir_id), NULL) AS CHAR(80) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
CREATE UNIQUE INDEX satu_pos_tim_outlet ON sesi_kas ((CAST(IF(ditutup_at IS NULL AND pos_tim, CONCAT(LEFT(mode, 100), '|', outlet_id), NULL) AS CHAR(140) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
CREATE UNIQUE INDEX absensi_jadwal_unik ON absensi (jadwal_id);
CREATE UNIQUE INDEX izin_aktif_unik ON pengajuan_izin ((CAST(IF(status COLLATE utf8mb4_bin IN ('menunggu', 'disetujui'), CONCAT(pengguna_id, '|', tanggal), NULL) AS CHAR(60) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
CREATE UNIQUE INDEX satu_pengajuan_perpindahan ON setoran_omzet ((CAST(IF(perpindahan_id IS NOT NULL AND status COLLATE utf8mb4_bin IN ('menunggu', 'disetujui'), perpindahan_id, NULL) AS CHAR(36) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
CREATE UNIQUE INDEX pos_reset_sesi_id_idx ON matur_internal__pos_reset ((CAST(IF(selesai_at IS NULL, sesi_id, NULL) AS CHAR(36) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
CREATE UNIQUE INDEX pos_pindah_sesi_id_idx ON matur_internal__pos_pindah ((CAST(IF(selesai_at IS NULL AND batal_at IS NULL, sesi_id, NULL) AS CHAR(36) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
CREATE UNIQUE INDEX pos_satu_pic ON pos_serah_terima ((CAST(IF(selesai_at IS NULL, sesi_id, NULL) AS CHAR(36) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
CREATE UNIQUE INDEX shift_baru_aktif ON pos_kas_internal__shift_baru ((CAST(IF(selesai_at IS NULL, sesi_id, NULL) AS CHAR(36) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
-- lower(kemasan): teks dipotong 400 karakter untuk batas panjang kunci (kemasan praktis < 50 karakter).
CREATE UNIQUE INDEX menu_kemasan_unik ON menu ((CAST(IF(deleted_at IS NULL AND induk_id IS NOT NULL, CONCAT(induk_id, '|', LOWER(LEFT(kemasan, 400))), NULL) AS CHAR(440) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
-- (sumber_penjualan ->> 'sha256'/'ref'): JSON null / kunci hilang = NULL (seperti ->> di PG).
CREATE UNIQUE INDEX transaksi_sumber_ref ON transaksi ((CAST(IF(sumber_penjualan IS NOT NULL, CONCAT(CONVERT(outlet_id USING utf8mb4) COLLATE utf8mb4_bin, '|',
  IF(JSON_TYPE(JSON_EXTRACT(sumber_penjualan, '$.sha256')) = 'NULL', NULL, LEFT(JSON_UNQUOTE(JSON_EXTRACT(sumber_penjualan, '$.sha256')), 200) COLLATE utf8mb4_bin), '|',
  IF(JSON_TYPE(JSON_EXTRACT(sumber_penjualan, '$.ref')) = 'NULL', NULL, LEFT(JSON_UNQUOTE(JSON_EXTRACT(sumber_penjualan, '$.ref')), 200) COLLATE utf8mb4_bin)), NULL) AS CHAR(450) CHARACTER SET utf8mb4) COLLATE utf8mb4_bin));
