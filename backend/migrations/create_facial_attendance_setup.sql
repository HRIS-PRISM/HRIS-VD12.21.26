CREATE TABLE IF NOT EXISTS attendance_outside_permission (
 employee_number VARCHAR(64) NOT NULL PRIMARY KEY,
 enabled TINYINT NOT NULL DEFAULT 0,
 reason VARCHAR(500) NOT NULL DEFAULT '',
 starts_on DATE NULL,
 ends_on DATE NULL,
 version INT NOT NULL DEFAULT 0,
 updated_by VARCHAR(64) NULL,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS attendance_outside_permission_history (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 employee_number VARCHAR(64) NOT NULL,
 enabled TINYINT NOT NULL,
 reason VARCHAR(500) NOT NULL,
 starts_on DATE NULL,
 ends_on DATE NULL,
 version INT NOT NULL,
 changed_by VARCHAR(64) NOT NULL,
 changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY idx_outside_employee (employee_number,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS face_reference (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 employee_number VARCHAR(64) NOT NULL,
 version INT UNSIGNED NOT NULL,
 storage_key CHAR(36) NOT NULL,
 file_sha256 CHAR(64) NOT NULL,
 image_width INT NOT NULL,
 image_height INT NOT NULL,
 status ENUM('active','superseded','revoked') NOT NULL DEFAULT 'active',
 captured_by VARCHAR(64) NOT NULL,
 captured_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 revoked_by VARCHAR(64) NULL,
 revoked_at DATETIME NULL,
 revocation_reason VARCHAR(500) NULL,
 UNIQUE KEY uq_face_reference_key (storage_key),
 UNIQUE KEY uq_face_employee_version (employee_number,version),
 KEY idx_face_employee_status (employee_number,status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS attendance_campus_zone (
 branch TINYINT NOT NULL PRIMARY KEY,
 campus_name VARCHAR(80) NOT NULL,
 latitude DECIMAL(10,7) NULL,
 longitude DECIMAL(10,7) NULL,
 radius_m DECIMAL(10,2) NULL,
 max_accuracy_m DECIMAL(8,2) NOT NULL DEFAULT 25,
 enabled TINYINT NOT NULL DEFAULT 0,
 version INT NOT NULL DEFAULT 1,
 updated_by VARCHAR(64) NULL,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO attendance_campus_zone (branch,campus_name) VALUES (0,'EARIST Manila'),(1,'EARIST Cavite');

INSERT INTO pages (page_name,page_description,page_url,page_group,component_identifier)
 SELECT 'Facial Attendance Setup','Employee face references and campus attendance areas','/facial-attendance','administrator,superadmin,technical','facial-attendance'
 WHERE NOT EXISTS (SELECT 1 FROM pages WHERE component_identifier='facial-attendance');

INSERT INTO page_access (employeeNumber,page_id,page_privilege)
 SELECT u.employeeNumber,p.id,'1' FROM users u JOIN pages p ON p.component_identifier='facial-attendance'
 WHERE LOWER(TRIM(u.role)) IN ('admin','administrator')
 AND NOT EXISTS (SELECT 1 FROM page_access pa WHERE pa.employeeNumber=u.employeeNumber AND pa.page_id=p.id);
