-- One-off: tickets forwarded before "forwarded by" was stored get it from the audit trail
-- (the latest "Forwarded support ticket #<id> …" entry). Run after the backend has created the columns.
UPDATE contact_us c
JOIN audit_log a ON a.table_name = 'Contact Support' AND a.record_id = c.id AND a.action LIKE 'Forwarded support ticket #%'
  AND a.timestamp = (
    SELECT MAX(a2.timestamp) FROM audit_log a2
    WHERE a2.table_name = 'Contact Support' AND a2.record_id = c.id AND a2.action LIKE 'Forwarded support ticket #%'
  )
LEFT JOIN users u ON u.employeeNumber = a.employeeNumber
LEFT JOIN person_table p ON p.agencyEmployeeNum = u.employeeNumber
SET c.forwarded_by_employee_number = a.employeeNumber,
    c.forwarded_by_name = COALESCE(NULLIF(TRIM(CONCAT_WS(' ', p.firstName, p.lastName)), ''), u.username, a.employeeNumber)
WHERE c.forwarded_by_employee_number IS NULL;
