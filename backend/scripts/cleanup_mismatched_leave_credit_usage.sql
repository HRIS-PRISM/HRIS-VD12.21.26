-- Cleanup of leave_credit_usage lines attached to the wrong leave_assignment.
-- NOT RUN ANYWHERE. Review first, then try on a copy (earist_hris_live) before the real database.
--
-- A "bad" line is one whose leave_assignment_id points at an assignment that
--   (a) no longer exists, or
--   (b) belongs to a different employee or a different leave code.
-- Cause: assignment ids were reused after the assignment table was rebuilt, so old lines
-- now sit under someone else's period. The code no longer counts them; this script tidies the data.
--
-- What it does (in one transaction):
--   1. Saves a copy of every bad line in leave_credit_usage_cleanup_backup.
--   2. Line 342 is the only one with a clear correct period (assignment 327), so it is moved there.
--   3. Every other bad, still-active line is marked voided (not deleted) with a note in remarks.
-- Balances are not changed by this script: nobody's balance counts these lines any more.
-- To undo: copy the rows back from leave_credit_usage_cleanup_backup.

-- The backup table is created BEFORE the transaction starts: CREATE TABLE commits immediately
-- in MariaDB, so if it came after START TRANSACTION the transaction would end there and
-- ROLLBACK could no longer undo the updates below.
CREATE TABLE IF NOT EXISTS leave_credit_usage_cleanup_backup AS
SELECT u.*
FROM leave_credit_usage u
LEFT JOIN leave_assignment l ON l.id = u.leave_assignment_id
WHERE l.id IS NULL
   OR l.employeeNumber <> u.employee_number
   OR TRIM(l.leave_code) <> TRIM(u.leave_code);

START TRANSACTION;

-- Step 2: the one line with a clear home (check it before running: SELECT * FROM leave_credit_usage WHERE id = 342;)
UPDATE leave_credit_usage u
JOIN leave_assignment a ON a.id = 327
  AND a.employeeNumber = u.employee_number AND TRIM(a.leave_code) = TRIM(u.leave_code)
SET u.leave_assignment_id = a.id
WHERE u.id = 342;

-- Step 3: void the rest
UPDATE leave_credit_usage u
LEFT JOIN leave_assignment l ON l.id = u.leave_assignment_id
SET u.voided_at = NOW(),
    u.remarks = CONCAT(COALESCE(u.remarks, ''), ' [voided: period no longer exists or belongs to another employee]')
WHERE u.voided_at IS NULL
  AND (l.id IS NULL
       OR l.employeeNumber <> u.employee_number
       OR TRIM(l.leave_code) <> TRIM(u.leave_code));

-- Check: this should return 0.
SELECT COUNT(*) AS active_bad_lines
FROM leave_credit_usage u
LEFT JOIN leave_assignment l ON l.id = u.leave_assignment_id
WHERE u.voided_at IS NULL
  AND (l.id IS NULL OR l.employeeNumber <> u.employee_number OR TRIM(l.leave_code) <> TRIM(u.leave_code));

-- Looks right? COMMIT;   Not right? ROLLBACK;
