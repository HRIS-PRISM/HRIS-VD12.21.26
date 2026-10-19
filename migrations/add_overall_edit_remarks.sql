-- Migration: add_overall_edit_remarks.sql
-- Attendance Summary: a remark is required whenever a summary record is edited by hand
-- (also applied automatically on backend start, see backend/index.js)

ALTER TABLE overall_attendance_record
  ADD COLUMN edit_remarks TEXT NULL
    COMMENT 'Reason given for the last manual edit in Attendance Summary';

ALTER TABLE overall_attendance_record
  ADD COLUMN edited_by VARCHAR(64) NULL
    COMMENT 'Employee number of who made the last manual edit';

ALTER TABLE overall_attendance_record
  ADD COLUMN edited_at DATETIME NULL
    COMMENT 'When the last manual edit was saved';
