const db = require('../db');
const express = require('express');
const router = express.Router();
const { notifyPayrollChanged } = require('../socket/socketService');
const { authenticateToken, logAudit, requireAdmin, requireSelfOrAdmin } = require('../middleware/auth');
const { auditDiff, fetchAuditRow } = require('../utils/auditChanges');
const {
  LOCK_COLUMNS_SQL,
  LAST_PROCESSED_COLUMNS_SQL,
  getRemittanceLock,
  getPayrollImpact,
  lockMessage,
} = require('../utils/remittanceLock');

/** Deduction columns as saved (blank → 0), for the audit before/after. */
const REMITTANCE_FIELDS = [
  'liquidatingCash', 'gsisSalaryLoan', 'gsisPolicyLoan', 'gfal', 'gsisArrears',
  'cpl', 'mpl', 'mplLite', 'emergencyLoan', 'nbc594', 'increment', 'sss',
  'pagibig', 'pagibigFundCont', 'pagibig2', 'multiPurpLoan',
  'landbankSalaryLoan', 'earistCreditCoop', 'feu', 'gsl', 'rel', 'gbk',
  'gsisOthers', 'pagibigCalLoan', 'pagibigOthers', 'mtslaSalaryLoan',
];
const remittanceAuditRow = (body) => ({
  employeeNumber: body.employeeNumber,
  ...Object.fromEntries(REMITTANCE_FIELDS.map((f) => [f, body[f] || 0])),
});

/** Names as people read them on the Remittances page. */
const REMITTANCE_LABELS = {
  employeeNumber: 'Employee number',
  liquidatingCash: 'Liquidating cash',
  gsisSalaryLoan: 'GSIS salary loan',
  gsisPolicyLoan: 'GSIS policy loan',
  gfal: 'GFAL',
  gsisArrears: 'GSIS arrears',
  cpl: 'CPL',
  mpl: 'MPL',
  mplLite: 'MPL Lite',
  emergencyLoan: 'Emergency loan',
  nbc594: 'NBC 594',
  increment: 'Increment',
  sss: 'SSS',
  pagibig: 'Pag-IBIG',
  pagibigFundCont: 'Pag-IBIG fund contribution',
  pagibig2: 'Pag-IBIG 2',
  multiPurpLoan: 'Multi-purpose loan',
  landbankSalaryLoan: 'Landbank salary loan',
  earistCreditCoop: 'EARIST credit coop',
  feu: 'FEU',
  gsl: 'GSL',
  rel: 'REL',
  gbk: 'GBK',
  gsisOthers: 'GSIS others',
  pagibigCalLoan: 'Pag-IBIG calamity loan',
  pagibigOthers: 'Pag-IBIG others',
  mtslaSalaryLoan: 'MTSLA salary loan',
};

/** 'a' · 'a and b' · 'a, b and c' */
const joinNames = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * Remittance audit with only the deductions that really changed (blank and 0
 * are the same) and a sentence naming them:
 *   "Updated the GSIS policy loan in the remittance of Aquino, John Bryan R."
 */
const remittanceAudit = (operation, before, after, employeeName) => {
  const audit = auditDiff(operation, before, after, { labels: REMITTANCE_LABELS });
  const names = audit.changes
    .filter((c) => c.field !== 'employeeNumber')
    .map((c) => (/^[A-Z]{2,}/.test(c.label) ? c.label : c.label.toLowerCase()));
  const whose = employeeName ? ` of ${employeeName}` : '';
  if (operation === 'create') {
    audit.description = `Added the remittance deductions${whose}${names.length ? ` (${joinNames(names)})` : ''}`;
  } else if (operation === 'delete') {
    audit.description = `Deleted the remittance deductions${whose}`;
  } else {
    audit.description = names.length
      ? `Updated the ${joinNames(names)} in the remittance${whose}`
      : `Saved the remittance${whose} (no change)`;
  }
  return audit;
};

/** "Last, First Middle" for the audit sentence; null when not found. */
const fetchEmployeeDisplayName = (employeeNumber) =>
  new Promise((resolve) => {
    if (!employeeNumber) return resolve(null);
    db.query(
      `SELECT CONCAT_WS(', ', lastName, CONCAT_WS(' ', firstName, middleName, nameExtension)) AS n
         FROM person_table WHERE agencyEmployeeNum = ? LIMIT 1`,
      [employeeNumber],
      (err, rows) => resolve(err ? null : String(rows?.[0]?.n || '').trim() || null),
    );
  });

const getFullNameSQL = () => {
  return `CONCAT_WS(' ',
    p.firstName,
    p.middleName,
    p.lastName,
    CASE WHEN p.nameExtension IS NOT NULL AND p.nameExtension != ''
         THEN p.nameExtension
         ELSE NULL
    END
  ) as name`;
};

router.get('/employees/search', authenticateToken, requireAdmin, (req, res) => {
  const { q } = req.query;
  // ?sort=surname lists by last name (and returns "Surname, First, Middle");
  // other callers keep the original first-name order.
  const bySurname = String(req.query.sort || '').toLowerCase() === 'surname';

  let sql = `
    SELECT u.employeeNumber, ${getFullNameSQL()}${bySurname ? `,
      CONCAT_WS(', ',
        NULLIF(p.lastName, ''),
        NULLIF(CONCAT_WS(' ', NULLIF(p.firstName, ''), NULLIF(p.nameExtension, '')), ''),
        NULLIF(p.middleName, '')
      ) AS surnameFirst` : ''}
    FROM users u
    LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
    WHERE p.firstName IS NOT NULL
  `;

  let queryParams = [];

  if (q && q.trim() !== '') {
    sql += ` AND (
      CONCAT_WS(' ', p.firstName, p.middleName, p.lastName, p.nameExtension) LIKE ?
      OR p.firstName LIKE ?
      OR p.lastName LIKE ?
      OR u.employeeNumber LIKE ?
    )`;
    const searchTerm = `%${q.trim()}%`;
    queryParams = [searchTerm, searchTerm, searchTerm, searchTerm];
  }

  sql += bySurname
    // blank surnames last, so the list starts at "A" surnames
    ? ` ORDER BY (p.lastName IS NULL OR TRIM(p.lastName) = '') ASC, TRIM(p.lastName) ASC, p.firstName ASC LIMIT 50`
    : ` ORDER BY p.firstName, p.lastName ASC LIMIT 50`;

  db.query(sql, queryParams, (err, result) => {
    if (err) {
      console.error('Error fetching employees:', err);
      return res.status(500).json({ message: 'Error fetching employees' });
    }
    return res.json(result);
  });
});

router.get(
  '/employees/department/search',
  authenticateToken,
  requireAdmin,
  (req, res) => {
    const { q } = req.query;
    // ?sort=surname lists by last name and adds "Surname, First, Middle"
    // (same contract as /employees/search).
    const bySurname = String(req.query.sort || '').toLowerCase() === 'surname';
    const loggedInEmployeeNumber = req.user.employeeNumber;

    // First, determine the logged-in user's role
    const userSql = `
      SELECT 
        u.employeeNumber,
        u.role,
        sa.departmentCode AS supervisorDepartment
      FROM users u
      LEFT JOIN supervisor_assignment sa
        ON sa.supervisorEmployeeNumber = u.employeeNumber
        AND LOWER(sa.role) = 'supervisor'
      WHERE u.employeeNumber = ?
      LIMIT 1
    `;

    db.query(userSql, [loggedInEmployeeNumber], (err, userResult) => {
      if (err) {
        console.error('Error checking user access:', err);
        return res.status(500).json({
          message: 'Error checking user access',
        });
      }

      if (!userResult.length) {
        return res.status(403).json({
          message: 'User not found',
        });
      }

      const user = userResult[0];

      /*
       * ==========================================
       * 1. SUPERADMIN / TECHNICAL
       * ==========================================
       * These users can see ALL employees.
       */
      const isPrivileged =
        ['superadmin', 'technical'].includes(
          String(user.role).toLowerCase()
        );

      /*
       * ==========================================
       * 2. SUPERVISOR
       * ==========================================
       * If the user exists in supervisor_assignment
       * with role = Supervisor, use their department.
       */
      const departmentCode = user.supervisorDepartment;


      /*
       * ==========================================
       * 3. BUILD EMPLOYEE QUERY
       * ==========================================
       */
      let sql = `
        SELECT
          u.employeeNumber,
          ${getFullNameSQL()}${bySurname ? `,
          CONCAT_WS(', ',
            NULLIF(TRIM(p.lastName), ''),
            NULLIF(CONCAT_WS(' ', NULLIF(TRIM(p.firstName), ''), NULLIF(TRIM(p.nameExtension), '')), ''),
            NULLIF(TRIM(p.middleName), '')
          ) AS surnameFirst` : ''}
        FROM users u
        LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
        WHERE p.firstName IS NOT NULL
      `;

      const queryParams = [];

      // Supervisor can only see employees in their department.
      // EXISTS (not a JOIN) so several assignment rows can't duplicate an employee.
      if (!isPrivileged) {
        if (!departmentCode) {
          return res.json([]);
        }

        sql += `
          AND EXISTS (
            SELECT 1 FROM department_assignment da
            WHERE da.employeeNumber = u.employeeNumber AND da.code = ?
          )
        `;

        queryParams.push(departmentCode);
      }

      // Search condition
      if (q && q.trim() !== '') {
        sql += `
          AND (
            CONCAT_WS(
              ' ',
              p.firstName,
              p.middleName,
              p.lastName,
              p.nameExtension
            ) LIKE ?
            OR p.firstName LIKE ?
            OR p.lastName LIKE ?
            OR u.employeeNumber LIKE ?
          )
        `;

        const searchTerm = `%${q.trim()}%`;

        queryParams.push(
          searchTerm,
          searchTerm,
          searchTerm,
          searchTerm
        );
      }

      sql += bySurname
        // blank surnames last, so the list starts at "A" surnames
        ? ` ORDER BY (p.lastName IS NULL OR TRIM(p.lastName) = '') ASC, TRIM(p.lastName) ASC, p.firstName ASC LIMIT 50`
        : `
        ORDER BY p.firstName ASC, p.lastName ASC
        LIMIT 50
      `;

      db.query(sql, queryParams, (err, result) => {
        if (err) {
          console.error('Error fetching employees:', err);
          return res.status(500).json({
            message: 'Error fetching employees',
          });
        }

        return res.json(result);
      });
    });
  }
);

router.get('/employees/:employeeNumber', authenticateToken, requireSelfOrAdmin('employeeNumber'), (req, res) => {
  const { employeeNumber } = req.params;

  const sql = `
    SELECT u.employeeNumber, ${getFullNameSQL()},
           p.firstName, p.middleName, p.lastName, p.nameExtension
    FROM users u
    LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
    WHERE u.employeeNumber = ?
  `;

  db.query(sql, [employeeNumber], (err, result) => {
    if (err) {
      console.error('Error fetching employee:', err);
      return res.status(500).json({ message: 'Error fetching employee' });
    }
    if (result.length === 0) {
      return res.status(404).json({ message: 'Employee not found' });
    }
    return res.json(result[0]);
  });
});

router.get('/employee-remittance', authenticateToken, requireAdmin, (req, res) => {
  const currentPage = Math.max(0, parseInt(req.query.page, 10) || 0);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 24));
  const offset = currentPage * limit;
  const queryTerm = (req.query.q || '').trim();

  let whereClause = '';
  const queryParams = [];
  if (queryTerm) {
    whereClause = `
      WHERE (
        r.employeeNumber LIKE ?
        OR CONCAT_WS(' ', p.lastName, p.firstName, p.middleName, p.nameExtension) LIKE ?
        OR CONCAT_WS(' ', p.firstName, p.middleName, p.lastName, p.nameExtension) LIKE ?
      )
    `;
    const searchTerm = `%${queryTerm}%`;
    queryParams.push(searchTerm, searchTerm, searchTerm);
  }

  const countSql = `
    SELECT COUNT(*) AS total
    FROM remittance_table r
    LEFT JOIN users u ON r.employeeNumber = u.employeeNumber
    LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
    ${whereClause}
  `;

  const sql = `
    SELECT r.id, r.employeeNumber,
           COALESCE(pp.name,
             CONCAT_WS(' ',
               p.firstName,
               p.middleName,
               p.lastName,
               CASE WHEN p.nameExtension IS NOT NULL AND p.nameExtension != ''
                    THEN p.nameExtension
                    ELSE NULL
               END
             )
           ) as name,
           p.firstName,
           p.middleName,
           p.lastName,
           p.nameExtension,
           r.liquidatingCash, r.gsisSalaryLoan, r.gsisPolicyLoan, r.gfal, r.gsisArrears,
           r.cpl, r.mpl, r.mplLite, r.emergencyLoan, r.nbc594, r.increment, r.sss,
           r.pagibig, r.pagibigFundCont, r.pagibig2, r.multiPurpLoan,
           r.landbankSalaryLoan, r.earistCreditCoop, r.feu, r.created_at, r.rel, r.gsl, r.gbk,
           r.gsisOthers, r.pagibigCalLoan, r.pagibigOthers, r.mtslaSalaryLoan,
           ${LOCK_COLUMNS_SQL},
           ${LAST_PROCESSED_COLUMNS_SQL}
    FROM remittance_table r
    LEFT JOIN users u ON r.employeeNumber = u.employeeNumber
    LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
    LEFT JOIN payroll_processing pp ON r.employeeNumber = pp.employeeNumber
    ${whereClause}
    ORDER BY COALESCE(p.lastName, ''), COALESCE(p.firstName, ''), COALESCE(p.middleName, ''), COALESCE(p.nameExtension, '')
    LIMIT ?
    OFFSET ?
  `;

  db.query(countSql, queryParams, (err, countResult) => {
    if (err) {
      console.error('Error fetching remittance count:', err);
      return res.status(500).json({ message: 'Error fetching data', error: err.message });
    }

    const total = countResult?.[0]?.total || 0;
    const paramsWithPagination = [...queryParams, limit, offset];

    db.query(sql, paramsWithPagination, (err, result) => {
      if (err) {
        console.error('Error fetching remittance data:', err);
        return res.status(500).json({ message: 'Error fetching data', error: err.message });
      }
      return res.json({ total, page: currentPage, limit, data: result });
    });
  });
});

router.get('/debug/person-structure', authenticateToken, requireAdmin, (req, res) => {
  const sql = `
    SELECT u.employeeNumber,
           p.agencyEmployeeNum,
           p.firstName,
           p.middleName,
           p.lastName,
           p.nameExtension,
           ${getFullNameSQL()}
    FROM users u
    LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
    WHERE p.firstName IS NOT NULL
    LIMIT 5
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.error('Error fetching sample data:', err);
      return res.status(500).json({ message: 'Error fetching sample data' });
    }
    return res.json({
      message: 'Sample person data with constructed full names',
      sampleData: result,
      nameConstructionSQL: getFullNameSQL(),
    });
  });
});

router.post('/employee-remittance', authenticateToken, requireAdmin, (req, res) => {
  const {
    employeeNumber,
    liquidatingCash,
    gsisSalaryLoan,
    gsisPolicyLoan,
    gfal,
    gsisArrears,
    cpl,
    mpl,
    mplLite,
    emergencyLoan,
    nbc594,
    increment,
    sss,
    pagibig,
    pagibigFundCont,
    pagibig2,
    multiPurpLoan,
    landbankSalaryLoan,
    earistCreditCoop,
    feu,
    rel,
    gsl,
    gbk,
    gsisOthers,
    pagibigCalLoan,
    pagibigOthers,
    mtslaSalaryLoan,
  } = req.body;

  const validateEmployeeSql = `
    SELECT u.employeeNumber
    FROM users u
    WHERE u.employeeNumber = ?
  `;

  db.query(validateEmployeeSql, [employeeNumber], (err, employeeResult) => {
    if (err) {
      console.error('Error validating employee:', err);
      return res.status(500).json({ message: 'Error validating employee' });
    }

    if (employeeResult.length === 0) {
      return res.status(400).json({ message: 'Employee not found' });
    }

    const checkDuplicateSql = `
      SELECT id, employeeNumber
      FROM remittance_table
      WHERE employeeNumber = ?
    `;

    db.query(checkDuplicateSql, [employeeNumber], (err, duplicateResult) => {
      if (err) {
        console.error('Error checking for duplicate employee:', err);
        return res.status(500).json({ message: 'Error checking for existing records' });
      }

      if (duplicateResult.length > 0) {
        return res.status(409).json({
          message: 'Employee data already exists',
          error: 'DUPLICATE_EMPLOYEE',
          existingRecordId: duplicateResult[0].id,
        });
      }

      const sql = `
        INSERT INTO remittance_table (
          employeeNumber, liquidatingCash, gsisSalaryLoan, gsisPolicyLoan, gfal, gsisArrears,
          cpl, mpl, mplLite, emergencyLoan, nbc594, increment, sss,
          pagibig, pagibigFundCont, pagibig2, multiPurpLoan,
          landbankSalaryLoan, earistCreditCoop, feu, gsl, rel, gbk,
          gsisOthers, pagibigCalLoan, pagibigOthers, mtslaSalaryLoan
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const values = [
        employeeNumber,
        liquidatingCash || 0,
        gsisSalaryLoan || 0,
        gsisPolicyLoan || 0,
        gfal || 0,
        gsisArrears || 0,
        cpl || 0,
        mpl || 0,
        mplLite || 0,
        emergencyLoan || 0,
        nbc594 || 0,
        increment || 0,
        sss || 0,
        pagibig || 0,
        pagibigFundCont || 0,
        pagibig2 || 0,
        multiPurpLoan || 0,
        landbankSalaryLoan || 0,
        earistCreditCoop || 0,
        feu || 0,
        rel || 0,
        gsl || 0,
        gbk || 0,
        gsisOthers || 0,
        pagibigCalLoan || 0,
        pagibigOthers || 0,
        mtslaSalaryLoan || 0,
      ];

      db.query(sql, values, (err, result) => {
        if (err) {
          console.error('Error during POST request:', err);
          try {
            logAudit(req.user, 'Insert Failed', 'remittance_table', null, employeeNumber);
          } catch (e) {
            console.error('Audit log error:', e);
          }
          return res.status(500).json({ message: 'Error adding data' });
        }

        try {
          fetchEmployeeDisplayName(employeeNumber).then((nm) =>
            logAudit(req.user, 'Created remittance', 'remittance_table', result.insertId, employeeNumber,
              remittanceAudit('create', null, remittanceAuditRow(req.body), nm)));
        } catch (e) {
          console.error('Audit log error:', e);
        }

        notifyPayrollChanged('created', {
          module: 'remittance',
          id: result.insertId,
          employeeNumber,
        });

        return res.status(201).json({
          message: 'Data added successfully',
          id: result.insertId,
        });
      });
    });
  });
});

router.put('/employee-remittance/:id', authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const before = await fetchAuditRow('remittance_table', id);
  try {
    const lock =
      (await getRemittanceLock(before?.employeeNumber)) ||
      (await getRemittanceLock(req.body?.employeeNumber));
    if (lock) {
      return res.status(423).json({ message: lockMessage(lock), lockedUntil: lock.endDate });
    }
  } catch (e) {
    console.error('Error checking remittance lock:', e);
    return res.status(500).json({ message: 'Error checking payroll status' });
  }
  const {
    employeeNumber,
    liquidatingCash,
    gsisSalaryLoan,
    gsisPolicyLoan,
    gfal,
    gsisArrears,
    cpl,
    mpl,
    mplLite,
    emergencyLoan,
    nbc594,
    increment,
    sss,
    pagibig,
    pagibigFundCont,
    pagibig2,
    multiPurpLoan,
    landbankSalaryLoan,
    earistCreditCoop,
    feu,
    rel,
    gsl,
    gbk,
    gsisOthers,
    pagibigCalLoan,
    pagibigOthers,
    mtslaSalaryLoan,
  } = req.body;

  const validateEmployeeSql = `
    SELECT u.employeeNumber
    FROM users u
    WHERE u.employeeNumber = ?
  `;

  db.query(validateEmployeeSql, [employeeNumber], (err, employeeResult) => {
    if (err) {
      console.error('Error validating employee:', err);
      return res.status(500).json({ message: 'Error validating employee' });
    }

    if (employeeResult.length === 0) {
      return res.status(400).json({ message: 'Employee not found' });
    }

    const checkDuplicateSql = `
      SELECT id, employeeNumber
      FROM remittance_table
      WHERE employeeNumber = ? AND id != ?
    `;

    db.query(checkDuplicateSql, [employeeNumber, id], (err, duplicateResult) => {
      if (err) {
        console.error('Error checking for duplicate employee:', err);
        return res.status(500).json({ message: 'Error checking for existing records' });
      }

      if (duplicateResult.length > 0) {
        return res.status(409).json({
          message: 'Employee data already exists',
          error: 'DUPLICATE_EMPLOYEE',
          existingRecordId: duplicateResult[0].id,
        });
      }

      const sql = `
        UPDATE remittance_table
        SET employeeNumber = ?,
            liquidatingCash = ?,
            gsisSalaryLoan = ?,
            gsisPolicyLoan = ?,
            gfal = ?,
            gsisArrears = ?,
            cpl = ?,
            mpl = ?,
            mplLite = ?,
            emergencyLoan = ?,
            nbc594 = ?,
            increment = ?,
            sss = ?,
            pagibig = ?,
            pagibigFundCont = ?,
            pagibig2 = ?,
            multiPurpLoan = ?,
            landbankSalaryLoan = ?,
            earistCreditCoop = ?,
            feu = ?,
            rel = ?,
            gsl = ?,
            gbk = ?,
            gsisOthers = ?,
            pagibigCalLoan = ?,
            pagibigOthers = ?,
            mtslaSalaryLoan = ?
        WHERE id = ?
      `;

      const values = [
        employeeNumber,
        liquidatingCash || 0,
        gsisSalaryLoan || 0,
        gsisPolicyLoan || 0,
        gfal || 0,
        gsisArrears || 0,
        cpl || 0,
        mpl || 0,
        mplLite || 0,
        emergencyLoan || 0,
        nbc594 || 0,
        increment || 0,
        sss || 0,
        pagibig || 0,
        pagibigFundCont || 0,
        pagibig2 || 0,
        multiPurpLoan || 0,
        landbankSalaryLoan || 0,
        earistCreditCoop || 0,
        feu || 0,
        rel || 0,
        gsl || 0,
        gbk || 0,
        gsisOthers || 0,
        pagibigCalLoan || 0,
        pagibigOthers || 0,
        mtslaSalaryLoan || 0,
        id,
      ];

      db.query(sql, values, (err, result) => {
        if (err) {
          console.error('Error updating data:', err);
          try {
            logAudit(req.user, 'Update Failed', 'remittance_table', id, employeeNumber);
          } catch (e) {
            console.error('Audit log error:', e);
          }
          return res.status(500).json({ message: 'Error updating data' });
        }

        if (result.affectedRows === 0) {
          return res.status(404).json({ message: 'Remittance record not found' });
        }

        try {
          fetchEmployeeDisplayName(employeeNumber).then((nm) =>
            logAudit(req.user, 'Updated remittance', 'remittance_table', id, employeeNumber,
              remittanceAudit('update', before, remittanceAuditRow(req.body), nm)));
        } catch (e) {
          console.error('Audit log error:', e);
        }

        notifyPayrollChanged('updated', {
          module: 'remittance',
          id,
          employeeNumber,
        });

        // Tell the page which payroll periods this edit reaches, so users know
        // processed payroll kept its original amounts.
        getPayrollImpact(employeeNumber)
          .catch((e) => {
            console.error('Error reading payroll impact:', e);
            return null;
          })
          .then((impact) =>
            res.status(200).json({ message: 'Data updated successfully', impact }),
          );
      });
    });
  });
});

router.delete('/employee-remittance/:id', authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const before = await fetchAuditRow('remittance_table', id);
  try {
    const lock = await getRemittanceLock(before?.employeeNumber);
    if (lock) {
      return res.status(423).json({ message: lockMessage(lock), lockedUntil: lock.endDate });
    }
  } catch (e) {
    console.error('Error checking remittance lock:', e);
    return res.status(500).json({ message: 'Error checking payroll status' });
  }
  const sql = 'DELETE FROM remittance_table WHERE id = ?';

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error('Error deleting data:', err);
      try {
        logAudit(req.user, 'Delete Failed', 'remittance_table', id, null);
      } catch (e) {
        console.error('Audit log error:', e);
      }
      return res.status(500).json({ message: 'Error deleting data' });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Remittance record not found' });
    }

    try {
      fetchEmployeeDisplayName(before?.employeeNumber).then((nm) =>
        logAudit(req.user, 'Deleted remittance', 'remittance_table', id, before?.employeeNumber || null,
          remittanceAudit('delete', before, null, nm)));
    } catch (e) {
      console.error('Audit log error:', e);
    }

    notifyPayrollChanged('deleted', { module: 'remittance', id });
    return res.status(200).json({ message: 'Data deleted successfully' });
  });
});

module.exports = router;
