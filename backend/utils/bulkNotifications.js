/**
 * Insert the same notification for many employees in a few multi-row INSERTs.
 *
 * The announcement / suspension / holiday routes used to fire one INSERT per
 * employee all at once (~1,800 queries). The pool only holds 40 running + 200
 * queued queries, so everything past the first 240 was rejected and silently
 * dropped — most employees never got the notification.
 */
const db = require('../db');

const CHUNK_SIZE = 500;

async function insertChunk(rows, withExtras, announcementId) {
  if (withExtras) {
    const hasAnnouncementId = announcementId !== null && announcementId !== undefined;
    const cols = hasAnnouncementId
      ? '(employeeNumber, description, read_status, notification_type, action_link, announcement_id)'
      : '(employeeNumber, description, read_status, notification_type, action_link)';
    const values = rows.map((r) => (hasAnnouncementId ? [...r, announcementId] : r));
    await db.promise().query(`INSERT INTO notifications ${cols} VALUES ?`, [values]);
  } else {
    // Older schema without the type / link columns.
    await db.promise().query(
      'INSERT INTO notifications (employeeNumber, description, read_status) VALUES ?',
      [rows.map(([emp, desc, read]) => [emp, desc, read])],
    );
  }
}

/**
 * @param {Array<string|number>} employeeNumbers  recipients (duplicates/blanks ignored)
 * @param {{ description: string, type: string, link?: string, announcementId?: number|null }} notif
 * @returns {Promise<{ inserted: number, employeeNumbers: string[] }>}
 */
async function insertNotificationsBulk(employeeNumbers, { description, type, link = null, announcementId = null }) {
  const unique = Array.from(
    new Set((employeeNumbers || []).map((e) => String(e ?? '').trim()).filter(Boolean)),
  );

  let inserted = 0;
  for (let i = 0; i < unique.length; i += CHUNK_SIZE) {
    const chunk = unique.slice(i, i + CHUNK_SIZE);
    const rows = chunk.map((emp) => [emp, description, 0, type, link]);
    try {
      await insertChunk(rows, true, announcementId);
    } catch (err) {
      if (err.code !== 'ER_BAD_FIELD_ERROR') throw err;
      try {
        await insertChunk(rows, true, null); // no announcement_id column
      } catch (err2) {
        if (err2.code !== 'ER_BAD_FIELD_ERROR') throw err2;
        await insertChunk(rows, false, null); // no type / link columns either
      }
    }
    inserted += chunk.length;
  }
  return { inserted, employeeNumbers: unique };
}

/**
 * Remove every notification that points at a deleted announcement / suspension /
 * holiday, so employees never see (or click) a notice for something that is gone.
 * Errors are logged, not thrown — the record itself is already deleted.
 */
function deleteNotificationsFor(link, announcementId = null) {
  const sql = announcementId
    ? 'DELETE FROM notifications WHERE action_link = ? OR announcement_id = ?'
    : 'DELETE FROM notifications WHERE action_link = ?';
  const params = announcementId ? [link, announcementId] : [link];
  db.query(sql, params, (err, result) => {
    if (err) {
      // Older schema without announcement_id: fall back to the link only.
      if (err.code === 'ER_BAD_FIELD_ERROR' && announcementId) {
        deleteNotificationsFor(link, null);
        return;
      }
      console.error(`Could not remove notifications for ${link}:`, err.message);
      return;
    }
    console.log(`Removed ${result.affectedRows} notifications for ${link}`);
  });
}

module.exports = { insertNotificationsBulk, deleteNotificationsFor };
