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
