const db = require("../db");
const express = require('express');
const router = express.Router();
const { notifyPayrollChanged, notifyMultipleUsers } = require('../socket/socketService');
const { authenticateToken, logAudit, requireAdmin, isAdminRole } = require('../middleware/auth');
const { insertNotificationsBulk } = require('../utils/bulkNotifications');
const { auditDiff, fetchAuditRow } = require('../utils/auditChanges');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

/** DATE column (JS Date at local midnight) or string → "YYYY-MM-DD" for audit text. */
function auditYmd(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return v ? String(v).slice(0, 10) : null;
}

// "2026-10-01" + "2026-10-15" -> "October 1–15, 2026"
function formatPayPeriod(startDate, endDate) {
  const parse = (v) => {
    const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? { y: +m[1], mo: +m[2] - 1, d: +m[3] } : null;
  };
  const s = parse(startDate);
  const e = parse(endDate);
  if (!s) return 'this pay period';
  if (!e) return `${MONTHS[s.mo]} ${s.d}, ${s.y}`;
  if (s.y === e.y && s.mo === e.mo) return `${MONTHS[s.mo]} ${s.d}–${e.d}, ${s.y}`;
  if (s.y === e.y) return `${MONTHS[s.mo]} ${s.d} – ${MONTHS[e.mo]} ${e.d}, ${s.y}`;
  return `${MONTHS[s.mo]} ${s.d}, ${s.y} – ${MONTHS[e.mo]} ${e.d}, ${e.y}`;
}

// One payslip notification per released employee, grouped by pay period so
// each group shares a description. Failures are logged, never block the release.
function notifyPayslipsReleased(records) {
  const byPeriod = new Map();
  for (const r of records) {
    const key = `${r.startDate}|${r.endDate}`;
    if (!byPeriod.has(key)) byPeriod.set(key, { startDate: r.startDate, endDate: r.endDate, employees: [] });
    byPeriod.get(key).employees.push(r.employeeNumber);
  }
  for (const { startDate, endDate, employees } of byPeriod.values()) {
    const description = `Your payslip for ${formatPayPeriod(startDate, endDate)} has been released. Click to view your payslip.`;
    insertNotificationsBulk(employees, { description, type: 'payslip', link: '/payslip' })
      .then(({ employeeNumbers }) => {
        if (employeeNumbers.length > 0) {
          notifyMultipleUsers(employeeNumbers, 'notificationCreated', {
            notification_type: 'payslip',
            description,
          });
        }
      })
      .catch((e) => console.error('Payslip release notifications failed:', e.message));
  }
}





// GET all released payroll records
router.get('/released-payroll', authenticateToken, requireAdmin, (req, res) => {
  const query = 'SELECT * FROM payroll_released ORDER BY dateReleased DESC';


  db.query(query, (err, results) => {
    if (err) {
      console.error('Error fetching released payroll:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }


    // Audit log: viewing released payroll
    res.json(results);
  });
});


// GET released payroll with detailed joins (for payslip components)
router.get('/released-payroll-detailed', authenticateToken, (req, res) => {
  const scopedEmployee = isAdminRole(req.user?.role)
    ? null
    : String(req.user?.employeeNumber || '').trim();

  if (!isAdminRole(req.user?.role) && !scopedEmployee) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const employeeClause = scopedEmployee ? 'WHERE CAST(pr.employeeNumber AS CHAR) = ?' : '';
  const queryParams = scopedEmployee ? [scopedEmployee] : [];

  const query = `
    SELECT
      pr.*,
      COALESCE(ec.employmentCategory, -1) AS employmentCategory,
      -- Job Order rows come from a payroll_processing row with rendered hours (rh);
      -- the payslip shows them the JO layout instead of the remittance breakdown.
      CASE WHEN pr.rh > 0 OR EXISTS (
        SELECT 1 FROM payroll_processing p
        WHERE p.employeeNumber = pr.employeeNumber
          AND p.startDate = pr.startDate
          AND p.endDate = pr.endDate
          AND p.rh IS NOT NULL AND p.rh != ''
      ) THEN 1 ELSE 0 END AS isJobOrder,
      -- Name parts for the payslip's "SURNAME, FIRSTNAME M." display.
      pt.lastName AS personLastName,
      pt.firstName AS personFirstName,
      pt.middleName AS personMiddleName,
      pt.nameExtension AS personNameExtension
    FROM payroll_released pr
    LEFT JOIN employment_category ec ON CAST(pr.employeeNumber AS CHAR) = CAST(ec.employeeNumber AS CHAR)
    LEFT JOIN person_table pt ON pt.agencyEmployeeNum = pr.employeeNumber
    ${employeeClause}
    ORDER BY pr.dateReleased DESC
  `;

  db.query(query, queryParams, (err, results) => {
    if (err) {
      console.error('Error fetching detailed released payroll:', err);
      console.error('Error details:', {
        message: err.message,
        code: err.code,
        sqlState: err.sqlState,
        sqlMessage: err.sqlMessage
      });
      
      // Try fallback query without JOIN if the JOIN fails
      console.log('Attempting fallback query without employment_category JOIN...');
      const fallbackQuery = `
        SELECT
          pr.*,
          -1 AS employmentCategory,
          CASE WHEN pr.rh > 0 THEN 1 ELSE 0 END AS isJobOrder
        FROM payroll_released pr
        ${employeeClause}
        ORDER BY pr.dateReleased DESC
      `;
      
      db.query(fallbackQuery, queryParams, (fallbackErr, fallbackResults) => {
        if (fallbackErr) {
          console.error('Fallback query also failed:', fallbackErr);
          const errorResponse = {
            error: 'Internal server error',
            message: 'Failed to fetch detailed released payroll data'
          };
          
          if (process.env.NODE_ENV === 'development') {
            errorResponse.details = err.message;
            errorResponse.code = err.code;
            errorResponse.fallbackError = fallbackErr.message;
          }
          
          return res.status(500).json(errorResponse);
        }
        
        // Success with fallback - return results with default employmentCategory
        console.log('Fallback query succeeded, returning results without employmentCategory data');
        
        return res.json(fallbackResults);
      });
      
      return; // Exit early, fallback query will handle response
    }

    // Audit log: viewing detailed released payroll (non-blocking)
    // Don't let audit logging failure prevent the response

    res.json(results);
  });
});


// POST - Release payroll records (move from finalized to released)
// POST - Release payroll records (copy from finalized to released, don't delete)
router.post('/release-payroll', authenticateToken, requireAdmin, (req, res) => {
  const { payrollIds, releasedBy } = req.body;


  if (!payrollIds || !Array.isArray(payrollIds) || payrollIds.length === 0) {
    return res
      .status(400)
      .json({ error: 'No payroll IDs provided for release.' });
  }


  // Get the payroll data from payroll_processed (both regular and JO records are in the same table)
  const getPayrollQuery = 'SELECT * FROM payroll_processed WHERE id IN (?)';

  db.query(getPayrollQuery, [payrollIds], (err, payrollData) => {
    if (err) {
      console.error('Error fetching payroll data:', err);
      console.error('Error details:', {
        message: err.message,
        code: err.code,
        sqlState: err.sqlState,
        payrollIds: payrollIds
      });
      return res.status(500).json({ 
        error: 'Internal server error',
        details: process.env.NODE_ENV === 'development' ? err.message : undefined
      });
    }

    if (payrollData.length === 0) {
      return res
        .status(404)
        .json({ error: 'No payroll records found to release.' });
    }

    // Check if any of these records are already released
    // Build query with OR conditions to check for specific combinations
    const placeholders = payrollData.map(() => '(employeeNumber = ? AND startDate = ? AND endDate = ?)').join(' OR ');
    const checkReleasedQuery = `
      SELECT employeeNumber, startDate, endDate 
      FROM payroll_released 
      WHERE ${placeholders}
    `;
    
    // Flatten the parameters for the query
    const checkParams = payrollData.flatMap((record) => [
      record.employeeNumber,
      record.startDate,
      record.endDate,
    ]);


    db.query(
      checkReleasedQuery,
      checkParams,
      (checkErr, existingReleased) => {
        if (checkErr) {
          console.error('Error checking existing released records:', checkErr);
          console.error('Error details:', {
            message: checkErr.message,
            code: checkErr.code,
            sqlState: checkErr.sqlState,
            sqlMessage: checkErr.sqlMessage,
            payrollIds: payrollIds
          });
          return res.status(500).json({ 
            error: 'Internal server error',
            details: process.env.NODE_ENV === 'development' ? checkErr.message : undefined
          });
        }


        // Filter out already released records
        const alreadyReleasedKeys = new Set(
          existingReleased.map(
            (record) =>
              `${record.employeeNumber}-${record.startDate}-${record.endDate}`
          )
        );


        const recordsToRelease = payrollData.filter(
          (record) =>
            !alreadyReleasedKeys.has(
              `${record.employeeNumber}-${record.startDate}-${record.endDate}`
            )
        );


        if (recordsToRelease.length === 0) {
          return res
            .status(400)
            .json({ error: 'All selected records are already released.' });
        }


        // Prepare data for insertion into payroll_released
        const values = recordsToRelease.map((record) => [
          record.employeeNumber,
          record.startDate,
          record.endDate,
          record.name,
          record.rateNbc584,
          record.nbc594,
          record.rateNbc594,
          record.nbcDiffl597,
          record.grossSalary,
          record.abs,
          record.h,
          record.m,
          record.s,
          record.netSalary,
          record.withholdingTax,
          record.personalLifeRetIns,
          record.totalGsisDeds,
          record.totalPagibigDeds,
          record.totalOtherDeds,
          record.totalDeductions,
          record.pay1st,
          record.pay2nd,
          record.pay1stCompute,
          record.pay2ndCompute,
          record.rtIns,
          record.ec,
          record.increment,
          record.gsisSalaryLoan,
          record.gsisPolicyLoan,
          record.gfal,
          record.gsisArrears,
          record.cpl,
          record.mpl,
          record.eal,
          record.mplLite,
          record.emergencyLoan,
          record.pagibigFundCont,
          record.pagibig2,
          record.multiPurpLoan,
          record.position,
          record.liquidatingCash,
          record.landbankSalaryLoan,
          record.earistCreditCoop,
          record.feu,
          record.rel,
          record.gsl,
          record.gbk,
          record.PhilHealthContribution,
          record.department,
          record.rh,
          record.sss,
          releasedBy || req.user.employeeNumber,
        ]);


        const insertQuery = `
        INSERT INTO payroll_released (
          employeeNumber, startDate, endDate, name, rateNbc584, nbc594, rateNbc594, nbcDiffl597, grossSalary,
          abs, h, m, s, netSalary, withholdingTax, personalLifeRetIns, totalGsisDeds,
          totalPagibigDeds, totalOtherDeds, totalDeductions, pay1st, pay2nd,
          pay1stCompute, pay2ndCompute, rtIns, ec, increment, gsisSalaryLoan,
          gsisPolicyLoan, gfal, gsisArrears, cpl, mpl, eal, mplLite, emergencyLoan,
          pagibigFundCont, pagibig2, multiPurpLoan, position, liquidatingCash,
          landbankSalaryLoan, earistCreditCoop, feu, rel, gsl, gbk, PhilHealthContribution, department, rh, sss, releasedBy
        ) VALUES ?
      `;


        db.query(insertQuery, [values], (err, result) => {
          if (err) {
            console.error('Error inserting released payroll:', err);
            console.error('Error details:', {
              message: err.message,
              code: err.code,
              sqlState: err.sqlState,
              sqlMessage: err.sqlMessage,
              payrollIds: payrollIds,
              recordsCount: recordsToRelease.length
            });
            logAudit(
              req.user,
              'Created released payroll',
              'payroll_released',
              null,
              recordsToRelease.length === 1 ? recordsToRelease[0].employeeNumber : null,
              {
                operation: 'create',
                outcome: 'failed',
                error_message: 'Database error — nothing was released',
                description:
                  `Tried to release the payroll of ${recordsToRelease.length} ` +
                  `employee${recordsToRelease.length === 1 ? '' : 's'}, but it failed — nothing was released`,
                employee_numbers: recordsToRelease.map((r) => r.employeeNumber),
                changes: [],
              },
            );
            return res.status(500).json({ 
              error: 'Internal server error',
              details: process.env.NODE_ENV === 'development' ? err.message : undefined
            });
          }


          // One entry per released employee. Releasing moves the finished payroll
          // to Released / payslips — no amount changes, so no changes list.
          for (const record of recordsToRelease) {
            const who = String(record.name || '').trim() || `#${record.employeeNumber}`;
            logAudit(
              req.user,
              'Created released payroll',
              'payroll_released',
              record.id,
              record.employeeNumber,
              {
                operation: 'create',
                description:
                  `Released ${who}'s payroll for ${formatPayPeriod(auditYmd(record.startDate), auditYmd(record.endDate))} ` +
                  '— payslip sent to the employee',
                period_start: auditYmd(record.startDate),
                period_end: auditYmd(record.endDate),
                changes: [],
              },
            );
          }

          notifyPayrollChanged('released', {
            module: 'payroll-released',
            releasedCount: result.affectedRows,
            payrollIds,
          });

          notifyPayslipsReleased(recordsToRelease);


          // IMPORTANT: Don't delete from payroll_processed - just copy to payroll_released
          // The records should remain in payroll_processed for the PayrollProcessed view


          res.json({
            message: 'Payroll records released successfully.',
            released: result.affectedRows,
            alreadyReleased: payrollData.length - recordsToRelease.length,
          });
        });
      }
    );
  });
});


// GET single released payroll record
router.get('/released-payroll/:id', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const query = 'SELECT * FROM payroll_released WHERE id = ?';


  db.query(query, [id], (err, result) => {
    if (err) {
      console.error('Error fetching released payroll record:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }


    if (result.length === 0) {
      return res
        .status(404)
        .json({ error: 'Released payroll record not found' });
    }


    // Audit log: viewing single released payroll record
    logAudit(req.user, 'view', 'payroll_released', id);


    res.json(result[0]);
  });
});


// DELETE released payroll record (if needed for admin purposes)
router.delete('/released-payroll/:id', authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const before = await fetchAuditRow('payroll_released', id);
  const query = 'DELETE FROM payroll_released WHERE id = ?';


  db.query(query, [id], (err, result) => {
    if (err) {
      console.error('Error deleting released payroll record:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }


    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ error: 'Released payroll record not found' });
    }


    // Audit log: deleting released payroll record
    logAudit(req.user, 'delete', 'payroll_released', id, before?.employeeNumber || null,
      auditDiff('delete', before, null));

    notifyPayrollChanged('deleted', { module: 'payroll-released', id });


    res.json({ message: 'Released payroll record deleted successfully' });
  });
});


// POST - Log a payslip opened on screen (General Payslip: picking a month).
// Employees can only log their own payslip; worded here from the verified token.
router.post('/log-view', authenticateToken, (req, res) => {
  const { employeeNumber, periodLabel, periodStart, periodEnd, monthsShown } = req.body || {};
  const actor = String(req.user?.employeeNumber || '').trim();
  const target = isAdminRole(req.user?.role) ? String(employeeNumber || actor).trim() : actor;
  if (!actor || !target) {
    return res.status(400).json({ error: 'Missing employeeNumber' });
  }
  const isOwn = target === actor;
  const clip = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));
  try {
    logAudit(req.user, isOwn ? 'Viewed own Payslip' : `Viewed Payslip of #${target}`, 'Payslip', null, target, {
      audit_event: 'view',
      access: 'On screen',
      own_record: isOwn,
      month_label: clip(periodLabel, 40),
      period_start: clip(periodStart, 10),
      period_end: clip(periodEnd, 10),
      months_shown: clip(monthsShown, 120),
    });
    res.json({ success: true });
  } catch (e) {
    console.error('Audit log error:', e);
    res.status(500).json({ error: 'Failed to log audit' });
  }
});

// POST - Log payslip download (the page saves the payslip as a PDF)
router.post('/log-print', authenticateToken, (req, res) => {
  const { employeeNumber } = req.body;
  if (!employeeNumber) {
    return res.status(400).json({ error: 'Missing employeeNumber' });
  }
  try {
    logAudit(req.user, 'Downloaded Payslip', 'Payslip', null, employeeNumber, {
      audit_event: 'output',
      output_kind: 'download',
      item: 'Payslip',
      file_format: 'PDF',
    });
    res.json({ success: true });
  } catch (e) {
    console.error('Audit log error:', e);
    res.status(500).json({ error: 'Failed to log audit' });
  }
});

// GET released payroll statistics
router.get('/released-payroll-stats', authenticateToken, requireAdmin, (req, res) => {
  const query = `
    SELECT
      COUNT(*) as totalReleased,
      COUNT(DISTINCT employeeNumber) as uniqueEmployees,
      COUNT(DISTINCT DATE(dateReleased)) as releaseDays,
      SUM(grossSalary) as totalGrossSalary,
      SUM(netSalary) as totalNetSalary,
      AVG(grossSalary) as avgGrossSalary,
      AVG(netSalary) as avgNetSalary
    FROM payroll_released
  `;


  db.query(query, (err, result) => {
    if (err) {
      console.error('Error fetching released payroll statistics:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }


    // Audit log: viewing released payroll statistics
    logAudit(req.user, 'view', 'payroll_released_stats', null);


    res.json(result[0]);
  });
});


module.exports = router;



