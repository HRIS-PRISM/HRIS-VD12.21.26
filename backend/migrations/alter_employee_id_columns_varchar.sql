-- Employee numbers are not always numeric: part-timers use IDs like
-- 'PT2026099C', and some regular IDs carry letters ('2013285N').
-- These columns were INT, so MySQL (non-strict mode) silently stored
-- 'PT2402C' as 0 and '2013285N' as 2013285. Store them as text instead.
--
-- INT -> VARCHAR keeps every existing value (20134507 -> '20134507').
-- NULL / NOT NULL is preserved per column.
-- Idempotent: safe to run more than once.

ALTER TABLE attendancerecord      MODIFY COLUMN personID        VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL;
ALTER TABLE official_time_table   MODIFY COLUMN person_id       VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL DEFAULT NULL;
ALTER TABLE employee_table        MODIFY COLUMN employee_number VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL;
ALTER TABLE employee_table        MODIFY COLUMN person_id       VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL DEFAULT NULL;
ALTER TABLE employee_salary_grade MODIFY COLUMN employeeNumber  VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL;
ALTER TABLE plantilla_table       MODIFY COLUMN employeeNumber  VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL DEFAULT NULL;
ALTER TABLE payroll_processing    MODIFY COLUMN employeeNumber  VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL DEFAULT NULL;
ALTER TABLE payroll_processed     MODIFY COLUMN employeeNumber  VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL DEFAULT NULL;
ALTER TABLE citizenship_table     MODIFY COLUMN person_id       VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NULL DEFAULT NULL;

-- Was VARCHAR(11): too little room for longer alphanumeric IDs.
ALTER TABLE remittance_table      MODIFY COLUMN employeeNumber  VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL;

-- Once text, these IDs are compared against columns that use
-- utf8mb4_unicode_ci instead of the database's utf8mb4_general_ci, which fails
-- with "Illegal mix of collations" (e.g. the DTR view-attendance query joins
-- attendancerecord.personID to AttendanceRecordInfo.PersonID). Align them.
-- IDs are plain ASCII, so comparisons give the same results as before.
ALTER TABLE attendancerecordinfo  MODIFY COLUMN PersonID        VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL;
ALTER TABLE dtr_print_history     MODIFY COLUMN employee_number VARCHAR(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL;
ALTER TABLE payroll_released      MODIFY COLUMN employeeNumber  VARCHAR(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL;
