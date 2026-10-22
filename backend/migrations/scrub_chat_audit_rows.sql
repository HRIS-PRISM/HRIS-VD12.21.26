-- Direct chat is private and is no longer written to the audit log (see SKIP_PATH_RE in
-- utils/auditRequestContext.js). Entries created before that change still hold the
-- message text and attachment name; this strips them but keeps who/when.
-- Review, then run manually.
UPDATE audit_log
SET details_json = JSON_REMOVE(details_json, '$.changes', '$.file', '$.files')
WHERE table_name = 'Chat › Messages' AND JSON_VALID(details_json);
