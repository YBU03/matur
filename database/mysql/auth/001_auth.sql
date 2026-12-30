-- M1: pengganti Supabase Auth (auth.users, sesi, OTP) di MySQL. Sandbox; bukan produksi sebelum cutover.
-- Password lama tetap berlaku: hash bcrypt dari auth.users.encrypted_password disalin apa adanya ($2a$10$…).
-- Login PIN = password "pin:<PIN>:<PIN_PEPPER>" (sama seperti sekarang), jadi tidak ada reset PIN massal.
CREATE TABLE IF NOT EXISTS akun (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,   -- = auth.users.id = pengguna.id
  email VARCHAR(255) NULL,
  encrypted_password VARCHAR(255) NULL,
  email_confirmed_at DATETIME(6) NULL,
  banned_until DATETIME(6) NULL,
  last_sign_in_at DATETIME(6) NULL,
  raw_user_meta_data JSON NULL,
  raw_app_meta_data JSON NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  deleted_at DATETIME(6) NULL,
  UNIQUE KEY akun_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Sesi login: hanya hash SHA-256 token yang disimpan; token asli hanya ada di cookie httpOnly pengguna.
CREATE TABLE IF NOT EXISTS sesi_login (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  akun_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dibuat_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  terakhir_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  kedaluwarsa_at DATETIME(6) NOT NULL,
  dicabut_at DATETIME(6) NULL,
  user_agent VARCHAR(255) NULL,
  ip VARCHAR(45) NULL,
  UNIQUE KEY sesi_token (token_hash),
  KEY sesi_akun (akun_id, dicabut_at),
  CONSTRAINT sesi_akun_fk FOREIGN KEY (akun_id) REFERENCES akun(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Kode OTP email (pengganti verifyOtp: lupa password / verifikasi). Hash saja, sekali pakai, 10 menit.
CREATE TABLE IF NOT EXISTS kode_otp (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  akun_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  jenis ENUM('recovery','email','signup') NOT NULL,
  kode_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dibuat_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  kedaluwarsa_at DATETIME(6) NOT NULL,
  dipakai_at DATETIME(6) NULL,
  percobaan INT NOT NULL DEFAULT 0,
  KEY otp_akun (akun_id, jenis, dipakai_at),
  CONSTRAINT otp_akun_fk FOREIGN KEY (akun_id) REFERENCES akun(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Pembatas percobaan login (anti tebak PIN/password), per email dan per IP.
CREATE TABLE IF NOT EXISTS percobaan_login (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  kunci VARCHAR(300) NOT NULL,
  berhasil BOOLEAN NOT NULL,
  waktu DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY percobaan_kunci (kunci, waktu)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
