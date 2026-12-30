-- Pengganti Supabase Vault untuk rahasia yang harus bisa dibaca kembali oleh admin berwenang (PIN POS, sandi outlet).
-- Nilai dienkripsi AES-256-GCM di aplikasi dengan kunci MATOER_KUNCI_RAHASIA (environment server, BUKAN di Git/DB).
-- Isi dari vault.decrypted_secrets dipindahkan saat cutover M7 oleh skrip khusus; tidak disalin oleh salin-data.
CREATE TABLE IF NOT EXISTS rahasia_app (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  nama VARCHAR(255) NOT NULL,
  keterangan VARCHAR(255) NULL,
  sandi TEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,   -- base64(iv | tag | ciphertext)
  dibuat_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  diubah_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY rahasia_nama (nama)
) ENGINE=InnoDB;
