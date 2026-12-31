-- M5: pengganti storage.objects Supabase. Isi berkas disimpan di luar DB (disk/S3) oleh lapisan src/lib/mysql/berkas;
-- tabel ini = daftar objek (bucket + nama/path) yang dipakai RPC untuk memeriksa berkas terunggah.
CREATE TABLE IF NOT EXISTS storage__buckets (
  id VARCHAR(100) NOT NULL PRIMARY KEY,
  public TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS storage__objects (
  id CHAR(36) NOT NULL DEFAULT (uuid()) PRIMARY KEY,
  bucket_id VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  name VARCHAR(1024) NOT NULL,
  owner CHAR(36) NULL,
  ukuran BIGINT NULL,
  mimetype VARCHAR(200) NULL,
  metadata JSON NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY objek_bucket_nama (bucket_id, name(600)),
  CONSTRAINT objek_bucket_fk FOREIGN KEY (bucket_id) REFERENCES storage__buckets(id)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT IGNORE INTO storage__buckets (id, public) VALUES
 ('absensi',0),('dokumen-gudang',0),('laporan-bukti-bayar',0),('menu',1),('operasional-bukti',0),('profil',0),
 ('proyek',0),('qris',1),('snap-sandbox-bukti',0),('stok-outlet-bukti',0),('subsidi-bukti',0);
