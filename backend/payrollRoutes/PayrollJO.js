const db = require("../db");
const express = require('express');
const router = express.Router();
const { notifyPayrollChanged } = require('../socket/socketService');
const { authenticateToken, logAudit, requireAdmin, requireSelfOrAdmin } = require('../middleware/auth');
const { auditDiff, fetchAuditRow } = require('../utils/auditChanges');
const { getPayrollStage, stageLockMessage } = require('../utils/payrollStage');
const { getRemittanceLock, lockMessage } = require('../utils/remittanceLock');
const { resolveHoursPerDay } = require('../services/hoursPerDayService');

/** 409 body when a JO payroll row is no longer Pending, or null when it may change. */
const joStageRefusal = async (row, verb) => {
  if (!row) return null;
  const stage = await getPayrollStage(row.employeeNumber, row.startDate, row.endDate);
  if (stage.processed || Number(row.status) === 1) {
    const message = stageLockMessage(stage, verb, row.startDate);
    return { message, error: message };
  }
  return null;
};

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
    COALESCE(NULLIF(p.department, ''), da.code) AS department,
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

    COALESCE(NULLIF(p.department, ''), da.code) AS department,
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
    COALESCE(NULLIF(p.department, ''), da.code) AS department,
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

    // Attendance Summary's "Send to Payroll JO" sends source: 'attendance-summary'
    const fromSummary = req.body?.source === 'attendance-summary';
    const periodText = startDate
      ? new Date(`${String(startDate).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', {
        month: 'long', year: 'numeric', timeZone: 'UTC',
      })
      : 'this period';
    logAudit(
      req.user,
      fromSummary ? 'Sent to Job Order Payroll' : 'Added to Job Order Payroll',
      'Payroll Processing (JO)',
      result.insertId,
      employeeNumber,
      auditDiff('create', null, {
        startDate,
        endDate,
        h: h || 0,
        m: m || 0,
        s: s || 0,
        rh: Number(rh) || 0,
        rm: rm || null,
        rs: rs || null,
        department: department || null,
      }, {
        labels: {
          startDate: 'Period start',
          endDate: 'Period end',
          h: 'Tardiness (hours)',
          m: 'Tardiness (minutes)',
          s: 'Tardiness (seconds)',
          rh: 'Rendered (hours)',
          rm: 'Rendered (minutes)',
          rs: 'Rendered (seconds)',
          department: 'Department',
        },
        extra: {
          description: fromSummary
            ? `Sent the ${periodText} attendance summary to Job Order Payroll`
            : `Added the ${periodText} Job Order payroll entry`,
          ...(fromSummary ? { audit_source: 'Attendance Summary' } : {}),
          period_start: startDate || null,
          period_end: endDate || null,
        },
      }),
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
router.put('/payroll-jo/:id', authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const before = await fetchAuditRow('payroll_processing', id);
  try {
    // The row as it is, and the period it would move to
    const refusal =
      (await joStageRefusal(before, 'edit this payroll')) ||
      (req.body?.employeeNumber && req.body?.startDate && req.body?.endDate
        ? await joStageRefusal({ ...req.body, status: 0 }, 'move this payroll to that period')
        : null);
    if (refusal) return res.status(409).json(refusal);
  } catch (e) {
    console.error('Error checking payroll stage:', e);
    return res.status(500).json({ message: 'Error checking payroll status' });
  }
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

      logAudit(req.user, 'Update', 'payroll_processing_jo', id, employeeNumber,
        auditDiff('update', before, {
          employeeNumber, name, startDate, endDate, h, m, s, rh, rm, rs, grossSalary, netSalary,
        }));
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
router.delete('/payroll-jo/:id', authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const before = await fetchAuditRow('payroll_processing', id);
  try {
    const refusal = await joStageRefusal(before, 'delete this payroll');
    if (refusal) return res.status(409).json(refusal);
  } catch (e) {
    console.error('Error checking payroll stage:', e);
    return res.status(500).json({ message: 'Error checking payroll status' });
  }
  const sql = `DELETE FROM payroll_processing WHERE id = ?`;

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error('Error deleting JO payroll record:', err);
      logAudit(req.user, 'Delete Failed', 'payroll_processing_jo', id, null);
      return res.status(500).json({ message: 'Error deleting payroll record' });
    }
    if (result.affectedRows === 0)
      return res.status(404).json({ message: 'Payroll record not found' });

    logAudit(req.user, 'Delete', 'payroll_processing_jo', id, before?.employeeNumber || null,
      auditDiff('delete', before, null));
    notifyPayrollChanged('deleted', { module: 'payroll-jo', id });
    res.json({ message: 'JO payroll record deleted successfully' });
  });
});

// UPDATE the department of one pending JO payroll record. Only this record changes;
// the employee's Department Assignment stays as it is.
router.put('/payroll-jo/:id/department', authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const department = String(req.body?.department ?? '').trim();
  if (!department) {
    return res.status(400).json({ message: 'Department is required' });
  }

  try {
    const before = await fetchAuditRow('payroll_processing', id);
    if (!before) {
      return res.status(404).json({ message: 'JO payroll record not found' });
    }
    const refusal = await joStageRefusal(before, 'edit this payroll');
    if (refusal) return res.status(409).json(refusal);

    const [known] = await db.promise().query('SELECT code FROM department_table WHERE code = ? LIMIT 1', [department]);
    if (known.length === 0) {
      return res.status(400).json({ message: `Unknown department: ${department}` });
    }

    await db.promise().query('UPDATE payroll_processing SET department = ? WHERE id = ?', [department, id]);
    logAudit(req.user, 'Update', 'payroll_processing', id, before.employeeNumber,
      auditDiff('update', before, { department }));
    notifyPayrollChanged('updated', { module: 'payroll-jo', id });
    res.json({ message: 'Department updated successfully' });
  } catch (e) {
    console.error('Error updating JO payroll department:', e);
    logAudit(req.user, 'Update Failed', 'payroll_processing', id, null);
    res.status(500).json({ message: 'Error updating department' });
  }
});

// UPDATE SSS and PAGIBIG contributions in remittance_table
router.put('/payroll-jo/:id/contributions', authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { employeeNumber, sssContribution, pagibigContribution, philhealthContribution } = req.body;

  if (!employeeNumber) {
    return res.status(400).json({ message: 'Employee number is required' });
  }

  // Same lock as the Remittances page: no changes while a processed payroll is open
  try {
    const lock = await getRemittanceLock(employeeNumber);
    if (lock) {
      return res.status(423).json({ message: lockMessage(lock), lockedUntil: lock.endDate });
    }
  } catch (e) {
    console.error('Error checking remittance lock:', e);
    return res.status(500).json({ message: 'Error checking payroll status' });
  }

  // PhilHealth has its own table; its latest row is the one payroll reads.
  if (philhealthContribution !== undefined) {
    try {
      const amount = Number(philhealthContribution) || 0;
      const [phRows] = await db.promise().query(
        'SELECT id, PhilHealthContribution FROM philhealth WHERE employeeNumber = ? ORDER BY id DESC LIMIT 1',
        [employeeNumber],
      );
      if (phRows.length > 0) {
        await db.promise().query('UPDATE philhealth SET PhilHealthContribution = ? WHERE id = ?', [amount, phRows[0].id]);
        logAudit(req.user, 'Update', 'philhealth', phRows[0].id, employeeNumber,
          auditDiff('update', phRows[0], { PhilHealthContribution: amount }));
      } else {
        const [phInsert] = await db.promise().query(
          'INSERT INTO philhealth (employeeNumber, PhilHealthContribution) VALUES (?, ?)',
          [employeeNumber, amount],
        );
        logAudit(req.user, 'Create', 'philhealth', phInsert.insertId, employeeNumber,
          auditDiff('create', null, { PhilHealthContribution: amount }));
      }
      notifyPayrollChanged('updated', { module: 'philhealth', employeeNumber });
    } catch (e) {
      console.error('Error saving PhilHealth contribution:', e);
      logAudit(req.user, 'Update Failed', 'philhealth', null, employeeNumber);
      return res.status(500).json({ message: 'Error saving PhilHealth contribution' });
    }
  }

  // The latest remittance row is the one payroll reads
  const checkSql = `SELECT id, sss, pagibig FROM remittance_table WHERE employeeNumber = ? ORDER BY id DESC LIMIT 1`;
  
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
          logAudit(req.user, 'Create', 'remittance_table', insertResult.insertId, employeeNumber,
            auditDiff('create', null, { sss: sssContribution || 0, pagibig: pagibigContribution || 0 }));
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
        WHERE id = ?
      `;
      db.query(
        updateSql,
        [sssContribution || 0, pagibigContribution || 0, result[0].id],
        (updateErr, updateResult) => {
          if (updateErr) {
            console.error('Error updating remittance record:', updateErr);
            logAudit(req.user, 'Update Failed', 'remittance_table', result[0].id, employeeNumber);
            return res.status(500).json({ message: 'Error updating remittance record' });
          }
          logAudit(req.user, 'Update', 'remittance_table', result[0].id, employeeNumber,
            auditDiff('update', result[0], { sss: sssContribution || 0, pagibig: pagibigContribution || 0 }));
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
router.get('/official-time/:employeeNumber', authenticateToken, requireSelfOrAdmin('employeeNumber'), async (req, res) => {
  // Length of one workday on the schedule covering ?date (10 on a compressed week).
  const { hoursPerDay } = await resolveHoursPerDay(req.params.employeeNumber, req.query.date);
  const { employeeNumber } = req.params;

  const sql = `
    SELECT 
      day,
      officialTimeIN,
      officialTimeOUT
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

  db.query(sql, [employeeNumber], (err, result) => {
    if (err) {
      console.error('Error fetching official time:', err);
      return res.status(500).json({ message: 'Error fetching official time' });
    }

    if (result.length === 0) {
      return res.json({
        days: [],
        daysCovered: '—',
        numberOfDays: 0,
        timeRange: '—',
        hoursPerDay,
      });
    }

    const days = result.map((row) => row.day);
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
      hoursPerDay,
      officialTimeIN: timeIN,
      officialTimeOUT: timeOUT,
    });
  });
});

router.post('/export-to-finalized', authenticateToken, requireAdmin, async (req, res) => {
  const payrollData = req.body;

  if (!Array.isArray(payrollData) || payrollData.length === 0) {
    return res.status(400).json({ error: 'No payroll data provided' });
  }

  const employeeNumbers = payrollData
    .map((entry) => entry?.employeeNumber)
    .join(', ');

  let connection;
  try {
    connection = await db.promise().getConnection();
    await connection.beginTransaction();

    // Every row must still be Pending, appear once and not be processed /
    // released yet. FOR UPDATE makes a double-click or second tab wait, then fail.
    const problems = [];
    const seenKeys = new Set();
    for (const row of payrollData) {
      const emp = String(row?.employeeNumber ?? '').trim();
      const key = `${emp}|${String(row?.startDate ?? '').slice(0, 10)}|${String(row?.endDate ?? '').slice(0, 10)}`;
      const who = String(row?.name || '').trim() || `#${emp}`;
      if (!emp || !row?.startDate || !row?.endDate) {
        problems.push(`${who}: missing employee number or period`);
        continue;
      }
      if (seenKeys.has(key)) {
        problems.push(`${who}: listed more than once`);
        continue;
      }
      seenKeys.add(key);
      const [pending] = await connection.query(
        `SELECT id FROM payroll_processing
          WHERE employeeNumber = ? AND startDate = ? AND endDate = ?
          FOR UPDATE`,
        [row.employeeNumber, row.startDate, row.endDate],
      );
      if (pending.length === 0) {
        problems.push(`${who}: not in Job Order Payroll`);
        continue;
      }
      const stage = await getPayrollStage(row.employeeNumber, row.startDate, row.endDate, connection);
      if (stage.released) problems.push(`${who}: already released`);
      else if (stage.processed) problems.push(`${who}: already processed`);
    }
    if (problems.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        error: `Nothing was processed. ${problems.join('; ')}.`,
        problems,
      });
    }

    // Insert into payroll_processed with only the columns needed for Job Order payroll
    const insertQuery = `
      INSERT INTO payroll_processed (
        employeeNumber, department, startDate, endDate, name, position,
        grossSalary, h, m, s, netSalary, sss, rh, abs, pagibigFundCont, PhilHealthContribution
      ) VALUES ?
    `;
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
    const [insertResult] = await connection.query(insertQuery, [values]);

    // Mark the same rows Processed in payroll_processing
    const updateConditions = payrollData
      .map(() => '(employeeNumber = ? AND startDate = ? AND endDate = ?)')
      .join(' OR ');
    const updateValues = payrollData.flatMap((row) => [
      row.employeeNumber,
      row.startDate,
      row.endDate,
    ]);
    const [updateResult] = await connection.query(
      `UPDATE payroll_processing SET status = 1 WHERE ${updateConditions}`,
      updateValues,
    );

    await connection.commit();

    try {
      logAudit(
        req.user,
        'create',
        'payroll_processed',
        insertResult.insertId,
        employeeNumbers,
        {
          operation: 'create',
          changes: payrollData.map((row) => ({
            field: String(row.employeeNumber || ''),
            label: `${row.name || 'Employee'} (#${row.employeeNumber || '—'}) · ${row.startDate || ''} – ${row.endDate || ''}`,
            old: null,
            new: `Gross ${row.grossAmount || row.grossSalary || 0} · Net ${row.netSalary || 0}`,
          })),
        },
      );
      logAudit(
        req.user,
        'status_update',
        'payroll_processing',
        insertResult.insertId,
        employeeNumbers,
        {
          operation: 'update',
          changes: [
            {
              field: 'status',
              label: `Status (${updateResult.affectedRows} payroll row(s))`,
              old: 'Pending',
              new: 'Processed',
            },
          ],
        },
      );
    } catch (e) { console.error('Audit log error:', e); }

    notifyPayrollChanged('finalized', {
      module: 'payroll-jo',
      inserted: insertResult.affectedRows,
      updated: updateResult.affectedRows,
    });

    res.json({
      message:
        'Payroll successfully exported to finalized payroll and status updated!',
      inserted: insertResult.affectedRows,
      updated: updateResult.affectedRows,
    });
  } catch (err) {
    if (connection) {
      try { await connection.rollback(); } catch (rbErr) { console.error('Rollback error:', rbErr); }
    }
    console.error('Error exporting payroll to payroll_processed table:', err);
    try {
      logAudit(req.user, 'create_failed', 'payroll_processed', null, employeeNumbers);
    } catch (e) { console.error('Audit log error:', e); }
    res.status(500).json({
      error: 'Database error during export — nothing was processed',
      details: err.sqlMessage || err.message,
      code: err.code,
    });
  } finally {
    if (connection) connection.release();
  }
});

module.exports = router;
