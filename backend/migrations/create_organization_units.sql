ALTER TABLE department_table ADD COLUMN IF NOT EXISTS unit_type VARCHAR(20) NOT NULL DEFAULT 'office';
CREATE TABLE IF NOT EXISTS organization_subdepartment (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 parent_code VARCHAR(50) NOT NULL,
 code VARCHAR(50) NOT NULL,
 name VARCHAR(160) NOT NULL,
 head_employee VARCHAR(64) NULL,
 head_title VARCHAR(120) NOT NULL DEFAULT 'Head',
 status ENUM('pending','active','rejected') NOT NULL DEFAULT 'pending',
 requested_by VARCHAR(64) NOT NULL,
 requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 approved_by VARCHAR(64) NULL,
 approved_at DATETIME NULL,
 UNIQUE KEY uq_subdepartment_code(parent_code,code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS organization_subdepartment_member (
 employee_number VARCHAR(64) PRIMARY KEY,
 subdepartment_id BIGINT UNSIGNED NOT NULL,
 designation VARCHAR(120) NULL,
 assigned_by VARCHAR(64) NOT NULL,
 assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY idx_subdepartment_members(subdepartment_id),
 FOREIGN KEY(subdepartment_id) REFERENCES organization_subdepartment(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS organization_unit_event (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 actor VARCHAR(64) NOT NULL,
 action VARCHAR(60) NOT NULL,
 details LONGTEXT NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
