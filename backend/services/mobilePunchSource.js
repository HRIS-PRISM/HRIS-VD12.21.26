// Phone punches shown beside device punches on the AttendanceState page. Only enabled
// testers can record one (see mobileAccessGate), and a recorded punch stays visible
// after access is switched off. Read-only: nothing is copied into the device table.
const DEVICE = 'AttendanceRecordInfo';

/** The table to read raw punches from, and the values its placeholders need. */
async function punchSource(personID, includeMobile, ensurePunchTable = require('./mobileClockSaving').ensureMobileClockSchema) {
  const employee = String(personID || '').trim();
  const deviceOnly = { from: DEVICE, params: [] };
  if (!includeMobile || !employee) return deviceOnly;
  try {
    await ensurePunchTable();
  } catch (error) {
    console.error('mobile-punches:', error.code || error.message);
    return deviceOnly;
  }
  // recorded_at is Manila time; the device column is Unix milliseconds.
  return {
    from: `(SELECT PersonID, AttendanceDateTime, AttendanceState, DeviceName FROM ${DEVICE} WHERE PersonID = ?
      UNION ALL
      SELECT ?, TIMESTAMPDIFF(SECOND, '1970-01-01 08:00:00', recorded_at) * 1000,
        CASE action WHEN 'timeIN' THEN 1 WHEN 'breaktimeIN' THEN 2 WHEN 'breaktimeOUT' THEN 3 ELSE 4 END,
        'Mobile'
      FROM mobile_attendance_event WHERE employee_number = ?) AS punches`,
    params: [employee, employee, employee],
  };
}

module.exports = { punchSource };
