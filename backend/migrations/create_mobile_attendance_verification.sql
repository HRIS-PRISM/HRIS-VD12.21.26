CREATE TABLE IF NOT EXISTS mobile_attendance_verification (
 verification_id CHAR(36) PRIMARY KEY,
 employee_number VARCHAR(64) NOT NULL,
 action ENUM('timeIN','breaktimeIN','breaktimeOUT','timeOUT') NOT NULL,
 attendance_date DATE NOT NULL,
 session_hash CHAR(64) NOT NULL,
 reference_id BIGINT UNSIGNED NOT NULL,
 verified_at_ms BIGINT NOT NULL,
 expires_at_ms BIGINT NOT NULL,
 gps_json JSON NULL,
 screening_json JSON NOT NULL,
 review_image_id CHAR(36) NOT NULL,
 review_sha256 CHAR(64) NOT NULL,
 review_image MEDIUMBLOB NOT NULL,
 consumed_at_ms BIGINT NULL,
 attendance_id INT NULL,
 UNIQUE KEY uq_mobile_review_image(review_image_id),
 KEY idx_mobile_verification_employee(employee_number,attendance_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
