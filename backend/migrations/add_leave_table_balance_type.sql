-- =====================================================
-- Migration: leave_table.balance_type
-- Two kinds of leave balance, chosen per leave type in Leave Table (LeaveTable.jsx):
--   'hour' = hour-based: one day is the employee's official-time day (VL, SL, FL ...)
--   'day'  = day-based:  1 day filed is always 1 day deducted, 8 ledger hours (Wellness, Birthday ...)
-- Idempotent: safe to run multiple times. Existing deductions are not touched.
-- =====================================================

SET @columnExists = (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'leave_table'
    AND COLUMN_NAME = 'balance_type'
);

SET @sql = IF(
  @columnExists = 0,
  'ALTER TABLE leave_table ADD COLUMN balance_type VARCHAR(8) NOT NULL DEFAULT ''day'' COMMENT ''hour = official-time day; day = 8-hour day'' AFTER gender_restriction',
  'SELECT "Column balance_type already exists on leave_table" AS message'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- First run only: the accruing types stay hour-based; everything else is day-based.
SET @sql = IF(
  @columnExists = 0,
  'UPDATE leave_table SET balance_type = ''hour'' WHERE UPPER(TRIM(leave_code)) IN (''VL'', ''SL'', ''FL'')',
  'SELECT "balance_type already seeded; existing choices kept" AS message'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SELECT leave_code, leave_description, balance_type FROM leave_table ORDER BY leave_code;
