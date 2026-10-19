-- Borrowed leave credits (VL, SL, SC, CTO). HR opts in per deduction; the borrowed hours are repaid
-- from the employee's later earnings of the SAME type, or converted to leave without pay by HR.
-- A borrowed hour is NOT written to the credit ledger when borrowed; only repayments are.
-- Run once on deploy; backend/index.js also ensures these tables exist.
-- Rollback: backend/migrations/rollback_leave_borrow.sql

CREATE TABLE IF NOT EXISTS leave_borrow_config (
  leave_code VARCHAR(16) NOT NULL PRIMARY KEY COMMENT 'VL, SL, SC or CTO',
  max_hours DECIMAL(10,3) NOT NULL DEFAULT 0 COMMENT 'Cap per borrow; 0 disables borrowing for the type',
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  updated_by VARCHAR(100) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO leave_borrow_config (leave_code, max_hours, is_active) VALUES
  ('VL', 0, 0), ('SL', 0, 0), ('SC', 0, 0), ('CTO', 0, 0);

CREATE TABLE IF NOT EXISTS leave_borrow (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_number VARCHAR(64) NOT NULL,
  leave_code VARCHAR(16) NOT NULL,
  borrowed_hours DECIMAL(14,6) NOT NULL,
  repaid_hours DECIMAL(14,6) NOT NULL DEFAULT 0,
  converted_hours DECIMAL(14,6) NOT NULL DEFAULT 0 COMMENT 'Hours written off to leave without pay',
  status VARCHAR(12) NOT NULL DEFAULT 'OPEN' COMMENT 'OPEN | SETTLED | VOIDED',
  open_flag TINYINT NULL DEFAULT 1 COMMENT '1 while OPEN, NULL otherwise: enforces one open borrow per employee and type',
  entry_kind VARCHAR(16) NOT NULL DEFAULT 'ABSENCE' COMMENT 'ABSENCE | TARDINESS (half-days are not borrowable)',
  period_year INT NOT NULL,
  period_month INT NOT NULL,
  reference_date DATE NULL,
  source_key VARCHAR(160) NULL COMMENT 'attendance_result.source_key of the covered line',
  cap_hours DECIMAL(10,3) NULL COMMENT 'Cap in force when borrowed (audit)',
  remarks VARCHAR(500) NULL,
  created_by VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  settled_at TIMESTAMP NULL DEFAULT NULL,
  voided_at TIMESTAMP NULL DEFAULT NULL,
  voided_by VARCHAR(100) NULL,
  void_reason VARCHAR(500) NULL,
  UNIQUE KEY uq_lb_one_open (employee_number, leave_code, open_flag),
  KEY idx_lb_employee (employee_number, leave_code),
  KEY idx_lb_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS leave_borrow_repayment (
  id INT AUTO_INCREMENT PRIMARY KEY,
  borrow_id INT NOT NULL,
  earning_source VARCHAR(8) NOT NULL COMMENT 'LEAVE | SC | CTO',
  earning_id INT NOT NULL,
  hours DECIMAL(14,6) NOT NULL,
  created_by VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  voided_at TIMESTAMP NULL DEFAULT NULL,
  void_reason VARCHAR(500) NULL,
  KEY idx_lbr_borrow (borrow_id),
  KEY idx_lbr_earning (earning_source, earning_id),
  CONSTRAINT fk_lbr_borrow FOREIGN KEY (borrow_id) REFERENCES leave_borrow (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS leave_borrow_conversion (
  id INT AUTO_INCREMENT PRIMARY KEY,
  borrow_id INT NOT NULL,
  hours DECIMAL(14,6) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  period_year INT NOT NULL,
  period_month INT NOT NULL,
  shortfall_id INT NULL COMMENT 'leave_salary_shortfall row created for payroll',
  source_key VARCHAR(160) NULL COMMENT 'attendance_result.source_key of the salary line',
  created_by VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  voided_at TIMESTAMP NULL DEFAULT NULL,
  void_reason VARCHAR(500) NULL,
  KEY idx_lbc_borrow (borrow_id),
  CONSTRAINT fk_lbc_borrow FOREIGN KEY (borrow_id) REFERENCES leave_borrow (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
