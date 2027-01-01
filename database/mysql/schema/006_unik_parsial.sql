-- M5d/MariaDB: 11 indeks UNIK PARSIAL PostgreSQL (CREATE UNIQUE INDEX … WHERE …).
-- MariaDB tidak punya indeks fungsional: setiap indeks memakai kolom VIRTUAL INVISIBLE `_u_<nama>`
-- (tidak ikut SELECT * / INSERT tanpa daftar kolom, tidak memakan ruang) + UNIQUE INDEX bernama PG.
-- Pola: ekspresi bernilai NULL bila baris di luar WHERE (NULL tidak pernah bentrok di indeks unik,
-- sama seperti PG yang tidak mengindeks baris itu); CONCAT menghasilkan NULL bila salah satu kolom NULL,
-- setara "NULL selalu berbeda" di PG. Kolasi utf8mb4_bin agar perbandingan persis seperti teks PG.
-- Kolom berisi uuid/tanggal saja memakai ascii_bin (MariaDB menolak konversi ascii→utf8mb4 di dalam IF kolom virtual);
-- kolom campuran menaruh bagian teks utf8mb4 di depan dan uuid (panjang tetap 36) di belakang agar pemisahan tetap unik.
-- Kolom uuid CHAR(36) dibungkus RTRIM(): MariaDB menolak kolom CHAR langsung di kolom virtual berindeks
-- (hasilnya bergantung sql_mode PAD_CHAR_TO_FULL_LENGTH); uuid tidak pernah berakhir spasi, jadi nilainya sama.
-- Nama indeks = nama PG, sehingga galat 1062 diterjemahkan galat.ts menjadi pesan PG yang sama.

ALTER TABLE sesi_kas
  ADD COLUMN _u_sesi_kas_terbuka VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin
    AS (IF(ditutup_at IS NULL, CONCAT(RTRIM(outlet_id), '|', RTRIM(kasir_id)), NULL)) VIRTUAL INVISIBLE,
  ADD COLUMN _u_satu_pos_tim_outlet VARCHAR(140) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
    AS (IF(ditutup_at IS NULL AND pos_tim, CONCAT(LEFT(mode, 100), '|', RTRIM(outlet_id)), NULL)) VIRTUAL INVISIBLE,
  ADD UNIQUE INDEX sesi_kas_terbuka (_u_sesi_kas_terbuka),
  ADD UNIQUE INDEX satu_pos_tim_outlet (_u_satu_pos_tim_outlet);

CREATE UNIQUE INDEX absensi_jadwal_unik ON absensi (jadwal_id);

ALTER TABLE pengajuan_izin
  ADD COLUMN _u_izin_aktif_unik VARCHAR(60) CHARACTER SET ascii COLLATE ascii_bin
    AS (IF(status COLLATE utf8mb4_bin IN ('menunggu', 'disetujui'), CONCAT(RTRIM(pengguna_id), '|', tanggal), NULL)) VIRTUAL INVISIBLE,
  ADD UNIQUE INDEX izin_aktif_unik (_u_izin_aktif_unik);

ALTER TABLE setoran_omzet
  ADD COLUMN _u_satu_pengajuan_perpindahan VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin
    AS (IF(perpindahan_id IS NOT NULL AND status COLLATE utf8mb4_bin IN ('menunggu', 'disetujui'), RTRIM(perpindahan_id), NULL)) VIRTUAL INVISIBLE,
  ADD UNIQUE INDEX satu_pengajuan_perpindahan (_u_satu_pengajuan_perpindahan);

ALTER TABLE matur_internal__pos_reset
  ADD COLUMN _u_pos_reset_sesi_id_idx VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin
    AS (IF(selesai_at IS NULL, RTRIM(sesi_id), NULL)) VIRTUAL INVISIBLE,
  ADD UNIQUE INDEX pos_reset_sesi_id_idx (_u_pos_reset_sesi_id_idx);

ALTER TABLE matur_internal__pos_pindah
  ADD COLUMN _u_pos_pindah_sesi_id_idx VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin
    AS (IF(selesai_at IS NULL AND batal_at IS NULL, RTRIM(sesi_id), NULL)) VIRTUAL INVISIBLE,
  ADD UNIQUE INDEX pos_pindah_sesi_id_idx (_u_pos_pindah_sesi_id_idx);

ALTER TABLE pos_serah_terima
  ADD COLUMN _u_pos_satu_pic VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin
    AS (IF(selesai_at IS NULL, RTRIM(sesi_id), NULL)) VIRTUAL INVISIBLE,
  ADD UNIQUE INDEX pos_satu_pic (_u_pos_satu_pic);

ALTER TABLE pos_kas_internal__shift_baru
  ADD COLUMN _u_shift_baru_aktif VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin
    AS (IF(selesai_at IS NULL, RTRIM(sesi_id), NULL)) VIRTUAL INVISIBLE,
  ADD UNIQUE INDEX shift_baru_aktif (_u_shift_baru_aktif);

-- lower(kemasan): teks dipotong 400 karakter untuk batas panjang kunci (kemasan praktis < 50 karakter).
ALTER TABLE menu
  ADD COLUMN _u_menu_kemasan_unik VARCHAR(440) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
    AS (IF(deleted_at IS NULL AND induk_id IS NOT NULL, CONCAT(LOWER(LEFT(kemasan, 400)), '|', RTRIM(induk_id)), NULL)) VIRTUAL INVISIBLE,
  ADD UNIQUE INDEX menu_kemasan_unik (_u_menu_kemasan_unik);

-- (sumber_penjualan ->> 'sha256'/'ref'): JSON null / kunci hilang = NULL (seperti ->> di PG).
ALTER TABLE transaksi
  ADD COLUMN _u_transaksi_sumber_ref VARCHAR(450) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
    AS (IF(sumber_penjualan IS NOT NULL, CONCAT(
      IF(JSON_TYPE(JSON_EXTRACT(sumber_penjualan, '$.sha256')) = 'NULL', NULL, LEFT(JSON_UNQUOTE(JSON_EXTRACT(sumber_penjualan, '$.sha256')), 200)), '|',
      IF(JSON_TYPE(JSON_EXTRACT(sumber_penjualan, '$.ref')) = 'NULL', NULL, LEFT(JSON_UNQUOTE(JSON_EXTRACT(sumber_penjualan, '$.ref')), 200)), '|', RTRIM(outlet_id)), NULL)) VIRTUAL INVISIBLE,
  ADD UNIQUE INDEX transaksi_sumber_ref (_u_transaksi_sumber_ref);
