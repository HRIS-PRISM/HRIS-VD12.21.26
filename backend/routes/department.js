const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateToken, logAudit, requireAdmin, requireSelfOrAdmin } = require('../middleware/auth');
const { getResolved } = require('../services/payrollTemplate/positionOverrides');
const { notifyPayrollChanged } = require('../socket/socketService');
const { auditDiff, fetchAuditRow } = require('../utils/auditChanges');

// GET the department one employee is assigned to — the row the system uses
// (latest), with the department's full name. For the Home / HomeAdmin header:
// employees may read their own, admins anyone's. Declared before the admin-only
// guard below so regular employees can reach it.
router.get(
  '/api/department-assignment/employee/:employeeNumber',
  authenticateToken,
  requireSelfOrAdmin('employeeNumber'),
  (req, res) => {
    db.query(
      `SELECT da.code, dt.description
         FROM department_assignment da
         LEFT JOIN department_table dt ON dt.code = da.code
        WHERE da.employeeNumber = ?
        ORDER BY da.id DESC
        LIMIT 1`,
      [req.params.employeeNumber],
      (err, rows) => {
        if (err) return res.status(500).json({ error: 'Internal server error' });
        if (!rows.length) return res.status(404).json({ message: 'No department assignment' });
        res.json({ code: rows[0].code, name: rows[0].description || rows[0].code });
      },
    );
  },
);

// Admin-only — scoped to this router's own paths. The router is mounted at '/',
// so an unscoped router.use() would also block non-admins from every route
// mounted after it (notifications, leave, profile, …).
router.use(
  [
    '/api/department-table',
    '/api/department-assignment',
    '/api/department-assignment-duplicates',
    '/api/department-assignment-status',
    '/api/budget-headcount-targets',
  ],
  authenticateToken,
  requireAdmin,
);

// Target headcount per budget (one Appendix 33 tab), set from Department
// Assignment so HR can see who is missing or extra. budgetKey matches the
// frontend's budget filter key: "dept:<CODE>" or "cat:<TYPE NAME>".
db.query(
  `CREATE TABLE IF NOT EXISTS budget_headcount_target (
    budgetKey VARCHAR(191) NOT NULL PRIMARY KEY,
    targetCount INT UNSIGNED NOT NULL,
    updatedBy VARCHAR(64) NULL,
    updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Expected employee count per budget department / category'`,
  (err) => {
    if (err) console.error('Failed to ensure budget_headcount_target table exists:', err.message);
  },
);

router.get('/api/budget-headcount-targets', (req, res) => {
  db.query('SELECT budgetKey, targetCount FROM budget_headcount_target', (err, rows) => {
    if (err) {
      console.error('budget headcount targets:', err);
      return res.status(500).json({ error: 'Could not load budget targets.' });
    }
    const out = {};
    (rows || []).forEach((r) => { out[r.budgetKey] = Number(r.targetCount); });
    res.json(out);
  });
});

// Body: { budgetKey: "dept:GENAD", targetCount: 45 } — targetCount null/"" clears it.
router.put('/api/budget-headcount-targets', (req, res) => {
  const key = String(req.body?.budgetKey || '').trim();
  if (!/^(dept|cat):.{1,180}$/.test(key)) {
    return res.status(400).json({ error: 'Invalid budget.' });
  }
  const raw = req.body?.targetCount;
  const done = (err) => {
    if (err) {
      console.error('budget headcount target save:', err);
      return res.status(500).json({ error: 'Could not save the target.' });
    }
    notifyPayrollChanged('updated', { module: 'budget-headcount-target', budgetKey: key });
    res.json({ budgetKey: key, targetCount: raw === null || raw === '' || raw === undefined ? null : Number(raw) });
  };
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return db.query('DELETE FROM budget_headcount_target WHERE budgetKey = ?', [key], done);
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 100000) {
    return res.status(400).json({ error: 'Target must be a whole number of 0 or more.' });
  }
  db.query(
    `INSERT INTO budget_headcount_target (budgetKey, targetCount, updatedBy) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE targetCount = VALUES(targetCount), updatedBy = VALUES(updatedBy)`,
    [key, n, req.user?.employeeNumber || null],
    done,
  );
});

// Payroll budget target: optional override telling the Appendix 33 export which
// tab an employee's pay is charged to. Two kinds of target are allowed, chosen in
// the Department Assignment form:
//   department          -> a department code enabled in the Appendix 33 layout
//   employment_category -> a category from the Employment Category set-up
//                          (employment_type_config), stored with the module's own
//                          label "<parentGroup> | <typeName>" — the same
//                          categoryLabel EmploymentCategoryHrPanel displays.
// Blank is stored as NULL so the export falls back to the real department.
const BUDGET_TYPE_DEPARTMENT = 'department';
const BUDGET_TYPE_EMPLOYMENT = 'employment_category';
// A tab added by name from Payroll (Appendix 33 layout "custom tabs").
const BUDGET_TYPE_CUSTOM = 'custom_tab';

const normalizeBudgetType = (value) => {
  const kind = String(value || '').trim().toLowerCase();
  if (kind === BUDGET_TYPE_EMPLOYMENT) return BUDGET_TYPE_EMPLOYMENT;
  if (kind === BUDGET_TYPE_CUSTOM) return BUDGET_TYPE_CUSTOM;
  return BUDGET_TYPE_DEPARTMENT;
};

/** Department targets are stored as the upper-cased layout code. */
const normalizeBudgetCode = (value) => {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed.toUpperCase();
};

const allowedBudgetValues = (values) => new Set(
  Object.keys(values || {}).map((v) => String(v).trim().toUpperCase()).filter(Boolean),
);

/** A department target may only point at a department the layout can export. */
const validateBudgetDepartment = (budgetCode) => {
  if (!budgetCode) return null;
  if (!allowedBudgetValues(getResolved().departments).has(String(budgetCode).toUpperCase())) {
    return `Budget department "${budgetCode}" is not enabled in the Appendix 33 layout's department tab.`;
  }
  return null;
};

/**
 * Validates a budget target against its own source of truth and returns the value
 * to store: { code, error }.
 *   department  -> the Appendix 33 layout allow-list (synchronous)
 *   category    -> the Employment Category set-up, so any configured category can
 *                  be charged even when the Appendix 33 layout has no tab for it
 *                  yet (the field warns about export effect instead of blocking)
 */
const resolveBudgetTarget = (value, budgetType) => new Promise((resolve) => {
  const trimmed = value === undefined || value === null ? '' : String(value).trim();
  if (!trimmed) return resolve({ code: null, error: null });

  if (budgetType === BUDGET_TYPE_CUSTOM) {
    // Stored with the tab's own spelling, so the export and the UI match it exactly.
    const tab = (getResolved().customTabs || []).find((n) => n.toUpperCase() === trimmed.toUpperCase());
    return resolve(tab
      ? { code: tab, error: null }
      : { code: trimmed, error: `The custom tab "${trimmed}" does not exist. Add it in Payroll first.` });
  }

  if (budgetType !== BUDGET_TYPE_EMPLOYMENT) {
    const code = normalizeBudgetCode(trimmed);
    return resolve({ code, error: validateBudgetDepartment(code) });
  }

  // Accept either the stored label "Group | Type" or a bare type name, and return
  // the label exactly as Employment Category spells it.
  const parts = trimmed.split('|');
  const hasGroup = parts.length > 1;
  const group = hasGroup ? parts.slice(0, parts.length - 1).join('|').trim() : '';
  const typeName = (hasGroup ? parts[parts.length - 1] : trimmed).trim();
  const sql = hasGroup
    ? `SELECT parentGroup, typeName, isActive FROM employment_type_config
       WHERE LOWER(TRIM(parentGroup)) = LOWER(?) AND LOWER(TRIM(typeName)) = LOWER(?) LIMIT 1`
    : `SELECT parentGroup, typeName, isActive FROM employment_type_config
       WHERE LOWER(TRIM(typeName)) = LOWER(?) LIMIT 1`;
  const params = hasGroup ? [group, typeName] : [typeName];

  db.query(sql, params, (err, rows) => {
    if (err) {
      console.error('department-assignment budget target lookup:', err);
      return resolve({ code: trimmed, error: 'Could not verify the employment category against Employment Category.' });
    }
    if (!rows.length) {
      return resolve({
        code: trimmed,
        error: `Employment category "${trimmed}" is not configured in Employment Category.`,
      });
    }
    if (!Number(rows[0].isActive)) {
      return resolve({
        code: trimmed,
        error: `Employment category "${trimmed}" is inactive. Enable it in Employment Category first.`,
      });
    }
    const row = rows[0];
    resolve({ code: row.parentGroup ? `${row.parentGroup} | ${row.typeName}` : row.typeName, error: null });
  });
});

/**
 * Guards against duplicate / invalid employee entries in department_assignment.
 *  - The employee number must be a registered user (users.employeeNumber). A variant
 *    such as "22415839-M" is rejected, with the registered employee it most likely
 *    means suggested (MySQL would otherwise treat "22415839-M" as 22415839 in joins
 *    and show that employee twice, e.g. in Job Order payroll).
 *  - `excludeId` (edits): the employee may not already have a different assignment row.
 * Resolves { employeeNumber, name } on success, or { status, error } on failure.
 */
const verifyAssignmentEmployee = async (rawEmployeeNumber, { excludeId = null } = {}) => {
  const emp = String(rawEmployeeNumber ?? '').trim();
  if (!emp) return { status: 400, error: 'Employee Number is required' };

  const [users] = await db.promise().query(
    `SELECT u.employeeNumber,
            CONCAT_WS(', ', p.lastName, CONCAT_WS(' ', p.firstName, p.middleName, p.nameExtension)) AS name
     FROM users u
     LEFT JOIN person_table p ON p.agencyEmployeeNum = u.employeeNumber
     WHERE TRIM(u.employeeNumber) = ?
     LIMIT 1`,
    [emp],
  );
  if (!users.length) {
    const base = (emp.match(/^\d+/) || [''])[0];
    let hint = '';
    if (base && base !== emp) {
      const [similar] = await db.promise().query(
        `SELECT u.employeeNumber,
                CONCAT_WS(', ', p.lastName, CONCAT_WS(' ', p.firstName, p.middleName)) AS name
         FROM users u
         LEFT JOIN person_table p ON p.agencyEmployeeNum = u.employeeNumber
         WHERE TRIM(u.employeeNumber) = ?
         LIMIT 1`,
        [base],
      );
      if (similar.length) {
        hint = ` Did you mean ${similar[0].employeeNumber}${similar[0].name ? ` (${String(similar[0].name).trim()})` : ''}? That employee is already registered — use their exact employee number.`;
      }
    }
    return {
      status: 422,
      error: `Employee number "${emp}" is not a registered employee, so it cannot be assigned.${hint}`,
    };
  }

  if (excludeId != null) {
    const [others] = await db.promise().query(
      `SELECT id, code FROM department_assignment
       WHERE TRIM(employeeNumber) = ? AND id <> ?
       ORDER BY id DESC LIMIT 1`,
      [emp, excludeId],
    );
    if (others.length) {
      return {
        status: 409,
        error: `Employee ${emp} already has a department assignment${others[0].code ? ` (${others[0].code})` : ''}. Edit that assignment instead of creating a duplicate.`,
      };
    }
  }

  return { employeeNumber: String(users[0].employeeNumber).trim(), name: users[0].name ? String(users[0].name).trim() : null };
};

// GET all department table records
router.get('/api/department-table', (req, res) => {
  db.query('SELECT * FROM department_table', (err, results) => {
    if (err) return res.status(500).send(err);
    res.json(results);
  });
});

// GET a single department table by ID
router.get('/api/department-table/:id', (req, res) => {
  const { id } = req.params;
  db.query(
    'SELECT * FROM department_table WHERE id = ?',
    [id],
    (err, result) => {
      if (err) return res.status(500).send(err);
      if (result.length === 0)
        return res.status(404).send('Department not found');
      res.json(result[0]);
    }
  );
});

// POST: Add a new department table
router.post('/api/department-table', (req, res) => {
  const { code, description } = req.body;
  if (!code || !description)
    return res.status(400).send('Code and description are required');

  const sql = `INSERT INTO department_table (code, description) VALUES (?, ?)`;
  db.query(sql, [code, description], (err, result) => {
    if (err) return res.status(500).send(err);

    try {
      logAudit(req.user, 'Insert', 'department_table', result.insertId, null,
        auditDiff('create', null, { code, description }));
    } catch (e) {
      console.error('Audit log error:', e);
    }

    notifyPayrollChanged('created', {
      module: 'department-table',
      id: result.insertId,
      code,
    });

    res.status(201).json({ id: result.insertId, code, description });
  });
});

// PUT: Update a department table
router.put('/api/department-table/:id', async (req, res) => {
  const { id } = req.params;
  const { code, description } = req.body;
  const before = await fetchAuditRow('department_table', id);

  const sql = `UPDATE department_table SET code = ?, description = ? WHERE id = ?`;
  db.query(sql, [code, description, id], async (err, result) => {
    if (err) return res.status(500).send(err);

    // Everything that points at a department does so by its code, so a renamed
    // code must follow through — otherwise employees keep the old code (e.g. "PE")
    // and the Users List / filters / supervisor links still show it.
    const oldCode = String(before?.code ?? '').trim();
    const newCode = String(code ?? '').trim();
    if (oldCode && newCode && oldCode !== newCode) {
      const cascades = [
        ['department_assignment', 'code'],
        ['department_assignment', 'designatedOfficeCode'],
        ['supervisor_assignment', 'departmentCode'],
        ['organization_subdepartment', 'parent'],
        ['staff_development_employee', 'department'],
      ];
      for (const [table, column] of cascades) {
        try {
          await new Promise((resolve, reject) =>
            db.query(
              `UPDATE \`${table}\` SET \`${column}\` = ? WHERE \`${column}\` = ?`,
              [newCode, oldCode],
              (e) => (e ? reject(e) : resolve()),
            ),
          );
        } catch (e) {
          // A table/column that does not exist in this deployment is fine to skip.
          console.warn(`department rename cascade skipped for ${table}.${column}:`, e.message);
        }
      }
    }

    try {
      logAudit(req.user, 'Update', 'department_table', id, null,
        auditDiff('update', before, { code, description }));
    } catch (e) {
      console.error('Audit log error:', e);
    }

    notifyPayrollChanged('updated', { module: 'department-table', id, code });

    res.send('Department updated successfully');
  });
});

// DELETE: Delete a department table
router.delete('/api/department-table/:id', async (req, res) => {
  const { id } = req.params;
  const before = await fetchAuditRow('department_table', id);
  db.query('DELETE FROM department_table WHERE id = ?', [id], (err, result) => {
    if (err) return res.status(500).send(err);

    try {
      logAudit(req.user, 'Delete', 'department_table', id, null,
        auditDiff('delete', before, null));
    } catch (e) {
      console.error('Audit log error:', e);
    }

    notifyPayrollChanged('deleted', { module: 'department-table', id });

    res.send('Department deleted successfully');
  });
});

// GET all department assignments
router.get('/api/department-assignment', (req, res) => {
  db.query('SELECT * FROM department_assignment', (err, results) => {
    if (err) return res.status(500).send(err);
  res.json(results);
});
});

// GET every employee with their assignment (if any), so the Department Assignment
// page can show who still has no department code / budget target set. Employees
// without a department_assignment row come back with null assignment fields.
// GET duplicate department assignments: employees with more than one assignment row,
// including variant employee numbers (e.g. "22415839" and "22415839-M"). For each
// group, `keepId` is the row the system actually uses (latest row under the registered
// number); the others are the extras to remove. Read-only.
router.get('/api/department-assignment-duplicates', async (req, res) => {
  try {
    const [rows] = await db.promise().query(
      `SELECT id, employeeNumber, code, budgetCode, budgetType, name FROM department_assignment ORDER BY id`,
    );
    const [users] = await db.promise().query(
      `SELECT TRIM(u.employeeNumber) AS employeeNumber,
              CONCAT_WS(', ', p.lastName, CONCAT_WS(' ', p.firstName, p.middleName, p.nameExtension)) AS name
       FROM users u
       LEFT JOIN person_table p ON p.agencyEmployeeNum = u.employeeNumber`,
    );
    const registered = new Map(users.map((u) => [String(u.employeeNumber), u.name ? String(u.name).trim() : '']));
    // Same employee = same leading digits, ignoring leading zeros ("0004", "4", "22415839-M" → "22415839")
    const baseOf = (v) => {
      const m = String(v ?? '').trim().match(/^\d+/);
      return m ? String(Number(m[0])) : '';
    };

    const groups = new Map();
    for (const r of rows) {
      const base = baseOf(r.employeeNumber);
      if (!base) continue;
      if (!groups.has(base)) groups.set(base, []);
      groups.get(base).push(r);
    }

    const duplicates = [];
    for (const [base, list] of groups) {
      if (list.length < 2) continue;
      const withFlags = list.map((r) => {
        const emp = String(r.employeeNumber ?? '').trim();
        return {
          id: r.id,
          employeeNumber: emp,
          code: r.code || '',
          budgetCode: r.budgetCode || '',
          budgetType: r.budgetType || '',
          registered: registered.has(emp),
          variant: emp !== base && !/^0*\d+$/.test(emp),
        };
      });
      const regRows = withFlags.filter((r) => r.registered);
      const keepId = (regRows.length ? regRows : withFlags).reduce((m, r) => Math.max(m, Number(r.id)), 0);
      const regEmp = regRows[0]?.employeeNumber || base;
      duplicates.push({
        employeeNumber: regEmp,
        name: registered.get(regEmp) || list.find((r) => r.name)?.name || '',
        keepId,
        rows: withFlags.map((r) => ({ ...r, keep: Number(r.id) === keepId })),
      });
    }
    duplicates.sort((a, b) => b.rows.length - a.rows.length || a.employeeNumber.localeCompare(b.employeeNumber));
    res.json({ duplicates, extraRows: duplicates.reduce((n, d) => n + d.rows.length - 1, 0) });
  } catch (err) {
    console.error('department-assignment duplicates:', err);
    res.status(500).json({ error: 'Could not check for duplicate assignments.' });
  }
});

router.get('/api/department-assignment-status', (req, res) => {
  const sql = `
    SELECT
      u.employeeNumber,
      CONCAT_WS(' ', p.firstName, p.middleName, p.lastName,
        CASE WHEN p.nameExtension IS NOT NULL AND p.nameExtension != '' THEN p.nameExtension ELSE NULL END
      ) AS name,
      p.lastName,
      CASE WHEN p.lastName IS NOT NULL AND p.lastName != ''
        -- "Surname, FirstName, Middle" (a name extension stays with the first name)
        THEN CONCAT_WS(', ',
          p.lastName,
          NULLIF(CONCAT_WS(' ', NULLIF(p.firstName, ''), NULLIF(p.nameExtension, '')), ''),
          NULLIF(p.middleName, ''))
        ELSE NULL
      END AS surnameFirst,
      da.id AS assignmentId,
      da.code,
      da.designatedOfficeCode,
      da.budgetCode,
      da.budgetType
    FROM users u
    INNER JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
    LEFT JOIN department_assignment da ON da.employeeNumber = u.employeeNumber
    WHERE p.firstName IS NOT NULL
  `;
  db.query(sql, (err, results) => {
    if (err) {
      console.error('department-assignment status:', err);
      return res.status(500).json({ error: 'Failed to load employee assignment status.' });
    }
    res.json(results);
  });
});

// GET a single department assignment by ID
router.get('/api/department-assignment/:id', (req, res) => {
  const { id } = req.params;
  db.query(
    'SELECT * FROM department_assignment WHERE id = ?',
    [id],
    (err, result) => {
      if (err) return res.status(500).send(err);
      if (result.length === 0)
        return res.status(404).send('Department Assignment not found');
      res.json(result[0]);
    }
  );
});

// POST: Add a new department assignment
router.post('/api/department-assignment', async (req, res) => {
  const { code } = req.body;
  const budgetType = normalizeBudgetType(req.body.budgetType);
  // undefined = not sent (keep what the employee has); '' = cleared
  const officeSent = req.body.designatedOfficeCode !== undefined;
  const officeCode = String(req.body.designatedOfficeCode ?? '').trim() || null;

  // Only registered employees, stored with their exact employee number (no "…-M" variants).
  let verified;
  try {
    verified = await verifyAssignmentEmployee(req.body.employeeNumber);
  } catch (e) {
    console.error('department-assignment employee check:', e);
    return res.status(500).json({ error: 'Could not verify the employee number.' });
  }
  if (verified.error) return res.status(verified.status).json({ error: verified.error });
  const employeeNumber = verified.employeeNumber;
  const name = req.body.name || verified.name;

  const budgetTarget = await resolveBudgetTarget(req.body.budgetCode, budgetType);
  if (budgetTarget.error) return res.status(422).json({ error: budgetTarget.error });
  const budgetCode = budgetTarget.code;

  // Either field may be filled in on its own: department only, budget target only,
  // or both — but the record must stand for something.
  const deptCode = code == null ? '' : String(code).trim();
  if (!deptCode && !budgetCode) {
    return res.status(400).json({ error: 'Choose a Department and/or a Budget Department.' });
  }

  const finish = (updated, id, action, saved, before = null) => {
    try {
      logAudit(req.user, action, 'department_assignment', id, employeeNumber,
        auditDiff(updated ? 'update' : 'create', before, saved));
    } catch (e) {
      console.error('Audit log error:', e);
    }
    notifyPayrollChanged(updated ? 'updated' : 'created', {
      module: 'department-assignment',
      id,
      employeeNumber,
      ...saved,
    });
    res.status(updated ? 200 : 201).json({ id, updated, ...saved, name, employeeNumber });
  };

  // One active assignment per employee: update it when it already exists instead
  // of inserting a second row for the same person.
  db.query(
    'SELECT id, code, designatedOfficeCode, budgetCode, budgetType FROM department_assignment WHERE employeeNumber = ? ORDER BY id DESC LIMIT 1',
    [employeeNumber],
    (findErr, rows) => {
      if (findErr) {
        console.error('department-assignment lookup:', findErr);
        return res.status(500).send(findErr);
      }

      const existing = rows && rows.length ? rows[0] : null;
      const existingId = existing ? existing.id : null;

      if (existingId) {
        // The assign form fills in one or both fields; a blank field keeps what the
        // employee already has, so assigning a budget later does not wipe the
        // department (and vice versa). Clearing a field is done from the Edit modal.
        const designatedOfficeCode = officeSent ? officeCode : existing.designatedOfficeCode || null;
        const saved = budgetCode
          ? { code: deptCode || existing.code || '', designatedOfficeCode, budgetCode, budgetType }
          : {
            code: deptCode,
            designatedOfficeCode,
            budgetCode: existing.budgetCode || null,
            budgetType: normalizeBudgetType(existing.budgetType),
          };
        const updateSql = `
          UPDATE department_assignment
          SET code = ?, designatedOfficeCode = ?, budgetCode = ?, budgetType = ?, name = COALESCE(?, name)
          WHERE id = ?
        `;
        db.query(updateSql, [saved.code, saved.designatedOfficeCode, saved.budgetCode, saved.budgetType, name ?? null, existingId], (updErr) => {
          if (updErr) {
            try {
              logAudit(req.user, 'Update Failed', 'department_assignment', existingId, employeeNumber);
            } catch (e) {
              console.error('Audit log error:', e);
            }
            return res.status(500).send(updErr);
          }
          finish(true, existingId, 'Update', saved, existing);
        });
        return;
      }

      const insertSql = `INSERT INTO department_assignment (code, designatedOfficeCode, budgetCode, budgetType, name, employeeNumber) VALUES (?, ?, ?, ?, ?, ?)`;
      db.query(insertSql, [deptCode, officeCode, budgetCode, budgetType, name, employeeNumber], (insErr, result) => {
        if (insErr) {
          try {
            logAudit(req.user, 'Insert Failed', 'department_assignment', null, employeeNumber);
          } catch (e) {
            console.error('Audit log error:', e);
          }
          return res.status(500).send(insErr);
        }
        finish(false, result.insertId, 'Insert', { code: deptCode, designatedOfficeCode: officeCode, budgetCode, budgetType });
      });
    },
  );
});

// PUT: Update a department assignment
router.put('/api/department-assignment/:id', async (req, res) => {
  const { id } = req.params;
  const { code } = req.body;
  const budgetType = normalizeBudgetType(req.body.budgetType);
  const officeCode = String(req.body.designatedOfficeCode ?? '').trim() || null;

  // Registered employee only. When the edit moves the row to a DIFFERENT employee, that
  // employee must not already have an assignment (existing duplicates of the same
  // employee can still be edited — they are cleaned up from the duplicates warning).
  let verified;
  let before = null;
  try {
    const [current] = await db.promise().query('SELECT * FROM department_assignment WHERE id = ?', [id]);
    if (!current.length) return res.status(404).json({ error: 'Department assignment not found' });
    before = current[0];
    const sameEmployee =
      String(current[0].employeeNumber ?? '').trim() === String(req.body.employeeNumber ?? '').trim();
    verified = await verifyAssignmentEmployee(req.body.employeeNumber, { excludeId: sameEmployee ? null : id });
  } catch (e) {
    console.error('department-assignment employee check:', e);
    return res.status(500).json({ error: 'Could not verify the employee number.' });
  }
  if (verified.error) return res.status(verified.status).json({ error: verified.error });
  const employeeNumber = verified.employeeNumber;
  const name = req.body.name || verified.name;

  const budgetTarget = await resolveBudgetTarget(req.body.budgetCode, budgetType);
  if (budgetTarget.error) return res.status(422).json({ error: budgetTarget.error });
  const budgetCode = budgetTarget.code;

  // Same rule as POST: department only, budget target only, or both
  const deptCode = code == null ? '' : String(code).trim();
  if (!deptCode && !budgetCode) {
    return res.status(400).json({ error: 'Choose a Department and/or a Budget Department.' });
  }

  const sql = `UPDATE department_assignment SET code = ?, designatedOfficeCode = ?, budgetCode = ?, budgetType = ?, name = ?, employeeNumber = ? WHERE id = ?`;
  db.query(sql, [deptCode, officeCode, budgetCode, budgetType, name, employeeNumber, id], async (err, result) => {
    if (err) {
      try {
        logAudit(req.user, 'Update Failed', 'department_assignment', id, employeeNumber);
      } catch (e) {
        console.error('Audit log error:', e);
      }
      return res.status(500).send(err);
    }

    // The row just edited becomes the employee's only assignment. Payroll and the
    // assign form read the employee's newest row, so an older duplicate left
    // behind would make this edit look like it never saved.
    try {
      const [dupes] = await db.promise().query(
        'SELECT id FROM department_assignment WHERE TRIM(employeeNumber) = ? AND id <> ?',
        [employeeNumber, id],
      );
      if (dupes.length) {
        await db.promise().query(
          'DELETE FROM department_assignment WHERE id IN (?)',
          [dupes.map((d) => d.id)],
        );
        dupes.forEach((d) => {
          try {
            logAudit(req.user, 'Delete Duplicate', 'department_assignment', d.id, employeeNumber);
          } catch (e) {
            console.error('Audit log error:', e);
          }
        });
      }
    } catch (dupErr) {
      console.error('department-assignment duplicate cleanup:', dupErr);
    }

    try {
      logAudit(req.user, 'Update', 'department_assignment', id, employeeNumber,
        auditDiff('update', before, { code: deptCode, designatedOfficeCode: officeCode, budgetCode, budgetType, name, employeeNumber }));
    } catch (e) {
      console.error('Audit log error:', e);
    }

    notifyPayrollChanged('updated', {
      module: 'department-assignment',
      id,
      employeeNumber,
      code: deptCode,
      budgetCode,
      budgetType,
    });

    res.send('Department assignment updated successfully');
  });
});

// DELETE: Delete a department assignment
router.delete('/api/department-assignment/:id', async (req, res) => {
  const { id } = req.params;
  const before = await fetchAuditRow('department_assignment', id);
  db.query(
    'DELETE FROM department_assignment WHERE id = ?',
    [id],
    (err, result) => {
      if (err) {
        try {
          logAudit(req.user, 'Delete Failed', 'department_assignment', id, null);
        } catch (e) {
          console.error('Audit log error:', e);
        }
        return res.status(500).send(err);
      }

      try {
        logAudit(req.user, 'Delete', 'department_assignment', id, before?.employeeNumber || null,
          auditDiff('delete', before, null));
      } catch (e) {
        console.error('Audit log error:', e);
      }

      notifyPayrollChanged('deleted', { module: 'department-assignment', id });

      res.send('Department assignment deleted successfully');
    }
  );
});

module.exports = router;




