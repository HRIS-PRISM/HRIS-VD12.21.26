// Who may use the mobile app, switched by the technical team.
// HRMS and MIS are the pilot offices; the technical team can add other departments.
const OFFICES = ['HRMS', 'MIS'];

// Feature switches and the API paths each one covers.
const FEATURES = {
  attendance: { label: 'Attendance recording', paths: ['/api/me/clock'] },
  records: { label: 'Records and DTR', paths: ['/api/me/clock/records', '/api/me/dtr'] },
  inbox: { label: 'Announcements and notifications', paths: ['/api/announcements', '/api/notifications'] },
  leave: { label: 'Leave', paths: ['/leaveRoute', '/api/supervisor-leave'] },
  staffDevelopment: { label: 'Staff development', paths: ['/api/staff-development'] },
  faceAdmin: { label: 'Face enrollment management', paths: ['/api/facial-attendance/admin'] },
};

// Everything starts off: nobody gets the app until a technical user switches it on.
const DEFAULTS = {
  master: false,
  'office:HRMS': false,
  'office:MIS': false,
  ...Object.fromEntries(Object.keys(FEATURES).map((key) => [`feature:${key}`, true])),
};

const under = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

/** The most specific feature wins: records sit under the attendance path. */
function featureFor(path) {
  let found = null;
  let length = 0;
  for (const [key, feature] of Object.entries(FEATURES)) {
    for (const prefix of feature.paths) {
      if (under(path, prefix) && prefix.length > length) { found = key; length = prefix.length; }
    }
  }
  return found;
}

/** person: null follows the office switch; true/false is that person's own switch. */
function hasAccess(settings, offices, person) {
  if (!settings.master) return false;
  const listed = officesIn(settings);
  const pilot = offices.filter((code) => listed.includes(code));
  if (!pilot.length) return false;
  return person ?? pilot.some((code) => settings[`office:${code}`]);
}

/** Offices on the list: the pilot two plus any added (each added one has its own switch row). */
const officesIn = (settings) => Object.keys(settings).filter((key) => key.startsWith('office:')).map((key) => key.slice(7));

const fail = (status, message) => Object.assign(new Error(message), { status });

function createMobileAccess({ db = require('../db') } = {}) {
  const query = async (sql, values) => (await db.promise().query(sql, values))[0];
  let ready = null;
  const ensure = () => {
    ready ||= (async () => {
      await query('CREATE TABLE IF NOT EXISTS mobile_access_setting (setting_key VARCHAR(64) PRIMARY KEY, enabled TINYINT(1) NOT NULL)');
      await query('CREATE TABLE IF NOT EXISTS mobile_access_person (employeeNumber VARCHAR(64) PRIMARY KEY, enabled TINYINT(1) NOT NULL)');
      await query('CREATE TABLE IF NOT EXISTS mobile_access_change (id INT AUTO_INCREMENT PRIMARY KEY, actor VARCHAR(64) NOT NULL, change_text VARCHAR(512) NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    })().catch((error) => { ready = null; throw error; });
    return ready;
  };

  const settings = async () => {
    await ensure();
    const rows = await query('SELECT setting_key, enabled FROM mobile_access_setting');
    const saved = Object.fromEntries(rows.filter((r) => r.setting_key in DEFAULTS || r.setting_key.startsWith('office:')).map((r) => [r.setting_key, !!r.enabled]));
    return { ...DEFAULTS, ...saved };
  };

  const officesOf = async (employee) => (await query(
    'SELECT DISTINCT UPPER(TRIM(code)) AS code FROM department_assignment WHERE TRIM(employeeNumber) = ?', [employee],
  )).map((r) => r.code);

  /** Returns why a mobile request is refused, or null when it may proceed. */
  async function refusal(employee, path) {
    const current = await settings();
    const off = { code: 'MOBILE_DISABLED', message: 'Mobile access is not available for your account.' };
    if (!current.master) return off;
    // Before sign-in there is no employee yet; only the master switch applies.
    if (!employee) return null;
    const [own] = await query('SELECT enabled FROM mobile_access_person WHERE employeeNumber = ?', [employee]);
    if (!hasAccess(current, await officesOf(employee), own ? !!own.enabled : null)) return off;
    const feature = featureFor(path);
    if (feature && !current[`feature:${feature}`]) {
      return { code: 'MOBILE_FEATURE_DISABLED', message: `${FEATURES[feature].label} is turned off for the mobile app.` };
    }
    return null;
  }

  async function people() {
    const current = await settings();
    const rows = await query(
      `SELECT TRIM(da.employeeNumber) AS employeeNumber, UPPER(TRIM(da.code)) AS code,
              TRIM(CONCAT_WS(' ', p.firstName, p.lastName)) AS name, mp.enabled AS own
         FROM department_assignment da
         LEFT JOIN person_table p ON p.agencyEmployeeNum = da.employeeNumber
         LEFT JOIN mobile_access_person mp ON mp.employeeNumber = TRIM(da.employeeNumber)
        WHERE UPPER(TRIM(da.code)) IN (?)
        ORDER BY name, employeeNumber`, [officesIn(current)],
    );
    const byEmployee = new Map();
    for (const row of rows) {
      const person = byEmployee.get(row.employeeNumber)
        || { employeeNumber: row.employeeNumber, name: row.name || '', offices: [], own: row.own == null ? null : !!row.own };
      if (!person.offices.includes(row.code)) person.offices.push(row.code);
      byEmployee.set(row.employeeNumber, person);
    }
    return [...byEmployee.values()].map((p) => ({ ...p, access: hasAccess(current, p.offices, p.own) }));
  }

  async function overview() {
    const switches = await settings();
    const offices = officesIn(switches);
    const departments = await query('SELECT UPPER(TRIM(code)) AS code, description FROM department_table ORDER BY code');
    return {
      switches,
      offices,
      fixedOffices: OFFICES,
      departments: departments.filter((d) => !offices.includes(d.code)),
      features: Object.entries(FEATURES).map(([key, f]) => ({ key, label: f.label })),
      people: await people(),
      history: await query(
        `SELECT c.id, c.actor, c.change_text AS text, c.created_at AS at,
                TRIM(CONCAT_WS(' ', p.firstName, p.lastName)) AS actorName
           FROM mobile_access_change c LEFT JOIN person_table p ON p.agencyEmployeeNum = c.actor
          ORDER BY c.id DESC LIMIT 100`,
      ),
    };
  }

  const record = (actor, text) => query('INSERT INTO mobile_access_change (actor, change_text) VALUES (?, ?)', [actor, text]);

  async function setSwitch(actor, key, enabled) {
    if (!Object.hasOwn(await settings(), key) || typeof enabled !== 'boolean') throw fail(400, 'Choose a valid switch and state.');
    await query('INSERT INTO mobile_access_setting (setting_key, enabled) VALUES (?, ?) ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)', [key, enabled ? 1 : 0]);
    const kind = key.split(':')[0];
    const name = key.slice(kind.length + 1);
    const label = kind === 'master' ? 'Master switch' : kind === 'office' ? `${name} office` : FEATURES[name].label;
    const text = `${label} turned ${enabled ? 'on' : 'off'}`;
    await record(actor, text);
    return text;
  }

  async function addOffice(actor, code) {
    const name = String(code || '').trim().toUpperCase();
    const current = await settings();
    if (officesIn(current).includes(name)) throw fail(409, 'That office is already on the list.');
    const [found] = await query('SELECT code FROM department_table WHERE UPPER(TRIM(code)) = ?', [name]);
    if (!name || name.length > 57 || !found) throw fail(400, 'Choose a department from the list.');
    // A new office starts switched off.
    await query('INSERT INTO mobile_access_setting (setting_key, enabled) VALUES (?, 0)', [`office:${name}`]);
    const text = `${name} office added to the list`;
    await record(actor, text);
    return text;
  }

  async function removeOffice(actor, code) {
    const name = String(code || '').trim().toUpperCase();
    if (OFFICES.includes(name)) throw fail(400, 'HRMS and MIS stay on the list. Switch them off instead.');
    if (!officesIn(await settings()).includes(name)) throw fail(404, 'That office is not on the list.');
    await query('DELETE FROM mobile_access_setting WHERE setting_key = ?', [`office:${name}`]);
    const text = `${name} office removed from the list`;
    await record(actor, text);
    return text;
  }

  /** enabled: true or false is a personal switch; null goes back to following the office. */
  async function setPerson(actor, employee, enabled) {
    if (enabled !== null && typeof enabled !== 'boolean') throw fail(400, 'Choose a valid state.');
    const listed = officesIn(await settings());
    const offices = await officesOf(employee);
    if (!offices.some((code) => listed.includes(code))) throw fail(400, 'Only employees of a listed office can be given mobile access.');
    if (enabled === null) await query('DELETE FROM mobile_access_person WHERE employeeNumber = ?', [employee]);
    else await query('INSERT INTO mobile_access_person (employeeNumber, enabled) VALUES (?, ?) ON DUPLICATE KEY UPDATE enabled = VALUES(enabled)', [employee, enabled ? 1 : 0]);
    const text = `Employee ${employee}: ${enabled === null ? 'now follows the office switch' : `access turned ${enabled ? 'on' : 'off'}`}`;
    await record(actor, text);
    return text;
  }

  /** Latest phone punches, shaped like device rows for the dashboard feed. */
  async function recentPunches() {
    await require('./mobileClockSaving').ensureMobileClockSchema();
    // recorded_at is Manila time; the device feed uses Unix milliseconds.
    return query(
      `SELECT e.employee_number AS PersonID,
              TRIM(CONCAT_WS(' ', p.firstName, p.lastName)) AS PersonName,
              TIMESTAMPDIFF(SECOND, '1970-01-01 08:00:00', e.recorded_at) * 1000 AS AttendanceDateTime,
              CASE e.action WHEN 'timeIN' THEN 1 WHEN 'breaktimeIN' THEN 2 WHEN 'breaktimeOUT' THEN 3 ELSE 4 END AS AttendanceState,
              'Mobile' AS DeviceName
         FROM mobile_attendance_event e LEFT JOIN person_table p ON p.agencyEmployeeNum = e.employee_number
        ORDER BY e.recorded_at DESC LIMIT 50`,
    );
  }

  return { recentPunches, ensure, refusal, overview, setSwitch, setPerson, addOffice, removeOffice };
}

module.exports = { createMobileAccess, hasAccess, featureFor, OFFICES, FEATURES, DEFAULTS };
