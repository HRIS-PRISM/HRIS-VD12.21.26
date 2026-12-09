  const db = require('../db');
  const express = require('express');
  const router = express.Router();
  const { notifyAttendanceChanged } = require('../socket/socketService');
  const {
    getLatestAttendanceRecordInfo,
  } = require('../socket/attendanceRecordInfoSocketApi');
  const { logAudit, authenticateToken, requireAdmin, requireSupervisorModuleAccess } = require('../middleware/auth');
  const { requireEmployeeAccess } = require('../utils/employeeAccess');
  const { punchSource } = require('../services/mobilePunchSource');
  const { auditDiff, fetchAuditRow } = require('../utils/auditChanges');

  /** Overall attendance totals worth showing before → after (the big JSON columns are left out). */
  const OVERALL_AUDIT_LABELS = {
    overallRenderedOfficialTime: 'Rendered (official time)',
    overallRenderedOfficialTimeTardiness: 'Tardiness (official time)',
    overallTotalOfficialSchedule: 'Official schedule total',
    totalRenderedTimeMorning: 'Rendered morning',
    totalRenderedTimeAfternoon: 'Rendered afternoon',
    totalRenderedHonorarium: 'Rendered honorarium',
    totalRenderedServiceCredit: 'Rendered service credit',
    totalRenderedOvertime: 'Rendered overtime',
    absentDays: 'Absent days',
    halfDays: 'Half days',
    absentTime: 'Absent time',
    halfDayShortfallTime: 'Half-day shortfall',
    lateTotalTime: 'Late total',
    absentDates: 'Absent dates',
    halfDayDates: 'Half-day dates',
    computation_module_type: 'Computation',
    edit_remarks: 'Edit remarks',
  };
  const OVERALL_AUDIT_FIELDS = Object.keys(OVERALL_AUDIT_LABELS);
  const { syncAggregatedDeviceDays } = require('../services/deviceAttendanceSyncService');
  const {
    normalizeClock,
    toYmd: overrideYmd,
    formatOverrideRow,
    withOfficialTimeOverrides,
  } = require('../services/officialTimeDateOverride');

  /**
   * Calendar YYYY-MM-DD for MySQL DATE / ISO strings without local-TZ drift.
   * mysql2 returns DATE as JS Date at UTC midnight of that calendar day.
   */
  function calendarYmd(value) {
    if (value == null || value === '') return null;
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      const y = value.getUTCFullYear();
      const m = String(value.getUTCMonth() + 1).padStart(2, '0');
      const d = String(value.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    const s = String(value).trim();
    const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  }

  /**
   * Device punches are unix-ms (UTC). HRIS calendar days are Asia/Manila (UTC+8).
   * Time IN is usually 06:00–07:59 Manila = still the previous UTC calendar day,
   * so UTC midnight bounds drop it from Device/DTR while Attendance State shows it.
   */
  function manilaDayRangeMs(startDate, endDate) {
    const sd = String(startDate || '').slice(0, 10);
    const ed = String(endDate || startDate || '').slice(0, 10);
    return {
      startTimestamp: Date.parse(`${sd}T00:00:00+08:00`),
      endTimestamp: Date.parse(`${ed}T23:59:59.999+08:00`),
    };
  }

  /**
   * Campus a biometric device belongs to, in users.branch codes (0 = Manila,
   * 1 = Cavite). Devices are identified by name: the Cavite campus device is
   * "ETIVAC"; every other device (Back Gate, HR, MIS - MANILA, …) is in Manila.
   * Add a keyword here when a new campus device is installed.
   */
  const CAVITE_DEVICE_PATTERN = /cavite|etivac/i;
  function deviceBranchCode(deviceName) {
    const name = String(deviceName || '').trim();
    if (!name) return null;
    return CAVITE_DEVICE_PATTERN.test(name) ? 1 : 0;
  }

  function isValidYmd(value) {
    const ymd = String(value || '').trim();
    const match = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return false;
    const date = new Date(`${ymd}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime())
      && date.getUTCFullYear() === Number(match[1])
      && date.getUTCMonth() + 1 === Number(match[2])
      && date.getUTCDate() === Number(match[3]);
  }

  /**
   * Optional employee filter from a request body: null when not given (= everyone),
   * otherwise the de-duplicated, trimmed IDs (an empty array means "nobody").
   */
  function normalizePersonIds(value) {
    if (!Array.isArray(value)) return null;
    return [...new Set(value.map((v) => String(v ?? '').trim()).filter(Boolean))];
  }

  /** Manila YYYY-MM-DD from a millis column — session-TZ independent (epoch + 8h). */
  function manilaYmdSql(column = 'AttendanceDateTime') {
    return `DATE_FORMAT(DATE_ADD('1970-01-01 00:00:00', INTERVAL FLOOR(${column}/1000) + 28800 SECOND), '%Y-%m-%d')`;
  }

  function ymdInInclusiveRange(dateValue, startDate, endDate) {
    const d = calendarYmd(dateValue) || String(dateValue || '').slice(0, 10);
    const sd = String(startDate || '').slice(0, 10);
    const ed = String(endDate || startDate || '').slice(0, 10);
    return Boolean(d && sd && ed && d >= sd && d <= ed);
  }

  /** Inclusive UTC calendar-day walk — avoids toISOString/local getDate mismatches. */
  function forEachYmdInRange(startYmd, endYmd, fn) {
    if (!startYmd || !endYmd) return;
    const startT = Date.parse(`${startYmd}T00:00:00.000Z`);
    const endT = Date.parse(`${endYmd}T00:00:00.000Z`);
    if (Number.isNaN(startT) || Number.isNaN(endT) || startT > endT) return;
    for (let t = startT; t <= endT; t += 86400000) {
      const dt = new Date(t);
      fn(
        `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`,
      );
    }
  }

  /** Keep one object when alone; promote to array when multiple hit the same day. */
  function pushByDateEntry(byDate, key, entry) {
    if (!key || !entry) return;
    if (!byDate[key]) {
      byDate[key] = entry;
      return;
    }
    if (Array.isArray(byDate[key])) {
      byDate[key].push(entry);
      return;
    }
    byDate[key] = [byDate[key], entry];
  }

  /** One audit per explicit module button (search, DTR, device fetch, etc.). */
  function logAttendanceModuleButton(req, opts = {}) {
    const {
      module = 'Attendance Device',
      button,
      targetEmployeeNumber = null,
      targetName = null,
      periodStart = null,
      periodEnd = null,
      monthLabel = null,
      searchQuery = null,
      extra = null,
    } = opts;
    if (!button) return;

    const recordId =
      periodStart && periodEnd ? `${periodStart} to ${periodEnd}` : null;

    const details = {
      button,
      actor_employeeNumber: req.user?.employeeNumber ?? null,
      target_employeeNumber: targetEmployeeNumber,
      target_name: targetName,
      period_start: periodStart,
      period_end: periodEnd,
      month_label: monthLabel,
      search_query: searchQuery || null,
      when: new Date().toISOString(),
      ...(extra && typeof extra === 'object' ? extra : {}),
    };

    logAudit(
      req.user,
      button,
      module,
      recordId,
      targetEmployeeNumber,
      details,
    );
  }

  const logAttendanceDeviceButton = (req, opts) =>
    logAttendanceModuleButton(req, { ...opts, module: opts.module || 'Attendance Device' });

  // ─── Helper: derive human-readable adjustment type from DB field name ─────────
  const fieldToAdjustmentType = (field = '') => {
    const f = field.toLowerCase();
    if (f === 'timein')        return 'Time In';
    if (f === 'timeout')       return 'Time Out';
    if (f === 'breaktimein')   return 'Breaktime In';
    if (f === 'breaktimeout')  return 'Breaktime Out';
    if (f === 'remarks')       return 'Remarks';
    if (f === 'autofill_remarks') return 'AutoFill Remarks';
    return 'Manual Entry';
  };

  // ─── Helper: write structured rows to attendance_adjustment_log ───────────────
  const writeAdjustmentLog = (db, req, { personID, date, dayOfWeek, operationType, remarks, autofillRemarks, changes }) => {
      if (!Array.isArray(changes) || changes.length === 0) return;

    const approvedBy =
      (req.user && (req.user.employeeNumber || req.user.username)) || null;

  const values = changes.map(({ field, before, after }) => [
      String(personID),
      String(date),
      dayOfWeek || null,
      field,
      fieldToAdjustmentType(field),
      before || null,
      after  || null,
      operationType || 'UPDATE',
      remarks        || null,
      autofillRemarks || null,
      approvedBy,
    ]);

  const sql = `
      INSERT INTO attendance_adjustment_log
        (personID, originalDate, dayOfWeek, fieldName, adjustmentType,
        valueBefore, valueAfter, operationType, remarks, autofill_remarks, approvedBy)
      VALUES ?
    `;

    db.query(sql, [values], (err) => {
      if (err) console.error('writeAdjustmentLog error:', err);
    });
  };

  // Helper function to format time
  const formatTime = (time) => {
    if (!time) return null;
    const str = String(time).trim();
    if (/am|pm/i.test(str)) {
      const parts = str.split(/[: ]/).filter(Boolean);
      const hour = parts[0] || '00';
      const minute = parts[1] || '00';
      const second = (parts[2] || '00').replace(/am|pm/i, '');
      const ampm = /pm/i.test(str) ? 'PM' : 'AM';
      return `${hour.padStart(2, '0')}:${minute}:${second} ${ampm}`;
    }
    const [hour, minute, second] = str.split(':');
    const hour24 = parseInt(hour, 10);
    const hour12 = hour24 % 12 || 12;
    const ampm = hour24 < 12 ? 'AM' : 'PM';
    return `${String(hour12).padStart(2, '0')}:${minute}:${second || '00'} ${ampm}`;
  };

  const convertDeviceMillisToManila = (timestamp) => {
    if (!timestamp) return null;
    const date = new Date(Number(timestamp));
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleString('en-PH', {
      timeZone: 'Asia/Manila',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  };

  const normalizeDateYmd = (d) => {
    if (!d) return '';
    if (d instanceof Date && !Number.isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    const s = String(d);
    return s.length >= 10 ? s.slice(0, 10) : s;
  };

  const ALLOWED_SPECIAL_TYPES = new Set(['HONORARIUM', 'SERVICE', 'OVERTIME']);

  const safeSpecialTypeForDb = (type) => {
    if (!type || type === 'UNCATEGORIZED') return null;
    return ALLOWED_SPECIAL_TYPES.has(type) ? type : null;
  };

  const DEVICE_RESTORE_REMARK =
    'Returned data from the device · Device data restored';

  const STATE_CORRECTION_REMARK_PREFIX = 'Updated in Attendance State';

  const attendanceStateLabel = (state) => {
    switch (Number(state)) {
      case 0: return 'Uncategorized';
      case 1: return 'Time IN';
      case 2: return 'Breaktime OUT';
      case 3: return 'Breaktime IN';
      case 4: return 'Time OUT';
      case 5: return 'Special Time IN';
      case 6: return 'Special Time OUT';
      default: return `State ${state}`;
    }
  };

  const buildStateCorrectionRemark = (previousState, newState) =>
    `${STATE_CORRECTION_REMARK_PREFIX} · punch status updated: ${attendanceStateLabel(previousState)} → ${attendanceStateLabel(newState)}`;

  /** SQL snippet: resolve display name for attendancerecord.modified_by */
  const MODIFIER_NAME_SELECT = `
    COALESCE(
      NULLIF(TRIM(CONCAT_WS(' ', modp.firstName, modp.middleName, modp.lastName)), ''),
      NULLIF(TRIM(CONCAT_WS(' ', modu_p.firstName, modu_p.middleName, modu_p.lastName)), ''),
      modu.username
    ) AS modified_by_name`;

  const MODIFIER_NAME_JOINS = `
    LEFT JOIN person_table modp
      ON CAST(ar.modified_by AS CHAR) COLLATE utf8mb4_general_ci = CAST(modp.agencyEmployeeNum AS CHAR) COLLATE utf8mb4_general_ci
    LEFT JOIN users modu
      ON CAST(ar.modified_by AS CHAR) COLLATE utf8mb4_general_ci = CAST(modu.employeeNumber AS CHAR) COLLATE utf8mb4_general_ci
      OR CAST(ar.modified_by AS CHAR) COLLATE utf8mb4_general_ci = CAST(modu.username AS CHAR) COLLATE utf8mb4_general_ci
    LEFT JOIN person_table modu_p
      ON CAST(modu.employeeNumber AS CHAR) COLLATE utf8mb4_general_ci = CAST(modu_p.agencyEmployeeNum AS CHAR) COLLATE utf8mb4_general_ci`;

  /**
   * Fill Leave: attendancerecord.leave_fill only stores the leave_request id (plus the
   * pre-fill times), so the chip's leave type and charge come from that request.
   */
  const LEAVE_FILL_SELECT = `
    lrf.leave_code AS leave_fill_code,
    ltf.leave_description AS leave_fill_description,
    lrf.deduction_charge_to AS leave_fill_charge_to`;

  const LEAVE_FILL_JOINS = `
    LEFT JOIN leave_request lrf
      ON ar.leave_fill IS NOT NULL
      AND lrf.id = CAST(JSON_UNQUOTE(JSON_EXTRACT(ar.leave_fill, '$.leave_request_id')) AS UNSIGNED)
    LEFT JOIN leave_table ltf
      ON TRIM(ltf.leave_code) = TRIM(lrf.leave_code)`;

  // Helper function to get day of week
  const getDayOfWeek = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', { weekday: 'long' });
  };

  // Helper function to parse time string to minutes for comparison
  const parseTimeToMinutes = (timeStr) => {
    if (!timeStr || typeof timeStr !== 'string') return null;

    const match = timeStr.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (!match) return null;

    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const ampm = match[4]?.toUpperCase();

    if (ampm === 'PM' && hours !== 12) hours += 12;
    if (ampm === 'AM' && hours === 12) hours = 0;

    return hours * 60 + minutes;
  };

  // Helper function to check if time falls within a range
  const timeIsInRange = (attendanceTime, startTime, endTime) => {
    const attMinutes = parseTimeToMinutes(attendanceTime);
    const startMinutes = parseTimeToMinutes(startTime);
    const endMinutes = parseTimeToMinutes(endTime);

    if (attMinutes === null || startMinutes === null || endMinutes === null) {
      return false;
    }

    if (endMinutes < startMinutes) {
      return attMinutes >= startMinutes || attMinutes <= endMinutes;
    }

    return attMinutes >= startMinutes && attMinutes <= endMinutes;
  };

  // Helper function to determine special type based on time and officialtime data
  const determineSpecialType = (attendanceTime, officialTimeData) => {
    if (!attendanceTime || !officialTimeData) {
      return { type: 'UNCATEGORIZED', isSpecial: true };
    }

    if (
      officialTimeData.officialHonorariumTimeIN &&
      officialTimeData.officialHonorariumTimeOUT &&
      timeIsInRange(
        attendanceTime,
        officialTimeData.officialHonorariumTimeIN,
        officialTimeData.officialHonorariumTimeOUT,
      )
    ) {
      return { type: 'HONORARIUM', isSpecial: true };
    }

    if (
      officialTimeData.officialServiceCreditTimeIN &&
      officialTimeData.officialServiceCreditTimeOUT &&
      timeIsInRange(
        attendanceTime,
        officialTimeData.officialServiceCreditTimeIN,
        officialTimeData.officialServiceCreditTimeOUT,
      )
    ) {
      return { type: 'SERVICE', isSpecial: true };
    }

    if (
      officialTimeData.officialOverTimeIN &&
      officialTimeData.officialOverTimeOUT &&
      timeIsInRange(
        attendanceTime,
        officialTimeData.officialOverTimeIN,
        officialTimeData.officialOverTimeOUT,
      )
    ) {
      return { type: 'OVERTIME', isSpecial: true };
    }

    return { type: 'UNCATEGORIZED', isSpecial: true };
  };

  // POST: one audit row per module search button (tardiness / month calculation)
  router.post('/api/module-search-audit', authenticateToken, (req, res) => {
    const {
      module,
      auditButton,
      targetEmployeeNumber,
      targetEmployeeName,
      periodStart,
      periodEnd,
      monthLabel,
      searchQuery,
      daysCalculated,
      totalLate,
      halfDayDate,
      halfDayStatus,
      computationModuleType,
      renderedTotal,
      tardinessTotal,
      halfDayNote,
      deductionSource,
      targetUsername,
      auditEvent,
      recordsCount,
      rowsChanged,
      changesSummary,
      saveRemarks,
      viewType,
      fillRemarks,
      auditSource,
      dtrOptions,
    } = req.body || {};

    if (!module || !auditButton || !targetEmployeeNumber) {
      return res.status(400).json({
        error: 'module, auditButton, and targetEmployeeNumber are required',
      });
    }

    try {
      logAttendanceModuleButton(req, {
        module,
        button: auditButton,
        targetEmployeeNumber: String(targetEmployeeNumber),
        targetName: targetUsername || targetEmployeeName || null,
        periodStart: periodStart || null,
        periodEnd: periodEnd || null,
        monthLabel: monthLabel || null,
        searchQuery: searchQuery || null,
        extra: {
          days_calculated: daysCalculated ?? null,
          total_late: totalLate ?? null,
          half_day_date: halfDayDate || null,
          half_day_status: halfDayStatus || null,
          computation_module_type: computationModuleType || null,
          rendered_total: renderedTotal || null,
          tardiness_total: tardinessTotal || null,
          half_day_note: halfDayNote || null,
          deduction_source: deductionSource || null,
          target_username: targetUsername || targetEmployeeName || null,
          audit_event: auditEvent || null,
          records_count: recordsCount ?? null,
          rows_changed: rowsChanged ?? null,
          changes_summary: changesSummary || null,
          save_remarks: saveRemarks || null,
          view_type: viewType || null,
          fill_remarks: fillRemarks || null,
          // Page the action was taken from when it differs from the module
          // (e.g. the modification panel inside Daily Time Record (Overall))
          audit_source: auditSource ? String(auditSource).slice(0, 80) : null,
          dtr_options: dtrOptions ? String(dtrOptions).slice(0, 300) : null,
        },
      });
    } catch (e) {
      console.error('module-search-audit error:', e);
    }

    res.json({ ok: true });
  });

  // ── Self-service record pages (DTR / My Attendance Records) ────────────────
  // One entry per on-screen view ("Viewed …"), print ("Printed …") or download
  // ("Downloaded …"); how it was accessed and the actor's role are details. Worded here from the verified token so the
  // client cannot word its own audit entry.
  const OWN_RECORD_PAGES = {
    'attendance-records': 'Attendance Records',
    'dtr-regular': 'Daily Time Record',
    'dtr-honorarium': 'Daily Time Record (Honorarium)',
    'dtr-overtime': 'Daily Time Record (Overtime)',
    'dtr-service-credits': 'Daily Time Record (Service Credits)',
  };
  const OWN_RECORD_FORMATS = { pdf: 'PDF', excel: 'Excel' };
  const ownRecordAccess = (action, formatLabel) => {
    if (action === 'view') return 'On screen';
    if (action === 'print') return 'Opened the print dialog';
    if (action === 'download') return formatLabel ? `Downloaded as ${formatLabel}` : 'Downloaded';
    return null;
  };
  const ROLE_LABELS = {
    staff: 'Employee',
    admin: 'Administrator',
    administrator: 'Administrator',
    superadmin: 'Superadmin',
    technical: 'Technical',
  };

  // POST: one VIEW audit row per on-screen view / print / download of a self-service record
  router.post('/api/own-record-audit', authenticateToken, (req, res) => {
    const { page, action, personID, periodStart, periodEnd, recordsCount, format } = req.body || {};
    const pageLabel = OWN_RECORD_PAGES[page];
    const formatLabel = action === 'download' ? OWN_RECORD_FORMATS[format] || null : null;
    const access = ownRecordAccess(action, formatLabel);
    const actor = String(req.user?.employeeNumber || '').trim();
    const target = String(personID || '').trim();
    if (!pageLabel || !access || !actor || !target) {
      return res.status(400).json({ error: 'page, action and personID are required' });
    }

    const role = String(req.user?.role || '').toLowerCase();
    const isOwn = actor === target;
    const verb = { print: 'Printed', download: 'Downloaded' }[action] || 'Viewed';
    const sentence = isOwn ? `${verb} own ${pageLabel}` : `${verb} ${pageLabel} of #${target}`;

    try {
      logAttendanceModuleButton(req, {
        module: pageLabel,
        button: sentence,
        targetEmployeeNumber: target,
        periodStart: periodStart || null,
        periodEnd: periodEnd || null,
        extra: {
          audit_event: 'own_record_view',
          access,
          role: ROLE_LABELS[role] || role || null,
          own_record: isOwn,
          records_count: recordsCount ?? null,
          file_format: formatLabel,
        },
      });
    } catch (e) {
      console.error('own-record-audit error:', e);
    }
    res.json({ ok: true });
  });

  // Endpoint to fetch attendance records
  router.get('/api/attendance', authenticateToken, requireEmployeeAccess((req) => req.query.personId), (req, res) => {
    const { personId, startDate, endDate } = req.query;
    const sql = `
      SELECT DISTINCT attendancerecord.*, users.employeeNumber, users.username,
      users.employmentCategory, officialtime.*,
      (
        SELECT COUNT(*)
        FROM officialtime ot3
        WHERE ot3.employeeID = attendancerecord.personID
          AND ot3.day = attendancerecord.Day
          AND attendancerecord.date BETWEEN ot3.startDate AND ot3.endDate
      ) AS officialTimeOverlapCount
      FROM attendancerecord
      JOIN users ON attendancerecord.personID = users.employeeNumber
      JOIN officialtime ON attendancerecord.Day = officialtime.day
        AND attendancerecord.personID = officialtime.employeeID
        AND attendancerecord.date BETWEEN officialtime.startDate AND officialtime.endDate
        AND officialtime.id = (
          SELECT MAX(ot2.id)
          FROM officialtime ot2
          WHERE ot2.employeeID = attendancerecord.personID
            AND ot2.day = attendancerecord.Day
            AND attendancerecord.date BETWEEN ot2.startDate AND ot2.endDate
        )
      WHERE attendancerecord.personID = ?
      AND attendancerecord.date BETWEEN ? AND ?
    `;
    db.query(sql, [personId, startDate, endDate], (err, results) => {
      if (err) {
        console.error('Error fetching data:', err);
        res.status(500).json({ error: 'Error fetching data' });
        return;
      }

      const leaveGapSql = `
        SELECT
          lr.id AS leave_request_id,
          lr.employeeNumber,
          DATE_FORMAT(lr.leave_date, '%Y-%m-%d') AS leave_day,
          DAYNAME(lr.leave_date) AS dow,
          u.username,
          u.employmentCategory,
          ot.id AS ot_row_id,
          ot.employeeID,
          ot.day AS ot_day,
          ot.startDate AS ot_startDate,
          ot.endDate AS ot_endDate,
          ot.officialTimeIN,
          ot.officialTimeOUT,
          ot.officialBreaktimeIN,
          ot.officialBreaktimeOUT,
          ot.officialHonorariumTimeIN,
          ot.officialHonorariumTimeOUT,
          ot.officialServiceCreditTimeIN,
          ot.officialServiceCreditTimeOUT,
          ot.officialOverTimeIN,
          ot.officialOverTimeOUT
        FROM leave_request lr
        INNER JOIN users u
          ON CAST(u.employeeNumber AS CHAR) = CAST(lr.employeeNumber AS CHAR)
        INNER JOIN officialtime ot
          ON CAST(ot.employeeID AS CHAR) = CAST(lr.employeeNumber AS CHAR)
          AND ot.day = DAYNAME(lr.leave_date)
          AND lr.leave_date BETWEEN ot.startDate AND ot.endDate
          AND ot.id = (
            SELECT MAX(ot2.id)
            FROM officialtime ot2
            WHERE CAST(ot2.employeeID AS CHAR) = CAST(lr.employeeNumber AS CHAR)
              AND ot2.day = DAYNAME(lr.leave_date)
              AND lr.leave_date BETWEEN ot2.startDate AND ot2.endDate
          )
        WHERE lr.status = 2
          AND CAST(lr.employeeNumber AS CHAR) = CAST(? AS CHAR)
          AND lr.leave_date BETWEEN ? AND ?
          AND NOT EXISTS (
            SELECT 1 FROM attendancerecord ar
            WHERE CAST(ar.personID AS CHAR) = CAST(lr.employeeNumber AS CHAR)
              AND ar.date = DATE_FORMAT(lr.leave_date, '%Y-%m-%d')
          )
      `;

      db.query(leaveGapSql, [personId, startDate, endDate], (err2, leaveRows) => {
        if (err2) {
          console.error('Error fetching leave-only attendance rows:', err2);
          return res.json(results || []);
        }

        const normDate = (d) => {
          if (!d) return '';
          const s = String(d);
          return s.length >= 10 ? s.slice(0, 10) : s;
        };
        const seenDates = new Set((results || []).map((r) => normDate(r.date)));
        const extras = [];

        for (const r of leaveRows || []) {
          const d = r.leave_day;
          if (!d || seenDates.has(d)) continue;
          seenDates.add(d);
          extras.push({
            id: null,
            personID: String(r.employeeNumber),
            date: d,
            Day: r.dow,
            day: r.dow,
            timeIN: r.officialTimeIN,
            breaktimeIN: r.officialBreaktimeIN,
            breaktimeOUT: r.officialBreaktimeOUT,
            timeOUT: r.officialTimeOUT,
            specialType: null,
            specialTimeIN: null,
            specialTimeOUT: null,
            employeeNumber: r.employeeNumber,
            username: r.username,
            employmentCategory: r.employmentCategory,
            officialTimeIN: r.officialTimeIN,
            officialTimeOUT: r.officialTimeOUT,
            officialBreaktimeIN: r.officialBreaktimeIN,
            officialBreaktimeOUT: r.officialBreaktimeOUT,
            officialHonorariumTimeIN: r.officialHonorariumTimeIN,
            officialHonorariumTimeOUT: r.officialHonorariumTimeOUT,
            officialServiceCreditTimeIN: r.officialServiceCreditTimeIN,
            officialServiceCreditTimeOUT: r.officialServiceCreditTimeOUT,
            officialOverTimeIN: r.officialOverTimeIN,
            officialOverTimeOUT: r.officialOverTimeOUT,
            _syntheticLeaveDay: true,
          });
        }

        const scheduleGapSql = `
          WITH RECURSIVE date_series AS (
            SELECT CAST(? AS DATE) AS cal_date
            UNION ALL
            SELECT DATE_ADD(cal_date, INTERVAL 1 DAY)
            FROM date_series
            WHERE cal_date < CAST(? AS DATE)
          )
          SELECT
            DATE_FORMAT(ds.cal_date, '%Y-%m-%d') AS gap_date,
            DAYNAME(ds.cal_date) AS dow,
            u.employeeNumber,
            u.username,
            u.employmentCategory,
            ot.officialTimeIN,
            ot.officialTimeOUT,
            ot.officialBreaktimeIN,
            ot.officialBreaktimeOUT,
            ot.officialHonorariumTimeIN,
            ot.officialHonorariumTimeOUT,
            ot.officialServiceCreditTimeIN,
            ot.officialServiceCreditTimeOUT,
            ot.officialOverTimeIN,
            ot.officialOverTimeOUT
          FROM date_series ds
          INNER JOIN officialtime ot
            ON CAST(ot.employeeID AS CHAR) = CAST(? AS CHAR)
            AND ot.day = DAYNAME(ds.cal_date)
            AND ds.cal_date BETWEEN ot.startDate AND ot.endDate
            AND ot.id = (
              SELECT MAX(ot2.id)
              FROM officialtime ot2
              WHERE CAST(ot2.employeeID AS CHAR) = CAST(? AS CHAR)
                AND ot2.day = DAYNAME(ds.cal_date)
                AND ds.cal_date BETWEEN ot2.startDate AND ot2.endDate
            )
          INNER JOIN users u
            ON CAST(u.employeeNumber AS CHAR) = CAST(? AS CHAR)
          WHERE ds.cal_date BETWEEN ? AND ?
            AND NOT EXISTS (
              SELECT 1 FROM attendancerecord ar
              WHERE CAST(ar.personID AS CHAR) = CAST(? AS CHAR)
                AND ar.date = DATE_FORMAT(ds.cal_date, '%Y-%m-%d')
            )
            AND NOT EXISTS (
              SELECT 1 FROM leave_request lr
              WHERE lr.status = 2
                AND CAST(lr.employeeNumber AS CHAR) = CAST(? AS CHAR)
                AND DATE_FORMAT(lr.leave_date, '%Y-%m-%d') = DATE_FORMAT(ds.cal_date, '%Y-%m-%d')
            )
        `;

        const scheduleGapParams = [
          startDate,
          endDate,
          personId,
          personId,
          personId,
          startDate,
          endDate,
          personId,
          personId,
        ];

        db.query(scheduleGapSql, scheduleGapParams, (err3, scheduleRows) => {
          if (err3) {
            console.error('Error fetching schedule-only attendance rows:', err3);
          } else {
            for (const r of scheduleRows || []) {
              const d = r.gap_date;
              if (!d || seenDates.has(d)) continue;
              seenDates.add(d);
              extras.push({
                id: null,
                personID: String(r.employeeNumber),
                date: d,
                Day: r.dow,
                day: r.dow,
                timeIN: null,
                breaktimeIN: null,
                breaktimeOUT: null,
                timeOUT: null,
                specialType: null,
                specialTimeIN: null,
                specialTimeOUT: null,
                employeeNumber: r.employeeNumber,
                username: r.username,
                employmentCategory: r.employmentCategory,
                officialTimeIN: r.officialTimeIN,
                officialTimeOUT: r.officialTimeOUT,
                officialBreaktimeIN: r.officialBreaktimeIN,
                officialBreaktimeOUT: r.officialBreaktimeOUT,
                officialHonorariumTimeIN: r.officialHonorariumTimeIN,
                officialHonorariumTimeOUT: r.officialHonorariumTimeOUT,
                officialServiceCreditTimeIN: r.officialServiceCreditTimeIN,
                officialServiceCreditTimeOUT: r.officialServiceCreditTimeOUT,
                officialOverTimeIN: r.officialOverTimeIN,
                officialOverTimeOUT: r.officialOverTimeOUT,
                _syntheticNoRecordDay: true,
              });
            }
          }

          const merged = [...(results || []), ...extras].sort((a, b) =>
            normDate(a.date).localeCompare(normDate(b.date)),
          );

          withOfficialTimeOverrides(merged, personId, startDate, endDate, (r) => normDate(r.date))
            .then((withOverrides) => res.json(withOverrides));
        });
      });
    });
  });

  // Endpoint to check if attendance record exists
  router.get('/api/check-attendance', authenticateToken, requireEmployeeAccess((req) => req.query.personID), (req, res) => {
    const { personID, date } = req.query;
    const sql = `SELECT EXISTS(SELECT * FROM attendancerecord WHERE personID = ? AND date = ?) AS exists`;
    db.query(sql, [personID, date], (err, results) => {
      if (err) throw err;
      logAudit(req.user, 'search', 'attendance', date, personID);
      res.json(results[0]);
    });
  });

  // Endpoint to update attendance records
  router.post('/api/update-attendance', authenticateToken, requireAdmin, (req, res) => {
    const { records } = req.body;

    const promises = records.map(async (record) => {
      const sql = `UPDATE attendancerecord SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ? WHERE id = ?`;
      const before = await fetchAuditRow('attendancerecord', record.id);
      return new Promise((resolve, reject) => {
        db.query(
          sql,
          [
            record.timeIN,
            record.breaktimeIN,
            record.breaktimeOUT,
            record.timeOUT,
            record.id,
          ],
          (err) => {
            if (err) return reject(err);
            const audit = auditDiff('update', before, {
              timeIN: record.timeIN,
              breaktimeIN: record.breaktimeIN,
              breaktimeOUT: record.breaktimeOUT,
              timeOUT: record.timeOUT,
            });
            const day = before?.date || record.date || null;
            logAudit(
              req.user,
              'update',
              'Attendance Module',
              record.id,
              record.personID,
              { ...audit, changes: audit.changes.map((c) => ({ ...c, date: day })) },
            );
            resolve();
          },
        );
      });
    });

    Promise.all(promises)
      .then(() => {
        const personIDs = Array.isArray(records)
          ? [...new Set(records.map((r) => r.personID).filter(Boolean))]
          : [];
        const recordIds = Array.isArray(records)
          ? records.map((r) => r.id).filter(Boolean)
          : [];

        notifyAttendanceChanged('updated', {
          scope: 'attendancerecord',
          personIDs,
          recordIds,
        });

        res.json({ message: 'Records updated successfully' });
      })
      .catch((err) => res.status(500).json({ error: err.message }));
  });

  /**
   * Shared raw-punch reader. `personID` must already have been authorized by
   * the calling route; keeping that decision outside this helper lets the
   * administrative endpoint retain its current employee-selection rules while
   * the personal endpoint always supplies the verified session identity.
   */
  async function handleRawAttendanceRequest(
    req,
    res,
    personID,
    { auditPersonalRead = false, validatedStartDate = null, validatedEndDate = null } = {},
  ) {
    const startDate = validatedStartDate ?? req.body.startDate;
    const endDate = validatedEndDate ?? req.body.endDate;

    // Optional paging: send { page, pageSize, sort } to get one page back as
    // { data, total, page, pageSize }. Paged requests use the exact Manila days
    // of startDate..endDate; without `page` the old behaviour (plain array,
    // caller-widened range) is unchanged.
    const paged = req.body?.page != null;
    const pageSize = Math.min(Math.max(parseInt(req.body?.pageSize, 10) || 25, 1), 200);
    const page = Math.max(parseInt(req.body?.page, 10) || 1, 1);
    const sortDir = String(req.body?.sort || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const { startTimestamp, endTimestamp } = paged
      ? manilaDayRangeMs(startDate, endDate)
      : { startTimestamp: new Date(startDate).getTime(), endTimestamp: new Date(endDate).getTime() };

    const source = await punchSource(personID, req.body?.includeMobile === true);
    const where = 'WHERE PersonID = ? AND AttendanceDateTime BETWEEN ? AND ?';
    const query = `
      SELECT PersonID, AttendanceDateTime, AttendanceState, DeviceName
      FROM ${source.from}
      ${where}${paged ? ` ORDER BY AttendanceDateTime ${sortDir} LIMIT ? OFFSET ?` : ''}`;
    const params = paged
      ? [...source.params, personID, startTimestamp, endTimestamp, pageSize, (page - 1) * pageSize]
      : [...source.params, personID, startTimestamp, endTimestamp];

    // Paged: count the whole range at the same time as the page is read
    const countPromise = paged
      ? new Promise((resolve, reject) => {
        db.query(
          `SELECT COUNT(*) AS total FROM ${source.from} ${where}`,
          [...source.params, personID, startTimestamp, endTimestamp],
          (countErr, countRows) => (countErr ? reject(countErr) : resolve(Number(countRows?.[0]?.total || 0))),
        );
      })
      : null;
    if (countPromise) countPromise.catch(() => {}); // handled below; avoid an unhandled rejection

    db.query(query, params, (err, results) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }

      const records = results.map((record) => {
        const date = new Date(record.AttendanceDateTime);
        const options = {
          timeZone: 'Asia/Manila',
          year: 'numeric',
          month: 'numeric',
          day: 'numeric',
          hour: 'numeric',
          minute: 'numeric',
          second: 'numeric',
        };
        const manilaDate = date.toLocaleString('en-PH', options);

        return {
          PersonID: record.PersonID,
          Date: manilaDate.split(',')[0],
          Time: manilaDate.split(',')[1].trim(),
          AttendanceState: record.AttendanceState,
          AttendanceDateTime: record.AttendanceDateTime,
          // Where the punch was recorded — lets the employee check it is theirs
          DeviceName: record.DeviceName || null,
          // A phone is not a campus device, so it has no branch
          Branch: record.DeviceName === 'Mobile' ? null : deviceBranchCode(record.DeviceName),
        };
      });

      if (!paged) {
        if (auditPersonalRead) {
          logAttendanceModuleButton(req, {
            module: 'Attendance Records',
            button: 'Viewed own Attendance Records',
            targetEmployeeNumber: personID,
            periodStart: startDate,
            periodEnd: endDate,
            extra: {
              audit_event: 'personal_attendance_view',
              outcome: 'success',
              own_record: true,
              paged: false,
              records_count: records.length,
            },
          });
        }
        return res.json(records);
      }

      countPromise
        .then((total) => {
          if (auditPersonalRead) {
            logAttendanceModuleButton(req, {
              module: 'Attendance Records',
              button: 'Viewed own Attendance Records',
              targetEmployeeNumber: personID,
              periodStart: startDate,
              periodEnd: endDate,
              extra: {
                audit_event: 'personal_attendance_view',
                outcome: 'success',
                own_record: true,
                paged: true,
                page,
                page_size: pageSize,
                sort: sortDir.toLowerCase(),
                records_count: records.length,
                total,
              },
            });
          }
          return res.json({ data: records, total, page, pageSize });
        })
        .catch((countErr) => res.status(500).json({ error: countErr.message }));
    });
  }

  const PERSONAL_EMPLOYEE_FIELDS = ['personID', 'personId', 'employeeNumber', 'employee_number', 'employeeID'];

  router.post('/api/me/attendance', authenticateToken, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const personID = String(req.user?.employeeNumber || '').trim();
    const suppliedEmployeeFields = PERSONAL_EMPLOYEE_FIELDS.filter((field) =>
      Object.prototype.hasOwnProperty.call(body, field),
    );

    if (suppliedEmployeeFields.length) {
      if (personID) {
        logAttendanceModuleButton(req, {
          module: 'Attendance Records',
          button: 'Denied personal attendance access',
          targetEmployeeNumber: personID,
          periodStart: body.startDate || null,
          periodEnd: body.endDate || null,
          extra: {
            audit_event: 'personal_attendance_view',
            outcome: 'denied',
            reason: 'client_employee_identifier_supplied',
            own_record: true,
            supplied_identifier_fields: suppliedEmployeeFields,
          },
        });
      }
      return res.status(403).json({ error: 'Employee identifier is not accepted for this endpoint' });
    }

    if (!personID) {
      return res.status(403).json({ error: 'Authenticated employee identity is unavailable' });
    }

    const startDate = String(body.startDate || '').trim();
    const endDate = String(body.endDate || '').trim();
    if (!isValidYmd(startDate) || !isValidYmd(endDate)) {
      return res.status(400).json({ error: 'Valid startDate and endDate (YYYY-MM-DD) are required' });
    }
    if (startDate > endDate) {
      return res.status(400).json({ error: 'startDate must not be later than endDate' });
    }

    return handleRawAttendanceRequest(req, res, personID, {
      auditPersonalRead: true,
      validatedStartDate: startDate,
      validatedEndDate: endDate,
    });
  });

  // Additional endpoint for attendance with date filtering
  router.post('/api/attendance', authenticateToken, requireEmployeeAccess((req) => req.body.personID), (req, res) => {
    return handleRawAttendanceRequest(req, res, req.body.personID);
  });

  // Raw device taps for several employees, so print can flag punches that will not mount.
  router.post('/api/attendance-raw-batch', authenticateToken, requireEmployeeAccess((req) => req.body.personIDs), (req, res) => {
    const personIDs = [...new Set(
      (Array.isArray(req.body?.personIDs) ? req.body.personIDs : [])
        .map((id) => String(id ?? '').trim())
        .filter(Boolean),
    )].slice(0, 50);
    const startDate = String(req.body?.startDate || '').slice(0, 10);
    const endDate = String(req.body?.endDate || '').slice(0, 10);

    if (!personIDs.length || !startDate || !endDate) {
      return res.status(400).json({ error: 'personIDs, startDate, and endDate are required' });
    }

    const { startTimestamp, endTimestamp } = manilaDayRangeMs(startDate, endDate);
    const placeholders = personIDs.map(() => '?').join(',');
    const query = `
      SELECT PersonID, AttendanceDateTime, AttendanceState
      FROM AttendanceRecordInfo
      WHERE TRIM(CAST(PersonID AS CHAR)) IN (${placeholders})
        AND AttendanceDateTime BETWEEN ? AND ?
    `;

    db.query(query, [...personIDs, startTimestamp, endTimestamp], (err, results) => {
      if (err) {
        console.error('attendance-raw-batch error:', err.message || err);
        return res.status(500).json({ error: err.message || 'Failed to fetch punch records' });
      }

      const records = (results || []).map((record) => {
        const date = new Date(record.AttendanceDateTime);
        const manilaDate = date.toLocaleString('en-PH', {
          timeZone: 'Asia/Manila',
          year: 'numeric',
          month: 'numeric',
          day: 'numeric',
          hour: 'numeric',
          minute: 'numeric',
          second: 'numeric',
        });
        return {
          PersonID: record.PersonID,
          Date: manilaDate.split(',')[0],
          Time: manilaDate.split(',')[1]?.trim() || '',
          AttendanceState: record.AttendanceState,
          AttendanceDateTime: record.AttendanceDateTime,
        };
      });

      res.json(records);
    });
  });

  // Send to DTR Module endpoint
  router.post('/api/send-to-dtr', authenticateToken, requireAdmin, async (req, res) => {
    const { personID, startDate, endDate } = req.body;

    try {
      const checkQuery = `
        SELECT COUNT(*) as count
        FROM attendancerecord
        WHERE personID = ? AND date BETWEEN ? AND ?
      `;

      const recordCount = await new Promise((resolve, reject) => {
        db.query(checkQuery, [personID, startDate, endDate], (err, result) => {
          if (err) reject(err);
          else resolve(result[0].count);
        });
      });

      if (recordCount === 0) {
        return res.status(404).json({
          success: false,
          message: 'No attendance records found for this period',
        });
      }

      if (req.body.auditButton) {
        logAttendanceDeviceButton(req, {
          button: 'Viewed DTR',
          targetEmployeeNumber: personID,
          targetName: req.body.targetEmployeeName || null,
          periodStart: startDate,
          periodEnd: endDate,
          monthLabel: req.body.monthLabel || null,
          extra: {
            description: `Opened the DTR for ${req.body.monthLabel || `${startDate} to ${endDate}`}`,
            records_count: recordCount,
            clicked_button: req.body.auditButton,
          },
        });
      }

      res.json({
        success: true,
        message: `Successfully prepared ${recordCount} records for DTR viewing`,
        recordCount,
      });
    } catch (error) {
      console.error('Error sending to DTR:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Bulk send to DTR for multiple users
  router.post('/api/bulk-send-to-dtr', authenticateToken, requireAdmin, async (req, res) => {
    const { userIDs, startDate, endDate } = req.body;

    if (!Array.isArray(userIDs) || userIDs.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: 'No users selected' });
    }

    try {
      // Single grouped query instead of one COUNT per selected user (N+1 loop).
      const placeholders = userIDs.map(() => '?').join(',');
      const countSql = `
        SELECT personID, COUNT(*) AS count
        FROM attendancerecord
        WHERE personID IN (${placeholders}) AND date BETWEEN ? AND ?
        GROUP BY personID
      `;

      const countRows = await new Promise((resolve, reject) => {
        db.query(
          countSql,
          [...userIDs, startDate, endDate],
          (err, rows) => {
            if (err) reject(err);
            else resolve(rows || []);
          },
        );
      });

      const countMap = new Map(
        countRows.map((r) => [String(r.personID).trim(), Number(r.count) || 0]),
      );

      const results = userIDs.map((personID) => {
        const recordCount = countMap.get(String(personID).trim()) || 0;
        return {
          personID,
          recordCount,
          success: recordCount > 0,
        };
      });

      const successCount = results.filter((r) => r.success).length;
      const totalRecords = results.reduce((sum, r) => sum + r.recordCount, 0);

      if (req.body.auditButton) {
        logAttendanceDeviceButton(req, {
          button: 'Viewed DTR',
          targetEmployeeNumber: null,
          targetName: `${successCount} of ${userIDs.length} selected`,
          periodStart: startDate,
          periodEnd: endDate,
          monthLabel: req.body.monthLabel || null,
          extra: {
            description:
              `Opened the DTR of ${userIDs.length} selected employee${userIDs.length === 1 ? '' : 's'} ` +
              `for ${req.body.monthLabel || `${startDate} to ${endDate}`}` +
              (successCount < userIDs.length ? ` (${successCount} had attendance records)` : ''),
            employees_loaded: userIDs.length,
            employees_with_records: successCount,
            records_count: totalRecords,
            selected_user_ids: userIDs,
            clicked_button: req.body.auditButton,
          },
        });
      }

      res.json({
        success: true,
        message: `Successfully prepared DTR for ${successCount} users with ${totalRecords} total records`,
        results,
      });
    } catch (error) {
      console.error('Error bulk sending to DTR:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Endpoint to save attendance records
  // Batched: one SELECT to find existing rows, then one INSERT for the missing
  // ones (was 2 queries per record — an N+1 loop).
  router.post('/api/save-attendance', authenticateToken, requireAdmin, (req, res) => {
    const { records } = req.body;

    if (!Array.isArray(records) || records.length === 0) {
      return res.json([]);
    }

    const runQuery = (sql, params) =>
      new Promise((resolve, reject) => {
        db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
      });

    // 1) Find which (personID, date) pairs already exist — one query.
    const tuplePlaceholders = records.map(() => '(?, ?)').join(', ');
    const checkParams = records.flatMap((r) => [r.personID, r.date]);

    runQuery(
      `SELECT personID, date FROM attendancerecord WHERE (personID, date) IN (${tuplePlaceholders})`,
      checkParams,
    )
      .then((existingRows) => {
        const existingKeys = new Set(
          existingRows.map((r) => `${r.personID}|${r.date}`),
        );

        const results = records.map((record) => ({
          status: existingKeys.has(`${record.personID}|${record.date}`)
            ? 'exists'
            : 'pending',
          personID: record.personID,
          date: record.date,
        }));

        const toInsert = records.filter(
          (record, idx) => results[idx].status === 'pending',
        );

        if (toInsert.length === 0) {
          return { results, saved: [] };
        }

        // 2) Insert all missing rows in a single statement.
        const values = toInsert.map((record) => [
          record.personID,
          record.date,
          record.Day,
          record.timeIN,
          record.breaktimeIN,
          record.breaktimeOUT,
          record.timeOUT,
        ]);

        return runQuery(
          `INSERT INTO attendancerecord (personID, date, day, timeIN, breaktimeIN, breaktimeOUT, timeOUT) VALUES ?`,
          [values],
        ).then(() => {
          toInsert.forEach((record) => {
            results.find(
              (r) => r.personID === record.personID && r.date === record.date,
            ).status = 'saved';
            const audit = auditDiff('create', null, {
              timeIN: record.timeIN,
              breaktimeIN: record.breaktimeIN,
              breaktimeOUT: record.breaktimeOUT,
              timeOUT: record.timeOUT,
            });
            logAudit(
              req.user,
              'create',
              'Attendance Management',
              record.date,
              record.personID,
              { ...audit, changes: audit.changes.map((c) => ({ ...c, date: record.date })) },
            );
          });
          return { results, saved: toInsert };
        });
      })
      .then((outcome) => {
        if (!outcome) return;

        const { results, saved } = outcome;

        if (saved.length > 0) {
          notifyAttendanceChanged('created', {
            scope: 'attendancerecord',
            personIDs: [...new Set(saved.map((r) => r.personID).filter(Boolean))],
            dates: [...new Set(saved.map((r) => r.date).filter(Boolean))],
          });
        }

        res.json(results);
      })
      .catch((err) => res.status(500).json({ error: err.message }));
  });

  // Fetch records
  // One reader for the web DTR and the employee mobile PDF.
  async function readDtrRecords(personID, startDate, endDate) {
    const query = `
      SELECT
        ar.personID,
        ar.date,
        DAYNAME(ar.date) AS Day,
        ar.timeIN, ar.breaktimeIN, ar.breaktimeOUT, ar.timeOUT,
        ar.remarks, ar.autofill_remarks, ar.leave_fill, ar.leave_fill_void_reason,
        ${LEAVE_FILL_SELECT},
        ar.manually_modified, ar.modified_at, ar.modified_by,
        ${MODIFIER_NAME_SELECT},
        ar.specialType, ar.specialTimeIN, ar.specialTimeOUT,
        p.*,
        ot.officialTimeIN,
        ot.officialTimeOUT,
        ot.officialBreaktimeIN,
        ot.officialBreaktimeOUT,
        ot.officialHonorariumTimeIN,
        ot.officialHonorariumTimeOUT,
        ot.officialServiceCreditTimeIN,
        ot.officialServiceCreditTimeOUT,
        ot.officialOverTimeIN,
        ot.officialOverTimeOUT,
        CASE
          WHEN ari_daily.PersonID IS NULL THEN 1
          ELSE 0
        END AS manualEntry
      FROM attendancerecord ar
      INNER JOIN person_table p
        ON ar.personID COLLATE utf8mb4_general_ci = p.agencyEmployeeNum COLLATE utf8mb4_general_ci
      LEFT JOIN (
        SELECT
          PersonID,
          ${manilaYmdSql()} AS attDate
        FROM AttendanceRecordInfo
        WHERE PersonID = ?
          AND AttendanceDateTime BETWEEN ? AND ?
        GROUP BY PersonID, attDate
        ) ari_daily ON ari_daily.PersonID COLLATE utf8mb4_general_ci = ar.personID COLLATE utf8mb4_general_ci
          AND ari_daily.attDate = ar.date
      ${MODIFIER_NAME_JOINS}
      ${LEAVE_FILL_JOINS}
      LEFT JOIN officialtime ot ON DAYNAME(ar.date) = ot.day
        AND ar.personID COLLATE utf8mb4_general_ci = ot.employeeID COLLATE utf8mb4_general_ci
        AND ar.date BETWEEN ot.startDate AND ot.endDate
      WHERE ar.personID = ? AND ar.date BETWEEN ? AND ?
      ORDER BY ar.date ASC;
    `;

    const { startTimestamp: ariStartMs, endTimestamp: ariEndMs } = manilaDayRangeMs(startDate, endDate);
    return new Promise((resolve, reject) => {
      db.query(query, [personID, ariStartMs, ariEndMs, personID, startDate, endDate], (err, results) => err ? reject(err) : resolve(results));
    }).then((results) => withOfficialTimeOverrides(results, personID, startDate, endDate));
  }
  router.readDtrRecords = readDtrRecords;

  router.post('/api/view-attendance', authenticateToken, requireEmployeeAccess((req) => req.body.personID), async (req, res) => {
    try {
      res.send(await readDtrRecords(req.body.personID, req.body.startDate, req.body.endDate));
    } catch (err) {
      console.error('view-attendance error:', err.message || err);
      res.status(500).json({ error: err.message || 'Failed to fetch attendance records' });
    }
  });

  // ─── OPTIMIZED: Lightweight employee list for instant table render ────────────
  // Avoids full-table attendancerecordinfo GROUP BY (was the main list bottleneck).
  // Device names are fetched only for people missing person_table names.
  router.get('/api/dtr-employee-list', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const { startDate, endDate, skipAudit } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const query = `
      SELECT DISTINCT
        ar.personID,
        p.firstName,
        p.lastName,
        p.middleName,
        u.branch,
        CASE
          WHEN p.agencyEmployeeNum IS NOT NULL THEN 'Registered'
          ELSE 'Not Registered'
        END AS registrationStatus
      FROM attendancerecord ar
      LEFT JOIN person_table p
        ON ar.personID = p.agencyEmployeeNum
      LEFT JOIN users u
        ON ar.personID = u.employeeNumber
      WHERE ar.date BETWEEN ? AND ?
      ORDER BY
        CASE WHEN p.lastName IS NULL THEN 1 ELSE 0 END,
        p.lastName  ASC,
        p.firstName ASC,
        ar.personID ASC
    `;

    db.query(query, [startDate, endDate], (err, results) => {
      if (err) return res.status(500).json({ error: err.message });

      const rows = results || [];
      const auditSkipped =
        skipAudit === '1' || skipAudit === 'true' || skipAudit === true;
      const finish = (payload) => {
        if (!auditSkipped) {
          logAudit(
            req.user,
            'Viewed DTR Employee List',
            'Daily Time Record Overall',
            `${startDate} to ${endDate}`,
            'all-users',
          );
        }
        res.json(payload);
      };

      const missingIds = [
        ...new Set(
          rows
            .filter((r) => !(r.firstName || r.lastName))
            .map((r) => String(r.personID ?? '').trim())
            .filter(Boolean),
        ),
      ];

      if (!missingIds.length) {
        return finish(rows.map((r) => ({ ...r, devicePersonName: null })));
      }

      const placeholders = missingIds.map(() => '?').join(',');
      db.query(
        `SELECT PersonID, MAX(PersonName) AS PersonName
         FROM attendancerecordinfo
         WHERE PersonID IN (${placeholders})
         GROUP BY PersonID`,
        missingIds,
        (nameErr, nameRows) => {
          if (nameErr) {
            console.warn('dtr-employee-list device names:', nameErr.message || nameErr);
            return finish(rows.map((r) => ({ ...r, devicePersonName: null })));
          }
          const nameMap = new Map();
          (nameRows || []).forEach((n) => {
            nameMap.set(String(n.PersonID), n.PersonName || null);
          });
          finish(
            rows.map((r) => ({
              ...r,
              devicePersonName: nameMap.get(String(r.personID)) || null,
            })),
          );
        },
      );
    });
  });

  // ─── OPTIMIZED: Paginated / by-employeeNumbers attendance ───────────────────
  // Prefer body.employeeNumbers (client already ranked the list) — skips CTE
  // re-rank, officialtime join, and attendancerecordinfo aggregation.
  router.post('/api/view-attendance-all-users-paged', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const {
      startDate,
      endDate,
      page = 1,
      pageSize = 30,
      skipCount = false,
      skipAudit = false,
      employeeNumbers = null,
    } = req.body;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'Start date and end date are required' });
    }

    const ids = Array.isArray(employeeNumbers)
      ? [...new Set(employeeNumbers.map((n) => String(n).trim()).filter(Boolean))]
      : [];

    if (ids.length) {
      const placeholders = ids.map(() => '?').join(',');
      const byIdsSql = `
        SELECT
          ar.personID,
          ar.date,
          DAYNAME(ar.date) AS Day,
          ar.timeIN, ar.breaktimeIN, ar.breaktimeOUT, ar.timeOUT,
          ar.specialType, ar.specialTimeIN, ar.specialTimeOUT,
          p.firstName, p.lastName, p.middleName,
          p.agencyEmployeeNum,
          CASE
            WHEN p.agencyEmployeeNum IS NOT NULL THEN 'Registered'
            ELSE 'Not Registered'
          END AS registrationStatus
        FROM attendancerecord ar
        LEFT JOIN person_table p ON ar.personID = p.agencyEmployeeNum
        WHERE ar.date BETWEEN ? AND ?
          AND ar.personID IN (${placeholders})
        ORDER BY ar.personID ASC, ar.date ASC
      `;

      return db.query(byIdsSql, [startDate, endDate, ...ids], (err, results) => {
        if (err) {
          console.error('Page query (employeeNumbers) error:', err);
          return res.status(500).json({ error: err.message });
        }
        if (!skipAudit) {
          logAudit(
            req.user,
            `Viewed DTR Records (by ids ${ids.length})`,
            'Daily Time Record Overall',
            `${startDate} to ${endDate}`,
            'all-users',
          );
        }
        res.json({
          data: results || [],
          total: ids.length,
          page: 1,
          pageSize: ids.length,
          totalPages: 1,
        });
      });
    }

    const offset = (page - 1) * pageSize;

    // Legacy offset path — no officialtime / device-name joins (loaded separately).
    const pageQuery = `
        WITH ranked_employees AS (
          SELECT DISTINCT
            ar.personID,
            p.lastName,
            p.firstName
          FROM attendancerecord ar
          LEFT JOIN person_table p ON ar.personID = p.agencyEmployeeNum
          WHERE ar.date BETWEEN ? AND ?
          ORDER BY
            CASE WHEN p.lastName IS NULL THEN 1 ELSE 0 END,
            p.lastName  ASC,
            p.firstName ASC,
            ar.personID ASC
          LIMIT ? OFFSET ?
        )
        SELECT
          ar.personID,
          ar.date,
          DAYNAME(ar.date)                AS Day,
          ar.timeIN, ar.breaktimeIN, ar.breaktimeOUT, ar.timeOUT,
          ar.specialType, ar.specialTimeIN, ar.specialTimeOUT,
          p.firstName, p.lastName, p.middleName,
          p.agencyEmployeeNum,
          CASE
            WHEN p.agencyEmployeeNum IS NOT NULL THEN 'Registered'
            ELSE 'Not Registered'
          END AS registrationStatus
        FROM ranked_employees re
        JOIN attendancerecord ar
          ON ar.personID = re.personID
        AND ar.date BETWEEN ? AND ?
        LEFT JOIN person_table p
          ON ar.personID = p.agencyEmployeeNum
        ORDER BY
          CASE WHEN p.lastName IS NULL THEN 1 ELSE 0 END,
          p.lastName  ASC,
          p.firstName ASC,
          ar.personID ASC,
          ar.date     ASC
      `;

    const runPageQuery = (total, totalPages) => {
      db.query(
        pageQuery,
        [startDate, endDate, pageSize, offset, startDate, endDate],
        (err, results) => {
          if (err) {
            console.error('Page query error:', err);
            return res.status(500).json({ error: err.message });
          }

          if (!skipAudit) {
            logAudit(
              req.user,
              `Viewed DTR Records (paged ${page}/${totalPages})`,
              'Daily Time Record Overall',
              `${startDate} to ${endDate}`,
              'all-users',
            );
          }

          res.json({ data: results, total, page, pageSize, totalPages });
        },
      );
    };

    if (skipCount) {
      return runPageQuery(null, null);
    }

    const countQuery = `
      SELECT COUNT(DISTINCT ar.personID) AS total
      FROM attendancerecord ar
      WHERE ar.date BETWEEN ? AND ?
    `;

    db.query(countQuery, [startDate, endDate], (countErr, countResult) => {
      if (countErr) {
        console.error('Count query error:', countErr);
        return res.status(500).json({ error: countErr.message });
      }

      const total = countResult[0]?.total ?? 0;
      const totalPages = Math.ceil(total / pageSize);

      if (total === 0) {
        return res.json({ data: [], total: 0, page, pageSize, totalPages: 0 });
      }

      runPageQuery(total, totalPages);
    });
  });

  // Get all attendance records for date range (original — kept for compatibility)
  router.post('/api/view-attendance-all-users', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const { startDate, endDate } = req.body;

    if (!startDate || !endDate) {
      return res
        .status(400)
        .json({ error: 'Start date and end date are required' });
    }

    const query = `
      SELECT
        ar.personID,
        ar.date,
        DAYNAME(ar.date) AS Day,
        ar.timeIN, ar.breaktimeIN, ar.breaktimeOUT, ar.timeOUT,
        ar.specialType, ar.specialTimeIN, ar.specialTimeOUT,
        p.*,
        ot.officialTimeIN,
        ot.officialTimeOUT,
        ot.officialBreaktimeIN,
        ot.officialBreaktimeOUT,
        ot.officialHonorariumTimeIN,
        ot.officialHonorariumTimeOUT,
        ot.officialServiceCreditTimeIN,
        ot.officialServiceCreditTimeOUT,
        ot.officialOverTimeIN,
        ot.officialOverTimeOUT,
        CASE 
          WHEN p.agencyEmployeeNum IS NOT NULL THEN 'Registered'
          ELSE 'Not Registered'
        END AS registrationStatus,
        ari_names.PersonName as devicePersonName
      FROM attendancerecord ar
      LEFT JOIN person_table p ON ar.personID = p.agencyEmployeeNum
      LEFT JOIN officialtime ot ON DAYNAME(ar.date) = ot.day
        AND ar.personID = ot.employeeID
        AND ar.date BETWEEN ot.startDate AND ot.endDate
      LEFT JOIN (
        SELECT PersonID, MAX(PersonName) as PersonName
        FROM attendancerecordinfo
        GROUP BY PersonID
      ) ari_names ON ar.personID = ari_names.PersonID
      WHERE ar.date BETWEEN ? AND ?
      ORDER BY 
        CASE WHEN p.lastName IS NULL THEN 1 ELSE 0 END,
        p.lastName ASC, 
        p.firstName ASC, 
        ar.personID ASC,
        ar.date ASC;
    `;

    db.query(query, [startDate, endDate], (err, results) => {
      if (err) {
        console.error('Error fetching attendance records for all users:', err);
        return res.status(500).send(err);
      }

      logAudit(
        req.user,
        `Viewed DTR Records - All Users`,
        'Daily Time Record Overall',
        `${startDate} to ${endDate}`,
        'all-users',
      );

      res.send(results);
    });
  });

  // ─── UPDATE records (Records-Only tab) ───────────────────────────────────────
  // FIX: remarks (global save reason) is now ONLY written to rows that actually
  // had field-level changes. Unchanged rows keep their existing remarks intact.
  // changedRowKeys is an optional array of "personID-date" strings sent by the
  // frontend to identify which rows were dirty. If not provided we fall back to
  // detecting changes by comparing old vs new values (safe default).
  router.put('/api/view-attendance', authenticateToken, requireAdmin, (req, res) => {
    const { records, remarks, changedRowKeys } = req.body;

    // Build a Set for O(1) lookup — frontend sends "personID-date" strings
    const changedSet = Array.isArray(changedRowKeys)
      ? new Set(changedRowKeys)
      : null;

    const updatePromises = records.map((record) => {
      const fetchQuery = `
        SELECT timeIN, breaktimeIN, breaktimeOUT, timeOUT, Day
        FROM attendancerecord
        WHERE personID = ? AND date = ?
      `;

      return new Promise((resolve, reject) => {
        db.query(fetchQuery, [record.personID, record.date], (fetchErr, existing) => {
          if (fetchErr) return reject(fetchErr);

          const old = existing[0] || {};
          const normalize = (val) => (val == null ? '' : String(val).trim());

          const FIELDS = [
            { key: 'timeIN',       label: 'Time IN'       },
            { key: 'breaktimeIN',  label: 'Breaktime IN'  },
            { key: 'breaktimeOUT', label: 'Breaktime OUT' },
            { key: 'timeOUT',      label: 'Time OUT'      },
          ];

          const changes = FIELDS
            .filter(({ key }) => normalize(old[key]) !== normalize(record[key]))
            .map(({ key, label }) => ({
              field:  key,
              label,
              before: normalize(old[key]),
              after:  normalize(record[key]),
            }));

          const hasChanged = changes.length > 0;

          // ── KEY FIX ──────────────────────────────────────────────────────────
          // Only apply the global save-remarks to rows that actually changed.
          // If the frontend supplied changedRowKeys, trust that set.
          // Otherwise fall back to comparing old vs new (hasChanged).
          const rowKey = `${record.personID}-${record.date}`;
          const rowWasChanged = changedSet ? changedSet.has(rowKey) : hasChanged;

          const remarksToWrite = rowWasChanged ? (remarks || null) : null;
          // ─────────────────────────────────────────────────────────────────────

          const diffStr = changes
            .map(({ label, before, after }) =>
              `${label}: [${before || 'empty'} → ${after || 'empty'}]`
            )
            .join(' | ');

          // autofill_remarks: use per-record value if provided, else preserve existing
          const autofillRemarks =
            record.autofill_remarks != null
              ? String(record.autofill_remarks).trim() || null
              : null;

          const modifiedBy =
            (req.user && (req.user.employeeNumber || req.user.username)) || null;

          const updateQuery = hasChanged
            ? `
            UPDATE attendancerecord
            SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ?,
                remarks = CASE WHEN ? IS NOT NULL THEN ? ELSE remarks END,
                autofill_remarks = COALESCE(?, autofill_remarks),
                manually_modified = 1,
                modified_at = NOW(),
                modified_by = ?
            WHERE personID = ? AND date = ?
          `
            : `
            UPDATE attendancerecord
            SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ?,
                remarks = CASE WHEN ? IS NOT NULL THEN ? ELSE remarks END,
                autofill_remarks = COALESCE(?, autofill_remarks)
            WHERE personID = ? AND date = ?
          `;

          // remarks written with a conditional: only overwrite when remarksToWrite is non-null
          const params = hasChanged
            ? [
                record.timeIN,
                record.breaktimeIN,
                record.breaktimeOUT,
                record.timeOUT,
                remarksToWrite,
                remarksToWrite,
                autofillRemarks,
                modifiedBy,
                record.personID,
                record.date,
              ]
            : [
                record.timeIN,
                record.breaktimeIN,
                record.breaktimeOUT,
                record.timeOUT,
                remarksToWrite,
                remarksToWrite,
                autofillRemarks,
                record.personID,
                record.date,
              ];

          db.query(updateQuery, params, (updateErr, result) => {
            if (updateErr) return reject(updateErr);

            if (hasChanged) {
              logAudit(
                req.user,
                `Updated Attendance Record | ${record.date} | ${diffStr}${remarksToWrite ? ` | Remarks: ${remarksToWrite}` : ''}${autofillRemarks ? ` | AutoFill: ${autofillRemarks}` : ''}`,
                'Attendance Modification',
                record.date,
                record.personID,
              );

  writeAdjustmentLog(db, req, {
                personID:        record.personID,
                date:            record.date,
                dayOfWeek:       old.Day || record.Day || null,
                operationType:   'UPDATE',
                remarks:         remarksToWrite,
                autofillRemarks: autofillRemarks,
                changes: changes.map(({ field, before, after }) => ({ field, before, after })),
              });
            }

            resolve(result);
          });
        });
      });
    });

    Promise.all(updatePromises)
      .then(() => {
        const personIDs = Array.isArray(records)
          ? [...new Set(records.map((r) => r.personID).filter(Boolean))]
          : [];
        if (personIDs.length > 0) {
          notifyAttendanceChanged('updated', {
            scope: 'attendancerecord',
            personIDs,
          });
        }
        res.send({ message: 'Records updated successfully.' });
      })
      .catch((err) => res.status(500).send(err));
  });

  // GET API for fetching attendance records
  router.get('/api/dtr', authenticateToken, requireEmployeeAccess((req) => req.query.personID), (req, res) => {
    const { personID, startDate, endDate } = req.query;

    if (!personID || !startDate || !endDate) {
      return res
        .status(400)
        .json({ error: 'Missing required query parameters.' });
    }

    const query = `
      SELECT
        id, date, personID, time
      FROM
        attendancerecord
      WHERE
        personID = ? AND date BETWEEN ? AND ?
    `;

    db.query(query, [personID, startDate, endDate], (err, results) => {
      if (err) {
        console.error('Error executing query:', err);
        return res.status(500).json({ error: 'Database query failed.' });
      }
      logAudit(
        req.user,
        'view',
        'attendancerecord',
        `${startDate} && ${endDate}`,
        personID,
      );
      res.json(results);
    });
  });

  // ─── Daily late/undertime on overall_attendance_record (DTR source of truth) ───
  const normalizeYmd = (value) => {
    if (value == null || value === '') return '';
    const s = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    return s.split('T')[0] || '';
  };

  const parseDailyLateUndertimeJson = (raw) => {
    if (raw == null || raw === '') return {};
    try {
      const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!Array.isArray(arr)) return {};
      const byDate = {};
      arr.forEach((r) => {
        const d = normalizeYmd(r.date);
        if (!d) return;
        byDate[d] = {
          lateTotal: r.lateTotal || '00:00:00',
          undertimeTotal: r.undertimeTotal || '00:00:00',
        };
        // Lets the client tell values saved under an older formula version.
        const hash = String(r.inputHash || '').trim();
        if (hash) byDate[d].inputHash = hash;
      });
      return byDate;
    } catch {
      return {};
    }
  };

  const serializeDailyLateRows = (rows) => {
    const list = Array.isArray(rows) ? rows : [];
    return JSON.stringify(
      list.map((r) => {
        const row = {
          date: normalizeYmd(r.date),
          lateTotal: String(r.lateTotal || '00:00:00').trim(),
          undertimeTotal: String(r.undertimeTotal || '00:00:00').trim(),
        };
        const hash = String(r.inputHash || '').trim();
        if (hash) row.inputHash = hash;
        return row;
      }).filter((r) => r.date),
    );
  };

  const serializeHalfDayReview = (raw) => {
    if (raw == null) return null;
    if (typeof raw === 'string') {
      const t = raw.trim();
      if (!t) return null;
      try {
        JSON.parse(t);
        return t;
      } catch {
        return null;
      }
    }
    if (!Array.isArray(raw)) return null;
    return JSON.stringify(raw);
  };

  const findOverallByExactPeriod = (personID, startDate, endDate) =>
    new Promise((resolve, reject) => {
      db.query(
        `SELECT id FROM overall_attendance_record
        WHERE personID = ? AND startDate = ? AND endDate = ? LIMIT 1`,
        [String(personID), normalizeYmd(startDate), normalizeYmd(endDate)],
        (err, rows) => {
          if (err) reject(err);
          else resolve(rows?.[0]?.id ?? null);
        },
      );
    });

  // ── Audit for the daily late/undertime save ─────────────────────────────────
  const COMPUTATION_TYPE_LABELS = {
    NON_TEACHING: 'Non-Academic (Non-Teaching)',
    FACULTY_30HRS: 'Academic – Faculty 30 hrs',
    DESIGNATED_40HRS: 'Academic – Faculty Designated (40 hrs)',
  };
  const computationTypeLabel = (t) => (t ? COMPUTATION_TYPE_LABELS[t] || String(t) : null);

  const durationToSec = (v) => {
    const m = String(v || '').trim().match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
    return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0) : 0;
  };
  const secToHhMm = (sec) =>
    `${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}`;

  /** Totals of a daily late/undertime list (array or stored JSON). */
  const summarizeDailyLate = (rowsOrJson) => {
    let list = rowsOrJson;
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch { list = []; }
    }
    if (!Array.isArray(list)) list = [];
    let late = 0;
    let under = 0;
    let days = 0;
    list.forEach((r) => {
      const l = durationToSec(r?.lateTotal);
      const u = durationToSec(r?.undertimeTotal);
      late += l;
      under += u;
      if (l + u > 0) days += 1;
    });
    return { late: secToHhMm(late), undertime: secToHhMm(under), days };
  };

  const countHalfDays = (v) =>
    String(v || '').split(',').map((s) => s.trim()).filter(Boolean).length;

  /**
   * One entry per save that changed something — which computation (Non-Academic,
   * Academic 30 hrs / 40 hrs) was saved, what it replaced, and the totals.
   * Saves that change nothing (the modules re-save on every load) are not logged.
   */
  const logDailyLateSave = (req, { pid, sd, ed, before, modType, rows, halfDates }) => {
    // Why the module re-saved (e.g. "turned on the 1:00 missing-break charge"); plain text only
    const reason = String(req.body?.auditReason || '').replace(/[^\w\s:().,'/-]/g, '').trim().slice(0, 120);
    const after = summarizeDailyLate(rows);
    const prev = before ? summarizeDailyLate(before.daily_late_undertime) : null;
    const typeBefore = before?.computation_module_type || null;
    const halfAfter = halfDates != null ? countHalfDays(halfDates) : (before ? countHalfDays(before.halfDayDates) : 0);
    const halfBefore = before ? countHalfDays(before.halfDayDates) : null;

    const changes = [];
    const add = (field, label, oldV, newV) => {
      if (String(oldV ?? '') !== String(newV ?? '')) changes.push({ field, label, old: oldV ?? null, new: newV ?? null });
    };
    add('computation_module_type', 'Computation', computationTypeLabel(typeBefore), computationTypeLabel(modType));
    add('late_total', 'Total late', prev?.late, after.late);
    add('undertime_total', 'Total undertime', prev?.undertime, after.undertime);
    add('days_with_deduction', 'Days with late / undertime', prev?.days, after.days);
    add('half_days', 'Approved half days', halfBefore, halfAfter);
    if (before && changes.length === 0) return; // re-save of the same result

    const periodText = new Date(`${sd}T00:00:00Z`).toLocaleDateString('en-US', {
      month: 'long', year: 'numeric', timeZone: 'UTC',
    });
    const typeText = computationTypeLabel(modType) || 'unknown computation';
    let description;
    if (!before) {
      description = `Saved the ${typeText} late/undertime computation for ${periodText}`;
    } else if (typeBefore && modType && typeBefore !== modType) {
      description =
        `Changed the late/undertime computation for ${periodText} from ` +
        `${computationTypeLabel(typeBefore)} to ${typeText}`;
    } else {
      description = `Updated the ${typeText} late/undertime computation for ${periodText}`;
    }
    if (reason) description += ` after the user ${reason}`;

    logAudit(
      req.user,
      before ? 'Updated late/undertime computation' : 'Created late/undertime computation',
      'Overall Attendance Record',
      `${sd} to ${ed}`,
      pid,
      {
        operation: before ? 'update' : 'create',
        description,
        computation_module_type: modType,
        period_start: sd,
        period_end: ed,
        changes,
      },
    );
  };

  /**
   * Attendance summary (overall_attendance_record) save → one entry that says
   * which computation it came from:
   *   "Saved the February 2026 attendance summary from the Non-Academic (Non-Teaching) computation"
   * Computation codes are shown as names in Changes too.
   */
  const logOverallSummarySave = (req, { operation, before, after, sd, ed, pid, modType, remark }) => {
    const withLabel = (row) =>
      row && row.computation_module_type != null
        ? { ...row, computation_module_type: computationTypeLabel(row.computation_module_type) }
        : row;
    const periodText = sd
      ? new Date(`${String(sd).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', {
        month: 'long', year: 'numeric', timeZone: 'UTC',
      })
      : 'this period';
    const typeText = computationTypeLabel(modType || before?.computation_module_type);
    let description;
    if (remark) description = `Edited the ${periodText} attendance summary`;
    else if (operation === 'create') {
      description = `Created the ${periodText} attendance summary${typeText ? ` from the ${typeText} computation` : ''}`;
    } else {
      description = `Saved the ${periodText} attendance summary${typeText ? ` from the ${typeText} computation` : ''}`;
    }
    logAudit(
      req.user,
      operation === 'create' ? 'Created attendance summary' : 'Updated attendance summary',
      'Attendance Summary',
      `${sd} to ${ed}`,
      pid,
      auditDiff(operation, withLabel(before), withLabel(after), {
        labels: OVERALL_AUDIT_LABELS,
        extra: {
          description,
          computation_module_type: modType || null,
          ...(remark ? { remarks: remark } : {}),
          period_start: sd,
          period_end: ed,
        },
      }),
    );
  };

  // Upsert daily late/undertime when attendance module loads (no full save required)
  router.put(
    '/api/overall_attendance_record/daily-late-undertime',
    authenticateToken, requireEmployeeAccess((req) => req.body.personID, { write: true }),
    async (req, res) => {
      const {
        personID,
        startDate,
        endDate,
        moduleType,
        rows,
        halfDayDates,
        half_day_review,
      } = req.body;

      if (!personID || !startDate || !endDate || !Array.isArray(rows)) {
        return res.status(400).json({
          error: 'personID, startDate, endDate, and rows array are required',
        });
      }

      const pid = String(personID).trim();
      const sd = normalizeYmd(startDate);
      const ed = normalizeYmd(endDate);
      const json = serializeDailyLateRows(rows);
      const halfDates =
        halfDayDates != null && String(halfDayDates).trim() !== ''
          ? String(halfDayDates).trim()
          : null;
      const modType = moduleType ? String(moduleType) : null;
      const reviewJson = serializeHalfDayReview(half_day_review);

      try {
        const existingId = await findOverallByExactPeriod(pid, sd, ed);
        if (existingId) {
          // Current values, so the audit entry shows what this save replaced
          const before = await new Promise((resolve) => {
            db.query(
              `SELECT daily_late_undertime, computation_module_type, halfDayDates
                 FROM overall_attendance_record WHERE id = ? LIMIT 1`,
              [existingId],
              (err, found) => resolve(err ? null : found?.[0] || null),
            );
          });
          await new Promise((resolve, reject) => {
            db.query(
              `UPDATE overall_attendance_record SET
                daily_late_undertime = ?,
                computation_module_type = ?,
                halfDayDates = COALESCE(?, halfDayDates),
                half_day_review = COALESCE(?, half_day_review)
              WHERE id = ?`,
              [json, modType, halfDates, reviewJson, existingId],
              (err, result) => {
                if (err) reject(err);
                else resolve(result);
              },
            );
          });
          logDailyLateSave(req, {
            pid, sd, ed, before: before || {}, modType, rows, halfDates,
          });
          notifyAttendanceChanged('overall-daily-late-updated', {
            scope: 'overall_attendance_record',
            personID: pid,
            startDate: sd,
            endDate: ed,
          });
          return res.json({ ok: true, id: existingId, created: false });
        }

        // Don't create a row for an ID that isn't a real employee (e.g. a name
        // typed into the module's search box and submitted as the number).
        const knownEmployee = await new Promise((resolve, reject) => {
          db.query(
            'SELECT 1 FROM users WHERE employeeNumber = ? LIMIT 1',
            [pid],
            (err, rows) => (err ? reject(err) : resolve(rows.length > 0)),
          );
        });
        if (!knownEmployee) {
          return res.json({ ok: true, id: null, created: false, skipped: 'unknown-employee' });
        }

        const insertResult = await new Promise((resolve, reject) => {
          db.query(
            `INSERT INTO overall_attendance_record (
              personID, startDate, endDate,
              daily_late_undertime, computation_module_type, halfDayDates, half_day_review
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            // halfDayDates is NOT NULL in overall_attendance_record
            [pid, sd, ed, json, modType, halfDates ?? '', reviewJson],
            (err, result) => {
              if (err) reject(err);
              else resolve(result);
            },
          );
        });
        logDailyLateSave(req, { pid, sd, ed, before: null, modType, rows, halfDates });
        notifyAttendanceChanged('overall-daily-late-created', {
          scope: 'overall_attendance_record',
          personID: pid,
          startDate: sd,
          endDate: ed,
        });
        return res.json({
          ok: true,
          id: insertResult.insertId,
          created: true,
        });
      } catch (err) {
        console.error('daily-late-undertime upsert error:', err);
        return res.status(500).json({ error: err.message });
      }
    },
  );

  const DAILY_LATE_BATCH_CHUNK = 150;

  router.post(
    '/api/overall_attendance_record/daily-late-undertime/batch',
    authenticateToken, requireEmployeeAccess((req) => req.body.employeeNumbers),
    (req, res) => {
      const { startDate, endDate, employeeNumbers } = req.body;
      const sd = normalizeYmd(startDate);
      const ed = normalizeYmd(endDate);
      if (!sd || !ed) {
        return res.status(400).json({ error: 'startDate and endDate are required' });
      }

      const ids = Array.isArray(employeeNumbers)
        ? [...new Set(employeeNumbers.map((n) => String(n).trim()).filter(Boolean))]
        : [];

      if (ids.length === 0) {
        return res.json({ periodStart: sd, periodEnd: ed, byEmployee: {}, halfDayDatesByEmployee: {} });
      }

      const byEmployee = {};
      const halfDayDatesByEmployee = {};
      const metaByEmployee = {};
      ids.forEach((id) => {
        byEmployee[id] = {};
      });

      const chunks = [];
      for (let i = 0; i < ids.length; i += DAILY_LATE_BATCH_CHUNK) {
        chunks.push(ids.slice(i, i + DAILY_LATE_BATCH_CHUNK));
      }

      const runChunk = (chunk) =>
        new Promise((resolve, reject) => {
          const placeholders = chunk.map(() => '?').join(',');
          // Match the single-employee GET: any summary overlapping the period
          // counts (e.g. quincena rows inside a month), not only an exact match.
          // Exact-period rows sort last so their values win on overlap.
          // summarySaved: the row has totals from "Save to Summary". Rows created only
          // by the daily late/undertime upsert (module search) have none of them.
          db.query(
            `SELECT personID, daily_late_undertime, halfDayDates, half_day_review, computation_module_type,
              (COALESCE(
                overallRenderedOfficialTime, overallRenderedOfficialTimeTardiness,
                totalRenderedTimeMorning, totalRenderedTimeMorningTardiness,
                totalRenderedTimeAfternoon, totalRenderedTimeAfternoonTardiness,
                totalRenderedHonorarium, totalRenderedServiceCredit, totalRenderedOvertime
              ) IS NOT NULL) AS summarySaved
            FROM overall_attendance_record
            WHERE startDate <= ? AND endDate >= ?
              AND personID IN (${placeholders})
            ORDER BY (startDate = ? AND endDate = ?) ASC`,
            [ed, sd, ...chunk, sd, ed],
            (err, rows) => {
              if (err) return reject(err);
              (rows || []).forEach((r) => {
                const emp = String(r.personID).trim();
                if (!emp || !byEmployee[emp]) return;
                const daily = parseDailyLateUndertimeJson(r.daily_late_undertime);
                Object.entries(daily).forEach(([d, v]) => {
                  if (d >= sd && d <= ed) byEmployee[emp][d] = v;
                });
                if (r.halfDayDates) {
                  halfDayDatesByEmployee[emp] = halfDayDatesByEmployee[emp]
                    ? `${halfDayDatesByEmployee[emp]},${r.halfDayDates}`
                    : String(r.halfDayDates);
                }
                const prevMeta = metaByEmployee[emp] || {};
                metaByEmployee[emp] = {
                  half_day_review: r.half_day_review ?? prevMeta.half_day_review,
                  computation_module_type:
                    r.computation_module_type || prevMeta.computation_module_type,
                  summarySaved: Boolean(prevMeta.summarySaved) || Boolean(r.summarySaved),
                };
              });
              resolve();
            },
          );
        });

      Promise.all(chunks.map(runChunk))
        .then(() =>
          res.json({
            periodStart: sd,
            periodEnd: ed,
            byEmployee,
            halfDayDatesByEmployee,
            metaByEmployee,
          }),
        )
        .catch((err) => {
          console.error('daily-late-undertime batch error:', err);
          res.status(500).json({ error: err.message });
        });
    },
  );

  // Insert overall attendance record (upsert by exact person+period)
  router.post('/api/overall_attendance', authenticateToken, requireAdmin, async (req, res) => {
    const {
      personID,
      startDate,
      endDate,
      totalRenderedTimeMorning,
      totalRenderedTimeMorningTardiness,
      totalRenderedTimeAfternoon,
      totalRenderedTimeAfternoonTardiness,
      totalRenderedHonorarium,
      totalRenderedHonorariumTardiness,
      totalRenderedServiceCredit,
      totalRenderedServiceCreditTardiness,
      totalRenderedOvertime,
      totalRenderedOvertimeTardiness,
      overallRenderedOfficialTime,
      overallRenderedOfficialTimeTardiness,
      overallTotalOfficialSchedule,
      absentDays,
      halfDays,
      absentTime,
      halfDayShortfallTime,
      lateTotalTime,
      absentDates,
      halfDayDates,
      daily_late_undertime,
      computation_module_type,
      half_day_review,
    } = req.body;

    const dailyJson =
      daily_late_undertime != null
        ? typeof daily_late_undertime === 'string'
          ? daily_late_undertime
          : serializeDailyLateRows(daily_late_undertime)
        : null;
    const reviewJson = serializeHalfDayReview(half_day_review);

    try {
      const pid = String(personID ?? '').trim();
      const sd = normalizeYmd(startDate);
      const ed = normalizeYmd(endDate);
      if (!pid || !sd || !ed) {
        return res.status(400).json({ message: 'personID, startDate, and endDate are required' });
      }

      const existingId = await findOverallByExactPeriod(pid, sd, ed);
      const overallAfter = Object.fromEntries(
        OVERALL_AUDIT_FIELDS.filter((f) => f !== 'edit_remarks').map((f) => [f, req.body[f] ?? null]),
      );
      if (existingId) {
        const overallBefore = await fetchAuditRow('overall_attendance_record', existingId);
        await new Promise((resolve, reject) => {
          db.query(
            `UPDATE overall_attendance_record SET
              totalRenderedTimeMorning = ?,
              totalRenderedTimeMorningTardiness = ?,
              totalRenderedTimeAfternoon = ?,
              totalRenderedTimeAfternoonTardiness = ?,
              totalRenderedHonorarium = ?,
              totalRenderedHonorariumTardiness = ?,
              totalRenderedServiceCredit = ?,
              totalRenderedServiceCreditTardiness = ?,
              totalRenderedOvertime = ?,
              totalRenderedOvertimeTardiness = ?,
              overallRenderedOfficialTime = ?,
              overallRenderedOfficialTimeTardiness = ?,
              overallTotalOfficialSchedule = ?,
              absentDays = ?,
              halfDays = ?,
              absentTime = ?,
              halfDayShortfallTime = ?,
              lateTotalTime = ?,
              absentDates = ?,
              halfDayDates = ?,
              daily_late_undertime = ?,
              computation_module_type = ?,
              half_day_review = ?
            WHERE id = ?`,
            [
              totalRenderedTimeMorning ?? null,
              totalRenderedTimeMorningTardiness ?? null,
              totalRenderedTimeAfternoon ?? null,
              totalRenderedTimeAfternoonTardiness ?? null,
              totalRenderedHonorarium ?? null,
              totalRenderedHonorariumTardiness ?? null,
              totalRenderedServiceCredit ?? null,
              totalRenderedServiceCreditTardiness ?? null,
              totalRenderedOvertime ?? null,
              totalRenderedOvertimeTardiness ?? null,
              overallRenderedOfficialTime ?? null,
              overallRenderedOfficialTimeTardiness ?? null,
              overallTotalOfficialSchedule ?? null,
              absentDays ?? null,
              halfDays ?? null,
              absentTime ?? null,
              halfDayShortfallTime ?? null,
              lateTotalTime ?? null,
              absentDates ?? null,
              halfDayDates ?? null,
              dailyJson,
              computation_module_type ?? null,
              reviewJson,
              existingId,
            ],
            (error, results) => {
              if (error) reject(error);
              else resolve(results);
            },
          );
        });

        logOverallSummarySave(req, {
          operation: 'update',
          before: overallBefore,
          after: overallAfter,
          sd, ed, pid,
          modType: computation_module_type,
        });
        notifyAttendanceChanged('overall-updated', {
          scope: 'overall_attendance_record',
          personID: pid,
          startDate: sd,
          endDate: ed,
        });
        return res.status(200).json({
          message: 'Attendance record updated successfully',
          id: existingId,
          updated: true,
        });
      }

      const insertResult = await new Promise((resolve, reject) => {
        db.query(
          `INSERT INTO overall_attendance_record (
            personID, startDate, endDate,
            totalRenderedTimeMorning, totalRenderedTimeMorningTardiness,
            totalRenderedTimeAfternoon, totalRenderedTimeAfternoonTardiness,
            totalRenderedHonorarium, totalRenderedHonorariumTardiness,
            totalRenderedServiceCredit, totalRenderedServiceCreditTardiness,
            totalRenderedOvertime, totalRenderedOvertimeTardiness,
            overallRenderedOfficialTime, overallRenderedOfficialTimeTardiness,
            overallTotalOfficialSchedule,
            absentDays, halfDays,
            absentTime, halfDayShortfallTime,
            lateTotalTime,
            absentDates, halfDayDates,
            daily_late_undertime, computation_module_type, half_day_review
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            pid,
            sd,
            ed,
            totalRenderedTimeMorning ?? null,
            totalRenderedTimeMorningTardiness ?? null,
            totalRenderedTimeAfternoon ?? null,
            totalRenderedTimeAfternoonTardiness ?? null,
            totalRenderedHonorarium ?? null,
            totalRenderedHonorariumTardiness ?? null,
            totalRenderedServiceCredit ?? null,
            totalRenderedServiceCreditTardiness ?? null,
            totalRenderedOvertime ?? null,
            totalRenderedOvertimeTardiness ?? null,
            overallRenderedOfficialTime ?? null,
            overallRenderedOfficialTimeTardiness ?? null,
            overallTotalOfficialSchedule ?? null,
            absentDays ?? null,
            halfDays ?? null,
            absentTime ?? null,
            halfDayShortfallTime ?? null,
            lateTotalTime ?? null,
            absentDates ?? null,
            halfDayDates ?? '',
            dailyJson,
            computation_module_type ?? null,
            reviewJson,
          ],
          (error, results) => {
            if (error) reject(error);
            else resolve(results);
          },
        );
      });

      logOverallSummarySave(req, {
        operation: 'create',
        before: null,
        after: overallAfter,
        sd, ed, pid,
        modType: computation_module_type,
      });
      notifyAttendanceChanged('overall-created', {
        scope: 'overall_attendance_record',
        personID: pid,
        startDate: sd,
        endDate: ed,
      });
      return res.status(201).json({
        message: 'Attendance record saved successfully',
        id: insertResult.insertId,
        created: true,
      });
    } catch (error) {
      console.error('Error saving overall attendance record:', error);
      return res.status(500).json({ message: 'Database error', error });
    }
  });

  // Fetch overall attendance record
  router.get('/api/overall_attendance_record', authenticateToken, requireEmployeeAccess((req) => req.query.personID), (req, res) => {
    const { personID, startDate, endDate } = req.query;

    const query = `
      SELECT
        overall_attendance_record.*,
        department_assignment.code
      FROM
        overall_attendance_record
      LEFT JOIN
        department_assignment
      ON
        department_assignment.employeeNumber = overall_attendance_record.personID
      WHERE
        overall_attendance_record.personID = ?
        AND overall_attendance_record.startDate <= ?
        AND overall_attendance_record.endDate >= ?
    `;

    db.query(query, [personID, endDate, startDate], (error, results) => {
      if (error) {
        console.error('Error Fetching data:', error);
        return res.status(500).json({ message: 'Database error', error });
      }
      res.status(200).json({
        message: 'Overall attendance record fetched successfully',
        data: results,
      });
    });
  });

  // ─── Bulk fetch: every summary overlapping a period ────────────────────────
  //
  // The single-employee GET above requires personID, which forces the UI to
  // be driven one person at a time. This returns every summary whose period
  // overlaps [startDate, endDate] in one round trip so Attendance Summary can
  // list a whole department / month and filter client-side.
  //
  // Visibility matches /officialtime/month-coverage: admins see everyone,
  // supervisors see only their own departments. The department / person_table
  // joins are pre-aggregated so a person with several assignment rows still
  // yields exactly one row per summary record.
  router.get(
    '/api/overall_attendance_record/bulk',
    authenticateToken, requireSupervisorModuleAccess(),
    (req, res) => {
      const startDate = normalizeYmd(req.query.startDate);
      const endDate = normalizeYmd(req.query.endDate);
      if (!startDate || !endDate) {
        return res
          .status(400)
          .json({ message: 'startDate and endDate are required.' });
      }
      if (startDate > endDate) {
        return res
          .status(400)
          .json({ message: 'startDate must be on or before endDate.' });
      }

      const personFilter = String(req.query.personID ?? '').trim();
      // Accepts either a department code or its description, because the roster
      // that feeds the picker exposes the human-readable name (month-coverage
      // returns department_table.description).
      const departmentFilter = String(req.query.department ?? '').trim();

      const query = `
        SELECT
          oar.*,
          da.code AS code,
          dt.description AS departmentName,
          pt.firstName,
          pt.middleName,
          pt.lastName,
          pt.nameExtension
        FROM
          overall_attendance_record oar
        LEFT JOIN (
          SELECT employeeNumber, MAX(code) AS code
          FROM department_assignment
          WHERE employeeNumber IS NOT NULL AND employeeNumber != ''
          GROUP BY employeeNumber
        ) da
          ON da.employeeNumber = oar.personID
        LEFT JOIN department_table dt
          ON dt.code = da.code
        LEFT JOIN (
          SELECT
            agencyEmployeeNum,
            MAX(firstName)      AS firstName,
            MAX(middleName)     AS middleName,
            MAX(lastName)       AS lastName,
            MAX(nameExtension)  AS nameExtension
          FROM person_table
          WHERE agencyEmployeeNum IS NOT NULL AND agencyEmployeeNum != ''
          GROUP BY agencyEmployeeNum
        ) pt
          ON pt.agencyEmployeeNum = oar.personID
        WHERE
          oar.startDate <= ?
          AND oar.endDate >= ?
          AND (? = '' OR oar.personID = ?)
          AND (? = '' OR da.code = ? OR dt.description = ?)
          AND (
            EXISTS (
              SELECT 1
              FROM users currentUser
              WHERE currentUser.employeeNumber = ?
                AND LOWER(currentUser.role) IN (
                  'superadmin',
                  'technical',
                  'administrator',
                  'admin'
                )
            )
            OR
            EXISTS (
              SELECT 1
              FROM supervisor_assignment sa
              JOIN department_assignment supervisorScope
                ON supervisorScope.employeeNumber = oar.personID
              WHERE sa.supervisorEmployeeNumber = ?
                AND (sa.departmentCode = supervisorScope.code
                  OR sa.departmentCode = supervisorScope.designatedOfficeCode)
            )
          )
        ORDER BY
          oar.personID ASC,
          oar.endDate DESC
        LIMIT 2000
      `;

      const loggedInEmployeeNumber =
        req.user?.employeeNumber || req.user?.username || '';

      db.query(
        query,
        [
          endDate,
          startDate,
          personFilter,
          personFilter,
          departmentFilter,
          departmentFilter,
          departmentFilter,
          loggedInEmployeeNumber,
          loggedInEmployeeNumber,
        ],
        (error, results) => {
          if (error) {
            console.error('Error fetching bulk overall attendance records:', error);
            return res.status(500).json({ message: 'Database error', error });
          }
          res.status(200).json({
            message: 'Overall attendance records fetched successfully',
            data: results || [],
          });
        },
      );
    },
  );

  // List absent dates across employees (for Absences Report)
  router.get('/api/overall_attendance_absences', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const { from, to, limitDays } = req.query;

    const windowDays = Number(limitDays) > 0 ? Math.min(Number(limitDays), 366) : 120;

    const query = `
      SELECT
        oar.personID,
        oar.startDate,
        oar.endDate,
        oar.absentDates,
        da.code AS department
      FROM overall_attendance_record oar
      LEFT JOIN department_assignment da
        ON da.employeeNumber = oar.personID
      WHERE oar.absentDates IS NOT NULL
        AND TRIM(oar.absentDates) <> ''
        AND (
          (? IS NOT NULL AND ? IS NOT NULL AND oar.startDate <= ? AND oar.endDate >= ?)
          OR
          (? IS NULL OR ? IS NULL)
        )
      ORDER BY oar.endDate DESC
    `;

    const toMysqlDateOnly = (d) => {
      if (!d) return null;
      const s = String(d).trim();
      const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
      return m ? m[1] : null;
    };
    const fromDateOnly = toMysqlDateOnly(from);
    const toDateOnly = toMysqlDateOnly(to);

    db.query(
      query,
      [
        fromDateOnly,
        toDateOnly,
        toDateOnly,
        fromDateOnly,
        fromDateOnly,
        toDateOnly,
      ],
      (error, results) => {
        if (error) {
          console.error('Error Fetching overall attendance absences:', error);
          return res.status(500).json({ message: 'Database error', error });
        }

        const today = new Date();
        const cutoff = new Date(today);
        cutoff.setDate(today.getDate() - windowDays);

        const inWindow = (dateStr) => {
          const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
          if (!m) return false;
          const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
          if (Number.isNaN(dt.getTime())) return false;
          if (fromDateOnly && dt < new Date(fromDateOnly)) return false;
          if (toDateOnly && dt > new Date(toDateOnly)) return false;
          if (!fromDateOnly && !toDateOnly && dt < cutoff) return false;
          return true;
        };

        const absences = [];
        for (const row of Array.isArray(results) ? results : []) {
          const personID = row.personID;
          const dept = row.department || row.code || '—';
          const raw = String(row.absentDates || '');
          const dateMatches = raw.match(/\d{4}-\d{2}-\d{2}/g) || [];
          for (const d of dateMatches) {
            if (!inWindow(d)) continue;
            absences.push({
              employeeNumber: String(personID || ''),
              department: dept,
              date: d,
              source: 'overall_attendance_record',
            });
          }
        }

        const seen = new Set();
        const unique = [];
        for (const a of absences) {
          const k = `${a.employeeNumber}|${a.date}`;
          if (seen.has(k)) continue;
          seen.add(k);
          unique.push(a);
        }

        res.status(200).json({
          message: 'Overall attendance absences fetched successfully',
          data: unique,
        });
      },
    );
  });

  // Update overall attendance record
  router.put(
    '/api/overall_attendance_record/:id',
    authenticateToken, requireAdmin,
    async (req, res) => {
      const overallBefore = await fetchAuditRow('overall_attendance_record', req.params.id);
      const {
        personID, startDate, endDate,
        totalRenderedTimeMorning, totalRenderedTimeMorningTardiness,
        totalRenderedTimeAfternoon, totalRenderedTimeAfternoonTardiness,
        totalRenderedHonorarium, totalRenderedHonorariumTardiness,
        totalRenderedServiceCredit, totalRenderedServiceCreditTardiness,
        totalRenderedOvertime, totalRenderedOvertimeTardiness,
        overallRenderedOfficialTime,
        overallTotalOfficialSchedule,
        absentDays,
        halfDays,
        absentTime,
        halfDayShortfallTime,
        lateTotalTime,
        absentDates,
        halfDayDates,
        daily_late_undertime,
        computation_module_type,
        half_day_review,
        editRemarks,
      } = req.body;
      let { overallRenderedOfficialTimeTardiness } = req.body;

      const { id } = req.params;
      // Only Attendance Summary's manual Edit sends a remark; module re-saves leave the last one in place.
      const remark = String(editRemarks ?? '').trim().slice(0, 1000) || null;
      const editorNumber = remark ? (req.user?.employeeNumber || null) : null;

      // Manual Edit: Total Tardiness is always Late + Absent + Half-day shortfall, so Earnings
      // (which reads Late) can never disagree with the saved total. Module re-saves are untouched.
      if (remark) {
        const toSec = (v) => {
          const m = String(v ?? '').trim().match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/);
          return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0) : 0;
        };
        const total = toSec(lateTotalTime) + toSec(absentTime) + toSec(halfDayShortfallTime);
        const pad = (n) => String(n).padStart(2, '0');
        overallRenderedOfficialTimeTardiness =
          `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
        req.body.overallRenderedOfficialTimeTardiness = overallRenderedOfficialTimeTardiness;
      }

      const dailyJson =
        daily_late_undertime != null
          ? typeof daily_late_undertime === 'string'
            ? daily_late_undertime
            : serializeDailyLateRows(daily_late_undertime)
          : null;
      const reviewJson = serializeHalfDayReview(half_day_review);

      const checkQuery = `SELECT * FROM overall_attendance_record WHERE personID = ? AND startDate = ? AND endDate = ? AND id != ?`;

      db.query(
        checkQuery,
        [personID, startDate, endDate, id],
        (checkError, checkResults) => {
          if (checkError) {
            return res.status(500).json({
              message: 'Database error while checking for duplicates',
              error: checkError,
            });
          }

          if (checkResults.length > 0) {
            return res.status(400).json({
              message: 'Duplicate record found with the same personID, startDate, and endDate',
              conflictingIds: checkResults.map((r) => r.id),
            });
          }

          const query = `
        UPDATE overall_attendance_record SET
        personID = ?, startDate = ?, endDate = ?,
        totalRenderedTimeMorning = ?, totalRenderedTimeMorningTardiness = ?,
        totalRenderedTimeAfternoon = ?, totalRenderedTimeAfternoonTardiness = ?,
        totalRenderedHonorarium = ?, totalRenderedHonorariumTardiness = ?,
        totalRenderedServiceCredit = ?, totalRenderedServiceCreditTardiness = ?,
        totalRenderedOvertime = ?, totalRenderedOvertimeTardiness = ?,
        overallRenderedOfficialTime = ?, overallRenderedOfficialTimeTardiness = ?,
        overallTotalOfficialSchedule = ?,
        absentDays = ?, halfDays = ?,
        absentTime = ?, halfDayShortfallTime = ?,
        lateTotalTime = ?,
        absentDates = ?, halfDayDates = ?,
        daily_late_undertime = COALESCE(?, daily_late_undertime),
        computation_module_type = COALESCE(?, computation_module_type),
        half_day_review = COALESCE(?, half_day_review),
        edit_remarks = COALESCE(?, edit_remarks),
        edited_by = IF(? IS NULL, edited_by, ?),
        edited_at = IF(? IS NULL, edited_at, NOW())
        WHERE id = ?
      `;

          db.query(
            query,
            [
              personID, startDate, endDate,
              totalRenderedTimeMorning, totalRenderedTimeMorningTardiness,
              totalRenderedTimeAfternoon, totalRenderedTimeAfternoonTardiness,
              totalRenderedHonorarium, totalRenderedHonorariumTardiness,
              totalRenderedServiceCredit, totalRenderedServiceCreditTardiness,
              totalRenderedOvertime, totalRenderedOvertimeTardiness,
              overallRenderedOfficialTime, overallRenderedOfficialTimeTardiness,
              overallTotalOfficialSchedule,
              absentDays ?? null,
              halfDays ?? null,
              absentTime ?? null,
              halfDayShortfallTime ?? null,
              lateTotalTime ?? null,
              absentDates ?? null,
              halfDayDates ?? null,
              dailyJson,
              computation_module_type ?? null,
              reviewJson,
              remark,
              remark, editorNumber,
              remark,
              id,
            ],
            (error, results) => {
              if (error) {
                console.error(error);
                return res.status(500).json({ message: 'Database error', error });
              }
              // Module saves (no remark) and Attendance Summary's manual Edit (remark)
              logOverallSummarySave(req, {
                operation: 'update',
                before: overallBefore,
                after: Object.fromEntries(
                  OVERALL_AUDIT_FIELDS.filter((f) => f !== 'edit_remarks' && f in req.body).map((f) => [f, req.body[f] ?? null]),
                ),
                sd: normalizeYmd(startDate),
                ed: normalizeYmd(endDate),
                pid: personID,
                modType: computation_module_type,
                remark,
              });
              notifyAttendanceChanged('overall-updated', {
                scope: 'overall_attendance_record',
                id, personID, startDate, endDate,
              });
              res.status(200).json({ message: 'Record updated successfully', data: results });
            },
          );
        },
      );
    },
  );

  // Delete overall attendance record
  router.delete(
    '/api/overall_attendance_record/:id/:personID',
    authenticateToken, requireAdmin,
    async (req, res) => {
      const { id, personID } = req.params;
      const remark = String(req.body?.remarks ?? req.query?.remarks ?? '').trim().slice(0, 1000);
      if (!remark) {
        return res.status(400).send({ message: 'Remarks are required to delete an attendance summary' });
      }
      const overallBefore = await fetchAuditRow('overall_attendance_record', id);

      const query = `DELETE FROM overall_attendance_record WHERE id = ? AND personID = ?`;

      db.query(query, [id, personID], (err, result) => {
        if (err) {
          console.error('Error deleting attendance entry:', err);
          return res.status(500).send({ message: 'Internal Server Error' });
        }

        if (result.affectedRows === 0) {
          return res.status(404).send({
            message: 'Attendance record not found or personID mismatch',
          });
        }
        logAudit(
          req.user,
          'Deleted attendance summary',
          'Attendance Summary',
          id,
          personID,
          auditDiff(
            'delete',
            overallBefore &&
              Object.fromEntries(
                ['startDate', 'endDate', ...OVERALL_AUDIT_FIELDS].map((f) => [f, overallBefore[f] ?? null]),
              ),
            null,
            {
              labels: { startDate: 'Period start', endDate: 'Period end', ...OVERALL_AUDIT_LABELS },
              extra: {
                description: 'Deleted an attendance summary',
                remarks: remark,
                period_start: overallBefore?.startDate ?? null,
                period_end: overallBefore?.endDate ?? null,
              },
            },
          ),
        );
        notifyAttendanceChanged('overall-deleted', {
          scope: 'overall_attendance_record',
          id, personID,
        });
        res.status(200).send({ message: 'Attendance entry deleted' });
      });
    },
  );

  // fetch audit logs
  router.get('/api/audit-log', authenticateToken, requireAdmin, (req, res) => {
    const sql = `SELECT * FROM audit_log ORDER BY timestamp DESC`;
    db.query(sql, (err, results) => {
      if (err)
        return res.status(500).json({ error: 'Error fetching audit logs' });
      res.json(results);
    });
  });

  // GET TIME IN TIME OUT FOR PERIOD
  router.post('/api/attendance-records', authenticateToken, requireEmployeeAccess((req) => req.body.personID), (req, res) => {
    const { personID, startDate, endDate } = req.body;

    if (!personID || !startDate || !endDate) {
      return res
        .status(400)
        .json({ error: 'personID, startDate, and endDate are required' });
    }

    const sql = `
      SELECT
        id, personID, date, Day,
        timeIN, breaktimeIN, breaktimeOUT, timeOUT
      FROM attendancerecord
      WHERE personID = ?
        AND date >= ?
        AND date <= ?
      ORDER BY date ASC
    `;

    db.query(sql, [personID, startDate, endDate], (err, result) => {
      if (err) {
        console.error('Error fetching attendance records:', err);
        return res
          .status(500)
          .json({ message: 'Error fetching attendance records' });
      }
      res.json(result);
    });
  });

  // GET /attendance/monthly - Monthly attendance statistics
  router.get('/attendance/monthly', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const { month } = req.query;

    let startDate = '2025-09-01';
    let endDate = '2025-09-30';

    if (month) {
      const [year, monthNum] = month.split('-');
      const lastDay = new Date(year, monthNum, 0).getDate();
      startDate = `${year}-${monthNum}-01`;
      endDate = `${year}-${monthNum}-${lastDay}`;
    }

    const sql = `
      SELECT DATE(Date) as day, COUNT(DISTINCT PersonID) as present
      FROM AttendanceRecordInfo
      WHERE AttendanceState = 1
        AND Date BETWEEN ? AND ?
      GROUP BY DATE(Date)
      ORDER BY day ASC
    `;

    db.query(sql, [startDate, endDate], (err, results) => {
      if (err) {
        console.error('Error fetching monthly attendance:', err);
        return res.status(500).json({ error: 'Database error' });
      }
      res.json(results);
    });
  });

  // Get unique PersonIDs from AttendanceRecordInfo (optionally scoped to a date range)
  router.get('/api/attendance-record-info/latest', authenticateToken, requireSupervisorModuleAccess(), async (req, res) => {
    const limit = Number.parseInt(req.query.limit, 10) || 100;

    try {
      const records = await getLatestAttendanceRecordInfo(limit);
      res.json({
        records,
        count: records.length,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Error fetching latest AttendanceRecordInfo rows:', err);
      res.status(500).json({ error: err.message || 'Database error' });
    }
  });

  // Get unique PersonIDs from AttendanceRecordInfo (optionally scoped to a date range)
  // Cached briefly — Facial Compare and Device Insights hit this on large tables.
  const allDeviceUsersCache = new Map();
  const ALL_DEVICE_USERS_TTL_MS = 90_000;

  router.get('/api/all-device-users', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const { startDate, endDate, mode } = req.query || {};
    const hasRange = Boolean(startDate && endDate);
    const lean = String(mode || '') === 'compare';
    let startTimestamp;
    let endTimestamp;
    if (hasRange) {
      const range = manilaDayRangeMs(startDate, endDate);
      startTimestamp = range.startTimestamp;
      endTimestamp = range.endTimestamp;
    }

    const cacheKey = hasRange
      ? `range:${startTimestamp}:${endTimestamp}:${lean ? 'lean' : 'full'}`
      : `all:${lean ? 'lean' : 'full'}`;
    const cached = allDeviceUsersCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.set('X-Device-Users-Cache', 'HIT');
      return res.json(cached.data);
    }
    if (cached?.inflight) {
      return cached.inflight
        .then((data) => {
          res.set('X-Device-Users-Cache', 'WAIT');
          res.json(data);
        })
        .catch((err) => {
          res.status(500).json({ error: err.message });
        });
    }

    // Lean compare mode skips firstSeen + ORDER BY (sort client-side if needed).
    const query = hasRange
      ? lean
        ? `
      SELECT
        PersonID,
        MAX(PersonName) AS PersonName,
        MAX(AttendanceDateTime) AS lastSeen
      FROM AttendanceRecordInfo
      WHERE AttendanceDateTime BETWEEN ? AND ?
      GROUP BY PersonID
    `
        : `
      SELECT
        PersonID,
        MAX(PersonName) AS PersonName,
        MIN(AttendanceDateTime) AS firstSeen,
        MAX(AttendanceDateTime) AS lastSeen
      FROM AttendanceRecordInfo
      WHERE AttendanceDateTime BETWEEN ? AND ?
      GROUP BY PersonID
      ORDER BY PersonName ASC
    `
      : lean
        ? `
      SELECT
        PersonID,
        MAX(PersonName) AS PersonName,
        MAX(AttendanceDateTime) AS lastSeen
      FROM AttendanceRecordInfo
      GROUP BY PersonID
    `
        : `
      SELECT
        PersonID,
        MAX(PersonName) AS PersonName,
        MIN(AttendanceDateTime) AS firstSeen,
        MAX(AttendanceDateTime) AS lastSeen
      FROM AttendanceRecordInfo
      GROUP BY PersonID
      ORDER BY PersonName ASC
    `;

    const params = hasRange ? [startTimestamp, endTimestamp] : [];
    const inflight = new Promise((resolve, reject) => {
      db.query(query, params, (err, results) => {
        if (err) reject(err);
        else resolve(results || []);
      });
    });

    allDeviceUsersCache.set(cacheKey, {
      data: null,
      expiresAt: 0,
      inflight,
    });

    inflight
      .then((results) => {
        allDeviceUsersCache.set(cacheKey, {
          data: results,
          expiresAt: Date.now() + ALL_DEVICE_USERS_TTL_MS,
          inflight: null,
        });
        res.set('X-Device-Users-Cache', 'MISS');
        res.json(results);
      })
      .catch((err) => {
        allDeviceUsersCache.delete(cacheKey);
        console.error('Error fetching device users:', err);
        res.status(500).json({ error: err.message });
      });
  });

  // One round-trip for Device Insights section (date-scoped)
  router.post('/api/device-insights-bundle', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const { startDate, endDate } = req.body || {};
    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const sd = String(startDate).slice(0, 10);
    const ed = String(endDate).slice(0, 10);
    const { startTimestamp, endTimestamp } = manilaDayRangeMs(sd, ed);

    const usersSql = `
      SELECT
        PersonID,
        MAX(PersonName) AS PersonName,
        MIN(AttendanceDateTime) AS firstSeen,
        MAX(AttendanceDateTime) AS lastSeen
      FROM AttendanceRecordInfo
      WHERE AttendanceDateTime BETWEEN ? AND ?
      GROUP BY PersonID
      ORDER BY PersonName ASC
    `;

    const summarySql = `
      SELECT
        daily.PersonID,
        COUNT(*) AS recordsCount,
        IFNULL(raw.rawRecordCount, 0) AS rawRecordCount
      FROM (
        SELECT
          PersonID,
          ${manilaYmdSql()} AS dt
        FROM AttendanceRecordInfo
        WHERE AttendanceDateTime BETWEEN ? AND ?
        GROUP BY PersonID, dt
      ) daily
      LEFT JOIN (
        SELECT PersonID, COUNT(*) AS rawRecordCount
        FROM AttendanceRecordInfo
        WHERE AttendanceDateTime BETWEEN ? AND ?
        GROUP BY PersonID
      ) raw ON daily.PersonID = raw.PersonID
      GROUP BY daily.PersonID, raw.rawRecordCount
    `;

    const modSql = `
      SELECT personID AS PersonID, COUNT(*) AS modRecordCount
      FROM attendancerecord
      WHERE date BETWEEN ? AND ?
      GROUP BY personID
    `;

    const punchSql = `
      SELECT
        PersonID,
        MAX(PersonName) AS PersonName,
        COUNT(*) AS totalDays,
        SUM(CASE WHEN has_t1 = 1 THEN 1 ELSE 0 END) AS daysWithTimeIn,
        SUM(CASE WHEN has_t2 = 1 THEN 1 ELSE 0 END) AS daysWithBreakIn,
        SUM(CASE WHEN has_t3 = 1 THEN 1 ELSE 0 END) AS daysWithBreakOut,
        SUM(CASE WHEN has_t4 = 1 THEN 1 ELSE 0 END) AS daysWithTimeOut
      FROM (
        SELECT
          PersonID,
          MAX(PersonName) AS PersonName,
          ${manilaYmdSql()} AS dt,
          MAX(CASE WHEN AttendanceState = 1 THEN 1 ELSE 0 END) AS has_t1,
          MAX(CASE WHEN AttendanceState = 2 THEN 1 ELSE 0 END) AS has_t2,
          MAX(CASE WHEN AttendanceState = 3 THEN 1 ELSE 0 END) AS has_t3,
          MAX(CASE WHEN AttendanceState = 4 THEN 1 ELSE 0 END) AS has_t4
        FROM AttendanceRecordInfo
        WHERE AttendanceDateTime BETWEEN ? AND ?
        GROUP BY PersonID, dt
      ) daily
      GROUP BY PersonID
      ORDER BY PersonName ASC
    `;

    const run = (sql, params) =>
      new Promise((resolve, reject) => {
        db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
      });

    Promise.all([
      run(usersSql, [startTimestamp, endTimestamp]),
      run(summarySql, [startTimestamp, endTimestamp, startTimestamp, endTimestamp]),
      run(modSql, [sd, ed]),
      run(punchSql, [startTimestamp, endTimestamp]),
    ])
      .then(([users, summary, modSummary, punchInsights]) => {
        res.json({ users, summary, modSummary, punchInsights });
      })
      .catch((err) => {
        console.error('device-insights-bundle error:', err);
        res.status(500).json({ error: err.message });
      });
  });

  // Aggregated day counts per employee for a date range
  router.post('/api/device-attendance-summary', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const { startDate, endDate } = req.body || {};

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const { startTimestamp, endTimestamp } = manilaDayRangeMs(startDate, endDate);
    // Optional: only these employees (the All Users filters chosen before loading)
    const personIds = normalizePersonIds(req.body?.personIds);
    if (personIds && personIds.length === 0) return res.json([]);
    const personSql = personIds ? ' AND PersonID IN (?)' : '';

    const sql = `
      SELECT
        daily.PersonID,
        COUNT(*) AS recordsCount,
        IFNULL(raw.rawRecordCount, 0) AS rawRecordCount
      FROM (
        SELECT
          PersonID,
          ${manilaYmdSql()} AS dt
        FROM AttendanceRecordInfo
        WHERE AttendanceDateTime BETWEEN ? AND ?${personSql}
        GROUP BY PersonID, dt
      ) daily
      LEFT JOIN (
        SELECT PersonID, COUNT(*) AS rawRecordCount
        FROM AttendanceRecordInfo
        WHERE AttendanceDateTime BETWEEN ? AND ?${personSql}
        GROUP BY PersonID
      ) raw ON daily.PersonID = raw.PersonID
      GROUP BY daily.PersonID, raw.rawRecordCount
    `;
    const params = personIds
      ? [startTimestamp, endTimestamp, personIds, startTimestamp, endTimestamp, personIds]
      : [startTimestamp, endTimestamp, startTimestamp, endTimestamp];

    db.query(sql, params, (err, results) => {
      if (err) {
        console.error('Error fetching device attendance summary:', err);
        return res.status(500).json({ error: err.message });
      }

      // One VIEW per Load click (auditView); realtime refreshes are not logged
      if (req.body.auditView) {
        const f = req.body.auditFilters || {};
        const filters = [
          f.department && `Department: ${f.department}`,
          f.employmentCategory && `Category: ${f.employmentCategory}`,
          f.status && `Status: ${f.status}`,
        ].filter(Boolean);
        const employeeCount = personIds ? personIds.length : null;
        const withRecords = (results || []).filter((r) => Number(r.recordsCount) > 0).length;
        const periodText = req.body.monthLabel || `${startDate} to ${endDate}`;
        logAttendanceDeviceButton(req, {
          button: 'Viewed attendance device records',
          periodStart: startDate,
          periodEnd: endDate,
          monthLabel: req.body.monthLabel || null,
          extra: {
            description:
              `Viewed the device attendance records of ${employeeCount != null ? `${employeeCount} employees` : 'all employees'}` +
              ` for ${periodText}`,
            view_type: 'all_users',
            employees_loaded: employeeCount,
            employees_with_records: withRecords,
            filters: filters.length ? filters.join(' · ') : 'None',
          },
        });
      }

      res.json(results);
    });
  });

  // Modification record counts per employee from attendancerecord for a date range
  router.post('/api/device-modification-summary', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const { startDate, endDate } = req.body || {};

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const sql = `
      SELECT
        personID AS PersonID,
        COUNT(*) AS modRecordCount
      FROM attendancerecord
      WHERE date BETWEEN ? AND ?
      GROUP BY personID
    `;

    db.query(sql, [startDate, endDate], (err, results) => {
      if (err) {
        console.error('Error fetching device modification summary:', err);
        return res.status(500).json({ error: err.message });
      }

      res.json(results);
    });
  });

  // Per-employee punch bracket consistency for a date range
  router.post('/api/device-punch-insights', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const { startDate, endDate } = req.body || {};

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const { startTimestamp, endTimestamp } = manilaDayRangeMs(startDate, endDate);

    const sql = `
      SELECT
        PersonID,
        MAX(PersonName) AS PersonName,
        COUNT(*) AS totalDays,
        SUM(CASE WHEN has_t1 = 1 THEN 1 ELSE 0 END) AS daysWithTimeIn,
        SUM(CASE WHEN has_t2 = 1 THEN 1 ELSE 0 END) AS daysWithBreakIn,
        SUM(CASE WHEN has_t3 = 1 THEN 1 ELSE 0 END) AS daysWithBreakOut,
        SUM(CASE WHEN has_t4 = 1 THEN 1 ELSE 0 END) AS daysWithTimeOut
      FROM (
        SELECT
          PersonID,
          MAX(PersonName) AS PersonName,
          ${manilaYmdSql()} AS dt,
          MAX(CASE WHEN AttendanceState = 1 THEN 1 ELSE 0 END) AS has_t1,
          MAX(CASE WHEN AttendanceState = 2 THEN 1 ELSE 0 END) AS has_t2,
          MAX(CASE WHEN AttendanceState = 3 THEN 1 ELSE 0 END) AS has_t3,
          MAX(CASE WHEN AttendanceState = 4 THEN 1 ELSE 0 END) AS has_t4
        FROM AttendanceRecordInfo
        WHERE AttendanceDateTime BETWEEN ? AND ?
        GROUP BY PersonID, dt
      ) daily
      GROUP BY PersonID
      ORDER BY PersonName ASC
    `;

    db.query(sql, [startTimestamp, endTimestamp], (err, results) => {
      if (err) {
        console.error('Error fetching device punch insights:', err);
        return res.status(500).json({ error: err.message });
      }
      res.json(results || []);
    });
  });

  // Aggregated device attendance list for the Attendance Device tab.
  router.post('/api/device-attendance-list', authenticateToken, requireSupervisorModuleAccess(), async (req, res) => {
    const { startDate, endDate } = req.body || {};
    const limitRaw = Number.parseInt(req.body?.limit, 10);
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(limitRaw, 1), 2000)
      : 1000;
    const hasRange = Boolean(startDate && endDate);
    const sd = hasRange ? String(startDate).slice(0, 10) : null;
    const ed = hasRange ? String(endDate).slice(0, 10) : null;
    const { startTimestamp, endTimestamp } = hasRange
      ? manilaDayRangeMs(sd, ed)
      : { startTimestamp: null, endTimestamp: null };

    const baseDailySql = `
      SELECT
        ari.PersonID,
        MAX(ari.PersonName) AS PersonName,
        ${manilaYmdSql('ari.AttendanceDateTime')} AS Date,
        MIN(CASE WHEN ari.AttendanceState = 1 THEN ari.AttendanceDateTime END) AS Time1,
        MIN(CASE WHEN ari.AttendanceState = 2 THEN ari.AttendanceDateTime END) AS Time2,
        MIN(CASE WHEN ari.AttendanceState = 3 THEN ari.AttendanceDateTime END) AS Time3,
        MAX(CASE WHEN ari.AttendanceState = 4 THEN ari.AttendanceDateTime END) AS Time4,
        MIN(CASE WHEN ari.AttendanceState = 5 THEN ari.AttendanceDateTime END) AS Time5,
        MAX(CASE WHEN ari.AttendanceState = 6 THEN ari.AttendanceDateTime END) AS Time6
      FROM AttendanceRecordInfo ari
      ${hasRange ? 'WHERE ari.AttendanceDateTime BETWEEN ? AND ?' : ''}
      GROUP BY ari.PersonID, Date
      ORDER BY Date DESC, PersonName ASC
      ${hasRange ? '' : 'LIMIT ?'}
    `;

    const sql = `
      SELECT
        daily.PersonID AS employeeNumber,
        COALESCE(
          NULLIF(TRIM(CONCAT_WS(' ', p.firstName, p.middleName, p.lastName, p.nameExtension)), ''),
          NULLIF(daily.PersonName, ''),
          daily.PersonID
        ) AS fullName,
        COALESCE(da.code, '') AS department,
        daily.Date AS date,
        DAYNAME(daily.Date) AS day,
        daily.Time1,
        daily.Time2,
        daily.Time3,
        daily.Time4,
        daily.Time5,
        daily.Time6,
        ar.manually_modified,
        ar.timeIN AS savedTimeIN,
        ar.breaktimeIN AS savedBreaktimeIN,
        ar.breaktimeOUT AS savedBreaktimeOUT,
        ar.timeOUT AS savedTimeOUT,
        ar.specialTimeIN AS savedSpecialTimeIN,
        ar.specialTimeOUT AS savedSpecialTimeOUT
      FROM (${baseDailySql}) daily
      INNER JOIN users u
        ON TRIM(CAST(u.employeeNumber AS CHAR)) = TRIM(CAST(daily.PersonID AS CHAR))
      LEFT JOIN person_table p
        ON TRIM(CAST(p.agencyEmployeeNum AS CHAR)) = TRIM(CAST(daily.PersonID AS CHAR))
      LEFT JOIN (
        SELECT employeeNumber, MAX(code) AS code
        FROM department_assignment
        GROUP BY employeeNumber
      ) da
        ON TRIM(CAST(da.employeeNumber AS CHAR)) = TRIM(CAST(daily.PersonID AS CHAR))
      LEFT JOIN attendancerecord ar
        ON TRIM(CAST(ar.personID AS CHAR)) = TRIM(CAST(daily.PersonID AS CHAR))
        AND ar.date = daily.Date
      ORDER BY daily.Date DESC, fullName ASC
    `;

    const params = hasRange ? [startTimestamp, endTimestamp] : [limit];

    try {
      const rows = await new Promise((resolve, reject) => {
        db.query(sql, params, (err, result) => (err ? reject(err) : resolve(result || [])));
      });

      const records = rows.map((row) => ({
        employeeNumber: row.employeeNumber,
        fullName: row.fullName,
        department: row.department || '',
        date: normalizeDateYmd(row.date),
        day: row.day || getDayOfWeek(row.date),
        timeIn: row.Time1 ? formatTime(convertDeviceMillisToManila(row.Time1)) : null,
        breakIn: row.Time3 ? formatTime(convertDeviceMillisToManila(row.Time3)) : null,
        breakOut: row.Time2 ? formatTime(convertDeviceMillisToManila(row.Time2)) : null,
        timeOut: row.Time4 ? formatTime(convertDeviceMillisToManila(row.Time4)) : null,
        specialTimeIn: row.Time5 ? formatTime(convertDeviceMillisToManila(row.Time5)) : null,
        specialTimeOut: row.Time6 ? formatTime(convertDeviceMillisToManila(row.Time6)) : null,
        manuallyModified: Number(row.manually_modified) === 1,
        savedTimeIN: row.savedTimeIN || null,
        savedBreaktimeIN: row.savedBreaktimeIN || null,
        savedBreaktimeOUT: row.savedBreaktimeOUT || null,
        savedTimeOUT: row.savedTimeOUT || null,
        savedSpecialTimeIN: row.savedSpecialTimeIN || null,
        savedSpecialTimeOUT: row.savedSpecialTimeOUT || null,
      }));

      res.json({ records, count: records.length, ranged: hasRange });
    } catch (err) {
      console.error('device-attendance-list error:', err);
      res.status(500).json({ error: err.message || 'Database error' });
    }
  });

  // Every raw device punch of one Manila day (default: today) for the Facial Recognition
  // Device page — one row per detection, with the device that recorded it.
  router.post('/api/facial-live', authenticateToken, requireSupervisorModuleAccess(), async (req, res) => {
    const requested = String(req.body?.date || '').slice(0, 10);
    const date = isValidYmd(requested)
      ? requested
      : new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
    // Optional whole-month scope ("YYYY-MM"); otherwise the single day above
    const monthMatch = String(req.body?.month || '').match(/^(\d{4})-(\d{2})$/);
    let rangeStart = date;
    let rangeEnd = date;
    if (monthMatch && Number(monthMatch[2]) >= 1 && Number(monthMatch[2]) <= 12) {
      const lastDay = new Date(Date.UTC(Number(monthMatch[1]), Number(monthMatch[2]), 0)).getUTCDate();
      rangeStart = `${monthMatch[1]}-${monthMatch[2]}-01`;
      rangeEnd = `${monthMatch[1]}-${monthMatch[2]}-${String(lastDay).padStart(2, '0')}`;
    }
    const { startTimestamp, endTimestamp } = manilaDayRangeMs(rangeStart, rangeEnd);

    const sql = `
      SELECT
        ari.PersonID AS employeeNumber,
        COALESCE(
          NULLIF(CONCAT_WS(', ',
            NULLIF(TRIM(UPPER(p.lastName)), ''),
            NULLIF(TRIM(CONCAT_WS(' ', p.firstName, p.nameExtension)), ''),
            NULLIF(TRIM(p.middleName), '')
          ), ''),
          NULLIF(ari.PersonName, ''),
          ari.PersonID
        ) AS fullName,
        COALESCE(da.code, '') AS department,
        ari.AttendanceState AS state,
        ari.AttendanceDateTime AS ms,
        ari.DeviceName AS deviceName
      FROM AttendanceRecordInfo ari
      INNER JOIN users u
        ON TRIM(CAST(u.employeeNumber AS CHAR)) = TRIM(CAST(ari.PersonID AS CHAR))
      LEFT JOIN person_table p
        ON TRIM(CAST(p.agencyEmployeeNum AS CHAR)) = TRIM(CAST(ari.PersonID AS CHAR))
      LEFT JOIN (
        SELECT employeeNumber, MAX(code) AS code
        FROM department_assignment
        GROUP BY employeeNumber
      ) da
        ON TRIM(CAST(da.employeeNumber AS CHAR)) = TRIM(CAST(ari.PersonID AS CHAR))
      WHERE ari.AttendanceDateTime BETWEEN ? AND ?
        AND ari.AttendanceState IN (1, 2, 3, 4, 5, 6)
      ORDER BY ari.AttendanceDateTime DESC
      LIMIT 60000
    `;

    try {
      const rows = await new Promise((resolve, reject) => {
        db.query(sql, [startTimestamp, endTimestamp], (err, result) => (err ? reject(err) : resolve(result || [])));
      });
      const events = rows.map((row) => ({
        employeeNumber: String(row.employeeNumber),
        fullName: row.fullName,
        department: row.department || '',
        state: Number(row.state),
        ms: Number(row.ms),
        time: formatTime(convertDeviceMillisToManila(row.ms)),
        deviceName: row.deviceName || '',
        date: new Date(Number(row.ms) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10),
      }));
      res.json({ date, month: monthMatch ? `${monthMatch[1]}-${monthMatch[2]}` : null, events, count: events.length });
    } catch (err) {
      console.error('facial-live error:', err);
      res.status(500).json({ error: err.message || 'Database error' });
    }
  });

  // Auto-save and fetch attendance records
  router.post('/api/all-attendance', authenticateToken, requireSupervisorModuleAccess(), async (req, res) => {
    const { personID, startDate, endDate } = req.body;
    const syncDeviceToRecords = req.body.syncDeviceToRecords !== false;

    const { startTimestamp, endTimestamp } = manilaDayRangeMs(startDate, endDate);

    const query = `
      SELECT
        PersonID, MAX(PersonName) AS PersonName,
        ${manilaYmdSql()} AS Date,
        MIN(CASE WHEN AttendanceState = 1 THEN AttendanceDateTime END) AS Time1,
        MIN(CASE WHEN AttendanceState = 2 THEN AttendanceDateTime END) AS Time2,
        MIN(CASE WHEN AttendanceState = 3 THEN AttendanceDateTime END) AS Time3,
        MAX(CASE WHEN AttendanceState = 4 THEN AttendanceDateTime END) AS Time4,
        MIN(CASE WHEN AttendanceState = 5 THEN AttendanceDateTime END) AS Time5,
        MAX(CASE WHEN AttendanceState = 6 THEN AttendanceDateTime END) AS Time6
      FROM AttendanceRecordInfo
      WHERE PersonID = ? AND AttendanceDateTime BETWEEN ? AND ?
      GROUP BY Date, PersonID
      HAVING Date BETWEEN ? AND ?
      ORDER BY Date ASC
    `;

    const rangeStart = String(startDate || '').slice(0, 10);
    const rangeEnd = String(endDate || startDate || '').slice(0, 10);

    db.query(
      query,
      [personID, startTimestamp, endTimestamp, rangeStart, rangeEnd],
      async (err, results) => {
        if (err) {
          console.error('Error fetching attendance:', err);
          return res.status(500).json({ error: err.message });
        }

        const convertToManilaTime = (timestamp) => {
          if (!timestamp) return null;
          const date = new Date(timestamp);
          return date.toLocaleString('en-PH', {
            timeZone: 'Asia/Manila',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true,
          });
        };

        const inRangeRows = (results || []).filter((row) =>
          ymdInInclusiveRange(row.Date, rangeStart, rangeEnd),
        );

        const records = inRangeRows.map((record) => ({
          PersonID: record.PersonID,
          PersonName: record.PersonName,
          Date: record.Date,
          Time1: convertToManilaTime(record.Time1),
          Time2: convertToManilaTime(record.Time2),
          Time3: convertToManilaTime(record.Time3),
          Time4: convertToManilaTime(record.Time4),
          Time5: convertToManilaTime(record.Time5),
          Time6: convertToManilaTime(record.Time6),
        }));

        let savedCount = 0;
        let updatedCount = 0;
        let syncFailedCount = 0;
        const syncErrors = [];

        if (syncDeviceToRecords) {
          try {
            const syncStats = await syncAggregatedDeviceDays(inRangeRows, {
              formatTime,
              getDayOfWeek,
              determineSpecialType,
              safeSpecialTypeForDb,
              toManilaTime: convertDeviceMillisToManila,
            });
            savedCount = syncStats.saved;
            updatedCount = syncStats.updated;
            syncFailedCount = syncStats.failed;
            syncErrors.push(...(syncStats.errors || []));
          } catch (syncErr) {
            console.error('Device sync batch failed:', syncErr);
            syncFailedCount = inRangeRows.length;
            syncErrors.push({ error: syncErr?.message || String(syncErr) });
          }

          if (savedCount > 0 || updatedCount > 0) {
            notifyAttendanceChanged('auto-sync', {
              scope: 'device-auto-save',
              personID, startDate, endDate,
              saved: savedCount, updated: updatedCount,
            });
          }
        }

        const syncMeta = {
          enabled: syncDeviceToRecords,
          saved: savedCount,
          updated: updatedCount,
          failed: syncFailedCount,
          attempted: inRangeRows.length,
          errors: syncErrors,
        };

        const syncTargetName =
          req.body.targetEmployeeName ||
          results[0]?.PersonName ||
          records[0]?.PersonName ||
          null;

        // Audit: this route writes every entry itself (the generic request logger
        // skips it — see auditRequestContext). One VIEW when a person loaded the
        // records, plus one CREATE/UPDATE only when device punches were written.
        const periodText = req.body.monthLabel || `${rangeStart} to ${rangeEnd}`;
        if (req.body.auditButton) {
          logAttendanceDeviceButton(req, {
            button: 'Viewed attendance device records',
            targetEmployeeNumber: personID,
            targetName: syncTargetName,
            periodStart: startDate,
            periodEnd: endDate,
            monthLabel: req.body.monthLabel || null,
            searchQuery: req.body.searchQuery || null,
            extra: {
              description: `Viewed the device attendance records for ${periodText}`,
              records_count: records.length,
              clicked_button: req.body.auditButton,
            },
          });
        }
        if (syncDeviceToRecords && (savedCount > 0 || updatedCount > 0)) {
          const dayWord = (n) => `${n} day${n === 1 ? '' : 's'}`;
          const parts = [];
          if (savedCount > 0) parts.push(`added ${dayWord(savedCount)}`);
          if (updatedCount > 0) parts.push(`updated ${dayWord(updatedCount)}`);
          logAttendanceDeviceButton(req, {
            button: updatedCount > 0 ? 'Updated attendance records' : 'Created attendance records',
            targetEmployeeNumber: personID,
            targetName: syncTargetName,
            periodStart: startDate,
            periodEnd: endDate,
            monthLabel: req.body.monthLabel || null,
            extra: {
              operation: updatedCount > 0 ? 'update' : 'create',
              description:
                `Synced device punches into attendance records for ${periodText}: ` +
                `${parts.join(' and ')}`,
              device_saved: savedCount,
              device_updated: updatedCount,
              sync_failed: syncFailedCount || null,
              triggered_by: req.body.auditButton ? 'Viewing device records' : 'Automatic refresh',
            },
          });
        }

        const normYmd = (d) => {
          if (!d) return '';
          if (d instanceof Date && !Number.isNaN(d.getTime())) {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
          }
          const s = String(d);
          return s.length >= 10 ? s.slice(0, 10) : s;
        };

        let enrichedRecords = records;
        if (records.length > 0) {
          const uniqueDates = [
            ...new Set(
              records.map((r) => normYmd(r.Date)).filter(Boolean),
            ),
          ];
          const specialByDate = {};
          if (uniqueDates.length > 0) {
            await new Promise((resolve, reject) => {
              const placeholders = uniqueDates.map(() => '?').join(',');
              const batchSql = `
                SELECT ar.date, ar.specialType, ar.specialTimeIN, ar.specialTimeOUT,
                      ar.manually_modified, ar.modified_at, ar.modified_by,
                      ${MODIFIER_NAME_SELECT}
                FROM attendancerecord ar
                ${MODIFIER_NAME_JOINS}
                WHERE ar.personID = ? AND ar.date IN (${placeholders})
              `;
              db.query(
                batchSql,
                [personID, ...uniqueDates],
                (err, rows) => {
                  if (err) return reject(err);
                  for (const row of rows || []) {
                    const key = normYmd(row.date);
                    if (key) specialByDate[key] = row;
                  }
                  resolve();
                },
              );
            });
          }
          enrichedRecords = records.map((record) => {
            const key = normYmd(record.Date);
            const specialData = key ? specialByDate[key] : null;
            return {
              ...record,
              specialType: specialData?.specialType || null,
              savedSpecialTimeIN: specialData?.specialTimeIN || null,
              savedSpecialTimeOUT: specialData?.specialTimeOUT || null,
              manually_modified: specialData?.manually_modified ?? 0,
              modified_at: specialData?.modified_at ?? null,
              modified_by: specialData?.modified_by ?? null,
              modified_by_name: specialData?.modified_by_name ?? null,
            };
          });
        }

        res.json({ records: enrichedRecords, sync: syncMeta });
      },
    );
  });

  // Bulk auto-save for all users in date range (batched — no per-user N+1)
  router.post('/api/bulk-auto-save', authenticateToken, requireAdmin, async (req, res) => {
    const { startDate, endDate } = req.body;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'Start date and end date are required' });
    }

    try {
      const { startTimestamp, endTimestamp } = manilaDayRangeMs(startDate, endDate);
      // Optional: sync only these employees (the All Users filters chosen before loading)
      const personIds = normalizePersonIds(req.body?.personIds);
      if (personIds && personIds.length === 0) {
        return res.json({
          success: true,
          message: 'No employees to sync for the selected filters',
          stats: { totalUsers: 0, dayRows: 0, saved: 0, updated: 0, errors: 0, skipped: 0 },
        });
      }

      const records = await new Promise((resolve, reject) => {
        db.query(
          `
            SELECT
              PersonID, MAX(PersonName) AS PersonName,
              ${manilaYmdSql()} AS Date,
              MIN(CASE WHEN AttendanceState = 1 THEN AttendanceDateTime END) AS Time1,
              MIN(CASE WHEN AttendanceState = 2 THEN AttendanceDateTime END) AS Time2,
              MIN(CASE WHEN AttendanceState = 3 THEN AttendanceDateTime END) AS Time3,
              MAX(CASE WHEN AttendanceState = 4 THEN AttendanceDateTime END) AS Time4,
              MIN(CASE WHEN AttendanceState = 5 THEN AttendanceDateTime END) AS Time5,
              MAX(CASE WHEN AttendanceState = 6 THEN AttendanceDateTime END) AS Time6
            FROM AttendanceRecordInfo
            WHERE AttendanceDateTime BETWEEN ? AND ?${personIds ? ' AND PersonID IN (?)' : ''}
            GROUP BY Date, PersonID
            HAVING Date BETWEEN ? AND ?
          `,
          personIds
            ? [startTimestamp, endTimestamp, personIds, startDate, endDate]
            : [startTimestamp, endTimestamp, startDate, endDate],
          (err, result) => {
            if (err) reject(err);
            else resolve(result || []);
          },
        );
      });

      const convertToManilaTime = (timestamp) => {
        if (!timestamp) return null;
        const date = new Date(timestamp);
        return date.toLocaleString('en-PH', {
          timeZone: 'Asia/Manila',
          hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true,
        });
      };

      const syncStats = await syncAggregatedDeviceDays(records, {
        formatTime,
        getDayOfWeek,
        determineSpecialType,
        safeSpecialTypeForDb,
        // Same converter as the single-employee sync and the per-day restore
        // (coerces the BIGINT millis with Number() and rejects invalid dates);
        // the local helper used `new Date(value)` which yields "Invalid Date"
        // — and therefore blank punches — when MySQL returns the millis as a string.
        toManilaTime: convertDeviceMillisToManila,
      });

      const savedCount = syncStats.saved;
      const updatedCount = syncStats.updated;
      const errorCount = syncStats.failed;
      const uniqueUsers = new Set(
        records.map((r) => String(r.PersonID ?? '').trim()).filter(Boolean),
      ).size;

      // Logged only when the sync actually wrote attendance days. The generic
      // request logger skips this endpoint (auditRequestContext), so a sync that
      // changed nothing leaves no entry.
      if (savedCount > 0 || updatedCount > 0) {
        const dayWord = (n) => `${n} day${n === 1 ? '' : 's'}`;
        const parts = [];
        if (savedCount > 0) parts.push(`added ${dayWord(savedCount)}`);
        if (updatedCount > 0) parts.push(`updated ${dayWord(updatedCount)}`);
        logAttendanceDeviceButton(req, {
          button: updatedCount > 0 ? 'Updated attendance records' : 'Created attendance records',
          periodStart: startDate,
          periodEnd: endDate,
          monthLabel: req.body.monthLabel || null,
          extra: {
            operation: updatedCount > 0 ? 'update' : 'create',
            description:
              `Synced device punches into attendance records for ` +
              `${req.body.monthLabel || `${startDate} to ${endDate}`}: ${parts.join(' and ')}`,
            view_type: 'all_users',
            employees_checked: uniqueUsers,
            device_saved: savedCount,
            device_updated: updatedCount,
            sync_failed: errorCount || null,
            triggered_by: 'Viewing device records of all employees',
          },
        });
      }

      if (savedCount > 0 || updatedCount > 0) {
        notifyAttendanceChanged('bulk-auto-sync', {
          scope: 'device-bulk-auto-save',
          startDate, endDate,
          saved: savedCount, updated: updatedCount, errors: errorCount,
        });
      }

      res.json({
        success: true,
        message: `Processed ${uniqueUsers} users: ${savedCount} new records saved, ${updatedCount} records updated${errorCount > 0 ? `, ${errorCount} errors` : ''}`,
        stats: {
          totalUsers: uniqueUsers,
          dayRows: records.length,
          saved: savedCount,
          updated: updatedCount,
          errors: errorCount,
          skipped: syncStats.skipped,
        },
      });
    } catch (error) {
      console.error('Error in bulk auto-save:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // DTR Print Status
  router.post('/api/dtr-print-status', authenticateToken, requireSupervisorModuleAccess(), async (req, res) => {
    const { employeeNumbers, year, month } = req.body;

    if (!employeeNumbers || !Array.isArray(employeeNumbers) || employeeNumbers.length === 0) {
      return res.status(400).json({ error: 'employeeNumbers array is required' });
    }

    if (!year || !month) {
      return res.status(400).json({ error: 'year and month are required' });
    }

    const query = `
      SELECT CAST(employee_number AS CHAR) AS employee_number,
             year, month, printed_at, printed_by
      FROM dtr_print_history
      WHERE employee_number IN (?) AND year = ? AND month = ?
    `;

    const empNums = employeeNumbers.map((n) => String(n).trim()).filter(Boolean);
    const yearNum = Number(year);
    const monthNum = Number(month);

    db.query(query, [empNums, yearNum, monthNum], (err, results) => {
      if (err) {
        console.error('Error fetching print status:', err);
        return res.status(500).json({ error: err.message });
      }
      res.json(results);
    });
  });

  // Mark DTRs as printed
  router.post('/api/mark-dtr-printed', authenticateToken, requireAdmin, async (req, res) => {
    const { employeeNumbers, year, month, startDate, endDate } = req.body;

    if (!employeeNumbers || !Array.isArray(employeeNumbers) || employeeNumbers.length === 0) {
      return res.status(400).json({ error: 'employeeNumbers array is required' });
    }

    if (!year || !month || !startDate || !endDate) {
      return res.status(400).json({ error: 'year, month, startDate, and endDate are required' });
    }

    const printedBy = req.user.employeeNumber || req.user.username;
    const yearNum = Number(year);
    const monthNum = Number(month);
    const empNums = employeeNumbers.map((n) => String(n).trim()).filter(Boolean);

    const values = empNums.map((empNum) => [
      empNum, yearNum, monthNum, startDate, endDate, printedBy,
    ]);

    const query = `
      INSERT INTO dtr_print_history 
      (employee_number, year, month, start_date, end_date, printed_by)
      VALUES ?
      ON DUPLICATE KEY UPDATE 
        printed_at = CURRENT_TIMESTAMP,
        printed_by = VALUES(printed_by),
        start_date = VALUES(start_date),
        end_date = VALUES(end_date)
    `;

    db.query(query, [values], (err, result) => {
      if (err) {
        console.error('Error marking DTRs as printed:', err);
        return res.status(500).json({ error: err.message });
      }

      const periodText = new Date(Date.UTC(yearNum, monthNum - 1, 1))
        .toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      logAudit(
        req.user,
        'Updated DTR print status',
        'Daily Time Record (Overall)',
        `${startDate} to ${endDate}`,
        empNums.length === 1 ? empNums[0] : null,
        {
          operation: 'update',
          description:
            empNums.length === 1
              ? `Marked the ${periodText} DTR as printed`
              : `Marked the ${periodText} DTRs of ${empNums.length} employees as printed`,
          period_start: startDate,
          period_end: endDate,
          employees_loaded: empNums.length,
          changes: [{ field: 'print_status', label: 'Print status', old: null, new: 'Printed' }],
          employee_numbers: empNums.slice(0, 200),
        },
      );

      notifyAttendanceChanged('dtr-printed', {
        scope: 'dtr_print_history',
        employeeNumbers: empNums,
        year: yearNum,
        month: monthNum,
        startDate,
        endDate,
        printedBy,
      });

      res.json({
        success: true,
        count: result.affectedRows,
        message: `Successfully marked ${empNums.length} DTR(s) as printed`,
      });
    });
  });

  // Get suspensions within date range
  router.get('/api/suspensions', authenticateToken, (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const query = `
      SELECT id, title, reason, date, date_start, date_end, image,
      COALESCE(personnel_scope, 'all') AS personnel_scope,
      COALESCE(suspension_type, 'whole_day') AS suspension_type,
      effective_time,
      branch, cws_scope
      FROM suspensions
      WHERE
        (date IS NOT NULL AND date BETWEEN ? AND ?)
        OR
        (date_start IS NOT NULL AND date_end IS NOT NULL AND date_start <= ? AND date_end >= ?)
    `;

    const params = [startDate, endDate, endDate, startDate];

    db.query(query, params, (err, rows) => {
      if (err) {
        console.error('Error fetching holidays:', err);
        return res.status(500).json({ error: err.message });
      }

      const byDate = {};

      const classify = (title = '', reason = '') => {
        const t = `${title} ${reason}`.toLowerCase();
        if (t.includes('work') && t.includes('susp')) return 'WORK SUSPENDED';
        if (t.includes('susp')) return 'WORK SUSPENDED';
        return 'ON LEAVE';
      };

      (rows || []).forEach((r) => {
        const single = calendarYmd(r.date);
        const start = calendarYmd(r.date_start);
        const end = calendarYmd(r.date_end);
        const label = classify(r.title, r.reason);

        const entry = {
          label,
          title: r.title,
          reason: r.reason,
          id: r.id,
          image: r.image || null,
          personnel_scope: r.personnel_scope || 'all',
          suspension_type: r.suspension_type || 'whole_day',
          effective_time: r.effective_time || null,
          branch: r.branch !== null && r.branch !== undefined ? Number(r.branch) : null,
          cws_scope: r.cws_scope || null,
        };

        if (start && end) {
          forEachYmdInRange(start, end, (key) => pushByDateEntry(byDate, key, entry));
        } else if (single) {
          pushByDateEntry(byDate, single, entry);
        }
      });

      const requestedBy = req.user?.employeeNumber || req.user?.username || 'unknown';
      notifyAttendanceChanged('suspensions-fetched', { scope: 'suspensions', startDate, endDate, requestedBy });

      return res.json({ success: true, count: Object.keys(byDate).length, byDate });
    });
  });

  // Get approved leaves within date range
  router.get('/api/leaves', authenticateToken, requireEmployeeAccess((req) => req.query.personId || req.query.employeeNumber), (req, res) => {
    const { startDate, endDate, personId, employeeNumber } = req.query;
    const employeeKey = String(personId || employeeNumber || '').trim();

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    let leaveQuery = `
      SELECT lr.id, lr.leave_date, lr.leave_code, lt.leave_description
      FROM leave_request lr
      JOIN leave_table lt ON lr.leave_code = lt.leave_code
      WHERE lr.status = 2
      AND lr.leave_date BETWEEN ? AND ?
    `;
    const leaveParams = [startDate, endDate];
    if (employeeKey) {
      leaveQuery += ' AND lr.employeeNumber = ?';
      leaveParams.push(employeeKey);
    }

    db.query(leaveQuery, leaveParams, (err, rows) => {
      if (err) {
        console.error('Error fetching leaves:', err);
        return res.status(500).json({ error: err.message });
      }

      const toISO = (d) => calendarYmd(d);

      const byDate = {};
      (rows || []).forEach((leave) => {
        const leaveDate = toISO(leave.leave_date);
        if (!leaveDate || byDate[leaveDate]) return;
        const leaveLabel =
          String(leave.leave_description || leave.leave_code || 'ON LEAVE').trim() ||
          'ON LEAVE';
        byDate[leaveDate] = {
          label: leaveLabel,
          title: leaveLabel,
          leave_description: leave.leave_description,
          leave_code: leave.leave_code,
          reason: 'Approved Leave',
          id: leave.id,
        };
      });

      const requestedBy = req.user?.employeeNumber || req.user?.username || 'unknown';
      notifyAttendanceChanged('leaves-fetched', { scope: 'leaves', startDate, endDate, personId: employeeKey || undefined, requestedBy });

      return res.json({ success: true, count: Object.keys(byDate).length, byDate });
    });
  });

  // Get holidays within date range
  router.get('/api/holiday', authenticateToken, (req, res) => {
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const query = `
    SELECT id, title, about, description, date, date_start, date_end, image, status, branch, cws_scope,
      COALESCE(holiday_type, 'whole_day') AS holiday_type, effective_time
      FROM holiday
      WHERE
         (
        (date IS NOT NULL AND date BETWEEN ? AND ?)
        OR
        (date_start IS NOT NULL AND date_end IS NOT NULL AND date_start <= ? AND date_end >= ?)
      )
      AND (status IS NULL OR status = 'Active')
    `;

    const params = [startDate, endDate, endDate, startDate];

    db.query(query, params, (err, rows) => {
      if (err) {
        console.error('Error fetching suspensions:', err);
        return res.status(500).json({ error: err.message });
      }

      const byDate = {};

      (rows || []).forEach((r) => {
        const single = calendarYmd(r.date);
        const start = calendarYmd(r.date_start);
        const end = calendarYmd(r.date_end);
        const label = 'HOLIDAY';
        const reason = r.about || r.description || 'Holiday';
        const entry = {
          label,
          title: r.title,
          reason,
          id: r.id,
          image: r.image || null,
          branch: r.branch !== null && r.branch !== undefined ? Number(r.branch) : null,
          cws_scope: r.cws_scope || null,
          holiday_type: r.holiday_type || 'whole_day',
          effective_time: r.effective_time || null,
        };

        if (start && end) {
          forEachYmdInRange(start, end, (key) => pushByDateEntry(byDate, key, entry));
        } else if (single) {
          pushByDateEntry(byDate, single, entry);
        }
      });

      const requestedBy = req.user?.employeeNumber || req.user?.username || 'unknown';
      notifyAttendanceChanged('holidays-fetched', { scope: 'holiday', startDate, endDate, requestedBy });

      return res.json({ success: true, count: Object.keys(byDate).length, byDate });
    });
  });

  // Fetch ALL days in range (including days with no record)
  router.post('/api/view-attendance-full', authenticateToken, requireEmployeeAccess((req) => req.body.personID), (req, res) => {
    const { personID, startDate, endDate } = req.body;

    if (!personID || !startDate || !endDate) {
      return res.status(400).json({ error: 'personID, startDate, endDate are required.' });
    }

    const query = `
      WITH RECURSIVE date_series AS (
        SELECT CAST(? AS DATE) AS cal_date
        UNION ALL
        SELECT DATE_ADD(cal_date, INTERVAL 1 DAY)
        FROM   date_series
        WHERE  cal_date < CAST(? AS DATE)
      )
      SELECT
        ? AS personID,
        DATE_FORMAT(ds.cal_date, '%Y-%m-%d')  AS date,
        DAYNAME(ds.cal_date)                   AS Day,
        ar.id          AS recordId,
        ar.timeIN, ar.breaktimeIN, ar.breaktimeOUT, ar.timeOUT,
        ar.remarks, ar.autofill_remarks, ar.leave_fill, ar.leave_fill_void_reason,
        ${LEAVE_FILL_SELECT},
        ar.manually_modified, ar.modified_at, ar.modified_by,
        ${MODIFIER_NAME_SELECT},
        ar.specialType, ar.specialTimeIN, ar.specialTimeOUT,
        p.firstName, p.lastName, p.middleName, p.agencyEmployeeNum,
        ot.officialTimeIN, ot.officialTimeOUT,
        ot.officialBreaktimeIN, ot.officialBreaktimeOUT,
        ot.officialHonorariumTimeIN, ot.officialHonorariumTimeOUT,
        ot.officialServiceCreditTimeIN, ot.officialServiceCreditTimeOUT,
        ot.officialOverTimeIN, ot.officialOverTimeOUT
      FROM date_series ds
      LEFT JOIN person_table p   ON p.agencyEmployeeNum = ?
      LEFT JOIN attendancerecord ar ON ar.personID = ? AND ar.date = DATE_FORMAT(ds.cal_date, '%Y-%m-%d')
      ${MODIFIER_NAME_JOINS}
      ${LEAVE_FILL_JOINS}
      LEFT JOIN officialtime ot
            ON ot.employeeID = ?
            AND ot.day        = DAYNAME(ds.cal_date)
            AND ds.cal_date   BETWEEN ot.startDate AND ot.endDate
      ORDER BY ds.cal_date ASC;
    `;

    db.query(
      query,
      [startDate, endDate, personID, personID, personID, personID],
      (err, results) => {
        if (err) {
          console.error('view-attendance-full error:', err);
          return res.status(500).json({ error: err.message });
        }

        const tagged = results.map((row) => ({
          ...row,
          isNew:        row.recordId == null,
          timeIN:       row.timeIN       ?? '',
          breaktimeIN:  row.breaktimeIN  ?? '',
          breaktimeOUT: row.breaktimeOUT ?? '',
          timeOUT:      row.timeOUT      ?? '',
        }));

        withOfficialTimeOverrides(tagged, personID, startDate, endDate)
          .then((withOverrides) => res.json(withOverrides));
      },
    );
  });

  // ─── UPSERT full-month records ────────────────────────────────────────────────
  // FIX: remarks (global save reason) is ONLY written to rows that were actually
  // changed. changedDateKeys is an optional array of date strings sent by the
  // frontend. For rows NOT in that set, remarks is left untouched (CASE … ELSE).
  router.put('/api/view-attendance-full', authenticateToken, requireAdmin, async (req, res) => {
    const { records, remarks, changedDateKeys } = req.body;

    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ error: 'records array is required.' });
    }

    // Build Set for O(1) lookup
    const changedSet = Array.isArray(changedDateKeys)
      ? new Set(changedDateKeys)
      : null;

    const isEmpty = (v) => !v || String(v).trim() === '';

    try {
      let inserted = 0, updated = 0, skipped = 0;
      const modifiedBy =
        (req.user && (req.user.employeeNumber || req.user.username)) || null;

      for (const record of records) {
        const allEmpty =
          isEmpty(record.timeIN) && isEmpty(record.breaktimeIN) &&
          isEmpty(record.breaktimeOUT) && isEmpty(record.timeOUT);

        // Per-record autofill_remarks
        const autofillRemarks =
          record.autofill_remarks != null
            ? String(record.autofill_remarks).trim() || null
            : null;

        // ── Determine if this row should receive the global remarks ──────────
        // For INSERT rows: always write remarks (they are new, admin initiated).
        // For UPDATE rows: only write if date is in changedSet (or changedSet
        // wasn't supplied, in which case we trust the record is in the batch
        // because it was changed — full-month only sends changed rows).
        const rowReceivesRemarks = record.isNew
          ? true
          : changedSet ? changedSet.has(record.date) : true;

        const remarksToWrite = rowReceivesRemarks ? (remarks || null) : null;
        // ────────────────────────────────────────────────────────────────────

        // ── INSERT path ───────────────────────────────────────────────────────
        if (record.isNew) {
          if (allEmpty) { skipped++; continue; }

          const checkSql = `SELECT id FROM attendancerecord WHERE personID = ? AND date = ? LIMIT 1`;
          const existing = await new Promise((resolve, reject) => {
            db.query(checkSql, [record.personID, record.date], (err, rows) => {
              if (err) reject(err); else resolve(rows[0] ?? null);
            });
          });

          if (existing) {
            const updateSql = `
              UPDATE attendancerecord
              SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ?,
                  remarks = CASE WHEN ? IS NOT NULL THEN ? ELSE remarks END,
                  autofill_remarks = COALESCE(?, autofill_remarks),
                  manually_modified = 1,
                  modified_at = NOW(),
                  modified_by = ?
              WHERE id = ?
            `;
            await new Promise((resolve, reject) => {
              db.query(
                updateSql,
                [
                  record.timeIN || null, record.breaktimeIN || null,
                  record.breaktimeOUT || null, record.timeOUT || null,
                  remarksToWrite, remarksToWrite,
                  autofillRemarks,
                  modifiedBy,
                  existing.id,
                ],
                (err) => { if (err) reject(err); else resolve(); },
              );
            });
            updated++;
            logAudit(req.user,
              `Updated Attendance Record (full-month, race-condition) | ${record.date}${remarksToWrite ? ` | Remarks: ${remarksToWrite}` : ''}${autofillRemarks ? ` | AutoFill: ${autofillRemarks}` : ''}`,
              'Attendance Modification – Full View', record.date, record.personID);

            const changes = ['timeIN', 'breaktimeIN', 'breaktimeOUT', 'timeOUT']
              .filter((f) => record[f] && String(record[f]).trim() !== '')
              .map((f) => ({ field: f, before: '', after: record[f] }));
    writeAdjustmentLog(db, req, {
              personID: record.personID, date: record.date, dayOfWeek: record.Day,
              operationType: 'UPDATE', remarks: remarksToWrite, autofillRemarks, changes,
            });

          } else {
            const insertSql = `
              INSERT INTO attendancerecord
                (personID, date, Day, timeIN, breaktimeIN, breaktimeOUT, timeOUT,
                remarks, autofill_remarks, manually_modified, modified_at, modified_by)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(), ?)
            `;
            await new Promise((resolve, reject) => {
              db.query(
                insertSql,
                [
                  record.personID, record.date, record.Day,
                  record.timeIN || null, record.breaktimeIN || null,
                  record.breaktimeOUT || null, record.timeOUT || null,
                  remarksToWrite,
                  autofillRemarks,
                  modifiedBy,
                ],
                (err) => { if (err) reject(err); else resolve(); },
              );
            });
            inserted++;
            logAudit(req.user,
              `Inserted New Attendance Record (full-month) | ${record.date}${remarksToWrite ? ` | Remarks: ${remarksToWrite}` : ''}${autofillRemarks ? ` | AutoFill: ${autofillRemarks}` : ''}`,
              'Attendance Modification – Full View', record.date, record.personID);

            const changes = ['timeIN', 'breaktimeIN', 'breaktimeOUT', 'timeOUT']
              .filter((f) => record[f] && String(record[f]).trim() !== '')
              .map((f) => ({ field: f, before: null, after: record[f] }));
      writeAdjustmentLog(db, req, {
              personID: record.personID, date: record.date, dayOfWeek: record.Day,
              operationType: 'INSERT', remarks: remarksToWrite, autofillRemarks, changes,
            });
          }

        // ── UPDATE path ───────────────────────────────────────────────────────
        } else {
          const fetchSql = `
            SELECT timeIN, breaktimeIN, breaktimeOUT, timeOUT, Day
            FROM attendancerecord
            WHERE personID = ? AND date = ?
          `;
          const oldRow = await new Promise((resolve, reject) => {
            db.query(fetchSql, [record.personID, record.date], (err, rows) => {
              if (err) reject(err); else resolve(rows[0] ?? {});
            });
          });

          const normalize = (v) => (v == null ? '' : String(v).trim());
          const FIELDS = ['timeIN', 'breaktimeIN', 'breaktimeOUT', 'timeOUT'];
          const changes = FIELDS
            .filter((f) => normalize(oldRow[f]) !== normalize(record[f]))
            .map((f) => ({
              field:  f,
              before: normalize(oldRow[f]),
              after:  normalize(record[f]),
            }));

          const LABELS = {
            timeIN: 'Time IN', breaktimeIN: 'Breaktime IN',
            breaktimeOUT: 'Breaktime OUT', timeOUT: 'Time OUT',
          };
          const diffStr = changes
            .map(({ field, before, after }) =>
              `${LABELS[field] || field}: [${before || 'empty'} → ${after || 'empty'}]`
            )
            .join(' | ');

          const updateSql = changes.length > 0
            ? `
            UPDATE attendancerecord
            SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ?,
                remarks = CASE WHEN ? IS NOT NULL THEN ? ELSE remarks END,
                autofill_remarks = COALESCE(?, autofill_remarks),
                manually_modified = 1,
                modified_at = NOW(),
                modified_by = ?
            WHERE personID = ? AND date = ?
          `
            : `
            UPDATE attendancerecord
            SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ?,
                remarks = CASE WHEN ? IS NOT NULL THEN ? ELSE remarks END,
                autofill_remarks = COALESCE(?, autofill_remarks)
            WHERE personID = ? AND date = ?
          `;
          await new Promise((resolve, reject) => {
            db.query(
              updateSql,
              changes.length > 0
                ? [
                    record.timeIN || null, record.breaktimeIN || null,
                    record.breaktimeOUT || null, record.timeOUT || null,
                    remarksToWrite, remarksToWrite,
                    autofillRemarks,
                    modifiedBy,
                    record.personID, record.date,
                  ]
                : [
                    record.timeIN || null, record.breaktimeIN || null,
                    record.breaktimeOUT || null, record.timeOUT || null,
                    remarksToWrite, remarksToWrite,
                    autofillRemarks,
                    record.personID, record.date,
                  ],
              (err) => { if (err) reject(err); else resolve(); },
            );
          });
          updated++;

          if (diffStr) {
            logAudit(req.user,
              `Updated Attendance Record (full-month) | ${record.date} | ${diffStr}${remarksToWrite ? ` | Remarks: ${remarksToWrite}` : ''}${autofillRemarks ? ` | AutoFill: ${autofillRemarks}` : ''}`,
              'Attendance Modification – Full View', record.date, record.personID);

        writeAdjustmentLog(db, req, {
              personID: record.personID, date: record.date,
              dayOfWeek: oldRow.Day || record.Day || null,
              operationType: 'UPDATE', remarks: remarksToWrite, autofillRemarks, changes,
            });
          }
        }
      }

      const personIDs = [...new Set(records.map((r) => r.personID).filter(Boolean))];
      notifyAttendanceChanged('full-month-updated', {
        scope: 'attendancerecord', personIDs, inserted, updated,
      });

      res.json({
        message: `Saved successfully. ${inserted} inserted, ${updated} updated, ${skipped} skipped.`,
        inserted, updated, skipped,
      });
    } catch (err) {
      console.error('view-attendance-full PUT error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ─── GET /api/attendance_adjustment ──────────────────────────────────────────
  router.get('/api/attendance_adjustment', authenticateToken, requireSupervisorModuleAccess(), (req, res) => {
    const {
      personID,
      dateFrom,
      dateTo,
      adjustmentType,
      operationType,
      department,
      source,
      employeeName,
    } = req.query;

    let sql = `
      SELECT
        aal.id,
        aal.personID          AS employeeNumber,
        aal.originalDate,
        aal.dayOfWeek,
        aal.fieldName,
        aal.adjustmentType,
        aal.valueBefore,
        aal.valueAfter,
        aal.operationType,
        aal.remarks,
        aal.autofill_remarks,
        aal.approvedBy,
        aal.adjustedAt,
        CONCAT_WS(' ', pt.firstName, pt.lastName)   AS employeeName,
        COALESCE(da.code, '—')                       AS department
      FROM attendance_adjustment_log aal
      LEFT JOIN person_table pt
        ON pt.agencyEmployeeNum = aal.personID
      LEFT JOIN department_assignment da
        ON da.employeeNumber = aal.personID
      WHERE 1 = 1
    `;

    const params = [];

    if (personID) {
      sql += ' AND aal.personID = ?';
      params.push(String(personID).trim());
    }
    if (dateFrom) {
      sql += ' AND aal.originalDate >= ?';
      params.push(String(dateFrom).slice(0, 10));
    }
    if (dateTo) {
      sql += ' AND aal.originalDate <= ?';
      params.push(String(dateTo).slice(0, 10));
    }
    if (adjustmentType && adjustmentType !== 'all') {
      sql += ' AND aal.adjustmentType = ?';
      params.push(String(adjustmentType));
    }
    if (operationType && operationType !== 'all') {
      sql += ' AND aal.operationType = ?';
      params.push(String(operationType));
    }
    if (department && department !== 'all') {
      sql += ' AND da.code = ?';
      params.push(String(department));
    }
    if (source === 'autofill') {
      sql += " AND aal.autofill_remarks IS NOT NULL AND TRIM(aal.autofill_remarks) <> ''";
    } else if (source === 'manual') {
      sql += " AND (aal.autofill_remarks IS NULL OR TRIM(aal.autofill_remarks) = '')";
    }
    if (employeeName && String(employeeName).trim()) {
      sql +=
        " AND CONCAT_WS(' ', pt.firstName, pt.middleName, pt.lastName) LIKE ?";
      params.push(`%${String(employeeName).trim()}%`);
    }

    sql += ' ORDER BY aal.adjustedAt DESC';

    db.query(sql, params, (err, rows) => {
      if (err) {
        console.error('GET /api/attendance_adjustment error:', err);
        return res.status(500).json({ error: err.message });
      }

      logAudit(
        req.user,
        'Viewed Attendance Adjustment Report',
        'attendance_adjustment_log',
        personID || 'all',
        req.user?.employeeNumber || null,
      );

      res.json(rows);
    });
  });

  /**
  * Restore one attendancerecord row from raw AttendanceRecordInfo punches.
  * @returns {{ success: boolean, personID: string, date: string, error?: string, restoredFromManual?: boolean, remarksCleared?: boolean }}
  */
  const restoreSingleRowFromDevice = async (db, req, personID, date, opts = {}) => {
    const {
      skipAudit = false,
      skipNotify = false,
      remarksOverride = null,
      operationType = 'DEVICE-RESTORE',
      adjustmentNote = null,
    } = opts;
    const personKey = String(personID ?? '').trim();
    const dateYmd = normalizeDateYmd(date);
    if (!personKey || !dateYmd) {
      return { success: false, personID: personKey, date: dateYmd, error: 'Invalid personID or date' };
    }

    const { startTimestamp, endTimestamp } = manilaDayRangeMs(dateYmd, dateYmd);

    const deviceQuery = `
      SELECT
        PersonID, MAX(PersonName) AS PersonName,
        ${manilaYmdSql()} AS Date,
        MIN(CASE WHEN AttendanceState = 1 THEN AttendanceDateTime END) AS Time1,
        MIN(CASE WHEN AttendanceState = 2 THEN AttendanceDateTime END) AS Time2,
        MIN(CASE WHEN AttendanceState = 3 THEN AttendanceDateTime END) AS Time3,
        MAX(CASE WHEN AttendanceState = 4 THEN AttendanceDateTime END) AS Time4,
        MIN(CASE WHEN AttendanceState = 5 THEN AttendanceDateTime END) AS Time5,
        MAX(CASE WHEN AttendanceState = 6 THEN AttendanceDateTime END) AS Time6
      FROM AttendanceRecordInfo
      WHERE PersonID = ? AND AttendanceDateTime BETWEEN ? AND ?
      GROUP BY Date, PersonID
      HAVING Date = ?
      LIMIT 1
    `;

    const deviceRows = await new Promise((resolve, reject) => {
      db.query(deviceQuery, [personKey, startTimestamp, endTimestamp, dateYmd], (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
      });
    });

    if (deviceRows.length === 0) {
      return {
        success: false,
        personID: personKey,
        date: dateYmd,
        error: 'No device punch data found for this employee and date',
      };
    }

    const raw = deviceRows[0];

    const officialTimeQuery = `
      SELECT 
        officialTimeIN, officialTimeOUT,
        officialBreaktimeIN, officialBreaktimeOUT,
        officialHonorariumTimeIN, officialHonorariumTimeOUT,
        officialServiceCreditTimeIN, officialServiceCreditTimeOUT,
        officialOverTimeIN, officialOverTimeOUT
      FROM officialtime
      WHERE employeeID = ? 
        AND DAYNAME(?) = day
        AND ? BETWEEN startDate AND endDate
    `;

    const officialTimeData = await new Promise((resolve, reject) => {
      db.query(officialTimeQuery, [personKey, dateYmd, dateYmd], (err, result) => {
        if (err) reject(err);
        else resolve(result[0] || null);
      });
    });

    const fetchSql = `
      SELECT timeIN, breaktimeIN, breaktimeOUT, timeOUT, day,
            specialType, specialTimeIN, specialTimeOUT,
            remarks, autofill_remarks, manually_modified
      FROM attendancerecord
      WHERE personID = ? AND date = ?
      LIMIT 1
    `;
    const oldRow = await new Promise((resolve, reject) => {
      db.query(fetchSql, [personKey, dateYmd], (err, rows) => {
        if (err) reject(err);
        else resolve(rows[0] || null);
      });
    });

    const newTimeIN = formatTime(convertDeviceMillisToManila(raw.Time1));
    const newBreaktimeIN = formatTime(convertDeviceMillisToManila(raw.Time3));
    const newBreaktimeOUT = formatTime(convertDeviceMillisToManila(raw.Time2));
    const newTimeOUT = formatTime(convertDeviceMillisToManila(raw.Time4));
    const newDay = getDayOfWeek(dateYmd);

    let specialType = null;
    let specialTimeIN = null;
    let specialTimeOUT = null;

    if (raw.Time5 || raw.Time6) {
      const specialTime = convertDeviceMillisToManila(raw.Time5 || raw.Time6);
      const specialResult = determineSpecialType(specialTime, officialTimeData);
      specialType = safeSpecialTypeForDb(specialResult.type);
      specialTimeIN = raw.Time5
        ? formatTime(convertDeviceMillisToManila(raw.Time5))
        : null;
      specialTimeOUT = raw.Time6
        ? formatTime(convertDeviceMillisToManila(raw.Time6))
        : null;
    }

    const normalize = (v) => (v == null ? '' : String(v).trim());
    const wasManuallyModified = Number(oldRow?.manually_modified) === 1;
    const hadRemarks =
      !!normalize(oldRow?.remarks) || !!normalize(oldRow?.autofill_remarks);
    const shouldSetRestoreRemark = wasManuallyModified || hadRemarks;
    const restoreRemarkText = remarksOverride
      ?? (shouldSetRestoreRemark ? DEVICE_RESTORE_REMARK : '');
    const restoreNote = adjustmentNote
      ?? 'Restored from raw device punches — returned to default (admin remarks cleared)';

    const newValues = {
      timeIN: newTimeIN,
      breaktimeIN: newBreaktimeIN,
      breaktimeOUT: newBreaktimeOUT,
      timeOUT: newTimeOUT,
      specialType,
      specialTimeIN,
      specialTimeOUT,
      remarks: restoreRemarkText,
      autofill_remarks: '',
    };
    const TRACK_FIELDS = [
      'timeIN', 'breaktimeIN', 'breaktimeOUT', 'timeOUT',
      'specialType', 'specialTimeIN', 'specialTimeOUT',
      'remarks', 'autofill_remarks',
    ];
    const changes = TRACK_FIELDS
      .filter((f) => normalize(oldRow?.[f]) !== normalize(newValues[f]))
      .map((f) => ({
        field: f,
        before: normalize(oldRow?.[f]),
        after: normalize(newValues[f]),
      }));

    if (oldRow) {
      const updateSql = `
        UPDATE attendancerecord
        SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ?,
            specialType = ?, specialTimeIN = ?, specialTimeOUT = ?, day = ?,
            remarks = ?, autofill_remarks = NULL,
            manually_modified = 0, modified_at = NULL, modified_by = NULL
        WHERE personID = ? AND date = ?
      `;
      await new Promise((resolve, reject) => {
        db.query(
          updateSql,
          [
            newTimeIN, newBreaktimeIN, newBreaktimeOUT, newTimeOUT,
            specialType, specialTimeIN, specialTimeOUT, newDay,
            restoreRemarkText || null,
            personKey, dateYmd,
          ],
          (err) => { if (err) reject(err); else resolve(); },
        );
      });
    } else {
      const insertSql = `
        INSERT INTO attendancerecord
          (personID, date, day, timeIN, breaktimeIN, breaktimeOUT, timeOUT,
          specialType, specialTimeIN, specialTimeOUT,
          remarks, manually_modified, modified_at, modified_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL)
      `;
      await new Promise((resolve, reject) => {
        db.query(
          insertSql,
          [
            personKey, dateYmd, newDay,
            newTimeIN, newBreaktimeIN, newBreaktimeOUT, newTimeOUT,
            specialType, specialTimeIN, specialTimeOUT,
            restoreRemarkText || null,
          ],
          (err) => { if (err) reject(err); else resolve(); },
        );
      });
    }

    const diffStr = changes
      .map(({ field, before, after }) => `${field}: [${before || 'empty'} → ${after || 'empty'}]`)
      .join(' | ');

    if (!skipAudit) {
      logAudit(
        req.user,
        `Restored Attendance from Device | ${dateYmd}${diffStr ? ` | ${diffStr}` : ''}${hadRemarks ? ' | Remarks cleared' : ''}`,
        'Attendance Device',
        dateYmd,
        personKey,
      );
    }

    if (changes.length > 0) {
      writeAdjustmentLog(db, req, {
        personID: personKey,
        date: dateYmd,
        dayOfWeek: oldRow?.day || newDay,
        operationType,
        remarks: restoreNote,
        autofillRemarks: null,
        changes,
      });
    }

    if (!skipNotify) {
      notifyAttendanceChanged('device-restore', {
        scope: 'force-sync-from-device',
        personID: personKey,
        date: dateYmd,
      });
    }

    return {
      success: true,
      personID: personKey,
      date: dateYmd,
      restoredFromManual: wasManuallyModified || hadRemarks,
      remarksCleared: hadRemarks,
      timeIN: newTimeIN,
      breaktimeIN: newBreaktimeIN,
      breaktimeOUT: newBreaktimeOUT,
      timeOUT: newTimeOUT,
      specialType,
      specialTimeIN,
      specialTimeOUT,
    };
  };

  // Update a single raw device punch status (AttendanceRecordInfo.AttendanceState)
  router.patch('/api/attendance-record-state', authenticateToken, requireAdmin, async (req, res) => {
    const { personID, attendanceDateTime, attendanceState } = req.body || {};
    const personKey = String(personID ?? '').trim();
    const ts = Number(attendanceDateTime);
    const newState = Number(attendanceState);

    if (
      !personKey ||
      !Number.isFinite(ts) ||
      !Number.isInteger(newState) ||
      newState < 0 ||
      newState > 6
    ) {
      return res.status(400).json({
        error: 'personID, attendanceDateTime, and attendanceState (0–6) are required',
      });
    }

    try {
      const existing = await new Promise((resolve, reject) => {
        db.query(
          `SELECT AttendanceState FROM AttendanceRecordInfo WHERE PersonID = ? AND AttendanceDateTime = ? LIMIT 1`,
          [personKey, ts],
          (err, rows) => {
            if (err) reject(err);
            else resolve(rows[0] || null);
          },
        );
      });

      if (!existing) {
        return res.status(404).json({ error: 'Attendance record not found' });
      }

      const previousState = Number(existing.AttendanceState);
      if (previousState === newState) {
        return res.json({
          message: 'No change',
          previousState,
          attendanceState: newState,
        });
      }

      await new Promise((resolve, reject) => {
        db.query(
          `UPDATE AttendanceRecordInfo SET AttendanceState = ? WHERE PersonID = ? AND AttendanceDateTime = ?`,
          [newState, personKey, ts],
          (err) => {
            if (err) reject(err);
            else resolve();
          },
        );
      });

      const dateYmd = new Date(ts).toLocaleDateString('en-CA', {
        timeZone: 'Asia/Manila',
      });
      const stateRemark = buildStateCorrectionRemark(previousState, newState);

      let dtrRestored = false;
      try {
        const restoreResult = await restoreSingleRowFromDevice(db, req, personKey, dateYmd, {
          skipAudit: true,
          skipNotify: true,
          remarksOverride: stateRemark,
          operationType: 'STATE-STATUS',
          adjustmentNote: `Punch status corrected in Attendance State (${attendanceStateLabel(previousState)} → ${attendanceStateLabel(newState)})`,
        });
        dtrRestored = restoreResult?.success === true;
      } catch (restoreErr) {
        console.warn('attendance-record-state: DTR restore skipped:', restoreErr.message);
      }

      await new Promise((resolve, reject) => {
        db.query(
          `UPDATE attendancerecord SET remarks = ? WHERE personID = ? AND date = ?`,
          [stateRemark, personKey, dateYmd],
          (err, result) => {
            if (err) reject(err);
            else resolve(result);
          },
        );
      });

      const punchAt = new Date(ts);
      const punchDateText = punchAt.toLocaleDateString('en-US', {
        timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric',
      });
      const punchTimeText = punchAt.toLocaleTimeString('en-US', {
        timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit',
      });
      const fromLabel = attendanceStateLabel(previousState);
      const toLabel = attendanceStateLabel(newState);

      logAudit(
        req.user,
        `Updated punch state ${previousState} → ${newState} | ${dateYmd}`,
        'Attendance State',
        `${personKey}|${ts}`,
        personKey,
        {
          operation: 'update',
          description:
            `Changed the ${punchTimeText} punch on ${punchDateText} from ${fromLabel} to ${toLabel}` +
            (dtrRestored ? ' and rebuilt that day of the DTR' : ''),
          changes: [{
            field: 'attendance_state',
            label: `Punch at ${punchTimeText}`,
            date: dateYmd,
            old: fromLabel,
            new: toLabel,
          }],
          personID: personKey,
          attendanceDateTime: ts,
          previousState,
          newState,
          date: dateYmd,
          dtrRestored,
        },
      );

      notifyAttendanceChanged('attendance-state-updated', {
        scope: 'attendancerecordinfo',
        personIDs: [personKey],
        personID: personKey,
        date: dateYmd,
      });

      res.json({
        message: 'Attendance status updated',
        previousState,
        attendanceState: newState,
        date: dateYmd,
        dtrRestored,
      });
    } catch (err) {
      console.error('PATCH /api/attendance-record-state error:', err);
      res.status(500).json({ error: err.message || 'Failed to update attendance status' });
    }
  });

  // Force-restore a single row from raw device punches (clears manual lock)
  router.post('/api/force-sync-from-device', authenticateToken, requireAdmin, async (req, res) => {
    const { personID, date } = req.body || {};

    if (!personID || !date) {
      return res.status(400).json({ error: 'personID and date are required' });
    }

    try {
      const result = await restoreSingleRowFromDevice(db, req, personID, date);
      if (!result.success) {
        return res.status(result.error?.includes('No device') ? 404 : 400).json({ error: result.error });
      }

      res.json({
        ...result,
        message: result.restoredFromManual
          ? 'Returned data from the device — admin remarks cleared'
          : 'Row restored from device data',
      });
    } catch (err) {
      console.error('force-sync-from-device error:', err);
      res.status(500).json({ error: err.message || 'Failed to restore from device' });
    }
  });

  // Bulk force-restore locked rows from raw device punches
  router.post('/api/bulk-force-sync-from-device', authenticateToken, requireAdmin, async (req, res) => {
    const { rows } = req.body || {};

    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: 'rows array is required' });
    }
    if (rows.length > 200) {
      return res.status(400).json({ error: 'Maximum 200 rows per bulk restore request' });
    }

    let restored = 0;
    let failed = 0;
    const errors = [];
    const restoredRows = [];

    try {
      for (const row of rows) {
        const personID = row?.personID;
        const date = row?.date;
        if (!personID || !date) {
          failed++;
          errors.push({ personID, date, error: 'personID and date are required' });
          continue;
        }

        try {
          const result = await restoreSingleRowFromDevice(db, req, personID, date, {
            skipAudit: true,
            skipNotify: true,
          });
          if (result.success) {
            restored++;
            restoredRows.push({
              personID: result.personID,
              date: result.date,
              restoredFromManual: result.restoredFromManual,
            });
          } else {
            failed++;
            errors.push({
              personID: result.personID,
              date: result.date,
              error: result.error || 'Restore failed',
            });
          }
        } catch (rowErr) {
          failed++;
          errors.push({
            personID,
            date,
            error: rowErr?.message || String(rowErr),
          });
        }
      }

      if (restored > 0) {
        const personIDs = [...new Set(restoredRows.map((r) => r.personID).filter(Boolean))];
        const dates = [...new Set(restoredRows.map((r) => r.date).filter(Boolean))];

        logAudit(
          req.user,
          `Bulk Restored Attendance from Device | ${restored} row(s)${failed ? `, ${failed} failed` : ''}`,
          'Attendance Device',
          dates.length === 1 ? dates[0] : `${dates[0]} to ${dates[dates.length - 1]}`,
          personIDs.length === 1 ? personIDs[0] : personIDs.join(', '),
        );

        notifyAttendanceChanged('device-restore-bulk', {
          scope: 'bulk-force-sync-from-device',
          personIDs,
          dates,
          restored,
          failed,
        });
      }

      res.json({
        success: true,
        restored,
        failed,
        restoredRows,
        errors: errors.slice(0, 20),
        message:
          restored > 0
            ? `Restored ${restored} row(s) from device data${failed ? ` (${failed} failed)` : ''}`
            : 'No rows were restored',
      });
    } catch (err) {
      console.error('bulk-force-sync-from-device error:', err);
      res.status(500).json({ error: err.message || 'Bulk restore failed' });
    }
  });

  // ─── One-day Official Time overrides ─────────────────────────────────────────
  // Replaces the weekly schedule for specific dates only (e.g. a webinar day that
  // ends at 4:00 PM). The weekly officialtime rows are never modified.
  const OVERRIDE_MAX_DAYS = 31;

  router.get('/api/official-time-overrides', authenticateToken, requireEmployeeAccess((req) => req.query.personId), (req, res) => {
    const personId = String(req.query.personId || '').trim();
    const startDate = overrideYmd(req.query.startDate);
    const endDate = overrideYmd(req.query.endDate);
    if (!personId || !startDate || !endDate) {
      return res.status(400).json({ error: 'personId, startDate and endDate are required.' });
    }
    db.query(
      `SELECT * FROM official_time_date_override
       WHERE employeeID = ? AND override_date BETWEEN ? AND ?
       ORDER BY override_date`,
      [personId, startDate, endDate],
      (err, results) => {
        if (err) {
          console.error('official-time-overrides GET error:', err.message || err);
          return res.status(500).json({ error: 'Failed to load schedule overrides.' });
        }
        res.json((results || []).map(formatOverrideRow));
      },
    );
  });

  router.post('/api/official-time-overrides', authenticateToken, requireAdmin, (req, res) => {
    const personID = String(req.body?.personID || '').trim();
    // Either an explicit list of dates (need not be consecutive) or a from/to range.
    const listedDates = Array.isArray(req.body?.dates)
      ? [...new Set(req.body.dates.map(overrideYmd).filter(Boolean))].sort()
      : null;
    const dateFrom = listedDates ? listedDates[0] : overrideYmd(req.body?.dateFrom);
    const dateTo = listedDates ? listedDates[listedDates.length - 1] : (overrideYmd(req.body?.dateTo) || dateFrom);
    const timeIN = normalizeClock(req.body?.officialTimeIN);
    const timeOUT = normalizeClock(req.body?.officialTimeOUT);
    const breakInRaw = String(req.body?.officialBreaktimeIN ?? '').trim();
    const breakOutRaw = String(req.body?.officialBreaktimeOUT ?? '').trim();
    const breakIN = breakInRaw ? normalizeClock(breakInRaw) : null;
    const breakOUT = breakOutRaw ? normalizeClock(breakOutRaw) : null;
    const reason = String(req.body?.reason || '').trim().slice(0, 255);

    if (!personID || !dateFrom) {
      return res.status(400).json({ error: 'Employee and date are required.' });
    }
    if (dateTo < dateFrom) {
      return res.status(400).json({ error: 'End date must be on or after the start date.' });
    }
    if (!timeIN || !timeOUT) {
      return res.status(400).json({ error: 'Official Time In and Time Out are required (e.g. 07:00 AM).' });
    }
    if ((breakInRaw && !breakIN) || (breakOutRaw && !breakOUT) || (!!breakIN !== !!breakOUT)) {
      return res.status(400).json({ error: 'Set both Break In and Break Out, or leave both blank.' });
    }

    // The listed dates as given, or every calendar date in the range (UTC math avoids timezone drift).
    const dates = listedDates ? [...listedDates] : [];
    if (!listedDates) {
      const cursor = new Date(`${dateFrom}T00:00:00Z`);
      const last = new Date(`${dateTo}T00:00:00Z`);
      while (cursor <= last && dates.length <= OVERRIDE_MAX_DAYS) {
        dates.push(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
    }
    if (dates.length > OVERRIDE_MAX_DAYS) {
      return res.status(400).json({ error: `Pick at most ${OVERRIDE_MAX_DAYS} days at a time.` });
    }

    const createdBy = String(req.user?.employeeNumber || req.user?.username || '').slice(0, 100) || null;
    const values = dates.map((d) => [personID, d, timeIN, timeOUT, breakIN, breakOUT, reason || null, createdBy]);
    db.query(
      `INSERT INTO official_time_date_override
         (employeeID, override_date, officialTimeIN, officialTimeOUT, officialBreaktimeIN, officialBreaktimeOUT, reason, created_by)
       VALUES ?
       ON DUPLICATE KEY UPDATE
         officialTimeIN = VALUES(officialTimeIN),
         officialTimeOUT = VALUES(officialTimeOUT),
         officialBreaktimeIN = VALUES(officialBreaktimeIN),
         officialBreaktimeOUT = VALUES(officialBreaktimeOUT),
         reason = VALUES(reason),
         created_by = VALUES(created_by)`,
      [values],
      (err) => {
        if (err) {
          console.error('official-time-overrides POST error:', err.message || err);
          return res.status(500).json({ error: 'Failed to save the schedule override.' });
        }
        logAudit(req.user, 'create', 'Official Time Override', dates.join(','), personID, {
          dates,
          officialTimeIN: timeIN,
          officialTimeOUT: timeOUT,
          officialBreaktimeIN: breakIN,
          officialBreaktimeOUT: breakOUT,
          reason,
        });
        db.query(
          `SELECT * FROM official_time_date_override WHERE employeeID = ? AND override_date IN (?) ORDER BY override_date`,
          [personID, dates],
          (err2, rows) => {
            res.json({ success: true, overrides: err2 ? [] : (rows || []).map(formatOverrideRow) });
          },
        );
      },
    );
  });

  router.delete('/api/official-time-overrides/:id', authenticateToken, requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid override id.' });
    }
    db.query('SELECT * FROM official_time_date_override WHERE id = ?', [id], (err, rows) => {
      if (err) {
        console.error('official-time-overrides DELETE lookup error:', err.message || err);
        return res.status(500).json({ error: 'Failed to remove the schedule override.' });
      }
      const existing = rows?.[0];
      if (!existing) return res.status(404).json({ error: 'Schedule override not found.' });
      db.query('DELETE FROM official_time_date_override WHERE id = ?', [id], (err2) => {
        if (err2) {
          console.error('official-time-overrides DELETE error:', err2.message || err2);
          return res.status(500).json({ error: 'Failed to remove the schedule override.' });
        }
        logAudit(
          req.user,
          'delete',
          'Official Time Override',
          overrideYmd(existing.override_date),
          existing.employeeID,
          formatOverrideRow(existing),
        );
        res.json({ success: true });
      });
    });
  });

  module.exports = router;
