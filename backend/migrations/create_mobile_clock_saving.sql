ALTER TABLE attendancerecord ADD COLUMN IF NOT EXISTS mobile_clock_managed TINYINT NOT NULL DEFAULT 0 COMMENT 'Mobile attendance owns daily punches and device sync must not replace this row';

CREATE TABLE IF NOT EXISTS mobile_attendance_event (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 attendance_id INT NOT NULL,
 employee_number VARCHAR(64) NOT NULL,
 attendance_date DATE NOT NULL,
 action ENUM('timeIN','breaktimeIN','breaktimeOUT','timeOUT') NOT NULL,
 previous_time VARCHAR(255) NULL,
 recorded_time VARCHAR(255) NOT NULL,
 recorded_at DATETIME(3) NOT NULL,
 verification_id CHAR(36) NOT NULL,
 reference_id BIGINT UNSIGNED NOT NULL,
 review_image_id VARCHAR(100) NOT NULL,
 location_code VARCHAR(50) NOT NULL,
 UNIQUE KEY uq_mobile_verification (verification_id),
 KEY idx_mobile_day (employee_number,attendance_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
