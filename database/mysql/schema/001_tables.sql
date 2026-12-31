-- DIBUAT OTOMATIS oleh scripts/migration/generate-mysql-ddl.mjs dari katalog PostgreSQL. Jangan edit manual.
-- Sandbox saja; bukan skema produksi sebelum M1–M6 lulus.
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `arsip_operasional_internal__batch` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `alasan` LONGTEXT NOT NULL,
  `ringkasan` JSON NOT NULL DEFAULT ('{}'),
  `dipertahankan` JSON NOT NULL DEFAULT ('{}'),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `arsip_operasional_internal__snapshot` (
  `batch_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tabel` VARCHAR(255) NOT NULL,
  `jumlah` BIGINT NOT NULL,
  `data` JSON NOT NULL,
  `checksum` LONGTEXT NOT NULL,
  CONSTRAINT `arsip_operasional_internal__snapshot_snapshot_check` CHECK (jumlah = JSON_LENGTH(`data`)),
  CONSTRAINT `arsip_operasional_internal__snapshot_snapshot_check1` CHECK (checksum = md5((data))),
  PRIMARY KEY (`batch_id`, `tabel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `bni_internal__batas` (
  `kunci` VARCHAR(255) NOT NULL,
  `mulai` DATETIME(6) NOT NULL,
  `jumlah` INT NOT NULL,
  PRIMARY KEY (`kunci`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `bni_internal__konfigurasi` (
  `id` BOOLEAN NOT NULL DEFAULT TRUE,
  `client_id` VARCHAR(255) NOT NULL,
  `private_secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `client_secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `public_key` LONGTEXT NOT NULL,
  `aktif` BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY `konfigurasi_client_id_key` (`client_id`),
  CONSTRAINT `bni_internal__konfigurasi_konfigurasi_id_check` CHECK (`id` = TRUE),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `bni_internal__notifikasi` (
  `client_id` VARCHAR(255) NOT NULL,
  `event_id` VARCHAR(255) NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `reference_no` LONGTEXT NOT NULL,
  `body_hash` LONGTEXT NOT NULL,
  `payload` JSON NOT NULL,
  `is_test` BOOLEAN NOT NULL DEFAULT FALSE,
  `diterima_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `status` LONGTEXT NOT NULL DEFAULT ('diterima_belum_direkonsiliasi'),
  PRIMARY KEY (`client_id`, `event_id`),
  KEY `notifikasi_outlet_id_diterima_at_idx` (`outlet_id`, `diterima_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `bni_internal__outlet` (
  `kode` VARCHAR(255) NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  CONSTRAINT `bni_internal__outlet_outlet_kode_check` CHECK (`kode` IN ('KOMINOT', 'UHB')),
  UNIQUE KEY `outlet_outlet_id_key` (`outlet_id`),
  PRIMARY KEY (`kode`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `bni_internal__snap_client` (
  `client_id` VARCHAR(255) NOT NULL,
  `partner_id` VARCHAR(255) NOT NULL,
  `api_secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bank_public_key` LONGTEXT NOT NULL DEFAULT (''),
  `active` BOOLEAN NOT NULL DEFAULT FALSE,
  `environment` LONGTEXT NOT NULL DEFAULT ('sandbox'),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `bni_internal__snap_client_snap_client_check` CHECK (partner_id = client_id),
  CONSTRAINT `bni_internal__snap_client_snap_client_check1` CHECK ((NOT active) OR ((`bank_public_key` LIKE '-----BEGIN PUBLIC KEY-----%'))),
  CONSTRAINT `bni_internal__snap_client_snap_client_client_id_check` CHECK (REGEXP_LIKE(`client_id`, '^[A-Za-z0-9_-]{3,100}$', 'c')),
  CONSTRAINT `bni_internal__snap_client_snap_client_environment_check` CHECK (environment = 'sandbox'),
  UNIQUE KEY `snap_client_partner_id_key` (`partner_id`),
  PRIMARY KEY (`client_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `bni_internal__snap_inbox` (
  `client_id` VARCHAR(255) NOT NULL,
  `external_id` VARCHAR(255) NOT NULL,
  `body_hash` LONGTEXT NOT NULL,
  `payload` JSON NOT NULL,
  `environment` LONGTEXT NOT NULL DEFAULT ('sandbox'),
  `processing_status` LONGTEXT NOT NULL DEFAULT ('RECEIVED_NOT_RECONCILED'),
  `received_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `bni_internal__snap_inbox_snap_inbox_body_hash_check` CHECK (REGEXP_LIKE(`body_hash`, '^[a-f0-9]{64}$', 'c')),
  CONSTRAINT `bni_internal__snap_inbox_snap_inbox_environment_check` CHECK (environment = 'sandbox'),
  CONSTRAINT `bni_internal__snap_inbox_snap_inbox_external_id_check` CHECK (REGEXP_LIKE(`external_id`, '^[A-Za-z0-9_-]{1,36}$', 'c')),
  CONSTRAINT `bni_internal__snap_inbox_snap_inbox_payload_check` CHECK (LENGTH(CAST(`payload` AS CHAR)) <= 16384),
  PRIMARY KEY (`client_id`, `external_id`),
  CONSTRAINT `bni_internal__snap_inbox_snap_inbox_processing_status_check` CHECK (processing_status = 'RECEIVED_NOT_RECONCILED')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `gudang_internal__hpp_kiriman` (
  `item_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `hpp` DECIMAL(38,10),
  CONSTRAINT `gudang_internal__hpp_kiriman_hpp_kiriman_hpp_check` CHECK (hpp >= (0)),
  PRIMARY KEY (`item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `laporan_lanjut_internal__perintah` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `aktor` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `payload` JSON NOT NULL,
  `hasil` JSON NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__absen_request` (
  `client_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jenis` LONGTEXT NOT NULL,
  `hasil` JSON NOT NULL,
  PRIMARY KEY (`client_id`),
  KEY `absen_request_pengguna_id_idx` (`pengguna_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_hadir_riwayat` (
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `absensi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mulai_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`sesi_id`, `absensi_id`),
  KEY `pos_hadir_riwayat_absensi_id_idx` (`absensi_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_izin` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `perangkat_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `diverifikasi_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `token_hash` LONGTEXT NOT NULL,
  `mulai_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `sampai_at` DATETIME(6) NOT NULL,
  `ditarik_at` DATETIME(6),
  `katalog` JSON NOT NULL DEFAULT ('{}'),
  PRIMARY KEY (`id`),
  KEY `pos_izin_diverifikasi_oleh_idx` (`diverifikasi_oleh`),
  KEY `pos_izin_perangkat_id_idx` (`perangkat_id`),
  KEY `pos_izin_sesi_id_idx` (`sesi_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_login_gagal` (
  `username` VARCHAR(255) NOT NULL,
  `at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `id` BIGINT AUTO_INCREMENT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `pos_login_gagal_username_at_idx` (`username`, `at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_outlet_akses` (
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `username` VARCHAR(255) NOT NULL,
  `password_hash` LONGTEXT NOT NULL,
  `aktif` BOOLEAN NOT NULL DEFAULT TRUE,
  `admin_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  `password_secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  PRIMARY KEY (`outlet_id`),
  UNIQUE KEY `pos_outlet_akses_username_key` (`username`),
  KEY `pos_outlet_akses_admin_id_idx` (`admin_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_pending` (
  `client_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`client_id`),
  KEY `pos_pending_sesi_id_idx` (`sesi_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_perangkat_rahasia` (
  `perangkat_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `hash` VARCHAR(255) NOT NULL,
  UNIQUE KEY `pos_perangkat_rahasia_hash_key` (`hash`),
  PRIMARY KEY (`perangkat_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_pin` (
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kode` VARCHAR(255) NOT NULL,
  `pin_hash` LONGTEXT,
  `secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diubah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY `pos_pin_kode_key` (`kode`),
  PRIMARY KEY (`pengguna_id`),
  KEY `pos_pin_diubah_oleh_idx` (`diubah_oleh`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_pin_gagal` (
  `id` BIGINT AUTO_INCREMENT NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `perangkat_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `pos_pin_gagal_pengguna_id_at_idx` (`pengguna_id`, `at`),
  KEY `pos_pin_gagal_perangkat_id_at_idx` (`perangkat_id`, `at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_pindah` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `asal_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tujuan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `admin_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `alasan` LONGTEXT NOT NULL,
  `diminta_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `aman_at` DATETIME(6) NOT NULL,
  `bersih_at` DATETIME(6),
  `selesai_at` DATETIME(6),
  `batal_at` DATETIME(6),
  `risiko_diakui` BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT `matur_internal__pos_pindah_pos_pindah_check` CHECK (asal_id <> tujuan_id),
  PRIMARY KEY (`id`),
  KEY `pos_pindah_admin_id_idx` (`admin_id`),
  KEY `pos_pindah_asal_id_idx` (`asal_id`),
  KEY `pos_pindah_tujuan_id_idx` (`tujuan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_reset` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `asal_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `tujuan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `admin_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `alasan` LONGTEXT NOT NULL,
  `diminta_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `selesai_at` DATETIME(6),
  PRIMARY KEY (`id`),
  KEY `pos_reset_admin_id_idx` (`admin_id`),
  KEY `pos_reset_asal_id_idx` (`asal_id`),
  KEY `pos_reset_tujuan_id_idx` (`tujuan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `matur_internal__pos_testing` (
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `aktif` BOOLEAN NOT NULL DEFAULT FALSE,
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `diubah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  PRIMARY KEY (`outlet_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `penjualan_internal__permintaan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `payload` LONGTEXT NOT NULL,
  `hasil` JSON NOT NULL,
  `pengguna` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_kas_internal__aturan_shift` (
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `aktif` BOOLEAN NOT NULL DEFAULT FALSE,
  `pin_hash` LONGTEXT,
  `versi` INT NOT NULL DEFAULT 0,
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `pin_secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  PRIMARY KEY (`outlet_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_kas_internal__pin_percobaan` (
  `perangkat_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jumlah` INT NOT NULL DEFAULT 0,
  `sejak` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`perangkat_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_kas_internal__presentasi` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mulai_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `sampai_at` DATETIME(6) NOT NULL,
  `admin_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `alasan` LONGTEXT NOT NULL,
  PRIMARY KEY (`id`),
  KEY `presentasi_admin_id_idx` (`admin_id`),
  KEY `presentasi_outlet_id_sampai_at_idx` (`outlet_id`, `sampai_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_kas_internal__riwayat_lanjut` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `ditutup_at` DATETIME(6) NOT NULL,
  `diizinkan_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `admin_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama_admin` LONGTEXT NOT NULL,
  `alasan` LONGTEXT NOT NULL,
  `penutupan` JSON NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `riwayat_lanjut_sesi_id_ditutup_at_key` (`sesi_id`, `ditutup_at`),
  KEY `riwayat_lanjut_admin` (`admin_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_kas_internal__shift_baru` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pic_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `label` LONGTEXT NOT NULL,
  `mulai_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `selesai_at` DATETIME(6),
  `awal` BIGINT NOT NULL,
  `aktual` BIGINT,
  `catatan` LONGTEXT NOT NULL DEFAULT (''),
  `alasan` LONGTEXT NOT NULL DEFAULT (''),
  `tim` JSON NOT NULL DEFAULT ('[]'),
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `request_hash` LONGTEXT,
  `laporan` JSON NOT NULL DEFAULT ('{}'),
  CONSTRAINT `pos_kas_internal__shift_baru_shift_baru_aktual_check` CHECK (aktual >= 0),
  CONSTRAINT `pos_kas_internal__shift_baru_shift_baru_awal_check` CHECK (awal >= 0),
  PRIMARY KEY (`id`),
  UNIQUE KEY `shift_baru_request_id_key` (`request_id`),
  KEY `shift_baru_pic` (`pic_id`),
  KEY `shift_baru_sesi` (`sesi_id`, `mulai_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_kas_internal__shift_unlock` (
  `perangkat_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `token_hash` LONGTEXT NOT NULL,
  PRIMARY KEY (`perangkat_id`, `sesi_id`),
  KEY `shift_unlock_sesi` (`sesi_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `promo_internal__pelunasan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tagihan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `jumlah` BIGINT NOT NULL,
  `bukti` LONGTEXT NOT NULL,
  `catatan` LONGTEXT NOT NULL,
  `oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `batal_at` DATETIME(6),
  `batal_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `alasan_batal` LONGTEXT,
  CONSTRAINT `promo_internal__pelunasan_pelunasan_jumlah_check` CHECK (jumlah <> 0),
  PRIMARY KEY (`id`),
  KEY `subsidi_pelunasan_tagihan` (`tagihan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `promo_internal__pesanan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `promo_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `izin_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `sampai_at` DATETIME(6) NOT NULL,
  `status` VARCHAR(255) NOT NULL DEFAULT 'pesan',
  `keranjang` JSON NOT NULL,
  `katalog` JSON NOT NULL,
  `subtotal` BIGINT NOT NULL,
  `diskon` BIGINT NOT NULL,
  `rincian` JSON NOT NULL,
  `snapshot` JSON NOT NULL,
  `transaksi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `dibuat_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `promo_internal__pesanan_pesanan_diskon_check` CHECK (diskon > 0),
  PRIMARY KEY (`id`),
  CONSTRAINT `promo_internal__pesanan_pesanan_status_check` CHECK (`status` IN ('pesan', 'pakai', 'lepas')),
  UNIQUE KEY `pesanan_transaksi_id_key` (`transaksi_id`),
  KEY `promo_pesanan_kuota` (`promo_id`, `tanggal`, `outlet_id`, `status`, `sampai_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `promo_internal__promo` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `nama` LONGTEXT NOT NULL,
  `aktif` BOOLEAN NOT NULL DEFAULT FALSE,
  `mulai` DATE NOT NULL,
  `selesai` DATE NOT NULL,
  `jam_mulai` TIME(6) NOT NULL DEFAULT '00:00:00',
  `jam_selesai` TIME(6) NOT NULL DEFAULT '23:59:59',
  `semua_outlet` BOOLEAN NOT NULL DEFAULT FALSE,
  `outlet_ids` JSON NOT NULL DEFAULT (JSON_ARRAY()),
  `aturan` JSON NOT NULL,
  `kuota` INT,
  `per_menu` BOOLEAN NOT NULL DEFAULT FALSE,
  `bersama` BOOLEAN NOT NULL DEFAULT FALSE,
  `boleh_manual` BOOLEAN NOT NULL DEFAULT FALSE,
  `versi` INT NOT NULL DEFAULT 1,
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `diubah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `subsidi` BOOLEAN NOT NULL DEFAULT FALSE,
  `nama_subsidi` LONGTEXT NOT NULL DEFAULT ('Subsidi Kantor'),
  `cakupan` LONGTEXT NOT NULL DEFAULT ('item'),
  `nilai_voucher` BIGINT,
  `minimum_belanja` BIGINT NOT NULL DEFAULT 0,
  `slot` JSON NOT NULL DEFAULT ('[]'),
  `hari` JSON NOT NULL,
  `batas_diskon` BIGINT,
  `dasar_minimum` LONGTEXT NOT NULL DEFAULT ('menu'),
  `kanal_ids` JSON NOT NULL DEFAULT (JSON_ARRAY()),
  `diarsipkan_at` DATETIME(6),
  `diarsipkan_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diarsipkan_nama` LONGTEXT,
  CONSTRAINT `promo_internal__promo_promo_arsip_nonaktif` CHECK ((diarsipkan_at IS NULL) OR (NOT aktif)),
  CONSTRAINT `promo_internal__promo_promo_batas_diskon_check` CHECK (batas_diskon > 0),
  CONSTRAINT `promo_internal__promo_promo_cakupan_check` CHECK (`cakupan` IN ('item', 'transaksi')),
  CONSTRAINT `promo_internal__promo_promo_check` CHECK (selesai >= mulai),
  CONSTRAINT `promo_internal__promo_promo_check1` CHECK (jam_selesai > jam_mulai),
  CONSTRAINT `promo_internal__promo_promo_dasar_minimum_check` CHECK (`dasar_minimum` IN ('menu', 'keranjang')),
  CONSTRAINT `promo_internal__promo_promo_kanal_ids_check` CHECK (JSON_SCHEMA_VALID('{"type":"array","items":{"enum":["langsung","ruma_app","gofood","grabfood","shopeefood","tiktok","tumbler"]}}', `kanal_ids`)),
  CONSTRAINT `promo_internal__promo_promo_kuota_check` CHECK (kuota > 0),
  CONSTRAINT `promo_internal__promo_promo_minimum_belanja_check` CHECK (minimum_belanja >= 0),
  CONSTRAINT `promo_internal__promo_promo_nama_check` CHECK ((CHAR_LENGTH(`nama`) >= 1) AND (CHAR_LENGTH(`nama`) <= 120)),
  CONSTRAINT `promo_internal__promo_promo_nama_subsidi_check` CHECK ((CHAR_LENGTH(TRIM(`nama_subsidi`)) >= 1) AND (CHAR_LENGTH(TRIM(`nama_subsidi`)) <= 120)),
  CONSTRAINT `promo_internal__promo_promo_nilai_voucher_check` CHECK (nilai_voucher > 0),
  PRIMARY KEY (`id`),
  CONSTRAINT `promo_internal__promo_promo_voucher_nilai` CHECK ((cakupan <> 'transaksi') OR (nilai_voucher IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `promo_internal__tagihan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `transaksi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `promo_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `nominal_awal` BIGINT NOT NULL,
  `nominal` BIGINT NOT NULL,
  `catatan` LONGTEXT NOT NULL DEFAULT (''),
  `versi` INT NOT NULL DEFAULT 1,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `promo_internal__tagihan_tagihan_nama_check` CHECK ((CHAR_LENGTH(TRIM(`nama`)) >= 1) AND (CHAR_LENGTH(TRIM(`nama`)) <= 120)),
  CONSTRAINT `promo_internal__tagihan_tagihan_nominal_awal_check` CHECK (nominal_awal > 0),
  CONSTRAINT `promo_internal__tagihan_tagihan_nominal_check` CHECK (nominal >= 0),
  PRIMARY KEY (`id`),
  UNIQUE KEY `tagihan_transaksi_id_key` (`transaksi_id`),
  KEY `subsidi_tagihan_outlet` (`outlet_id`, `tanggal`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `proyek_internal__status_rab_otomatis` (
  `item_rab_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (`item_rab_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `absensi` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jadwal_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `tanggal` DATE NOT NULL,
  `masuk_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `masuk_foto` LONGTEXT,
  `masuk_lat` DOUBLE,
  `masuk_lng` DOUBLE,
  `masuk_akurasi` FLOAT,
  `status` LONGTEXT NOT NULL,
  `telat_menit` INT NOT NULL DEFAULT 0,
  `pulang_at` DATETIME(6),
  `pulang_foto` LONGTEXT,
  `pulang_lat` DOUBLE,
  `pulang_lng` DOUBLE,
  `pulang_akurasi` FLOAT,
  `perangkat` LONGTEXT,
  `catatan` LONGTEXT,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `masuk_catatan` LONGTEXT,
  `pulang_catatan` LONGTEXT,
  `masuk_lokasi_valid` BOOLEAN,
  `pulang_lokasi_valid` BOOLEAN,
  CONSTRAINT `absensi_absensi_perangkat_check` CHECK (`perangkat` IN ('hp', 'outlet')),
  PRIMARY KEY (`id`),
  CONSTRAINT `absensi_absensi_status_check` CHECK (`status` IN ('tepat', 'telat', 'tanpa_jadwal')),
  KEY `absensi_outlet_id_tanggal_idx` (`outlet_id`, `tanggal`),
  KEY `absensi_pengguna_id_tanggal_idx` (`pengguna_id`, `tanggal`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `alokasi_setoran` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `setoran_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `jumlah` BIGINT NOT NULL,
  CONSTRAINT `alokasi_setoran_alokasi_setoran_jumlah_check` CHECK (jumlah > 0),
  PRIMARY KEY (`id`),
  UNIQUE KEY `alokasi_setoran_setoran_id_tanggal_key` (`setoran_id`, `tanggal`),
  KEY `alokasi_setoran_tanggal_setoran_id_idx` (`tanggal`, `setoran_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `area` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `nama` LONGTEXT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `bahan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `nama` LONGTEXT NOT NULL,
  `satuan_beli` LONGTEXT NOT NULL,
  `satuan_pakai` LONGTEXT NOT NULL,
  `konversi` DECIMAL(12,3) NOT NULL DEFAULT 1,
  `stok_min` DECIMAL(12,3) NOT NULL DEFAULT 0,
  `harga_pokok` DECIMAL(14,4) NOT NULL DEFAULT 0,
  `supplier_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `deleted_at` DATETIME(6),
  `kategori` LONGTEXT NOT NULL DEFAULT ('Lainnya'),
  `kemasan` LONGTEXT,
  `harga_beli` BIGINT NOT NULL DEFAULT 0,
  `catatan` LONGTEXT,
  `urutan` INT NOT NULL DEFAULT 0,
  `harga_jual_gudang` BIGINT,
  `kelompok` LONGTEXT NOT NULL DEFAULT ('bahan_baku'),
  CONSTRAINT `bahan_bahan_kelompok_cek` CHECK (`kelompok` IN ('bahan_baku', 'kemasan_snack', 'lainnya')),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `barang_titipan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `nama` VARCHAR(255) NOT NULL,
  `kelompok` LONGTEXT NOT NULL DEFAULT ('snack'),
  `satuan` LONGTEXT NOT NULL DEFAULT ('pcs'),
  `harga` DECIMAL(14,2) NOT NULL DEFAULT 0,
  `produsen_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `produsen` LONGTEXT,
  `keterangan` LONGTEXT,
  `aktif` BOOLEAN NOT NULL DEFAULT TRUE,
  `urutan` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `barang_titipan_barang_titipan_harga_check` CHECK (harga >= (0)),
  CONSTRAINT `barang_titipan_barang_titipan_kelompok_check` CHECK (`kelompok` IN ('dessert', 'snack', 'lain')),
  UNIQUE KEY `barang_titipan_nama_key` (`nama`),
  PRIMARY KEY (`id`),
  CONSTRAINT `barang_titipan_barang_titipan_satuan_check` CHECK ((CHAR_LENGTH(TRIM(`satuan`)) >= 1) AND (CHAR_LENGTH(TRIM(`satuan`)) <= 20))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `belanja_bahan_outlet` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `biaya_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `items` JSON NOT NULL,
  `hasil` JSON,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `diterima_at` DATETIME(6),
  `diterima_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama_penerima` LONGTEXT,
  `catatan` LONGTEXT,
  UNIQUE KEY `belanja_bahan_outlet_biaya_id_key` (`biaya_id`),
  PRIMARY KEY (`id`),
  KEY `belanja_bahan_outlet_outlet_id_created_at_idx` (`outlet_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `belanja_proyek` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `toko` LONGTEXT NOT NULL,
  `nomor_nota` LONGTEXT,
  `penanggung_jawab` LONGTEXT NOT NULL,
  `catatan` LONGTEXT,
  `nota_path` LONGTEXT,
  `total` BIGINT NOT NULL,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama_pencatat` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `batal_at` DATETIME(6),
  `alasan_batal` LONGTEXT,
  `permintaan_awal` JSON NOT NULL,
  `nota_dp` BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT `belanja_proyek_belanja_proyek_penanggung_jawab_check` CHECK ((CHAR_LENGTH(TRIM(`penanggung_jawab`)) >= 1) AND (CHAR_LENGTH(TRIM(`penanggung_jawab`)) <= 200)),
  PRIMARY KEY (`id`),
  CONSTRAINT `belanja_proyek_belanja_proyek_toko_check` CHECK ((CHAR_LENGTH(TRIM(`toko`)) >= 1) AND (CHAR_LENGTH(TRIM(`toko`)) <= 200)),
  CONSTRAINT `belanja_proyek_belanja_proyek_total_check` CHECK ((total >= 1) AND (total <= '1000000000000')),
  KEY `belanja_proyek_tanggal` (`proyek_id`, `tanggal`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `belanja_proyek_bayar` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `belanja_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `jumlah` BIGINT NOT NULL,
  `sumber` LONGTEXT NOT NULL,
  `metode` LONGTEXT NOT NULL,
  `catatan` LONGTEXT,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama_pencatat` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `batal_at` DATETIME(6),
  `alasan_batal` LONGTEXT,
  `dibatalkan_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama_pembatal` LONGTEXT,
  CONSTRAINT `belanja_proyek_bayar_belanja_koreksi_lengkap` CHECK (((batal_at IS NULL) AND (alasan_batal IS NULL) AND (dibatalkan_oleh IS NULL) AND (nama_pembatal IS NULL)) OR ((batal_at IS NOT NULL) AND (alasan_batal IS NOT NULL) AND (CHAR_LENGTH(TRIM(`alasan_batal`)) >= 5) AND (dibatalkan_oleh IS NOT NULL) AND (nama_pembatal IS NOT NULL))),
  CONSTRAINT `belanja_proyek_bayar_belanja_proyek_bayar_jumlah_check` CHECK ((jumlah >= 1) AND (jumlah <= '1000000000000')),
  CONSTRAINT `belanja_proyek_bayar_belanja_proyek_bayar_metode_check` CHECK (`metode` IN ('tunai', 'transfer')),
  PRIMARY KEY (`id`),
  CONSTRAINT `belanja_proyek_bayar_belanja_proyek_bayar_sumber_check` CHECK (`sumber` IN ('dana_proyek', 'talangan_pusat', 'langsung_mitra')),
  KEY `belanja_bayar_parent` (`belanja_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `belanja_proyek_item` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `belanja_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `item_rab_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama` LONGTEXT NOT NULL,
  `kategori` LONGTEXT NOT NULL,
  `satuan` LONGTEXT,
  `qty` DECIMAL(12,3) NOT NULL,
  `harga_satuan` BIGINT NOT NULL,
  `jumlah` BIGINT,
  `urutan` INT NOT NULL,
  CONSTRAINT `belanja_proyek_item_belanja_proyek_item_check` CHECK ((round((qty * (harga_satuan))) >= (0)) AND (round((qty * (harga_satuan))) <= ('1000000000000'))),
  CONSTRAINT `belanja_proyek_item_belanja_proyek_item_harga_satuan_check` CHECK ((harga_satuan >= 0) AND (harga_satuan <= '1000000000000')),
  CONSTRAINT `belanja_proyek_item_belanja_proyek_item_nama_check` CHECK ((CHAR_LENGTH(TRIM(`nama`)) >= 1) AND (CHAR_LENGTH(TRIM(`nama`)) <= 200)),
  PRIMARY KEY (`id`),
  CONSTRAINT `belanja_proyek_item_belanja_proyek_item_qty_check` CHECK ((qty > (0)) AND (qty <= (1000000))),
  KEY `belanja_item_parent` (`belanja_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `biaya_gudang` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `jumlah` BIGINT NOT NULL,
  `keterangan` LONGTEXT NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  `alasan_batal` LONGTEXT,
  CONSTRAINT `biaya_gudang_biaya_gudang_jumlah_check` CHECK (jumlah > 0),
  PRIMARY KEY (`id`),
  UNIQUE KEY `biaya_gudang_request_id_key` (`request_id`),
  KEY `biaya_gudang_outlet` (`outlet_id`),
  KEY `biaya_gudang_petugas` (`dibuat_oleh`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `biaya_outlet` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL DEFAULT (CURRENT_DATE),
  `kategori_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jumlah` BIGINT NOT NULL,
  `keterangan` LONGTEXT,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  `sumber` LONGTEXT NOT NULL DEFAULT ('laci'),
  `sesi_kas_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `impor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `biaya_outlet_biaya_outlet_jumlah_check` CHECK (jumlah > 0),
  PRIMARY KEY (`id`),
  UNIQUE KEY `biaya_outlet_request_id_key` (`request_id`),
  CONSTRAINT `biaya_outlet_biaya_outlet_sumber_check` CHECK (`sumber` IN ('laci', 'pusat'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `brand` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `nama` LONGTEXT NOT NULL,
  `konsep` LONGTEXT,
  `deleted_at` DATETIME(6),
  CONSTRAINT `brand_brand_nama_check` CHECK ((CHAR_LENGTH(TRIM(`nama`)) >= 1) AND (CHAR_LENGTH(TRIM(`nama`)) <= 120)),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `catatan_proyek` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `judul` LONGTEXT NOT NULL,
  `isi` LONGTEXT,
  `tanggal` DATE NOT NULL DEFAULT (CURRENT_DATE),
  `deleted_at` DATETIME(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `checklist_proyek` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `selesai` BOOLEAN NOT NULL DEFAULT FALSE,
  `catatan` LONGTEXT,
  `urutan` INT NOT NULL DEFAULT 0,
  `deleted_at` DATETIME(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `desain_proyek` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `path` LONGTEXT NOT NULL,
  `judul` LONGTEXT,
  `diunggah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dokumen_kiriman_gudang` (
  `kiriman_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jenis` VARCHAR(255) NOT NULL,
  `isi` JSON NOT NULL DEFAULT ('{}'),
  `terbit` JSON,
  `versi` INT NOT NULL DEFAULT 0,
  `terbit_at` DATETIME(6),
  `arsip_at` DATETIME(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `dokumen_kiriman_gudang_dokumen_kiriman_gudang_jenis_check` CHECK (`jenis` IN ('invoice', 'surat-jalan')),
  PRIMARY KEY (`kiriman_id`, `jenis`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dokumen_kiriman_revisi` (
  `kiriman_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jenis` VARCHAR(255) NOT NULL,
  `versi` INT NOT NULL,
  `aksi` LONGTEXT NOT NULL,
  `isi` JSON NOT NULL,
  `oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `waktu` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`kiriman_id`, `jenis`, `versi`),
  KEY `dokumen_kiriman_revisi_oleh` (`oleh`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `dokumen_proyek` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `judul` LONGTEXT NOT NULL,
  `jenis` LONGTEXT NOT NULL DEFAULT ('Lainnya'),
  `path` LONGTEXT NOT NULL,
  `tipe` LONGTEXT,
  `ukuran` INT,
  `diunggah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `draft_opname_outlet` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `scope` LONGTEXT NOT NULL,
  `versi` BIGINT NOT NULL,
  `data` JSON NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `draft_opname_outlet_draft_opname_outlet_data_check` CHECK ((JSON_TYPE(`data`) = 'OBJECT') AND (LENGTH(CAST(`data` AS CHAR)) <= 500000)),
  PRIMARY KEY (`id`),
  CONSTRAINT `draft_opname_outlet_draft_opname_outlet_scope_check` CHECK ((CHAR_LENGTH(`scope`) >= 1) AND (CHAR_LENGTH(`scope`) <= 180)),
  CONSTRAINT `draft_opname_outlet_draft_opname_outlet_versi_check` CHECK (versi > 0),
  KEY `draft_opname_pemilik` (`pengguna_id`, `outlet_id`, `updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `foto_progres` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `pekerjaan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `path` LONGTEXT NOT NULL,
  `keterangan` LONGTEXT,
  `progres_diajukan` INT,
  `status` LONGTEXT NOT NULL DEFAULT ('menunggu'),
  `diunggah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diperiksa_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  CONSTRAINT `foto_progres_foto_progres_progres_diajukan_check` CHECK ((progres_diajukan >= 0) AND (progres_diajukan <= 100)),
  CONSTRAINT `foto_progres_foto_progres_status_check` CHECK (`status` IN ('menunggu', 'disetujui', 'ditolak'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `gaji_staf` (
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `gaji_pokok` BIGINT NOT NULL DEFAULT 0,
  `tunjangan` BIGINT NOT NULL DEFAULT 0,
  `uang_makan` BIGINT NOT NULL DEFAULT 0,
  `potongan_telat` BIGINT NOT NULL DEFAULT 0,
  `potongan_alpa` BIGINT NOT NULL DEFAULT 0,
  `bank` LONGTEXT,
  `no_rekening` LONGTEXT,
  `atas_nama` LONGTEXT,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `aturan` JSON NOT NULL DEFAULT ('{"jam_normal": 8, "lembur_mode": "seluruh", "hari_pembagi": 26, "lembur_tarif": 0, "lembur_pengali": 1, "istirahat_menit": 0, "lembur_min_menit": 120, "pembulatan_menit": 1}'),
  PRIMARY KEY (`pengguna_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `hpp_menu` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `menu_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama_hpp` LONGTEXT NOT NULL,
  `seri` LONGTEXT NOT NULL DEFAULT ('Ice'),
  `komponen` JSON NOT NULL DEFAULT ('[]'),
  `total_hpp` DECIMAL(38,10) NOT NULL DEFAULT 0,
  `harga_jual` BIGINT,
  `deleted_at` DATETIME(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `invoice_penyesuaian_gudang` (
  `kiriman_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nilai` BIGINT NOT NULL,
  `keterangan` LONGTEXT NOT NULL,
  `versi` INT NOT NULL,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `invoice_penyesuaian_gudang_invoice_penyesuaian_gudang_check` CHECK ((CHAR_LENGTH(`keterangan`) <= 500) AND ((nilai = 0) OR (CHAR_LENGTH(TRIM(`keterangan`)) >= 3))),
  CONSTRAINT `invoice_penyesuaian_gudang_invoice_penyesuaian_gudang_nilai_chec` CHECK ((nilai >= '-1000000000000') AND (nilai <= '1000000000000')),
  PRIMARY KEY (`kiriman_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `isi_titipan` (
  `menu_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `barang_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `qty` DECIMAL(12,3) NOT NULL,
  PRIMARY KEY (`menu_id`, `barang_id`),
  CONSTRAINT `isi_titipan_isi_titipan_qty_check` CHECK (qty > (0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `item_kiriman` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `kiriman_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `satuan` LONGTEXT,
  `konversi` DECIMAL(38,10) NOT NULL DEFAULT 1,
  `qty` DECIMAL(38,10) NOT NULL,
  `harga` BIGINT NOT NULL DEFAULT 0,
  `qty_diterima` DECIMAL(38,10),
  `catatan` LONGTEXT,
  CONSTRAINT `item_kiriman_item_kiriman_harga_check` CHECK (harga >= 0),
  CONSTRAINT `item_kiriman_item_kiriman_konversi_check` CHECK (konversi > (0)),
  PRIMARY KEY (`id`),
  CONSTRAINT `item_kiriman_item_kiriman_qty_check` CHECK (qty > (0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `item_opname` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `opname_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `qty_sistem` DECIMAL(38,10) NOT NULL,
  `qty_fisik` DECIMAL(38,10) NOT NULL,
  `harga_unit` DECIMAL(38,10) NOT NULL,
  `nilai` BIGINT NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `item_opname_gudang` (
  `opname_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `satuan` LONGTEXT NOT NULL,
  `sistem` DECIMAL(38,10) NOT NULL,
  `stok_at` DATETIME(6),
  `fisik` DECIMAL(38,10),
  `hpp` DECIMAL(38,10),
  `alasan` LONGTEXT NOT NULL DEFAULT (''),
  CONSTRAINT `item_opname_gudang_item_opname_gudang_fisik_check` CHECK (fisik >= (0)),
  CONSTRAINT `item_opname_gudang_item_opname_gudang_hpp_check` CHECK (hpp >= (0)),
  PRIMARY KEY (`opname_id`, `bahan_id`),
  KEY `item_opname_gudang_bahan` (`bahan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `item_pembelian` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `pembelian_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `satuan` LONGTEXT,
  `konversi` DECIMAL(38,10) NOT NULL DEFAULT 1,
  `qty` DECIMAL(38,10) NOT NULL,
  `harga` BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  CONSTRAINT `item_pembelian_item_pembelian_qty_check` CHECK (qty > (0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `item_rab` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kategori` LONGTEXT NOT NULL DEFAULT ('Material'),
  `nama` LONGTEXT NOT NULL,
  `qty` DECIMAL(12,2) NOT NULL DEFAULT 1,
  `harga_estimasi` BIGINT NOT NULL DEFAULT 0,
  `harga_realisasi` BIGINT,
  `status` LONGTEXT NOT NULL DEFAULT ('rencana'),
  `deleted_at` DATETIME(6),
  `bagian` LONGTEXT,
  `spesifikasi` LONGTEXT,
  `satuan` LONGTEXT,
  `harga_satuan` BIGINT,
  `keterangan` LONGTEXT,
  `urutan` INT NOT NULL DEFAULT 0,
  `dibeli_oleh` LONGTEXT NOT NULL DEFAULT ('kantor'),
  CONSTRAINT `item_rab_item_rab_dibeli_oleh_check` CHECK (`dibeli_oleh` IN ('kantor', 'mitra')),
  PRIMARY KEY (`id`),
  CONSTRAINT `item_rab_item_rab_status_check` CHECK (`status` IN ('rencana', 'dibeli', 'terpasang'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `item_transaksi` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `transaksi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `menu_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `varian_ids` JSON NOT NULL DEFAULT (JSON_ARRAY()),
  `nama` LONGTEXT NOT NULL,
  `qty` INT NOT NULL,
  `harga` BIGINT NOT NULL,
  `hpp_teoritis` BIGINT NOT NULL DEFAULT 0,
  `catatan` LONGTEXT,
  PRIMARY KEY (`id`),
  CONSTRAINT `item_transaksi_item_transaksi_qty_check` CHECK (qty > 0),
  KEY `item_transaksi_trx` (`transaksi_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `jadwal_proyek` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `judul` LONGTEXT NOT NULL,
  `tgl_rencana` DATE,
  `tgl_realisasi` DATE,
  `status` LONGTEXT NOT NULL DEFAULT ('rencana'),
  `keterangan` LONGTEXT,
  `deleted_at` DATETIME(6),
  `urutan` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  CONSTRAINT `jadwal_proyek_jadwal_proyek_status_check` CHECK (`status` IN ('rencana', 'selesai', 'mundur'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `jadwal_shift` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `shift_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('draft'),
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `versi` INT NOT NULL DEFAULT 0,
  `posisi` LONGTEXT,
  PRIMARY KEY (`id`),
  CONSTRAINT `jadwal_shift_jadwal_shift_posisi_cek` CHECK ((posisi IS NULL) OR ((CHAR_LENGTH(`posisi`) >= 1) AND (CHAR_LENGTH(`posisi`) <= 40))),
  UNIQUE KEY `jadwal_shift_shift_id_pengguna_id_tanggal_key` (`shift_id`, `pengguna_id`, `tanggal`),
  CONSTRAINT `jadwal_shift_jadwal_shift_status_check` CHECK (`status` IN ('draft', 'terbit')),
  KEY `jadwal_shift_outlet_id_tanggal_idx` (`outlet_id`, `tanggal`),
  KEY `jadwal_shift_pengguna_id_tanggal_idx` (`pengguna_id`, `tanggal`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `karyawan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama` LONGTEXT NOT NULL,
  `jabatan` LONGTEXT NOT NULL,
  `is_spv` BOOLEAN NOT NULL DEFAULT FALSE,
  `tgl_masuk` DATE,
  `status` LONGTEXT NOT NULL DEFAULT ('aktif'),
  `deleted_at` DATETIME(6),
  PRIMARY KEY (`id`),
  CONSTRAINT `karyawan_karyawan_status_check` CHECK (`status` IN ('aktif', 'nonaktif'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `kasbon_potongan` (
  `kasbon_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `slip_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jumlah` BIGINT NOT NULL,
  CONSTRAINT `kasbon_potongan_kasbon_potongan_jumlah_check` CHECK (jumlah > 0),
  PRIMARY KEY (`kasbon_id`, `slip_id`),
  KEY `kasbon_potongan_slip_id_idx` (`slip_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `kasbon_staf` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `jumlah` BIGINT NOT NULL,
  `cicilan` BIGINT NOT NULL,
  `catatan` LONGTEXT NOT NULL,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `client_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  CONSTRAINT `kasbon_staf_kasbon_staf_cicilan_check` CHECK (cicilan > 0),
  UNIQUE KEY `kasbon_staf_client_id_key` (`client_id`),
  CONSTRAINT `kasbon_staf_kasbon_staf_jumlah_check` CHECK (jumlah > 0),
  PRIMARY KEY (`id`),
  KEY `kasbon_staf_dibuat_oleh_idx` (`dibuat_oleh`),
  KEY `kasbon_staf_outlet_id_idx` (`outlet_id`),
  KEY `kasbon_staf_pengguna_id_tanggal_idx` (`pengguna_id`, `tanggal`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `kategori_biaya` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `nama` VARCHAR(255) NOT NULL,
  `urutan` INT NOT NULL,
  `grup` LONGTEXT NOT NULL DEFAULT ('beban'),
  `harian` BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT `kategori_biaya_kategori_biaya_grup_check` CHECK (`grup` IN ('hpp', 'beban', 'lain')),
  UNIQUE KEY `kategori_biaya_nama_key` (`nama`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `kategori_menu` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `nama` LONGTEXT NOT NULL,
  `urutan` INT NOT NULL DEFAULT 0,
  `deleted_at` DATETIME(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `kiriman` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `nomor` VARCHAR(255),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL DEFAULT (CURRENT_DATE),
  `status` LONGTEXT NOT NULL DEFAULT ('draft'),
  `catatan` LONGTEXT,
  `pengirim` LONGTEXT,
  `total` BIGINT NOT NULL DEFAULT 0,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `dikirim_at` DATETIME(6),
  `diterima_at` DATETIME(6),
  `diterima_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama_penerima` LONGTEXT,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  `kiriman_induk_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `pemeriksaan_status` LONGTEXT NOT NULL DEFAULT ('belum'),
  `total_kirim` BIGINT NOT NULL DEFAULT 0,
  `penyelesaian` LONGTEXT,
  `pembuat_nama` LONGTEXT,
  `pemeriksa_nama` LONGTEXT,
  `diperiksa_at` DATETIME(6),
  `kepemilikan_snapshot` LONGTEXT,
  UNIQUE KEY `kiriman_nomor_key` (`nomor`),
  CONSTRAINT `kiriman_kiriman_pemeriksaan_status_check` CHECK (`pemeriksaan_status` IN ('belum', 'selisih', 'selesai')),
  PRIMARY KEY (`id`),
  CONSTRAINT `kiriman_kiriman_status_check` CHECK (`status` IN ('draft', 'dikirim', 'diterima', 'batal'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `komentar_proyek` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `peran` LONGTEXT,
  `isi` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `komentar_proyek_komentar_proyek_isi_check` CHECK ((CHAR_LENGTH(`isi`) >= 1) AND (CHAR_LENGTH(`isi`) <= 2000)),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `laporan_bayar` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `laporan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `penerima_key` VARCHAR(255) NOT NULL,
  `hak_snapshot` JSON NOT NULL,
  `jumlah` DECIMAL(38,10) NOT NULL,
  `pembulatan` DECIMAL(38,10) NOT NULL DEFAULT 0,
  `tanggal` DATE NOT NULL,
  `metode` LONGTEXT NOT NULL,
  `bukti` LONGTEXT,
  `catatan` LONGTEXT NOT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('tercatat'),
  `versi` INT NOT NULL DEFAULT 1,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `laporan_bayar_laporan_bayar_jumlah_check` CHECK (jumlah > (0)),
  CONSTRAINT `laporan_bayar_laporan_bayar_metode_check` CHECK (`metode` IN ('transfer', 'tunai')),
  CONSTRAINT `laporan_bayar_laporan_bayar_pembulatan_check` CHECK (abs(pembulatan) <= (1)),
  PRIMARY KEY (`id`),
  CONSTRAINT `laporan_bayar_laporan_bayar_status_check` CHECK (`status` IN ('tercatat', 'batal')),
  KEY `laporan_bayar_actor_idx` (`dibuat_oleh`),
  KEY `laporan_bayar_laporan_idx` (`laporan_id`, `penerima_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `laporan_bayar_riwayat` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `bayar_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `laporan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `sebelum` JSON,
  `sesudah` JSON NOT NULL,
  `alasan` LONGTEXT NOT NULL,
  `aktor` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `laporan_bayar_riwayat_actor_idx` (`aktor`),
  KEY `laporan_bayar_riwayat_bayar_idx` (`bayar_id`),
  KEY `laporan_bayar_riwayat_laporan_idx` (`laporan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `laporan_bulanan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `periode` DATE NOT NULL,
  `nama_outlet` LONGTEXT NOT NULL,
  `mitra` LONGTEXT,
  `pj_laporan` LONGTEXT,
  `karyawan` JSON NOT NULL DEFAULT (JSON_ARRAY()),
  `modal_awal` DECIMAL(38,10) NOT NULL DEFAULT 0,
  `persediaan_awal` DECIMAL(38,10) NOT NULL DEFAULT 0,
  `pembelian` DECIMAL(38,10) NOT NULL DEFAULT 0,
  `persediaan_akhir` DECIMAL(38,10) NOT NULL DEFAULT 0,
  `pendapatan` JSON NOT NULL DEFAULT ('[]'),
  `diskon` DECIMAL(38,10) NOT NULL DEFAULT 0,
  `persen_sedekah` DECIMAL(38,10) NOT NULL DEFAULT 2.5,
  `sedekah` DECIMAL(38,10) NOT NULL DEFAULT 0,
  `beban` JSON NOT NULL DEFAULT ('[]'),
  `bagi_hasil` JSON NOT NULL DEFAULT ('[]'),
  `transfer` JSON NOT NULL DEFAULT ('[]'),
  `tgl_terbit` DATE,
  `kota_terbit` LONGTEXT DEFAULT ('Purbalingga'),
  `penandatangan` LONGTEXT,
  `jabatan_penandatangan` LONGTEXT,
  `catatan` LONGTEXT,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  `laba_bersih` DECIMAL(38,10),
  `tagihan_titipan` DECIMAL(38,10) NOT NULL DEFAULT 0,
  `rincian_titipan` JSON NOT NULL DEFAULT ('[]'),
  `mitra_disetujui` BOOLEAN NOT NULL DEFAULT FALSE,
  `mitra_buka_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `sumber_excel` JSON,
  `reimburse` JSON NOT NULL DEFAULT ('[]'),
  UNIQUE KEY `laporan_bulanan_outlet_id_periode_mode_key` (`outlet_id`, `periode`, `mode`),
  CONSTRAINT `laporan_bulanan_laporan_bulanan_periode_check` CHECK (DAY(`periode`) = 1),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `laporan_internal` (
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `periode` DATE NOT NULL,
  `sumber` LONGTEXT NOT NULL DEFAULT ('otomatis'),
  `isian` JSON NOT NULL DEFAULT ('{}'),
  `baseline` JSON NOT NULL DEFAULT ('{}'),
  `snapshot` JSON,
  `alasan` LONGTEXT NOT NULL DEFAULT (''),
  `buka_at` DATETIME(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `laporan_internal_laporan_internal_periode_check` CHECK (DAY(`periode`) = 1),
  PRIMARY KEY (`outlet_id`, `periode`),
  CONSTRAINT `laporan_internal_laporan_internal_sumber_check` CHECK (`sumber` IN ('otomatis', 'manual', 'impor'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `laporan_meeting` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `laporan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `judul` LONGTEXT NOT NULL,
  `agenda` LONGTEXT NOT NULL,
  `jenis` LONGTEXT NOT NULL,
  `waktu` DATETIME(6) NOT NULL,
  `durasi` INT NOT NULL,
  `lokasi` LONGTEXT NOT NULL DEFAULT (''),
  `peserta` JSON NOT NULL,
  `diusulkan_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengusul_pusat` BOOLEAN NOT NULL,
  `status` LONGTEXT NOT NULL,
  `notulen` LONGTEXT NOT NULL DEFAULT (''),
  `tindak_lanjut` LONGTEXT NOT NULL DEFAULT (''),
  `grup` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `versi` INT NOT NULL DEFAULT 1,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `laporan_meeting_laporan_meeting_durasi_check` CHECK ((durasi >= 15) AND (durasi <= 480)),
  CONSTRAINT `laporan_meeting_laporan_meeting_jenis_check` CHECK (`jenis` IN ('online', 'tatap_muka')),
  PRIMARY KEY (`id`),
  CONSTRAINT `laporan_meeting_laporan_meeting_status_check` CHECK (`status` IN ('diajukan', 'jadwal_pengganti', 'terjadwal', 'selesai', 'batal')),
  KEY `laporan_meeting_actor_idx` (`diusulkan_oleh`),
  KEY `laporan_meeting_laporan_idx` (`laporan_id`, `waktu`),
  KEY `laporan_meeting_waktu_idx` (`waktu`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `laporan_meeting_riwayat` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `meeting_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `laporan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `sebelum` JSON,
  `sesudah` JSON NOT NULL,
  `alasan` LONGTEXT NOT NULL,
  `aktor` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `laporan_meeting_riwayat_actor_idx` (`aktor`),
  KEY `laporan_meeting_riwayat_laporan_idx` (`laporan_id`),
  KEY `laporan_meeting_riwayat_meeting_idx` (`meeting_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `lembar_bantu_harian` (
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bulan` VARCHAR(255) NOT NULL,
  `kolom` JSON NOT NULL DEFAULT ('[]'),
  `isi` JSON NOT NULL DEFAULT ('{}'),
  `rumus` JSON NOT NULL DEFAULT ('{}'),
  `versi` INT NOT NULL DEFAULT 1,
  `updated_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `lembar_bantu_harian_lembar_bantu_harian_bulan_check` CHECK (REGEXP_LIKE(`bulan`, '^\\d{4}-\\d{2}$', 'c')),
  CONSTRAINT `lembar_bantu_harian_lembar_bantu_harian_isi_check` CHECK (JSON_TYPE(`isi`) = 'OBJECT'),
  CONSTRAINT `lembar_bantu_harian_lembar_bantu_harian_kolom_check` CHECK (JSON_TYPE(`kolom`) = 'ARRAY'),
  PRIMARY KEY (`outlet_id`, `bulan`),
  CONSTRAINT `lembar_bantu_harian_lembar_bantu_harian_rumus_check` CHECK (JSON_TYPE(`rumus`) = 'OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `log_aktivitas` (
  `id` BIGINT AUTO_INCREMENT NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `aksi` LONGTEXT NOT NULL,
  `entitas` LONGTEXT NOT NULL,
  `entitas_id` LONGTEXT,
  `nilai_lama` JSON,
  `nilai_baru` JSON,
  `waktu` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `menu` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `kategori_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama` LONGTEXT NOT NULL,
  `harga_langsung` BIGINT NOT NULL DEFAULT 0,
  `harga_ojol` BIGINT NOT NULL DEFAULT 0,
  `aktif` BOOLEAN NOT NULL DEFAULT TRUE,
  `deleted_at` DATETIME(6),
  `foto_url` LONGTEXT,
  `urutan` INT NOT NULL DEFAULT 0,
  `titipan` BOOLEAN NOT NULL DEFAULT FALSE,
  `produsen` LONGTEXT,
  `harga_titip` BIGINT NOT NULL DEFAULT 0,
  `produsen_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `induk_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `kemasan` LONGTEXT,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `penyajian` LONGTEXT,
  `jenis_kemasan` LONGTEXT,
  `outlet_ids` JSON,
  CONSTRAINT `menu_menu_jenis_kemasan_check` CHECK ((jenis_kemasan IS NULL) OR ((CHAR_LENGTH(TRIM(`jenis_kemasan`)) >= 1) AND (CHAR_LENGTH(TRIM(`jenis_kemasan`)) <= 40))),
  CONSTRAINT `menu_menu_kemasan_cek` CHECK (((induk_id IS NULL) = (kemasan IS NULL)) AND ((kemasan IS NULL) OR ((CHAR_LENGTH(TRIM(`kemasan`)) >= 1) AND (CHAR_LENGTH(TRIM(`kemasan`)) <= 40)))),
  CONSTRAINT `menu_menu_outlet_ids_cek` CHECK ((outlet_ids IS NULL) OR (((JSON_LENGTH(`outlet_ids`) >= 1) AND (JSON_LENGTH(`outlet_ids`) <= 200)) AND (outlet_id IS NULL))),
  CONSTRAINT `menu_menu_penyajian_check` CHECK (`penyajian` IN ('ice', 'hot', 'tanpa')),
  PRIMARY KEY (`id`),
  KEY `menu_induk_id` (`induk_id`),
  KEY `menu_outlet_idx` (`outlet_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mitra` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama` LONGTEXT NOT NULL,
  `no_hp` LONGTEXT,
  `email` LONGTEXT,
  `deleted_at` DATETIME(6),
  `bank` LONGTEXT,
  `no_rekening` LONGTEXT,
  `atas_nama` LONGTEXT,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `mutasi_stok` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `bahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jumlah` DECIMAL(38,10) NOT NULL,
  `jenis` LONGTEXT NOT NULL,
  `ref_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `keterangan` LONGTEXT,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `hpp_gudang` DECIMAL(38,10),
  CONSTRAINT `mutasi_stok_mutasi_stok_hpp_gudang_check` CHECK (hpp_gudang >= (0)),
  CONSTRAINT `mutasi_stok_mutasi_stok_jenis_check` CHECK (`jenis` IN ('kiriman_keluar', 'kiriman_masuk', 'kiriman_batal', 'opname', 'pembelian', 'pemakaian', 'koreksi', 'void', 'waste', 'transfer_keluar', 'transfer_masuk', 'marketing')),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `notif_stok` (
  `lokasi` VARCHAR(255) NOT NULL,
  `bahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `dikirim_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`lokasi`, `bahan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `notifikasi` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `judul` LONGTEXT NOT NULL,
  `isi` LONGTEXT,
  `tautan` LONGTEXT,
  `dibaca_at` DATETIME(6),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `notifikasi_pengguna_id_created_at_idx` (`pengguna_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `opname` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL DEFAULT (CURRENT_DATE),
  `total_nilai` BIGINT NOT NULL DEFAULT 0,
  `catatan` LONGTEXT,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `request_hash` LONGTEXT,
  `petugas_nama` LONGTEXT,
  PRIMARY KEY (`id`),
  UNIQUE KEY `opname_request_id_key` (`request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `opname_gudang` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('draft'),
  `catatan` LONGTEXT NOT NULL DEFAULT (''),
  `versi` INT NOT NULL DEFAULT 0,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama_petugas` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `final_at` DATETIME(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `opname_gudang_request_id_key` (`request_id`),
  CONSTRAINT `opname_gudang_opname_gudang_status_check` CHECK (`status` IN ('draft', 'final', 'batal')),
  KEY `opname_gudang_petugas` (`dibuat_oleh`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `otorisasi` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jenis` LONGTEXT NOT NULL,
  `nilai` INT NOT NULL DEFAULT 0,
  `oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `dipakai_at` DATETIME(6),
  CONSTRAINT `otorisasi_otorisasi_jenis_check` CHECK (jenis = 'diskon'),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `outlet` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `nama` LONGTEXT NOT NULL,
  `alamat` LONGTEXT,
  `tgl_mulai` DATE,
  `jam_operasional` LONGTEXT,
  `status` ENUM('pembangunan','operasional','tutup') NOT NULL DEFAULT 'pembangunan',
  `pj_laporan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `spv_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `area_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  `kota` LONGTEXT,
  `skema_bagi_hasil_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `qris_url` LONGTEXT,
  `qris_payload` LONGTEXT,
  `qris_nama` LONGTEXT,
  `qris_dinamis` BOOLEAN NOT NULL DEFAULT FALSE,
  `kepemilikan` LONGTEXT,
  `qris_mode` LONGTEXT NOT NULL DEFAULT ('statis'),
  `qris_penyedia` LONGTEXT,
  `qris_merchant_id` LONGTEXT,
  `pos_awal_menit` INT NOT NULL DEFAULT 15,
  `pos_offline_menit` INT NOT NULL DEFAULT 30,
  `absen_lat` DOUBLE,
  `absen_lng` DOUBLE,
  `absen_radius_meter` INT NOT NULL DEFAULT 200,
  `telepon` LONGTEXT,
  `profil_versi` INT NOT NULL DEFAULT 0,
  `void_wajib_pin` BOOLEAN NOT NULL DEFAULT FALSE,
  `tampil_dashboard_pos` BOOLEAN NOT NULL DEFAULT TRUE,
  `brand_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `konsep` LONGTEXT,
  `katalog_bersama` BOOLEAN NOT NULL DEFAULT FALSE,
  `posisi_jadwal` JSON NOT NULL DEFAULT ('[{"min": 1, "nama": "Bar"}, {"min": 1, "nama": "Kitchen"}]'),
  CONSTRAINT `outlet_kepemilikan_tidak_kosong` CHECK ((kepemilikan IS NULL) OR ((CHAR_LENGTH(TRIM(`kepemilikan`)) >= 1) AND (CHAR_LENGTH(TRIM(`kepemilikan`)) <= 80))),
  CONSTRAINT `outlet_outlet_absen_radius_meter_check` CHECK ((absen_radius_meter >= 20) AND (absen_radius_meter <= 5000)),
  PRIMARY KEY (`id`),
  CONSTRAINT `outlet_outlet_pos_awal_menit_check` CHECK ((pos_awal_menit >= 0) AND (pos_awal_menit <= 120)),
  CONSTRAINT `outlet_outlet_pos_offline_menit_check` CHECK ((pos_offline_menit >= 1) AND (pos_offline_menit <= 120)),
  CONSTRAINT `outlet_outlet_qris_mode_check` CHECK (`qris_mode` IN ('statis', 'dinamis')),
  KEY `outlet_brand_idx` (`brand_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pekerjaan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `pic_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `bobot` DECIMAL(6,2) NOT NULL DEFAULT 1,
  `progres` INT NOT NULL DEFAULT 0,
  `tgl_mulai` DATE,
  `tgl_selesai` DATE,
  `deleted_at` DATETIME(6),
  `urutan` INT NOT NULL DEFAULT 0,
  CONSTRAINT `pekerjaan_pekerjaan_bobot_check` CHECK (bobot > (0)),
  PRIMARY KEY (`id`),
  CONSTRAINT `pekerjaan_pekerjaan_progres_check` CHECK ((progres >= 0) AND (progres <= 100))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pembayaran` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `transaksi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `metode` ENUM('tunai','qris','debit','transfer','grabfood','shopeepay','gofood','shopeefood','tiktok','ruma_app') NOT NULL,
  `nominal` BIGINT NOT NULL,
  `diterima` BIGINT,
  PRIMARY KEY (`id`),
  KEY `pembayaran_transaksi_id_idx` (`transaksi_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pembelian` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `nomor` VARCHAR(255),
  `supplier_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `tanggal` DATE NOT NULL DEFAULT (CURRENT_DATE),
  `no_faktur` LONGTEXT,
  `status` LONGTEXT NOT NULL DEFAULT ('draft'),
  `total` BIGINT NOT NULL DEFAULT 0,
  `catatan` LONGTEXT,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diterima_at` DATETIME(6),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  UNIQUE KEY `pembelian_nomor_key` (`nomor`),
  PRIMARY KEY (`id`),
  CONSTRAINT `pembelian_pembelian_status_check` CHECK (`status` IN ('draft', 'diterima', 'batal'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `penerimaan_kiriman` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `client_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kiriman_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `penerima_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `penerima_nama` LONGTEXT NOT NULL,
  `waktu` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `items` JSON NOT NULL,
  `catatan` LONGTEXT,
  `foto_path` LONGTEXT,
  UNIQUE KEY `penerimaan_kiriman_client_id_key` (`client_id`),
  PRIMARY KEY (`id`),
  KEY `penerimaan_kiriman_kiriman_id_waktu_idx` (`kiriman_id`, `waktu`),
  KEY `penerimaan_kiriman_outlet_id_idx` (`outlet_id`),
  KEY `penerimaan_kiriman_penerima_id_idx` (`penerima_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pengajuan_izin` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jenis` LONGTEXT NOT NULL,
  `tanggal` DATE NOT NULL,
  `alasan` LONGTEXT,
  `status` LONGTEXT NOT NULL DEFAULT ('menunggu'),
  `alasan_tolak` LONGTEXT,
  `diputus_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diputus_at` DATETIME(6),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `pengajuan_izin_pengajuan_izin_jenis_check` CHECK (`jenis` IN ('izin', 'libur', 'sakit')),
  PRIMARY KEY (`id`),
  CONSTRAINT `pengajuan_izin_pengajuan_izin_status_check` CHECK (`status` IN ('menunggu', 'disetujui', 'ditolak', 'dibatalkan')),
  KEY `pengajuan_izin_outlet_id_tanggal_idx` (`outlet_id`, `tanggal`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pengaturan_dokumen_gudang` (
  `id` BOOLEAN NOT NULL DEFAULT TRUE,
  `alamat` LONGTEXT NOT NULL,
  `logo_path` LONGTEXT,
  `versi` INT NOT NULL DEFAULT 0,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `judul_ttd` JSON NOT NULL,
  `telepon` LONGTEXT NOT NULL DEFAULT ('62 856-9786-5737'),
  CONSTRAINT `pengaturan_dokumen_gudang_pengaturan_dokumen_gudang_alamat_check` CHECK ((CHAR_LENGTH(TRIM(`alamat`)) >= 10) AND (CHAR_LENGTH(TRIM(`alamat`)) <= 600)),
  CONSTRAINT `pengaturan_dokumen_gudang_pengaturan_dokumen_gudang_id_check` CHECK (`id` = TRUE),
  CONSTRAINT `pengaturan_dokumen_gudang_pengaturan_dokumen_gudang_judul_ttd_ch` CHECK ((JSON_LENGTH(`judul_ttd`) = 4) AND (JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', `judul_ttd`)) AND (CHAR_LENGTH(CONCAT_WS('', JSON_UNQUOTE(JSON_EXTRACT(`judul_ttd`, '$[0]')), JSON_UNQUOTE(JSON_EXTRACT(`judul_ttd`, '$[1]')), JSON_UNQUOTE(JSON_EXTRACT(`judul_ttd`, '$[2]')), JSON_UNQUOTE(JSON_EXTRACT(`judul_ttd`, '$[3]')))) <= 160)),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pengaturan_gudang` (
  `id` BOOLEAN NOT NULL DEFAULT TRUE,
  `buffer_forecast` DECIMAL(5,2) NOT NULL DEFAULT 10,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `pengaturan_gudang_pengaturan_gudang_buffer_forecast_check` CHECK ((buffer_forecast >= (0)) AND (buffer_forecast <= (200))),
  CONSTRAINT `pengaturan_gudang_pengaturan_gudang_id_check` CHECK (`id` = TRUE),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `penggajian` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `periode` DATE NOT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('draft'),
  `catatan` LONGTEXT,
  `biaya_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `final_at` DATETIME(6),
  UNIQUE KEY `penggajian_mode_outlet_id_periode_key` (`mode`, `outlet_id`, `periode`),
  PRIMARY KEY (`id`),
  CONSTRAINT `penggajian_penggajian_status_check` CHECK (`status` IN ('draft', 'final'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pengguna` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `email` VARCHAR(255),
  `no_hp` VARCHAR(255),
  `pin_hash` LONGTEXT,
  `aktif` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `status` LONGTEXT NOT NULL DEFAULT ('aktif'),
  `permintaan` JSON,
  `jatah_libur` INT,
  `akun_tablet` BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE KEY `pengguna_email_key` (`email`),
  CONSTRAINT `pengguna_pengguna_jatah_libur_check` CHECK ((jatah_libur >= 0) AND (jatah_libur <= 6)),
  UNIQUE KEY `pengguna_no_hp_key` (`no_hp`),
  PRIMARY KEY (`id`),
  CONSTRAINT `pengguna_pengguna_status_check` CHECK (`status` IN ('menunggu', 'aktif', 'ditolak', 'nonaktif', 'dihapus'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pengingat_terkirim` (
  `jadwal_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `dikirim_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`jadwal_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `penjualan_manual` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `kanal` LONGTEXT NOT NULL,
  `jenis` LONGTEXT NOT NULL,
  `jumlah` BIGINT NOT NULL,
  `keterangan` LONGTEXT,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama_pembuat` LONGTEXT,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  `impor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `penjualan_manual_penjualan_manual_jenis_check` CHECK (`jenis` IN ('platform', 'koreksi')),
  CONSTRAINT `penjualan_manual_penjualan_manual_kanal_check` CHECK (`kanal` IN ('tunai', 'non_tunai', 'gofood', 'grabfood', 'shopeefood', 'tiktok', 'ruma_app', 'tumbler', 'diskon')),
  PRIMARY KEY (`id`),
  KEY `penjualan_manual_outlet` (`outlet_id`, `tanggal`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `penugasan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `peran` ENUM('owner','manajer_area','finance','hrd','admin_pusat','admin_gudang','spv','kasir','barista','mitra','pic','tablet','pemantau_pos','marketing') NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `area_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `penugasan_marketing_semua_outlet` CHECK ((peran <> 'marketing') OR (outlet_id IS NULL)),
  UNIQUE KEY `penugasan_pengguna_id_peran_outlet_id_key` (`pengguna_id`, `peran`, `outlet_id`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `penutupan_bulan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `periode` DATE NOT NULL,
  `ojol` JSON NOT NULL DEFAULT ('{}'),
  `koreksi_lain` BIGINT,
  `persediaan_akhir` BIGINT,
  `catatan` LONGTEXT,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY `penutupan_bulan_outlet_id_periode_mode_key` (`outlet_id`, `periode`, `mode`),
  CONSTRAINT `penutupan_bulan_penutupan_bulan_periode_check` CHECK (DAY(`periode`) = 1),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `perangkat` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `token_hash` LONGTEXT NOT NULL,
  `terdaftar_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `dicabut_at` DATETIME(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `perjanjian` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `mitra_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `persen_mitra` DECIMAL(5,2) NOT NULL DEFAULT 55,
  `persen_pengelola` DECIMAL(5,2) NOT NULL DEFAULT 45,
  `sewa_bulanan` BIGINT NOT NULL DEFAULT 0,
  `modal_outlet` BIGINT NOT NULL DEFAULT 200000,
  `investasi_awal` BIGINT NOT NULL DEFAULT 135000000,
  `sewa_masuk_bep` BOOLEAN NOT NULL DEFAULT FALSE,
  `bank` LONGTEXT,
  `no_rekening` LONGTEXT,
  `atas_nama` LONGTEXT,
  `deleted_at` DATETIME(6),
  `sewa_tahunan` BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT `perjanjian_perjanjian_check` CHECK ((persen_mitra + persen_pengelola) = (100)),
  PRIMARY KEY (`id`),
  CONSTRAINT `perjanjian_perjanjian_sewa_tahunan_valid` CHECK ((sewa_tahunan >= 0) AND (sewa_tahunan <= '1000000000000'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `permintaan_stok_outlet` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `items` JSON NOT NULL,
  `catatan` LONGTEXT NOT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('diminta'),
  `kiriman_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  CONSTRAINT `permintaan_stok_outlet_permintaan_stok_outlet_status_check` CHECK (`status` IN ('diminta', 'diproses', 'batal')),
  KEY `permintaan_stok_kiriman_idx` (`kiriman_id`),
  KEY `permintaan_stok_oleh_idx` (`oleh`),
  KEY `permintaan_stok_outlet_idx` (`outlet_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `perusahaan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `nama` LONGTEXT NOT NULL,
  `alamat` LONGTEXT,
  `email` LONGTEXT,
  `telepon` LONGTEXT,
  `logo_url` LONGTEXT,
  `penandatangan_nama` LONGTEXT,
  `penandatangan_jabatan` LONGTEXT,
  `kota_terbit` LONGTEXT,
  `batas_diskon_persen` INT NOT NULL DEFAULT 10,
  `maintenance` BOOLEAN NOT NULL DEFAULT FALSE,
  `maintenance_pesan` LONGTEXT,
  `toleransi_telat_menit` INT NOT NULL DEFAULT 5,
  `jatah_libur_default` INT NOT NULL DEFAULT 1,
  `izin_min_hari` INT NOT NULL DEFAULT 3,
  `libur_mingguan_dibuka` BOOLEAN NOT NULL DEFAULT FALSE,
  `rumus_hpp` JSON NOT NULL DEFAULT ('{"titipan": true, "kiriman_gudang": true}'),
  `jam_tutup_buku` SMALLINT NOT NULL DEFAULT 3,
  `tutup_buku_mulai` DATE NOT NULL DEFAULT '2026-11-02',
  `tabel_harian` JSON NOT NULL DEFAULT ('{}'),
  `mode_hemat` JSON NOT NULL DEFAULT ('{"aktif": true, "menit": 10, "keluar_menit": 5, "tenang_mulai": 2, "tenang_selesai": 6}'),
  CONSTRAINT `perusahaan_perusahaan_jam_tutup_buku_check` CHECK ((jam_tutup_buku >= 0) AND (jam_tutup_buku <= 6)),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pesanan_draft` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `label` LONGTEXT,
  `kanal` LONGTEXT NOT NULL DEFAULT ('langsung'),
  `tipe` LONGTEXT NOT NULL DEFAULT ('dine_in'),
  `pelanggan` LONGTEXT,
  `meja` LONGTEXT,
  `diskon` BIGINT NOT NULL DEFAULT 0,
  `items` JSON NOT NULL DEFAULT ('[]'),
  `total` BIGINT NOT NULL DEFAULT 0,
  `status` VARCHAR(255) NOT NULL DEFAULT 'draft',
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diubah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `transaksi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `alasan_batal` LONGTEXT,
  `dibatalkan_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `selesai_at` DATETIME(6),
  `nama_pembuat` LONGTEXT,
  `nama_penutup` LONGTEXT,
  `sesi_kas_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  PRIMARY KEY (`id`),
  CONSTRAINT `pesanan_draft_pesanan_draft_status_check` CHECK (`status` IN ('draft', 'dibayar', 'dibatalkan')),
  KEY `pesanan_draft_outlet_id_status_created_at_idx` (`outlet_id`, `status`, `created_at`),
  KEY `pesanan_draft_sesi_kas_id_idx` (`sesi_kas_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pin_gagal` (
  `id` BIGINT NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `pin_gagal_idx` (`pengguna_id`, `at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_kas_keluar` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jumlah` BIGINT NOT NULL,
  `waktu` DATETIME(6) NOT NULL,
  `penyetor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `catatan` LONGTEXT,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `pos_kas_keluar_pos_kas_keluar_jumlah_check` CHECK (jumlah > 0),
  PRIMARY KEY (`id`),
  KEY `pos_kas_keluar_penyetor_id_idx` (`penyetor_id`),
  KEY `pos_kas_keluar_sesi_id_idx` (`sesi_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_perangkat` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('menunggu'),
  `diminta_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `disetujui_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `mode` LONGTEXT NOT NULL DEFAULT ('kasir'),
  `akun_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `login_pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `login_at` DATETIME(6),
  `terlihat_at` DATETIME(6),
  `antrean_jumlah` INT,
  `antrean_at` DATETIME(6),
  `info_perangkat` LONGTEXT,
  `kredensial_at` DATETIME(6),
  CONSTRAINT `pos_perangkat_pos_perangkat_mode_check` CHECK (`mode` IN ('kasir', 'antrean')),
  PRIMARY KEY (`id`),
  CONSTRAINT `pos_perangkat_pos_perangkat_status_check` CHECK (`status` IN ('menunggu', 'aktif', 'dicabut')),
  KEY `pos_perangkat_akun_id_idx` (`akun_id`),
  KEY `pos_perangkat_diminta_oleh_idx` (`diminta_oleh`),
  KEY `pos_perangkat_disetujui_oleh_idx` (`disetujui_oleh`),
  KEY `pos_perangkat_login_pengguna_id_idx` (`login_pengguna_id`),
  KEY `pos_perangkat_outlet_id_idx` (`outlet_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_serah_terima` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pic_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `shift_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `mulai_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `selesai_at` DATETIME(6),
  `pic_sebelum_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `fisik` BIGINT,
  `seharusnya` BIGINT,
  `catatan` LONGTEXT NOT NULL DEFAULT (''),
  PRIMARY KEY (`id`),
  KEY `pos_serah_terima_pic_id_idx` (`pic_id`),
  KEY `pos_serah_terima_pic_sebelum_id_idx` (`pic_sebelum_id`),
  KEY `pos_serah_terima_shift_id_idx` (`shift_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `pos_tim_anggota` (
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `absensi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `gabung_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `keluar_at` DATETIME(6),
  PRIMARY KEY (`sesi_id`, `pengguna_id`),
  KEY `pos_tim_anggota_absensi_id_idx` (`absensi_id`),
  KEY `pos_tim_anggota_pengguna_id_idx` (`pengguna_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `produk_keluar` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `jenis` LONGTEXT NOT NULL,
  `penerima` LONGTEXT,
  `items` JSON NOT NULL,
  `total_hpp` BIGINT NOT NULL DEFAULT 0,
  `nilai_jual` BIGINT NOT NULL DEFAULT 0,
  `catatan` LONGTEXT,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama_pembuat` LONGTEXT,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  CONSTRAINT `produk_keluar_produk_keluar_jenis_check` CHECK (`jenis` IN ('endorse', 'endorse_fee', 'sampel', 'promo', 'lainnya')),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `produsen_titipan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `nama` LONGTEXT NOT NULL,
  `kontak` LONGTEXT,
  `catatan` LONGTEXT,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `profil_karyawan` (
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `foto_path` LONGTEXT,
  `nik` LONGTEXT,
  `jenis_kelamin` LONGTEXT,
  `tempat_lahir` LONGTEXT,
  `tgl_lahir` DATE,
  `alamat_ktp` LONGTEXT,
  `alamat_domisili` LONGTEXT,
  `maps_url` LONGTEXT,
  `darurat_nama` LONGTEXT,
  `darurat_hubungan` LONGTEXT,
  `darurat_hp` LONGTEXT,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `profil_karyawan_profil_karyawan_jenis_kelamin_check` CHECK ((jenis_kelamin IS NULL) OR (`jenis_kelamin` IN ('L', 'P'))),
  CONSTRAINT `profil_karyawan_profil_karyawan_maps_url_check` CHECK ((maps_url IS NULL) OR (REGEXP_LIKE(`maps_url`, '^https://(www\\.)?(google\\.[a-z.]+/maps|maps\\.google\\.[a-z.]+|maps\\.app\\.goo\\.gl|goo\\.gl/maps)', 'i'))),
  CONSTRAINT `profil_karyawan_profil_karyawan_nik_check` CHECK ((nik IS NULL) OR (REGEXP_LIKE(`nik`, '^[0-9]{16}$', 'c'))),
  PRIMARY KEY (`pengguna_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `proyek` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `estimasi_budget` BIGINT NOT NULL DEFAULT 0,
  `tgl_mulai` DATE,
  `target_buka` DATE,
  `status` LONGTEXT NOT NULL DEFAULT ('berjalan'),
  `catatan` LONGTEXT,
  `deleted_at` DATETIME(6),
  `tgl_soft_opening` DATE,
  `alamat` LONGTEXT,
  `maps_url` LONGTEXT,
  `luas` LONGTEXT,
  `sewa_tempat` LONGTEXT,
  `kontak_tempat` LONGTEXT,
  `mode_pembelian` LONGTEXT NOT NULL DEFAULT ('normal'),
  `selesai_at` DATETIME(6),
  `selesai_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `proyek_proyek_mode_pembelian_check` CHECK (`mode_pembelian` IN ('normal', 'split')),
  PRIMARY KEY (`id`),
  CONSTRAINT `proyek_proyek_status_check` CHECK (`status` IN ('berjalan', 'selesai')),
  KEY `proyek_selesai_oleh_idx` (`selesai_oleh`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `push_langganan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `endpoint` VARCHAR(255) NOT NULL,
  `p256dh` LONGTEXT NOT NULL,
  `auth` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY `push_langganan_endpoint_key` (`endpoint`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `rekonsiliasi_kas_harian` (
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `modal_ditahan` BIGINT NOT NULL DEFAULT 0,
  `koreksi` BIGINT NOT NULL DEFAULT 0,
  `alasan` LONGTEXT NOT NULL,
  `diubah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `rekonsiliasi_kas_harian_rekonsiliasi_kas_harian_modal_ditahan_ch` CHECK (modal_ditahan >= 0),
  PRIMARY KEY (`outlet_id`, `tanggal`),
  KEY `rekonsiliasi_kas_harian_diubah_oleh_idx` (`diubah_oleh`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `resep` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `menu_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `varian_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `bahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `takaran` DECIMAL(12,3) NOT NULL,
  `deleted_at` DATETIME(6),
  `satuan_tampil` LONGTEXT,
  PRIMARY KEY (`id`),
  CONSTRAINT `resep_resep_satuan_tampil_cek` CHECK ((satuan_tampil IS NULL) OR ((CHAR_LENGTH(TRIM(`satuan_tampil`)) >= 1) AND (CHAR_LENGTH(TRIM(`satuan_tampil`)) <= 20)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `revisi_aktual_kas` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `sesi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `lama` BIGINT,
  `baru` BIGINT NOT NULL,
  `alasan` LONGTEXT NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `revisi_aktual_kas_sesi_id_created_at_idx` (`sesi_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `sesi_kas` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kasir_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `dibuka_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `modal_laci` BIGINT NOT NULL DEFAULT 0,
  `ditutup_at` DATETIME(6),
  `setoran` BIGINT,
  `seharusnya` BIGINT,
  `selisih` BIGINT,
  `nama_kasir` LONGTEXT,
  `dibuka_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `ditutup_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `pos_tim` BOOLEAN NOT NULL DEFAULT FALSE,
  `perangkat_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `shift_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `tanggal_shift` DATE,
  `batas_at` DATETIME(6),
  `catatan_tutup` LONGTEXT,
  `fisik_akhir` BIGINT,
  `kas_seharusnya` BIGINT,
  `rekap_status` LONGTEXT NOT NULL DEFAULT ('final'),
  `pending_offline` INT NOT NULL DEFAULT 0,
  `kas_harian` BOOLEAN NOT NULL DEFAULT FALSE,
  `tutup_otomatis` BOOLEAN NOT NULL DEFAULT FALSE,
  `dihitung_at` DATETIME(6),
  `dihitung_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `sesi_kas_sesi_kas_pending_offline_check` CHECK (pending_offline >= 0),
  PRIMARY KEY (`id`),
  CONSTRAINT `sesi_kas_sesi_kas_rekap_status_check` CHECK (`rekap_status` IN ('sementara', 'final')),
  KEY `sesi_kas_dihitung_oleh_idx` (`dihitung_oleh`),
  KEY `sesi_kas_perangkat_id_idx` (`perangkat_id`),
  KEY `sesi_kas_shift_id_idx` (`shift_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `setelan_stok_outlet` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `bahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `aktif` BOOLEAN NOT NULL DEFAULT TRUE,
  `minimum` DECIMAL(38,10) NOT NULL,
  `alasan` LONGTEXT NOT NULL,
  `diubah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY `setelan_stok_outlet_id_key` (`id`),
  CONSTRAINT `setelan_stok_outlet_setelan_stok_outlet_minimum_check` CHECK ((minimum >= (0)) AND (minimum <= (1000000000))),
  PRIMARY KEY (`outlet_id`, `bahan_id`),
  KEY `setelan_stok_bahan_idx` (`bahan_id`),
  KEY `setelan_stok_petugas_idx` (`diubah_oleh`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `setoran_mitra` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tanggal` DATE NOT NULL,
  `jumlah` BIGINT NOT NULL,
  `keterangan` LONGTEXT,
  `deleted_at` DATETIME(6),
  CONSTRAINT `setoran_mitra_setoran_mitra_jumlah_check` CHECK (jumlah > 0),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `setoran_omzet` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `client_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `cara` LONGTEXT NOT NULL,
  `waktu` DATETIME(6) NOT NULL,
  `penyetor_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `penyetor_nama` LONGTEXT NOT NULL,
  `pengambil` LONGTEXT,
  `penanggung_jawab` LONGTEXT NOT NULL,
  `tujuan` LONGTEXT NOT NULL,
  `bukti_path` LONGTEXT NOT NULL,
  `status` VARCHAR(255) NOT NULL DEFAULT 'menunggu',
  `catatan` LONGTEXT,
  `alasan_verifikasi` LONGTEXT,
  `diverifikasi_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diverifikasi_at` DATETIME(6),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `perpindahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `setoran_omzet_setoran_omzet_cara_check` CHECK (`cara` IN ('tunai', 'transfer')),
  UNIQUE KEY `setoran_omzet_client_id_key` (`client_id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `setoran_omzet_setoran_omzet_status_check` CHECK (`status` IN ('menunggu', 'disetujui', 'ditolak')),
  KEY `setoran_omzet_outlet_id_status_created_at_idx` (`outlet_id`, `status`, `created_at`),
  KEY `setoran_omzet_penyetor_id_idx` (`penyetor_id`),
  KEY `setoran_omzet_perpindahan_id_idx` (`perpindahan_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `shift_outlet` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `jam_mulai` TIME(6) NOT NULL,
  `jam_selesai` TIME(6) NOT NULL,
  `min_orang` INT NOT NULL DEFAULT 1,
  `urutan` INT NOT NULL DEFAULT 0,
  `aktif` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `induk_shift_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `khusus_jadwal_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `shift_outlet_shift_khusus_bukan_template` CHECK ((induk_shift_id IS NULL) OR (NOT aktif)),
  UNIQUE KEY `shift_outlet_khusus_jadwal_id_key` (`khusus_jadwal_id`),
  CONSTRAINT `shift_outlet_shift_outlet_min_orang_check` CHECK ((min_orang >= 0) AND (min_orang <= 50)),
  PRIMARY KEY (`id`),
  KEY `shift_induk_idx` (`induk_shift_id`),
  KEY `shift_outlet_outlet_id_idx` (`outlet_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `sinyal_antrean_pos` (
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `revisi` BIGINT NOT NULL DEFAULT 1,
  `berubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`outlet_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `sinyal_dashboard` (
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `revisi` BIGINT NOT NULL DEFAULT 1,
  `gudang_revisi` BIGINT NOT NULL DEFAULT 0,
  `berubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`outlet_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `skema_bagi_hasil` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `nama` LONGTEXT NOT NULL,
  `keterangan` LONGTEXT,
  `persen_sedekah` DECIMAL(38,10) NOT NULL DEFAULT 2.5,
  `rincian` JSON NOT NULL DEFAULT ('[]'),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  CONSTRAINT `skema_bagi_hasil_skema_bagi_hasil_persen_sedekah_check` CHECK ((persen_sedekah >= (0)) AND (persen_sedekah <= (100))),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `slip_gaji` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `penggajian_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `jabatan` LONGTEXT,
  `hadir` INT NOT NULL DEFAULT 0,
  `telat` INT NOT NULL DEFAULT 0,
  `menit_telat` INT NOT NULL DEFAULT 0,
  `tidak_absen` INT NOT NULL DEFAULT 0,
  `izin` INT NOT NULL DEFAULT 0,
  `menit_kerja` INT NOT NULL DEFAULT 0,
  `pendapatan` JSON NOT NULL DEFAULT ('[]'),
  `potongan` JSON NOT NULL DEFAULT ('[]'),
  `total` BIGINT NOT NULL DEFAULT 0,
  `rekening` LONGTEXT,
  `hitungan_jam` JSON NOT NULL DEFAULT ('{}'),
  `jam_disetujui` BOOLEAN NOT NULL DEFAULT FALSE,
  `jam_disetujui_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `jam_disetujui_at` DATETIME(6),
  UNIQUE KEY `slip_gaji_penggajian_id_pengguna_id_key` (`penggajian_id`, `pengguna_id`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `stok` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `bahan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jumlah` DECIMAL(14,3) NOT NULL DEFAULT 0,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY `stok_mode_outlet_id_bahan_id_key` (`mode`, `outlet_id`, `bahan_id`),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `struk_outlet` (
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `judul` LONGTEXT NOT NULL DEFAULT ('RUMA'),
  `alamat` LONGTEXT NOT NULL DEFAULT (''),
  `telepon` LONGTEXT NOT NULL DEFAULT (''),
  `instagram` LONGTEXT NOT NULL DEFAULT ('di.rumakopi'),
  `wifi` LONGTEXT NOT NULL DEFAULT ('keluargaruma'),
  `tagline` LONGTEXT NOT NULL DEFAULT ('tempat ngopi, tempat pulang'),
  `hashtag` LONGTEXT NOT NULL DEFAULT ('#RUMAKOPI'),
  `catatan` LONGTEXT NOT NULL DEFAULT (''),
  `tampil_logo` BOOLEAN NOT NULL DEFAULT TRUE,
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `struk_outlet_struk_outlet_alamat_check` CHECK (CHAR_LENGTH(`alamat`) <= 200),
  CONSTRAINT `struk_outlet_struk_outlet_catatan_check` CHECK (CHAR_LENGTH(`catatan`) <= 300),
  CONSTRAINT `struk_outlet_struk_outlet_hashtag_check` CHECK (CHAR_LENGTH(`hashtag`) <= 60),
  CONSTRAINT `struk_outlet_struk_outlet_instagram_check` CHECK (CHAR_LENGTH(`instagram`) <= 60),
  CONSTRAINT `struk_outlet_struk_outlet_judul_check` CHECK (CHAR_LENGTH(`judul`) <= 40),
  PRIMARY KEY (`outlet_id`),
  CONSTRAINT `struk_outlet_struk_outlet_tagline_check` CHECK (CHAR_LENGTH(`tagline`) <= 80),
  CONSTRAINT `struk_outlet_struk_outlet_telepon_check` CHECK (CHAR_LENGTH(`telepon`) <= 40),
  CONSTRAINT `struk_outlet_struk_outlet_wifi_check` CHECK (CHAR_LENGTH(`wifi`) <= 60)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `supplier` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `nama` LONGTEXT NOT NULL,
  `kontak` LONGTEXT,
  `alamat` LONGTEXT,
  `deleted_at` DATETIME(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `support_outlet` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `bagian` LONGTEXT NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `nomor` LONGTEXT NOT NULL,
  `aktif` BOOLEAN NOT NULL DEFAULT TRUE,
  `urutan` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  CONSTRAINT `support_outlet_support_outlet_bagian_check` CHECK ((CHAR_LENGTH(TRIM(`bagian`)) >= 1) AND (CHAR_LENGTH(TRIM(`bagian`)) <= 80)),
  CONSTRAINT `support_outlet_support_outlet_nama_check` CHECK ((CHAR_LENGTH(TRIM(`nama`)) >= 1) AND (CHAR_LENGTH(TRIM(`nama`)) <= 120)),
  CONSTRAINT `support_outlet_support_outlet_nomor_check` CHECK (REGEXP_LIKE(`nomor`, '^62[1-9][0-9]{7,12}$', 'c')),
  PRIMARY KEY (`id`),
  CONSTRAINT `support_outlet_support_outlet_urutan_check` CHECK ((urutan >= 0) AND (urutan <= 9999))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `titipan_masuk` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `menu_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `tanggal` DATE NOT NULL DEFAULT (CURRENT_DATE),
  `qty` INT NOT NULL,
  `catatan` LONGTEXT,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama_pembuat` LONGTEXT,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `jenis` LONGTEXT NOT NULL DEFAULT ('masuk'),
  `barang_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `titipan_masuk_titipan_masuk_jenis_check` CHECK (`jenis` IN ('masuk', 'retur', 'rusak', 'koreksi')),
  CONSTRAINT `titipan_masuk_titipan_masuk_menu_atau_barang` CHECK ((menu_id IS NOT NULL) OR (barang_id IS NOT NULL)),
  PRIMARY KEY (`id`),
  CONSTRAINT `titipan_masuk_titipan_masuk_qty_check` CHECK (qty <> 0),
  KEY `titipan_masuk_barang` (`outlet_id`, `barang_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `transaksi` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `client_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `sesi_kas_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nomor` INT NOT NULL,
  `kanal` ENUM('langsung','gofood','grabfood','shopeefood','tiktok','ruma_app','tumbler') NOT NULL,
  `tipe` LONGTEXT NOT NULL DEFAULT ('dine_in'),
  `pelanggan` LONGTEXT,
  `meja` LONGTEXT,
  `catatan` LONGTEXT,
  `subtotal` BIGINT NOT NULL,
  `diskon` BIGINT NOT NULL DEFAULT 0,
  `total` BIGINT NOT NULL,
  `hpp_teoritis` BIGINT NOT NULL DEFAULT 0,
  `status` LONGTEXT NOT NULL DEFAULT ('lunas'),
  `status_pesanan` ENUM('baru','diproses','siap','diambil') NOT NULL DEFAULT 'baru',
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `void_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `void_alasan` LONGTEXT,
  `void_at` DATETIME(6),
  `draft_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `pos_payload_hash` LONGTEXT,
  `sinkron_offline` BOOLEAN NOT NULL DEFAULT FALSE,
  `diterima_server_at` DATETIME(6),
  `operator_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `operator_nama` LONGTEXT,
  `void_nama` LONGTEXT,
  `void_kategori` LONGTEXT,
  `sumber_penjualan` JSON,
  `dihapus_at` DATETIME(6),
  `dihapus_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `dihapus_alasan` LONGTEXT,
  `status_sebelum` LONGTEXT,
  `promo_snapshot` JSON,
  `koreksi_penjualan` JSON,
  UNIQUE KEY `transaksi_client_id_key` (`client_id`),
  PRIMARY KEY (`id`),
  CONSTRAINT `transaksi_transaksi_status_check` CHECK (`status` IN ('lunas', 'void', 'dihapus')),
  CONSTRAINT `transaksi_transaksi_status_sebelum_check` CHECK ((status_sebelum IS NULL) OR (`status_sebelum` IN ('lunas', 'void'))),
  CONSTRAINT `transaksi_transaksi_sumber_penjualan_object` CHECK ((sumber_penjualan IS NULL) OR ((JSON_TYPE(`sumber_penjualan`) = 'OBJECT') AND (CAST(JSON_UNQUOTE(JSON_EXTRACT(`sumber_penjualan`, '$.qty')) AS SIGNED) > 0))),
  CONSTRAINT `transaksi_transaksi_tipe_check` CHECK (`tipe` IN ('dine_in', 'take_away')),
  KEY `transaksi_mode_waktu` (`mode`, `created_at`),
  KEY `transaksi_operator_id_idx` (`operator_id`),
  KEY `transaksi_outlet_id_created_at_idx` (`outlet_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `transfer_stok` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `dari_outlet` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `ke_outlet` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `items` JSON NOT NULL,
  `catatan` LONGTEXT,
  `oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `transfer_stok_transfer_stok_check` CHECK (dari_outlet <> ke_outlet),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `transfer_stok_terima` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `asal` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `tujuan` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `items` JSON NOT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('menunggu'),
  `catatan` LONGTEXT NOT NULL,
  `oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `diputus_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diputus_at` DATETIME(6),
  `alasan` LONGTEXT,
  CONSTRAINT `transfer_stok_terima_transfer_stok_terima_check` CHECK (asal <> tujuan),
  PRIMARY KEY (`id`),
  CONSTRAINT `transfer_stok_terima_transfer_stok_terima_status_check` CHECK (`status` IN ('menunggu', 'diterima', 'batal')),
  KEY `transfer_stok_asal_idx` (`asal`, `created_at`),
  KEY `transfer_stok_oleh_idx` (`oleh`),
  KEY `transfer_stok_putus_idx` (`diputus_oleh`),
  KEY `transfer_stok_tujuan_idx` (`tujuan`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `tukar_shift` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengaju_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jadwal_pengaju` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `rekan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jadwal_rekan` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `alasan` LONGTEXT,
  `status` VARCHAR(255) NOT NULL DEFAULT 'menunggu_rekan',
  `alasan_tolak` LONGTEXT,
  `diputus_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `diputus_at` DATETIME(6),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  CONSTRAINT `tukar_shift_tukar_shift_status_check` CHECK (`status` IN ('menunggu_rekan', 'menunggu_atasan', 'disetujui', 'ditolak', 'dibatalkan')),
  KEY `tukar_shift_outlet_id_status_idx` (`outlet_id`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `usulan_tanggal` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `proyek_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `jenis` LONGTEXT NOT NULL,
  `tanggal` DATE NOT NULL,
  `catatan` LONGTEXT,
  `diusulkan_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `nama_pengusul` LONGTEXT,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `deleted_at` DATETIME(6),
  CONSTRAINT `usulan_tanggal_usulan_tanggal_jenis_check` CHECK (`jenis` IN ('Soft Opening', 'Grand Opening')),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `varian` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `mode` ENUM('asli','simulasi') NOT NULL DEFAULT 'asli',
  `menu_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `grup` LONGTEXT NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `tambahan_harga` BIGINT NOT NULL DEFAULT 0,
  `deleted_at` DATETIME(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `qris_demo_internal__pesanan` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `client_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nomor` BIGINT AUTO_INCREMENT NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pembuat` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `token` VARCHAR(255) NOT NULL,
  `checkout` JSON NOT NULL,
  `lines` JSON NOT NULL,
  `subtotal` BIGINT NOT NULL,
  `diskon` BIGINT NOT NULL,
  `total` BIGINT NOT NULL,
  `status` LONGTEXT NOT NULL DEFAULT ('pending'),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `expires_at` DATETIME(6) NOT NULL,
  `paid_at` DATETIME(6),
  UNIQUE KEY `pesanan_client_id_key` (`client_id`),
  CONSTRAINT `qris_demo_internal__pesanan_pesanan_outlet_id_check` CHECK (outlet_id = 'dc2f5309-5f4a-4bed-9cb8-3f93c8e2d146'),
  PRIMARY KEY (`id`),
  CONSTRAINT `qris_demo_internal__pesanan_pesanan_status_check` CHECK (`status` IN ('pending', 'paid', 'cancelled')),
  UNIQUE KEY `pesanan_token_key` (`token`),
  CONSTRAINT `qris_demo_internal__pesanan_pesanan_total_check` CHECK (total > 0),
  UNIQUE KEY `nomor_auto` (`nomor`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `rekonsiliasi_internal__verifikasi_transaksi` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `transaksi_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `sidik` LONGTEXT NOT NULL,
  `alasan` LONGTEXT NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `nama` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `batal_at` DATETIME(6),
  CONSTRAINT `rekonsiliasi_internal__verifikasi_transaksi_verifikasi_transaksi` CHECK (CHAR_LENGTH(TRIM(`alasan`)) >= 3),
  PRIMARY KEY (`id`),
  KEY `verifikasi_transaksi_transaksi_id_created_at_idx` (`transaksi_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `retensi_absen_internal__pengaturan` (
  `id` BOOLEAN NOT NULL DEFAULT TRUE,
  `hari` INT NOT NULL DEFAULT 30,
  `jadwal` LONGTEXT NOT NULL DEFAULT ('harian'),
  `versi` INT NOT NULL DEFAULT 1,
  CONSTRAINT `retensi_absen_internal__pengaturan_pengaturan_hari_check` CHECK (`hari` IN (7, 30)),
  CONSTRAINT `retensi_absen_internal__pengaturan_pengaturan_id_check` CHECK (`id` = TRUE),
  CONSTRAINT `retensi_absen_internal__pengaturan_pengaturan_jadwal_check` CHECK (`jadwal` IN ('harian', 'akhir_bulan')),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__batas` (
  `kunci` VARCHAR(255) NOT NULL,
  `menit` DATETIME(6) NOT NULL,
  `jumlah` INT NOT NULL,
  PRIMARY KEY (`kunci`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__bni_kunci` (
  `id` BOOLEAN NOT NULL DEFAULT TRUE,
  `secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `public_pem` LONGTEXT NOT NULL,
  `sertifikat` LONGTEXT NOT NULL,
  `dibuat_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `snap_sandbox_internal__bni_kunci_bni_kunci_id_check` CHECK (`id` = TRUE),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__bni_notif` (
  `id` BIGINT AUTO_INCREMENT NOT NULL,
  `diterima_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `external_id` LONGTEXT,
  `reference_no` LONGTEXT,
  `partner_reference_no` LONGTEXT,
  `status` LONGTEXT,
  `status_desc` LONGTEXT,
  `amount` LONGTEXT,
  `bill_number` LONGTEXT,
  `header_lengkap` BOOLEAN NOT NULL DEFAULT FALSE,
  `body_hash` LONGTEXT,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__bni_oauth` (
  `id` BOOLEAN NOT NULL DEFAULT TRUE,
  `client_id` LONGTEXT NOT NULL,
  `secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `diubah_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  CONSTRAINT `snap_sandbox_internal__bni_oauth_bni_oauth_id_check` CHECK (`id` = TRUE),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__bni_snap_config` (
  `id` BOOLEAN NOT NULL DEFAULT TRUE,
  `client_id` LONGTEXT NOT NULL,
  `api_key` LONGTEXT NOT NULL,
  `api_secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `client_secret_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `merchant_id` LONGTEXT NOT NULL DEFAULT (''),
  `terminal_id` LONGTEXT NOT NULL DEFAULT (''),
  `channel_id` LONGTEXT NOT NULL DEFAULT (''),
  `certificate` LONGTEXT NOT NULL DEFAULT (''),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `snap_sandbox_internal__bni_snap_config_bni_snap_config_id_check` CHECK (`id` = TRUE),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__bni_snap_history` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  `action` LONGTEXT NOT NULL,
  `result` JSON NOT NULL,
  CONSTRAINT `snap_sandbox_internal__bni_snap_history_bni_snap_history_action_` CHECK (`action` IN ('token', 'generate', 'query')),
  PRIMARY KEY (`id`),
  CONSTRAINT `snap_sandbox_internal__bni_snap_history_bni_snap_history_result_` CHECK (JSON_TYPE(`result`) = 'OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__config` (
  `id` BOOLEAN NOT NULL DEFAULT TRUE,
  `client_id` LONGTEXT NOT NULL,
  `secrets_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `public_pem` LONGTEXT NOT NULL,
  `aktif` BOOLEAN NOT NULL DEFAULT FALSE,
  `diubah_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `snap_sandbox_internal__config_config_id_check` CHECK (`id` = TRUE),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__hasil` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (uuid()),
  `nomor` INT NOT NULL,
  `status` LONGTEXT NOT NULL,
  `catatan` LONGTEXT NOT NULL DEFAULT (''),
  `respons` JSON NOT NULL DEFAULT ('{}'),
  `bukti_path` LONGTEXT,
  `dibuat_oleh` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT `snap_sandbox_internal__hasil_hasil_nomor_check` CHECK ((nomor >= 1) AND (nomor <= 10)),
  PRIMARY KEY (`id`),
  CONSTRAINT `snap_sandbox_internal__hasil_hasil_status_check` CHECK (`status` IN ('dicoba', 'sesuai', 'tidak_sesuai'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__inbox` (
  `external_id` VARCHAR(255) NOT NULL,
  `ref` VARCHAR(255) NOT NULL,
  `hash` LONGTEXT NOT NULL,
  `status` LONGTEXT NOT NULL,
  `amount` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`external_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `snap_sandbox_internal__intent` (
  `ref` VARCHAR(255) NOT NULL,
  `amount` LONGTEXT NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `status` LONGTEXT NOT NULL DEFAULT ('pending'),
  CONSTRAINT `snap_sandbox_internal__intent_intent_amount_check` CHECK (REGEXP_LIKE(`amount`, '^[0-9]{1,12}\\.[0-9]{2}$', 'c')),
  PRIMARY KEY (`ref`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `stok_outlet_internal__perintah` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `payload` JSON NOT NULL,
  `hasil` JSON NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `stok_perintah_petugas_idx` (`pengguna`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS `usaha_internal__perintah` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `pengguna_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `payload` JSON NOT NULL,
  `hasil` JSON NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
