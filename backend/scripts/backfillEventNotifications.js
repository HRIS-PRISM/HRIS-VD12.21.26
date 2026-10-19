/**
 * Send the "new announcement / suspension / holiday" notifications that never
 * arrived. Before utils/bulkNotifications.js, each create only reached ~240
 * employees (the DB pool queue overflowed), so most people are missing them.
 *
 * Covers items still on the slideshows (end date + 7 days, active holidays),
 * uses the same recipients as the create routes (branch / HR-only), and skips
 * anyone who already has the notification — safe to run more than once.
 *
 *   node scripts/backfillEventNotifications.js           dry run (counts only)
 *   node scripts/backfillEventNotifications.js --apply   insert the missing ones
 */
const db = require('../db');
const { insertNotificationsBulk } = require('../utils/bulkNotifications');

const APPLY = process.argv.includes('--apply');
const GRACE_DAYS = 7; // frontend/src/utils/carouselVisibility.js CAROUSEL_GRACE_DAYS

const ALL_EMPLOYEES_SQL = `
  SELECT DISTINCT employeeNumber FROM users WHERE employeeNumber IS NOT NULL AND employeeNumber != ""
  UNION
  SELECT DISTINCT agencyEmployeeNum AS employeeNumber FROM person_table WHERE agencyEmployeeNum IS NOT NULL AND agencyEmployeeNum != ""`;
const BRANCH_EMPLOYEES_SQL = `
  SELECT DISTINCT employeeNumber FROM users
  WHERE employeeNumber IS NOT NULL AND employeeNumber != "" AND branch = ?`;
const HR_EMPLOYEES_SQL = `
  SELECT DISTINCT employeeNumber FROM users
  WHERE employeeNumber IS NOT NULL AND employeeNumber != "" AND role = 'hr'
  UNION
  SELECT DISTINCT agencyEmployeeNum AS employeeNumber FROM person_table
  WHERE agencyEmployeeNum IS NOT NULL AND agencyEmployeeNum != "" AND department_code = 'HR'`;

const STILL_SHOWING = `COALESCE(date_end, date_start, date) >= CURDATE() - INTERVAL ${GRACE_DAYS} DAY`;

const q = async (sql, params = []) => (await db.promise().query(sql, params))[0];
const nums = (rows) => rows.map((r) => String(r.employeeNumber ?? '').trim()).filter(Boolean);

async function collectItems() {
  const announcements = await q(
    `SELECT id, title, hr_only FROM announcements WHERE ${STILL_SHOWING} ORDER BY id`,
  );
  const suspensions = await q(
    `SELECT id, title, branch FROM suspensions WHERE ${STILL_SHOWING} ORDER BY id`,
  );
  const holidays = await q(
    `SELECT id, title, branch FROM holiday WHERE ${STILL_SHOWING} AND LOWER(COALESCE(status, 'active')) = 'active' ORDER BY id`,
  );

  return [
    ...announcements.map((a) => ({
      type: 'announcement',
      id: a.id,
      title: a.title,
      link: `/announcement/${a.id}`,
      announcementId: a.id,
      description: 'New announcement has been posted. Click to see details.',
      recipients: () => q(Number(a.hr_only) === 1 ? HR_EMPLOYEES_SQL : ALL_EMPLOYEES_SQL),
    })),
    ...suspensions.map((s) => ({
      type: 'suspension',
      id: s.id,
      title: s.title,
      link: `/suspension/${s.id}`,
      description: 'New suspension notice has been posted. Click to see details.',
      recipients: () => (s.branch === null ? q(ALL_EMPLOYEES_SQL) : q(BRANCH_EMPLOYEES_SQL, [s.branch])),
    })),
    ...holidays.map((h) => ({
      type: 'holiday',
      id: h.id,
      title: h.title,
      link: `/holiday/${h.id}`,
      description: 'New holiday has been scheduled. Click to see details.',
      recipients: () => (h.branch === null ? q(ALL_EMPLOYEES_SQL) : q(BRANCH_EMPLOYEES_SQL, [h.branch])),
    })),
  ];
}

async function main() {
  console.log(APPLY ? 'Backfilling notifications…' : 'Dry run (add --apply to insert):');
  const items = await collectItems();
  if (!items.length) {
    console.log('No announcements, suspensions or holidays are on the slideshows right now.');
    return;
  }

  let total = 0;
  for (const item of items) {
    const recipients = Array.from(new Set(nums(await item.recipients())));
    const existingRows = item.announcementId
      ? await q('SELECT DISTINCT employeeNumber FROM notifications WHERE action_link = ? OR announcement_id = ?', [item.link, item.announcementId])
      : await q('SELECT DISTINCT employeeNumber FROM notifications WHERE action_link = ?', [item.link]);
    const existing = new Set(nums(existingRows));
    const missing = recipients.filter((e) => !existing.has(e));

    console.log(
      `${item.type.padEnd(12)} #${String(item.id).padEnd(4)} ${String(item.title || '').slice(0, 30).padEnd(30)}` +
        ` recipients ${String(recipients.length).padStart(5)}  already ${String(recipients.length - missing.length).padStart(5)}  missing ${String(missing.length).padStart(5)}`,
    );

    if (APPLY && missing.length) {
      const { inserted } = await insertNotificationsBulk(missing, {
        description: item.description,
        type: item.type,
        link: item.link,
        announcementId: item.announcementId ?? null,
      });
      total += inserted;
    } else {
      total += missing.length;
    }
  }
  console.log(APPLY ? `Inserted ${total} notifications.` : `Would insert ${total} notifications.`);
}

main()
  .catch((err) => {
    console.error('Backfill failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
