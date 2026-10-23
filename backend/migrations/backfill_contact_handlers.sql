-- One-off: tickets handled before "handled by" existed have no handler, which would
-- leave them open to every admin. Assign each to the last admin who replied in its thread.
-- Tickets no admin ever replied to stay unassigned (the shared pool).
UPDATE contact_us c
JOIN contact_us_messages m ON m.id = (
  SELECT MAX(m2.id) FROM contact_us_messages m2
  WHERE m2.contact_id = c.id AND m2.sender_role IN ('superadmin', 'administrator', 'technical')
)
SET c.handled_by_name = m.sender_name,
    c.handled_by_employee_number = m.sender_employee_number
WHERE c.handled_by_employee_number IS NULL
  AND m.sender_employee_number IS NOT NULL;
