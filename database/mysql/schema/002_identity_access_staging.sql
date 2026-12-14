-- COPY-ONLY staging. No application connection, credential import, or production cutover.
-- IDs stay identical to Supabase Auth/public.pengguna. Times are UTC DATETIME(6).
USE matoer_mysql_sandbox;

CREATE TABLE `auth_area` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `name` VARCHAR(200) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `auth_user` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `email` VARCHAR(320) COLLATE utf8mb4_0900_ai_ci NULL,
  `display_name` VARCHAR(200) NOT NULL,
  `status` VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `password_hash` VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `password_scheme` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `pin_hash` VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `created_at` DATETIME(6) NOT NULL,
  `disabled_at` DATETIME(6) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_auth_user_email` (`email`),
  CONSTRAINT `ck_auth_user_status` CHECK (`status` IN ('menunggu','aktif','ditolak','nonaktif')),
  CONSTRAINT `ck_auth_password_pair` CHECK ((`password_hash` IS NULL) = (`password_scheme` IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `auth_assignment` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `role` VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `scope_type` VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `outlet_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `area_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `scope_key` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (COALESCE(`outlet_id`, `area_id`, '00000000-0000-0000-0000-000000000000')) STORED,
  `created_at` DATETIME(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_auth_assignment_scope` (`user_id`,`role`,`scope_type`,`scope_key`),
  KEY `ix_auth_assignment_outlet` (`outlet_id`),
  KEY `ix_auth_assignment_area` (`area_id`),
  CONSTRAINT `fk_auth_assignment_user` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_auth_assignment_outlet` FOREIGN KEY (`outlet_id`) REFERENCES `outlet` (`id`),
  CONSTRAINT `fk_auth_assignment_area` FOREIGN KEY (`area_id`) REFERENCES `auth_area` (`id`),
  CONSTRAINT `ck_auth_assignment_scope` CHECK ((`scope_type`='global' AND `outlet_id` IS NULL AND `area_id` IS NULL) OR (`scope_type`='outlet' AND `outlet_id` IS NOT NULL AND `area_id` IS NULL) OR (`scope_type`='area' AND `area_id` IS NOT NULL AND `outlet_id` IS NULL)),
  CONSTRAINT `ck_auth_assignment_area_role` CHECK (`scope_type`<>'area' OR `role`='manajer_area'),
  CONSTRAINT `ck_auth_assignment_role` CHECK (`role` IN ('owner','manajer_area','finance','hrd','admin_pusat','admin_gudang','spv','kasir','barista','mitra','pic','pemantau_pos','marketing','tablet'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `auth_session` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `token_hash` BINARY(32) NOT NULL,
  `created_at` DATETIME(6) NOT NULL,
  `expires_at` DATETIME(6) NOT NULL,
  `revoked_at` DATETIME(6) NULL,
  `last_seen_at` DATETIME(6) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_auth_session_token_hash` (`token_hash`),
  KEY `ix_auth_session_user` (`user_id`,`expires_at`),
  CONSTRAINT `fk_auth_session_user` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`) ON DELETE CASCADE,
  CONSTRAINT `ck_auth_session_time` CHECK (`expires_at` > `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The application must join outlet.area_id for area-scoped grants and recheck it per request.
