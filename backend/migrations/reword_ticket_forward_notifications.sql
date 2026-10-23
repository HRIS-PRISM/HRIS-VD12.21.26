-- Rewords old "ticket forwarded" notifications sent to the ticket owner to the formal wording
-- now used by PUT /api/contact-us/:id/forward. Only matches the old exact sentence.
UPDATE notifications
SET description = CONCAT(
  'Greetings. ',
  SUBSTRING_INDEX(description, ' has been forwarded to ', 1),
  ' is now being forwarded to ',
  SUBSTRING_INDEX(SUBSTRING_INDEX(description, ' has been forwarded to ', -1), ' for further assistance.', 1),
  ' for further assistance. We kindly ask for your patience and will update you once there is progress. Thank you for your understanding.'
)
WHERE notification_type = 'contact'
  AND description LIKE 'Your ticket #% has been forwarded to % for further assistance.';
