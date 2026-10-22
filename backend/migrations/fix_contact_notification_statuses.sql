-- One-off repair: an old sync rewrote every contact notification's ?status= to the
-- ticket's current status. Restore each one from what its own text says happened.
UPDATE notifications
SET action_link = CONCAT(SUBSTRING_INDEX(action_link, '?', 1), '?status=replied')
WHERE notification_type = 'contact'
  AND action_link LIKE '/settings/contact/%'
  AND (description LIKE '%replied to your ticket%'
       OR description LIKE '%has responded to your ticket%'
       OR description LIKE '%marked as replied%');

UPDATE notifications
SET action_link = CONCAT(SUBSTRING_INDEX(action_link, '?', 1), '?status=on_process')
WHERE notification_type = 'contact'
  AND action_link LIKE '/settings/contact/%'
  AND description LIKE '%now being processed%';

UPDATE notifications
SET action_link = CONCAT(SUBSTRING_INDEX(action_link, '?', 1), '?status=resolved')
WHERE notification_type = 'contact'
  AND action_link LIKE '/settings/contact/%'
  AND description LIKE '%has been resolved%';
