-- Add the GSIS loan columns payroll_processed has but payroll_released was missing
-- (gfal, rel, gsl, gbk), so released payslips can show them (idempotent).
-- Then backfill already-released rows from their payroll_processed record.

SET @db_name = DATABASE();

SET @has_col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'payroll_released' AND COLUMN_NAME = 'gfal');
SET @sql := IF(@has_col = 0, 'ALTER TABLE payroll_released ADD COLUMN gfal DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER gsisPolicyLoan', 'SELECT "payroll_released.gfal already exists"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'payroll_released' AND COLUMN_NAME = 'rel');
SET @sql := IF(@has_col = 0, 'ALTER TABLE payroll_released ADD COLUMN rel DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER feu', 'SELECT "payroll_released.rel already exists"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'payroll_released' AND COLUMN_NAME = 'gsl');
SET @sql := IF(@has_col = 0, 'ALTER TABLE payroll_released ADD COLUMN gsl DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER rel', 'SELECT "payroll_released.gsl already exists"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'payroll_released' AND COLUMN_NAME = 'gbk');
SET @sql := IF(@has_col = 0, 'ALTER TABLE payroll_released ADD COLUMN gbk DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER gsl', 'SELECT "payroll_released.gbk already exists"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE payroll_released r
JOIN payroll_processed p
  ON p.employeeNumber = r.employeeNumber
 AND p.startDate = r.startDate
 AND p.endDate = r.endDate
SET r.gfal = COALESCE(p.gfal, 0),
    r.rel  = COALESCE(p.rel, 0),
    r.gsl  = COALESCE(p.gsl, 0),
    r.gbk  = COALESCE(p.gbk, 0)
WHERE r.gfal = 0 AND r.rel = 0 AND r.gsl = 0 AND r.gbk = 0;
