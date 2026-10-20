-- Rollback for create_leave_borrow.sql.
-- WARNING: repayments already wrote BORROW_REPAYMENT lines into leave_credit_usage and SC/CTO ledgers,
-- and conversions created leave_salary_shortfall / attendance_result rows (source_key BORROW:% and BORROW_LWP:%).
-- Void open borrows through the app first (POST /api/leave-borrow/:id/void) so those are reversed, then:
--   DELETE FROM attendance_result WHERE source_key LIKE 'BORROW:%' OR source_key LIKE 'BORROW_LWP:%';
-- Export first if the history must be kept:  SELECT * FROM leave_borrow;

DROP TABLE IF EXISTS leave_borrow_conversion;
DROP TABLE IF EXISTS leave_borrow_repayment;
DROP TABLE IF EXISTS leave_borrow;
DROP TABLE IF EXISTS leave_borrow_config;
