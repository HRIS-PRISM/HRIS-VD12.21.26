CREATE TABLE IF NOT EXISTS staff_development_approver (
 id TINYINT PRIMARY KEY,
 employee_number VARCHAR(64) NOT NULL,
 enabled TINYINT NOT NULL DEFAULT 1,
 assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS staff_development_request (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 requester VARCHAR(64) NOT NULL,
 request_key VARCHAR(64) NOT NULL,
 payload_hash CHAR(64) NOT NULL,
 start_date DATE NOT NULL,
 end_date DATE NOT NULL,
 purpose VARCHAR(1000) NOT NULL,
 status ENUM('pending','approved','denied') NOT NULL DEFAULT 'pending',
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 decided_by VARCHAR(64) NULL,
 decided_at DATETIME NULL,
 decision_remarks VARCHAR(500) NULL,
 UNIQUE KEY uq_so_submission(requester,request_key),
 KEY idx_so_status(status,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS staff_development_employee (
 request_id BIGINT UNSIGNED NOT NULL,
 employee_number VARCHAR(64) NOT NULL,
 department_code VARCHAR(50) NOT NULL,
 PRIMARY KEY(request_id,employee_number),
 KEY idx_so_employee(employee_number,request_id),
 CONSTRAINT fk_so_employee_request FOREIGN KEY(request_id) REFERENCES staff_development_request(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS staff_development_fill (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 request_id BIGINT UNSIGNED NOT NULL,
 employee_number VARCHAR(64) NOT NULL,
 attendance_date DATE NOT NULL,
 attendance_id INT NOT NULL,
 officialtime_id INT NOT NULL,
 before_json LONGTEXT NOT NULL,
 after_json LONGTEXT NOT NULL,
 approved_by VARCHAR(64) NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_so_request_day(request_id,employee_number,attendance_date),
 KEY idx_so_fill_day(employee_number,attendance_date,id),
 CONSTRAINT fk_so_fill_request FOREIGN KEY(request_id) REFERENCES staff_development_request(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS staff_development_invitation (
 id CHAR(36) PRIMARY KEY,
 owner VARCHAR(64) NOT NULL,
 filename VARCHAR(180) NOT NULL,
 sha256 CHAR(64) NOT NULL,
 pdf MEDIUMBLOB NOT NULL,
 draft_json LONGTEXT NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY idx_so_invitation_owner(owner,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS invitation_id CHAR(36) NULL;

CREATE TABLE IF NOT EXISTS staff_development_invitation_chunk (
 invitation_id CHAR(36) NOT NULL,
 chunk_index INT NOT NULL,
 data MEDIUMBLOB NOT NULL,
 PRIMARY KEY(invitation_id,chunk_index),
 CONSTRAINT fk_so_invitation_chunk FOREIGN KEY(invitation_id) REFERENCES staff_development_invitation(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS letter_context LONGTEXT NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS filing_context LONGTEXT NULL;

ALTER TABLE staff_development_request MODIFY COLUMN status ENUM('reviewer_pending','pending','preapproved','approved','denied') NOT NULL DEFAULT 'pending';
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS preapproved_by VARCHAR(64) NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS preapproved_at DATETIME NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS preapproval_remarks VARCHAR(500) NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS hr_final_by VARCHAR(64) NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS hr_final_at DATETIME NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS hardcopy_receipt LONGTEXT NULL;

CREATE TABLE IF NOT EXISTS staff_development_reviewer(department_code VARCHAR(50) PRIMARY KEY,employee_number VARCHAR(64) NOT NULL,assigned_by VARCHAR(64) NOT NULL,assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS reviewer_department VARCHAR(50) NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS reviewer_employee VARCHAR(64) NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS reviewer_approved_by VARCHAR(64) NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS reviewer_approved_at DATETIME NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS reviewer_remarks VARCHAR(500) NULL;
ALTER TABLE staff_development_request ADD COLUMN IF NOT EXISTS pending_attendance LONGTEXT NULL;
CREATE TABLE IF NOT EXISTS staff_development_assignment_audit(id BIGINT AUTO_INCREMENT PRIMARY KEY,actor VARCHAR(64) NOT NULL,department_code VARCHAR(50) NOT NULL,reviewer VARCHAR(64) NOT NULL,created_at DATETIME DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS staff_development_delivery(request_id BIGINT UNSIGNED PRIMARY KEY,payload LONGTEXT NOT NULL,state VARCHAR(32) NOT NULL DEFAULT 'queued',attempts INT NOT NULL DEFAULT 0,next_attempt DATETIME DEFAULT CURRENT_TIMESTAMP,external_order_id VARCHAR(100) NULL,document_number VARCHAR(150) NULL,external_status VARCHAR(32) NULL,issued_at VARCHAR(50) NULL,document_url TEXT NULL,attachment_state VARCHAR(32) NOT NULL DEFAULT 'pending',last_error VARCHAR(200) NULL,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB;
