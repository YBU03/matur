-- COPY-ONLY sandbox OTP challenge storage. No live email sender or web route.
USE matoer_mysql_sandbox;

CREATE TABLE `auth_otp_challenge` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `purpose` VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `code_hash` BINARY(32) NOT NULL,
  `created_at` DATETIME(6) NOT NULL,
  `expires_at` DATETIME(6) NOT NULL,
  `attempts` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `consumed_at` DATETIME(6) NULL,
  PRIMARY KEY (`id`),
  KEY `ix_auth_otp_user` (`user_id`,`purpose`,`created_at`),
  CONSTRAINT `fk_auth_otp_user` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`) ON DELETE CASCADE,
  CONSTRAINT `ck_auth_otp_purpose` CHECK (`purpose` IN ('login','reset')),
  CONSTRAINT `ck_auth_otp_time` CHECK (`expires_at` > `created_at`),
  CONSTRAINT `ck_auth_otp_attempts` CHECK (`attempts` <= 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Atomic consume. Caller passes HMAC-SHA256 bytes; raw OTP and key stay in server memory.
-- EXECUTE permission must be restricted to the backend DB user before any deployment.
DELIMITER $$
CREATE PROCEDURE `auth_redeem_otp`(
  IN p_id CHAR(36), IN p_user_id CHAR(36), IN p_purpose VARCHAR(16),
  IN p_code_hash BINARY(32), IN p_now DATETIME(6), OUT p_ok BOOLEAN
)
BEGIN
  DECLARE v_hash BINARY(32);
  DECLARE v_attempts TINYINT UNSIGNED;
  DECLARE v_expires DATETIME(6);
  DECLARE v_consumed DATETIME(6);
  DECLARE v_found BOOLEAN DEFAULT TRUE;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_found = FALSE;
  SET p_ok = FALSE;
  START TRANSACTION;
  SELECT `code_hash`, `attempts`, `expires_at`, `consumed_at`
    INTO v_hash, v_attempts, v_expires, v_consumed
    FROM `auth_otp_challenge`
    WHERE `id`=p_id AND `user_id`=p_user_id AND `purpose`=p_purpose FOR UPDATE;
  IF v_found AND v_consumed IS NULL AND v_attempts < 5 AND p_now < v_expires THEN
    IF v_hash = p_code_hash THEN
      UPDATE `auth_otp_challenge` SET `consumed_at`=p_now WHERE `id`=p_id;
      SET p_ok = TRUE;
    ELSE
      UPDATE `auth_otp_challenge` SET `attempts`=`attempts`+1 WHERE `id`=p_id;
    END IF;
  END IF;
  COMMIT;
END$$
DELIMITER ;
