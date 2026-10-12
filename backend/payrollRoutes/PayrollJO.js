const db = require("../db");
const express = require('express');
const router = express.Router();
const { notifyPayrollChanged } = require('../socket/socketService');
const { authenticateToken, logAudit, requireAdmin, requireSelfOrAdmin } = require('../middleware/auth');

// =========================
// CRUD ROUTES
// =========================

// GET all JO payroll records with item_table and department joins
router.get('/payroll-jo', authenticateToken, requireAdmin, (req, res) => {
  const { employeeNumber, startDate, endDate } = req.query;

  // When called with specific params, just check for existence (used by duplicate pre-check).
  // Same test as POST /payroll-jo: ANY payroll row for the employee + period blocks the
  // insert (a Regular payroll row too), so report it with its type to explain why.
  if (employeeNumber && startDate && endDate) {
    const checkQuery = `
      SELECT id,
             CASE WHEN rh IS NOT NULL AND rh != '' THEN 'Job Order' ELSE 'Regular' END AS payrollType
      FROM payroll_processing
      WHERE employeeNumber = ? AND startDate = ? AND endDate = ?
      LIMIT 1
    `;
    db.query(checkQuery, [employeeNumber, startDate, endDate], (err, result) => {
      if (err) {
        console.error('Error checking JO payroll record:', err);
        return res.status(500).json({ message: 'Error checking record' });
      }
      return res.json(result);
    });
    return;
  }

  const sql = `
  SELECT 
    p.id,
    p.employeeNumber,
    CONCAT_WS(', ', pt.lastName, CONCAT_WS(' ', pt.firstName, pt.middleName, pt.nameExtension)) AS name, 
    p.startDate,
    p.endDate,
    p.h,
    p.m,
    p.rh,
    p.rm,
    p.rs,
    p.grossSalary,
    p.netSalary,
    p.dateCreated,
    p.status,
    itt.item_description AS position,
    da.code AS department,
    da.name AS departmentName,
    sgt.sg_number,
    CASE itt.step
      WHEN 'step1' THEN sgt.step1
      WHEN 'step2' THEN sgt.step2
      WHEN 'step3' THEN sgt.step3
      WHEN 'step4' THEN sgt.step4
      WHEN 'step5' THEN sgt.step5
      WHEN 'step6' THEN sgt.step6
      WHEN 'step7' THEN sgt.step7
      WHEN 'step8' THEN sgt.step8
      ELSE NULL
    END AS ratePerDay,
    oar.overallRenderedOfficialTime,
    oar.overallRenderedOfficialTimeTardiness AS hms,
    COALESCE(rt.sss, '0') AS sssContribution,
    COALESCE(rt.pagibig, '0') AS pagibigContribution,
    COALESCE(ph.PhilHealthContribution, 0) AS philhealthContribution
  FROM payroll_processing p
  LEFT JOIN person_table pt ON TRIM(pt.agencyEmployeeNum) REGEXP '^[0-9]+$' AND TRIM(pt.agencyEmployeeNum) = p.employeeNumber
  LEFT JOIN (
    SELECT CAST(TRIM(employeeID) AS UNSIGNED) AS empNum, MAX(id) AS max_id
    FROM item_table
    WHERE TRIM(employeeID) REGEXP '^[0-9]+$'
    GROUP BY empNum
  ) itt_max ON itt_max.empNum = p.employeeNumber
  LEFT JOIN item_table itt ON itt.id = itt_max.max_id
  LEFT JOIN salary_grade_table sgt ON sgt.sg_number = itt.salary_grade 
    AND sgt.effectivityDate = itt.effectivityDate
  LEFT JOIN (
    SELECT CAST(TRIM(employeeNumber) AS UNSIGNED) AS empNum, MAX(id) AS max_id
    FROM department_assignment
    WHERE TRIM(employeeNumber) REGEXP '^[0-9]+$'
    GROUP BY empNum
  ) da_max ON da_max.empNum = p.employeeNumber
  LEFT JOIN department_assignment da ON da.id = da_max.max_id
  LEFT JOIN overall_attendance_record oar 
    ON TRIM(oar.personID) REGEXP '^[0-9]+$' AND TRIM(oar.personID) = p.employeeNumber 
    AND oar.startDate = p.startDate 
    AND oar.endDate = p.endDate
  LEFT JOIN remittance_table rt 
    ON TRIM(rt.employeeNumber) REGEXP '^[0-9]+$' AND CAST(TRIM(rt.employeeNumber) AS UNSIGNED) = p.employeeNumber
  -- Latest PhilHealth contribution, same source as the regular payroll.
  LEFT JOIN (
    SELECT employeeNumber, MAX(id) AS max_id
    FROM philhealth
    GROUP BY employeeNumber
  ) ph_max ON ph_max.employeeNumber = p.employeeNumber
  LEFT JOIN philhealth ph ON ph.employeeNumber = p.employeeNumber AND ph.id = ph_max.max_id
  WHERE p.rh IS NOT NULL AND p.rh != ""
  ORDER BY p.dateCreated DESC
`;

  db.query(sql, (err, result) => {
    if (err) {
      console.error('Error fetching JO payroll records:', err);
      return res.status(500).json({ message: 'Error fetching records' });
    }

    res.json(result);
  });
});

// GET specific JO payroll record by ID
router.get('/payroll-jo/:id', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const sql = `
  SELECT 
    p.id,
    p.employeeNumber,
    CONCAT_WS(', ', pt.lastName, CONCAT_WS(' ', pt.firstName, pt.middleName, pt.nameExtension)) AS name, 
    p.startDate,
    p.endDate,
    p.h,
    p.m,
    p.rh,
    p.rm,
    p.rs,
    p.grossSalary,
    p.netSalary,
    p.dateCreated,
    p.status,
    itt.item_description AS position,

    da.code AS department,
    da.name AS departmentName,
    sgt.sg_number,
    CASE itt.step
      WHEN 'step1' THEN sgt.step1
      WHEN 'step2' THEN sgt.step2
      WHEN 'step3' THEN sgt.step3
      WHEN 'step4' THEN sgt.step4
      WHEN 'step5' THEN sgt.step5
      WHEN 'step6' THEN sgt.step6
      WHEN 'step7' THEN sgt.step7
      WHEN 'step8' THEN sgt.step8
      ELSE NULL
    END AS ratePerDay,
    oar.overallRenderedOfficialTime,
    oar.overallRenderedOfficialTimeTardiness AS hms
  FROM payroll_processing p
  LEFT JOIN person_table pt ON TRIM(pt.agencyEmployeeNum) REGEXP '^[0-9]+$' AND TRIM(pt.agencyEmployeeNum) = p.employeeNumber
  LEFT JOIN (
    SELECT CAST(TRIM(employeeID) AS UNSIGNED) AS empNum, MAX(id) AS max_id
    FROM item_table
    WHERE TRIM(employeeID) REGEXP '^[0-9]+$'
    GROUP BY empNum
  ) itt_max ON itt_max.empNum = p.employeeNumber
  LEFT JOIN item_table itt ON itt.id = itt_max.max_id
  LEFT JOIN salary_grade_table sgt ON sgt.sg_number = itt.salary_grade 
    AND sgt.effectivityDate = itt.effectivityDate
  LEFT JOIN (
    SELECT CAST(TRIM(employeeNumber) AS UNSIGNED) AS empNum, MAX(id) AS max_id
    FROM department_assignment
    WHERE TRIM(employeeNumber) REGEXP '^[0-9]+$'
    GROUP BY empNum
  ) da_max ON da_max.empNum = p.employeeNumber
  LEFT JOIN department_assignment da ON da.id = da_max.max_id
  LEFT JOIN overall_attendance_record oar 
    ON TRIM(oar.personID) REGEXP '^[0-9]+$' AND TRIM(oar.personID) = p.employeeNumber 
    AND oar.startDate = p.startDate 
    AND oar.endDate = p.endDate
  WHERE p.id = ? 
    AND p.rh IS NOT NULL AND p.rh != ""
`;

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error('Error fetching JO payroll record:', err);
      return res.status(500).json({ message: 'Error fetching record' });
    }
    if (result.length === 0)
      return res.status(404).json({ message: 'Payroll record not found' });

    res.json(result[0]);
  });
});

// SEARCH JO payroll records
router.get('/payroll-jo/search', authenticateToken, requireAdmin, (req, res) => {
  const { searchTerm } = req.query;

  const sql = `
  SELECT 
    p.id,
    p.employeeNumber,
    CONCAT_WS(', ', pt.lastName, CONCAT_WS(' ', pt.firstName, pt.middleName, pt.nameExtension)) AS name, 
    p.startDate,
    p.endDate,
    p.h,
    p.m,
    p.rh,
    p.rm,
    p.rs,
    p.grossSalary,
    p.netSalary,
    p.dateCreated,
    itt.item_description AS position,
    da.code AS department,
    da.name AS departmentName,
    sgt.sg_number,
    CASE itt.step
      WHEN 'step1' THEN sgt.step1
      WHEN 'step2' THEN sgt.step2
      WHEN 'step3' THEN sgt.step3
      WHEN 'step4' THEN sgt.step4
      WHEN 'step5' THEN sgt.step5
      WHEN 'step6' THEN sgt.step6
      WHEN 'step7' THEN sgt.step7
      WHEN 'step8' THEN sgt.step8
      ELSE NULL
    END AS ratePerDay,
    oar.overallRenderedOfficialTime,
    oar.overallRenderedOfficialTimeTardiness AS hms
  FROM payroll_processing p
  LEFT JOIN person_table pt ON TRIM(pt.agencyEmployeeNum) REGEXP '^[0-9]+$' AND TRIM(pt.agencyEmployeeNum) = p.employeeNumber
  LEFT JOIN (
    SELECT CAST(TRIM(employeeID) AS UNSIGNED) AS empNum, MAX(id) AS max_id
    FROM item_table
    WHERE TRIM(employeeID) REGEXP '^[0-9]+$'
    GROUP BY empNum
  ) itt_max ON itt_max.empNum = p.employeeNumber
  LEFT JOIN item_table itt ON itt.id = itt_max.max_id
  LEFT JOIN salary_grade_table sgt ON sgt.sg_number = itt.salary_grade 
    AND sgt.effectivityDate = itt.effectivityDate
  LEFT JOIN (
    SELECT CAST(TRIM(employeeNumber) AS UNSIGNED) AS empNum, MAX(id) AS max_id
    FROM department_assignment
    WHERE TRIM(employeeNumber) REGEXP '^[0-9]+$'
    GROUP BY empNum
  ) da_max ON da_max.empNum = p.employeeNumber
  LEFT JOIN department_assignment da ON da.id = da_max.max_id
  LEFT JOIN overall_attendance_record oar 
    ON TRIM(oar.personID) REGEXP '^[0-9]+$' AND TRIM(oar.personID) = p.employeeNumber 
    AND oar.startDate = p.startDate 
    AND oar.endDate = p.endDate
  WHERE p.rh IS NOT NULL AND p.rh != ""
    AND (p.employeeNumber LIKE ? OR pt.lastName LIKE ? OR pt.firstName LIKE ?)
  ORDER BY p.dateCreated DESC
`;

  const searchPattern = `%${searchTerm}%`;

  db.query(
    sql,
    [searchPattern, searchPattern, searchPattern],
    (err, result) => {
      if (err) {
        console.error('Error searching JO payroll records:', err);
        return res.status(500).json({ message: 'Error searching records' });
      }

      res.json(result);
    }
  );
});

// CREATE JO payroll record
// CREATE JO payroll record
router.post('/payroll-jo', authenticateToken, requireAdmin, async (req, res) => {
  const {
    employeeNumber,
    startDate,
    endDate,
    h,
    m,
    s,
    rh,
    rm,
    rs,
    department,
  } = req.body;

  try {
    // Rendered time must be greater than zero — hours, minutes and seconds together,
    // so e.g. 0:45 rendered is accepted (rh 0, rm 45).
    const renderedSeconds =
      (Number(rh) || 0) * 3600 + (Number(rm) || 0) * 60 + (Number(rs) || 0);
    if (!(renderedSeconds > 0)) {
      return res.status(400).json({
        error: 'Rendered time is required and must be greater than 0 for Payroll JO submission.',
        employeeNumber: employeeNumber,
      });
    }

    const checkQuery = `
      SELECT id FROM payroll_processing 
      WHERE employeeNumber = ? AND startDate = ? AND endDate = ?
      LIMIT 1
    `;

    const [existing] = await db
      .promise()
      .query(checkQuery, [employeeNumber, startDate, endDate]);

    if (existing.length > 0) {
      console.log(
        `Duplicate JO payroll found - skipping employee ${employeeNumber} for period ${startDate} to ${endDate}`
      );
      return res.status(409).json({
        error: 'Payroll record already exists for this employee and period.',
      });
    }

    const insertSql = `
      INSERT INTO payroll_processing 
        (employeeNumber, name, startDate, endDate, h, m, s, rh, rm, rs, department, status, dateCreated)
      SELECT 
        ?,  
        CONCAT_WS(', ', pt.lastName, CONCAT_WS(' ', pt.firstName, pt.middleName, pt.nameExtension)) AS name,
        ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NOW()
      FROM person_table pt
      WHERE pt.agencyEmployeeNum = ?;
    `;

    const [result] = await db.promise().query(insertSql, [
      employeeNumber,
      startDate,
      endDate,
      h || 0,
      m || 0,
      s || 0,
      Number(rh) || 0,
      rm || null,
      rs || null,
      department || null,
      employeeNumber,
    ]);

    // INSERT … SELECT FROM person_table inserts nothing when the employee has no
    // personal (PDS) record — report that instead of a false "added successfully".
    if (!result || result.affectedRows === 0) {
      return res.status(422).json({
        error: 'No personal record (PDS) found for this employee, so the payroll row could not be created. Add the employee in Personal Information first.',
        employeeNumber,
      });
    }

    logAudit(
      req.user,
      'insert',
      'Payroll Processing (JO)',
      result.insertId,
      employeeNumber
    );

    notifyPayrollChanged('created', {
      module: 'payroll-jo',
      id: result.insertId,
      employeeNumber,
    });

    res.status(201).json({
      message: 'JO payroll record added successfully',
      id: result.insertId,
    });
  } catch (err) {
    console.error('Error adding JO payroll record:', err);
    try {
      logAudit(req.user, 'Insert Failed', 'Payroll Processing (JO)', null, req.body.employeeNumber || null);
    } catch (e) {
      console.error('Audit log error:', e);
    }
    res.status(500).json({ message: 'Error adding payroll record' });
  }
});

// UPDATE JO payroll record
router.put('/payroll-jo/:id', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const {
    employeeNumber,
    name,
    startDate,
    endDate,
    h,
    m,
    s,
    rh,
    rm,
    rs,
    grossSalary,
    netSalary,
  } = req.body;

  const sql = `
    UPDATE payroll_processing
    SET employeeNumber = ?, name = ?, startDate = ?, endDate = ?, 
        h = ?, m = ?, s = ?, rh = ?, rm = ?, rs = ?,
        grossSalary = ?, netSalary = ?
    WHERE id = ?
  `;

  db.query(
    sql,
    [
      employeeNumber,
      name,
      startDate,
      endDate,
      h,
      m,
      s,
      rh,
      rm,
      rs,
      grossSalary,
      netSalary,
      id,
    ],
    (err, result) => {
      if (err) {
        console.error('Error updating JO payroll record:', err);
        logAudit(req.user, 'Update Failed', 'payroll_processing_jo', id, employeeNumber);
        return res
          .status(500)
          .json({ message: 'Error updating payroll record' });
      }
      if (result.affectedRows === 0)
        return res.status(404).json({ message: 'Payroll record not found' });

      logAudit(req.user, 'Update', 'payroll_processing_jo', id, employeeNumber);
      notifyPayrollChanged('updated', {
        module: 'payroll-jo',
        id,
        employeeNumber,
      });
      res.json({ message: 'JO payroll record updated successfully' });
    }
  );
});

// DELETE JO payroll record
router.delete('/payroll-jo/:id', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const sql = `DELETE FROM payroll_processing WHERE id = ?`;

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error('Error deleting JO payroll record:', err);
      logAudit(req.user, 'Delete Failed', 'payroll_processing_jo', id, null);
      return res.status(500).json({ message: 'Error deleting payroll record' });
    }
    if (result.affectedRows === 0)
      return res.status(404).json({ message: 'Payroll record not found' });

    logAudit(req.user, 'Delete', 'payroll_processing_jo', id, null);
    notifyPayrollChanged('deleted', { module: 'payroll-jo', id });
    res.json({ message: 'JO payroll record deleted successfully' });
  });
});

// UPDATE SSS and PAGIBIG contributions in remittance_table
router.put('/payroll-jo/:id/contributions', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const { employeeNumber, sssContribution, pagibigContribution } = req.body;

  if (!employeeNumber) {
    return res.status(400).json({ message: 'Employee number is required' });
  }

  // First, check if remittance record exists for this employee
  const checkSql = `SELECT id FROM remittance_table WHERE employeeNumber = ?`;
  
  db.query(checkSql, [employeeNumber], (err, result) => {
    if (err) {
      console.error('Error checking remittance record:', err);
      return res.status(500).json({ message: 'Error checking remittance record' });
    }

    if (result.length === 0) {
      // Create new remittance record if it doesn't exist
      const insertSql = `
        INSERT INTO remittance_table (employeeNumber, sss, pagibig)
        VALUES (?, ?, ?)
      `;
      db.query(
        insertSql,
        [employeeNumber, sssContribution || 0, pagibigContribution || 0],
        (insertErr, insertResult) => {
          if (insertErr) {
            console.error('Error creating remittance record:', insertErr);
            logAudit(req.user, 'Insert Failed', 'remittance_table', null, employeeNumber);
            return res.status(500).json({ message: 'Error creating remittance record' });
          }
          logAudit(req.user, 'Create', 'remittance_table', insertResult.insertId, employeeNumber);
          notifyPayrollChanged('updated', {
            module: 'remittance',
            employeeNumber,
          });
          res.json({ message: 'Contributions updated successfully' });
        }
      );
    } else {
      // Update existing remittance record
      const updateSql = `
        UPDATE remittance_table
        SET sss = ?, pagibig = ?
        WHERE employeeNumber = ?
      `;
      db.query(
        updateSql,
        [sssContribution || 0, pagibigContribution || 0, employeeNumber],
        (updateErr, updateResult) => {
          if (updateErr) {
            console.error('Error updating remittance record:', updateErr);
            logAudit(req.user, 'Update Failed', 'remittance_table', result[0].id, employeeNumber);
            return res.status(500).json({ message: 'Error updating remittance record' });
          }
          logAudit(req.user, 'Update', 'remittance_table', result[0].id, employeeNumber);
          notifyPayrollChanged('updated', {
            module: 'remittance',
            employeeNumber,
          });
          res.json({ message: 'Contributions updated successfully' });
        }
      );
    }
  });
});

// GET official time schedule with time ranges
// GET official time schedule with smart day formatting
router.get('/official-time/:employeeNumber', authenticateToken, requireSelfOrAdmin('employeeNumber'), (req, res) => {
  const { employeeNumber } = req.params;
  // Optional payroll period (YYYY-MM-DD) — picks the schedule block covering it.
  const periodStart = /^\d{4}-\d{2}-\d{2}/.test(String(req.query.start || '')) ? String(req.query.start).slice(0, 10) : null;
  const periodEnd = /^\d{4}-\d{2}-\d{2}/.test(String(req.query.end || '')) ? String(req.query.end).slice(0, 10) : null;

  const sql = `
    SELECT
      day,
      officialTimeIN,
      officialTimeOUT,
      officialBreaktimeIN,
      officialBreaktimeOUT,
      startDate,
      endDate
    FROM officialtime
    WHERE employeeID = ?
      AND officialTimeIN IS NOT NULL 
      AND officialTimeIN != '00:00:00 AM' 
      AND officialTimeIN != ''
      AND officialTimeOUT IS NOT NULL 
      AND officialTimeOUT != '00:00:00 PM'
      AND officialTimeOUT != ''
    ORDER BY 
      FIELD(day, 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')
  `;

  db.query(sql, [employeeNumber], (err, allRows) => {
    if (err) {
      console.error('Error fetching official time:', err);
      return res.status(500).json({ message: 'Error fetching official time' });
    }

    // An employee can have several schedule blocks (one per date range). Use the
    // block overlapping the payroll period (latest start wins); otherwise the latest block.
    const blockKey = (r) => `${r.startDate || ''}|${r.endDate || ''}`;
    const blocks = [...new Set(allRows.map(blockKey))]
      .map((key) => {
        const [start, end] = key.split('|');
        return { key, start, end };
      })
      .sort((a, b) => String(b.start).localeCompare(String(a.start)));
    const overlapping = periodStart && periodEnd
      ? blocks.find((b) => (!b.start || b.start <= periodEnd) && (!b.end || b.end >= periodStart))
      : null;
    const chosen = overlapping || blocks[0];
    const result = chosen ? allRows.filter((r) => blockKey(r) === chosen.key) : [];

    if (result.length === 0) {
      return res.json({
        days: [],
        daysCovered: '—',
        numberOfDays: 0,
        timeRange: '—',
        dailyHours: null,
        hoursByDay: {},
      });
    }

    // "hh:mm:ss AM" → minutes after midnight; hour "00" is the blank placeholder.
    const toMinutes = (value) => {
      const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
      if (!m || Number(m[1]) === 0) return null;
      const h = Number(m[1]) % 12 + (m[3].toUpperCase() === 'PM' ? 12 : 0);
      return h * 60 + Number(m[2]);
    };
    // Hours per day = (time out − time in) − the part of the break inside that span.
    const hoursByDay = {};
    for (const r of result) {
      const tin = toMinutes(r.officialTimeIN);
      const tout = toMinutes(r.officialTimeOUT);
      if (tin == null || tout == null || tout <= tin) continue;
      const bin = toMinutes(r.officialBreaktimeIN);
      const bout = toMinutes(r.officialBreaktimeOUT);
      const breakMin = bin != null && bout != null && bout > bin
        ? Math.max(0, Math.min(bout, tout) - Math.max(bin, tin))
        : 0;
      hoursByDay[r.day] = Math.round(((tout - tin - breakMin) / 60) * 100) / 100;
    }
    // Most common daily hours (ties → the longer day) is the length of one "day".
    const freq = {};
    Object.values(hoursByDay).forEach((h) => { freq[h] = (freq[h] || 0) + 1; });
    const dailyHours = Object.keys(freq).length
      ? Number(Object.keys(freq).sort((a, b) => freq[b] - freq[a] || b - a)[0])
      : null;

    const days = [...new Set(result.map((row) => row.day))];
    const dayAbbreviations = {
      Monday: 'M',
      Tuesday: 'T',
      Wednesday: 'W',
      Thursday: 'Th',
      Friday: 'F',
      Saturday: 'S',
      Sunday: 'Su',
    };

    const dayOrder = [
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ];

    // Function to format days intelligently
    function formatDaysCovered(days) {
      if (days.length === 0) return '—';
      if (days.length === 1) return dayAbbreviations[days[0]];

      // Map days to their indices
      const dayIndices = days.map((day) => dayOrder.indexOf(day));

      // Check if days are consecutive
      let isConsecutive = true;
      for (let i = 1; i < dayIndices.length; i++) {
        if (dayIndices[i] !== dayIndices[i - 1] + 1) {
          isConsecutive = false;
          break;
        }
      }

      if (isConsecutive) {
        // Format as range: "M-F"
        return `${dayAbbreviations[days[0]]}-${
          dayAbbreviations[days[days.length - 1]]
        }`;
      } else {
        // Format as comma-separated: "M, T, W, F"
        return days.map((day) => dayAbbreviations[day]).join(', ');
      }
    }

    const daysCovered = formatDaysCovered(days);

    // Get the time range from the first record (assuming all have same times)
    const timeIN = result[0].officialTimeIN;
    const timeOUT = result[0].officialTimeOUT;
    const timeRange = `${timeIN} - ${timeOUT}`;

    res.json({
      days: days,
      daysCovered: daysCovered,
      numberOfDays: days.length,
      timeRange: timeRange,
      officialTimeIN: timeIN,
      officialTimeOUT: timeOUT,
      breakTimeIN: result[0].officialBreaktimeIN || null,
      breakTimeOUT: result[0].officialBreaktimeOUT || null,
      dailyHours,
      hoursByDay,
      scheduleStart: chosen.start || null,
      scheduleEnd: chosen.end || null,
    });
  });
});

router.post('/export-to-finalized', authenticateToken, requireAdmin, async (req, res) => {
  const payrollData = req.body;

  if (!Array.isArray(payrollData) || payrollData.length === 0) {
    return res.status(400).json({ error: 'No payroll data provided' });
  }

  // Insert into payroll_processed with only the columns needed for Job Order payroll
  // Note: payroll_processed has many columns, but we only populate the ones we need
  const insertQuery = `
    INSERT INTO payroll_processed (
      employeeNumber, department, startDate, endDate, name, position,
      grossSalary, h, m, s, netSalary, sss, rh, abs, pagibigFundCont, PhilHealthContribution
    ) VALUES ?
  `;

  // Map array of records for bulk insert
  const values = payrollData.map((row) => [
    row.employeeNumber || null,
    row.department || null,
    row.startDate || null,
    row.endDate || null,
    row.name || '',
    row.position || '',
    row.grossAmount || row.grossSalary || 0, // Support both field names
    row.h || 0,
    row.m || 0,
    row.s || 0,
    row.netSalary || 0,
    row.sssContribution || row.sss || 0, // Support both field names
    row.rh || 0,
    row.abs || 0,
    row.pagibigContribution || 0,
    row.philhealthContribution || 0,
  ]);

  db.query(insertQuery, [values], (err, result) => {
    if (err) {
      console.error('Error exporting payroll to payroll_processed table:', err);
      console.error('Error details:', {
        code: err.code,
        sqlMessage: err.sqlMessage,
        sqlState: err.sqlState,
        errno: err.errno,
      });
      const employeeNumbers = payrollData
        .map((entry) => entry.employeeNumber)
        .join(', ');
      logAudit(
        req.user,
        'create_failed',
        'payroll_processed',
        null,
        employeeNumbers
      );
      return res.status(500).json({ 
        error: 'Database error during export',
        details: err.sqlMessage || err.message,
        code: err.code
      });
    }

    // Log successful insertion
    const employeeNumbers = payrollData
      .map((entry) => entry.employeeNumber)
      .join(', ');
    logAudit(
      req.user,
      'create',
      'payroll_processed',
      result.insertId,
      employeeNumbers
    );

    // Update status in payroll_processing to 1 (processed)
    // Build WHERE clause to match specific records by employeeNumber, startDate, and endDate
    const updateConditions = payrollData
      .map(() => '(employeeNumber = ? AND startDate = ? AND endDate = ?)')
      .join(' OR ');

    const updateValues = payrollData.flatMap((row) => [
      row.employeeNumber,
      row.startDate,
      row.endDate,
    ]);

    const updateQuery = `
      UPDATE payroll_processing
      SET status = 1
      WHERE ${updateConditions}
    `;

    db.query(updateQuery, updateValues, (updateErr, updateResult) => {
      if (updateErr) {
        console.error(
          'Error updating status in payroll_processing:',
          updateErr
        );
        logAudit(
          req.user,
          'status_update_failed',
          'payroll_processing',
          result.insertId,
          employeeNumbers
        );
        return res
          .status(500)
          .json({ error: 'Payroll inserted, but failed to update status.' });
      }

      // Log successful status update
      logAudit(
        req.user,
        'status_update',
        'payroll_processing',
        result.insertId,
        employeeNumbers
      );

      notifyPayrollChanged('finalized', {
        module: 'payroll-jo',
        inserted: result.affectedRows,
        updated: updateResult.affectedRows,
      });

      res.json({
        message:
          'Payroll successfully exported to finalized payroll and status updated!',
        inserted: result.affectedRows,
        updated: updateResult.affectedRows,
      });
    });
  });
});

module.exports = router;
