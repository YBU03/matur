-- Control tables only; not a replacement for Matoer's business schema.
-- Docker executes this only for a new, empty matoer_mysql_sandbox volume.
USE matoer_mysql_sandbox;
CREATE TABLE migration_run (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  source_revision VARCHAR(100) NOT NULL,
  started_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  completed_at DATETIME(6) NULL,
  status ENUM('planned','running','verified','failed') NOT NULL DEFAULT 'planned'
) ENGINE=InnoDB;
CREATE TABLE migration_checkpoint (
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  entity VARCHAR(120) NOT NULL,
  last_source_key VARCHAR(255) NULL,
  copied_rows BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY(run_id,entity),
  CONSTRAINT checkpoint_run_fk FOREIGN KEY(run_id) REFERENCES migration_run(id)
) ENGINE=InnoDB;
CREATE TABLE migration_reconciliation (
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  entity VARCHAR(120) NOT NULL,
  period_key VARCHAR(100) NOT NULL,
  metric VARCHAR(120) NOT NULL,
  -- Canonical decimal strings preserve arbitrary source scale during audit.
  -- The reconciliation worker must validate/compare using exact decimal arithmetic.
  source_value TEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  target_value TEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  checked_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY(run_id,entity,period_key,metric),
  CONSTRAINT reconciliation_run_fk FOREIGN KEY(run_id) REFERENCES migration_run(id)
) ENGINE=InnoDB;
