const db = require('../db');
const express = require('express');
const router = express.Router();
const { notifyPayrollChanged } = require('../socket/socketService');
const { authenticateToken, requireAdmin, logAudit } = require('../middleware/auth');
const { auditDiff, diffRows, fetchAuditRow, fetchAuditRowWhere } = require('../utils/auditChanges');
const { resolveDeductionDayHours } = require('../services/hoursPerDayService');
const { getWorkingHoursRates } = require('../routes/workingHoursRoutes');
const { hoursToConverterDecimal } = require('../utils/workingHoursConvert');
const { getPayrollStage, stageLockMessage } = require('../utils/payrollStage');
// ─────────────────────────────────────────────
// UTILITY: time helpers
// ─────────────────────────────────────────────

/** Decimal hours (unpaid / salary-charged time) → HH, MM, SS strings for payroll_processing. */
function decimalHoursToClockParts(totalHours) {
  const t = Math.max(0, Number(totalHours) || 0);
  // Whole minutes: abs arrives rounded to 3 decimals (0.933d × 8 = 7.464h), which would otherwise
  // land at 7:27:50 and show as 7h 27m instead of 7h 28m.
  const totalSeconds = Math.round(t * 60) * 60;
  const hNum = Math.floor(totalSeconds / 3600);
  const mNum = Math.floor((totalSeconds % 3600) / 60);
  const sNum = totalSeconds % 60;
  const pad2 = (n) => String(n).padStart(2, '0');
  return { h: pad2(hNum), m: pad2(mNum), s: pad2(sNum) };
}

// ─────────────────────────────────────────────
// Processed rows read their deductions from the payroll_processed snapshot,
// so later edits in Remittances only affect Unprocessed payroll rows.
// ─────────────────────────────────────────────
const SNAPSHOT_DEDUCTION_FIELDS = [
  'nbc594', 'increment', 'gsisSalaryLoan', 'gsisPolicyLoan', 'gfal', 'gsisArrears',
  'cpl', 'mpl', 'eal', 'mplLite', 'emergencyLoan', 'pagibigFundCont', 'pagibig2',
  'multiPurpLoan', 'landbankSalaryLoan', 'earistCreditCoop', 'feu', 'rel', 'gsl',
  'gbk', 'liquidatingCash',
  'gsisOthers', 'pagibigCalLoan', 'pagibigOthers', 'mtslaSalaryLoan',
];

const deductionSelectSQL = SNAPSHOT_DEDUCTION_FIELDS.map(
  (f) => `CASE WHEN pps.id IS NOT NULL THEN pps.${f} ELSE r.${f} END AS ${f}`,
).join(',\n');

const processedSnapshotJoinSQL = `
  LEFT JOIN (
    SELECT employeeNumber, startDate, endDate, MAX(id) AS max_id
    FROM payroll_processed
    GROUP BY employeeNumber, startDate, endDate
  ) pps_max ON pps_max.employeeNumber = p.employeeNumber
    AND pps_max.startDate = p.startDate
    AND pps_max.endDate = p.endDate
  LEFT JOIN payroll_processed pps ON pps.id = pps_max.max_id
`;

const getUserDisplayName = (user) => {
  const parts = [user.firstName, user.lastName].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : (user.username || user.employeeNumber || 'Unknown');
};

// ─────────────────────────────────────────────
// ROUTES
// ─────────────────────────────────────────────

router.get('/test-auth', authenticateToken, requireAdmin, (req, res) => {
  res.json({
    message: 'Authentication successful',
    user: req.user,
    timestamp: new Date().toISOString(),
  });
});

router.get('/payroll', authenticateToken, requireAdmin, (req, res) => {
  const sql = 'SELECT * FROM payroll_processing WHERE rh IS NULL OR rh = ""';
  db.query(sql, (err, results) => {
    if (err) return res.status(500).json({ error: err });
    res.json(results);
  });
});

router.get('/payroll/search', authenticateToken, requireAdmin, (req, res) => {
  const { searchTerm } = req.query;

  const query = `
    SELECT
      p.id,
      p.department AS code,
      p.employeeNumber,
      p.startDate,
      p.endDate,
      p.rateNbc584,
      p.rateNbc594,
      p.nbcDiffl597,
      p.grossSalary,
      p.abs,
      p.h,
      p.m,
      p.s,
      p.netSalary,
      p.withholdingTax,
      p.personalLifeRetIns,
      p.totalGsisDeds,
      p.totalPagibigDeds,
      p.totalOtherDeds,
      p.totalDeductions,
      p.pay1st,
      p.pay2nd,
      p.pay1stCompute,
      p.pay2ndCompute,
      p.rtIns,
      p.ec,
      p.status,
      CONCAT_WS(', ', pt.lastName, CONCAT_WS(' ', pt.firstName, pt.middleName, pt.nameExtension)) AS name,
      ${deductionSelectSQL},
      itt.item_description AS position,
      sgt.sg_number,
      ph.PhilHealthContribution,
      da.code AS department,
      oar.overallRenderedOfficialTime,
      oar.overallRenderedOfficialTimeTardiness,
      oar.totalRenderedTimeMorning,
      oar.totalRenderedTimeMorningTardiness,
      oar.totalRenderedTimeAfternoon,
      oar.totalRenderedTimeAfternoonTardiness,
      oar.totalRenderedHonorarium,
      oar.totalRenderedHonorariumTardiness,
      oar.totalRenderedServiceCredit,
      oar.totalRenderedServiceCreditTardiness,
      oar.totalRenderedOvertime,
      oar.totalRenderedOvertimeTardiness,
      COALESCE(ec.employmentCategory, -1) AS employmentCategory,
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
      END AS rateNbc594
    FROM payroll_processing p
    LEFT JOIN person_table pt ON pt.agencyEmployeeNum = p.employeeNumber
    LEFT JOIN employment_category ec ON CAST(ec.employeeNumber AS CHAR) = CAST(p.employeeNumber AS CHAR)
    LEFT JOIN employment_type_config etc ON etc.id = ec.employmentCategory
    LEFT JOIN (
      SELECT employeeNumber, MAX(id) as max_id
      FROM remittance_table
      GROUP BY employeeNumber
    ) r_max ON p.employeeNumber = r_max.employeeNumber
    LEFT JOIN remittance_table r ON r.employeeNumber = p.employeeNumber AND r.id = r_max.max_id
    ${processedSnapshotJoinSQL}
    LEFT JOIN (
      SELECT employeeNumber, MAX(id) as max_id
      FROM philhealth
      GROUP BY employeeNumber
    ) ph_max ON p.employeeNumber = ph_max.employeeNumber
    LEFT JOIN philhealth ph ON ph.employeeNumber = p.employeeNumber AND ph.id = ph_max.max_id
    LEFT JOIN (
      SELECT employeeNumber, MAX(id) as max_id
      FROM department_assignment
      GROUP BY employeeNumber
    ) da_max ON p.employeeNumber = da_max.employeeNumber
    LEFT JOIN department_assignment da ON da.employeeNumber = p.employeeNumber AND da.id = da_max.max_id
    LEFT JOIN (
      SELECT employeeID, MAX(id) as max_id
      FROM item_table
      GROUP BY employeeID
    ) itt_max ON p.employeeNumber = itt_max.employeeID
    LEFT JOIN item_table itt ON itt.employeeID = p.employeeNumber AND itt.id = itt_max.max_id
    LEFT JOIN salary_grade_table sgt ON sgt.sg_number = itt.salary_grade
      AND sgt.effectivityDate = itt.effectivityDate
    LEFT JOIN (
      SELECT personID, startDate, endDate, overallRenderedOfficialTime,
             overallRenderedOfficialTimeTardiness, totalRenderedTimeMorning,
             totalRenderedTimeMorningTardiness, totalRenderedTimeAfternoon,
             totalRenderedTimeAfternoonTardiness, totalRenderedHonorarium,
             totalRenderedHonorariumTardiness, totalRenderedServiceCredit,
             totalRenderedServiceCreditTardiness, totalRenderedOvertime,
             totalRenderedOvertimeTardiness, MAX(id) AS max_id
      FROM overall_attendance_record
      GROUP BY personID, startDate, endDate
    ) oar ON oar.personID = p.employeeNumber
      AND oar.startDate = p.startDate
      AND oar.endDate = p.endDate
    WHERE (p.rh IS NULL OR p.rh = "")
      AND (
        ec.employeeNumber IS NULL
        OR (
          COALESCE(ec.employmentCategory, -1) NOT IN (0, 1)
          AND NOT (
            etc.id IS NOT NULL
            AND UPPER(TRIM(IFNULL(etc.parentGroup, ''))) = 'J0'
          )
        )
      )
      AND (
        p.employeeNumber LIKE ?
        OR CONCAT_WS(', ', pt.lastName, CONCAT_WS(' ', pt.firstName, pt.middleName, pt.nameExtension)) LIKE ?
      )
  `;

  const searchPattern = `%${searchTerm}%`;

  db.query(query, [searchPattern, searchPattern], (err, results) => {
    if (err) {
      console.error('Error searching payroll data:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }
    res.json(results);
  });
});

router.get('/payroll-with-remittance', authenticateToken, requireAdmin, (req, res) => {
  const { employeeNumber, startDate, endDate, searchTerm } = req.query; // ← add searchTerm

  if (employeeNumber && startDate && endDate) {
    const checkQuery = `
      SELECT * FROM payroll_processing
      WHERE employeeNumber = ? AND startDate = ? AND endDate = ?
        AND (rh IS NULL OR rh = "")
    `;
    db.query(
      checkQuery,
      [employeeNumber, startDate, endDate],
      (err, result) => {
        if (err) {
          console.error('Error checking existing payroll data:', err);
          return res.status(500).json({ error: 'Internal server error' });
        }
        return res.json({ exists: result.length > 0 });
      },
    );
  } else {
    let baseQuery = `
      SELECT
        p.id,
        p.department AS code,
        p.employeeNumber,
        p.startDate,
        p.endDate,
        p.rateNbc584,
        p.rateNbc594,
        p.nbcDiffl597,
        p.grossSalary,
        p.abs,
        p.h,
        p.m,
        p.s,
        p.netSalary,
        p.withholdingTax,
        p.personalLifeRetIns,
        p.totalGsisDeds,
        p.totalPagibigDeds,
        p.totalOtherDeds,
        p.totalDeductions,
        p.pay1st,
        p.pay2nd,
        p.pay1stCompute,
        p.pay2ndCompute,
        p.rtIns,
        p.ec,
        p.status,
        CONCAT_WS(', ', pt.lastName, CONCAT_WS(' ', pt.firstName, pt.middleName, pt.nameExtension)) AS name,
        ${deductionSelectSQL},
        itt.item_description AS position,
        sgt.sg_number,
        ph.PhilHealthContribution,
        da.code AS department,
        oar.overallRenderedOfficialTime,
        oar.overallRenderedOfficialTimeTardiness,
        oar.totalRenderedTimeMorning,
        oar.totalRenderedTimeMorningTardiness,
        oar.totalRenderedTimeAfternoon,
        oar.totalRenderedTimeAfternoonTardiness,
        oar.totalRenderedHonorarium,
        oar.totalRenderedHonorariumTardiness,
        oar.totalRenderedServiceCredit,
        oar.totalRenderedServiceCreditTardiness,
        oar.totalRenderedOvertime,
        oar.totalRenderedOvertimeTardiness,
        COALESCE(ec.employmentCategory, -1) AS employmentCategory,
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
        END AS rateNbc594
      FROM payroll_processing p
      LEFT JOIN person_table pt ON pt.agencyEmployeeNum = p.employeeNumber
      LEFT JOIN employment_category ec ON CAST(ec.employeeNumber AS CHAR) = CAST(p.employeeNumber AS CHAR)
      LEFT JOIN employment_type_config etc ON etc.id = ec.employmentCategory
      LEFT JOIN (
        SELECT employeeNumber, MAX(id) as max_id
        FROM remittance_table
        GROUP BY employeeNumber
      ) r_max ON p.employeeNumber = r_max.employeeNumber
      LEFT JOIN remittance_table r ON r.employeeNumber = p.employeeNumber AND r.id = r_max.max_id
      ${processedSnapshotJoinSQL}
      LEFT JOIN (
        SELECT employeeNumber, MAX(id) as max_id
        FROM philhealth
        GROUP BY employeeNumber
      ) ph_max ON p.employeeNumber = ph_max.employeeNumber
      LEFT JOIN philhealth ph ON ph.employeeNumber = p.employeeNumber AND ph.id = ph_max.max_id
      LEFT JOIN (
        SELECT employeeNumber, MAX(id) as max_id
        FROM department_assignment
        GROUP BY employeeNumber
      ) da_max ON p.employeeNumber = da_max.employeeNumber
      LEFT JOIN department_assignment da ON da.employeeNumber = p.employeeNumber AND da.id = da_max.max_id
      LEFT JOIN (
        SELECT employeeID, MAX(id) as max_id
        FROM item_table
        GROUP BY employeeID
      ) itt_max ON p.employeeNumber = itt_max.employeeID
      LEFT JOIN item_table itt ON itt.employeeID = p.employeeNumber AND itt.id = itt_max.max_id
      LEFT JOIN salary_grade_table sgt ON sgt.sg_number = itt.salary_grade
        AND sgt.effectivityDate = itt.effectivityDate
      LEFT JOIN (
        SELECT personID, startDate, endDate, overallRenderedOfficialTime,
               overallRenderedOfficialTimeTardiness, totalRenderedTimeMorning,
               totalRenderedTimeMorningTardiness, totalRenderedTimeAfternoon,
               totalRenderedTimeAfternoonTardiness, totalRenderedHonorarium,
               totalRenderedHonorariumTardiness, totalRenderedServiceCredit,
               totalRenderedServiceCreditTardiness, totalRenderedOvertime,
               totalRenderedOvertimeTardiness, MAX(id) AS max_id
        FROM overall_attendance_record
        GROUP BY personID, startDate, endDate
      ) oar ON oar.personID = p.employeeNumber
        AND oar.startDate = p.startDate
        AND oar.endDate = p.endDate
      WHERE (p.rh IS NULL OR p.rh = "")
        AND (
          ec.employeeNumber IS NULL
          OR (
            COALESCE(ec.employmentCategory, -1) NOT IN (0, 1)
            AND NOT (
              etc.id IS NOT NULL
              AND UPPER(TRIM(IFNULL(etc.parentGroup, ''))) = 'J0'
            )
          )
        )
    `;

    const queryParams = [];

    // ← Add search filter if searchTerm is provided
    if (searchTerm) {
      baseQuery += ` AND (
        p.employeeNumber LIKE ?
        OR CONCAT_WS(', ', pt.lastName, CONCAT_WS(' ', pt.firstName, pt.middleName, pt.nameExtension)) LIKE ?
      )`;
      const searchPattern = `%${searchTerm}%`;
      queryParams.push(searchPattern, searchPattern);
    }

    db.query(baseQuery, queryParams, (err, results) => {
      if (err) {
        console.error('Error fetching joined payroll data:', err);
        return res.status(500).json({ error: 'Internal server error' });
      }
      res.json(results);
    });
  }
});

// ── Payroll edit audit ───────────────────────────────────────────────────────
const PAYROLL_FIELD_LABELS = {
  department: 'Department',
  name: 'Name',
  position: 'Position',
  rateNbc584: 'Rate (NBC 584)',
  rateNbc594: 'Rate (NBC 594)',
  nbcDiffl597: 'NBC differential (597)',
  grossSalary: 'Gross salary',
  abs: 'Absences (days)',
  h: 'Absent hours',
  m: 'Absent minutes',
  s: 'Absent seconds',
  netSalary: 'Net salary',
  withholdingTax: 'Withholding tax',
  personalLifeRetIns: 'Personal life & retirement insurance',
  totalGsisDeds: 'Total GSIS deductions',
  totalPagibigDeds: 'Total Pag-IBIG deductions',
  totalOtherDeds: 'Total other deductions',
  totalDeductions: 'Total deductions',
  pay1st: '1st half pay',
  pay2nd: '2nd half pay',
  pay1stCompute: '1st half pay (computed)',
  pay2ndCompute: '2nd half pay (computed)',
  rtIns: 'Retirement insurance',
  ec: 'EC',
  nbc594: 'NBC 594',
  increment: 'Increment',
  gsisSalaryLoan: 'GSIS salary loan',
  gsisPolicyLoan: 'GSIS policy loan',
  gfal: 'GFAL',
  gsisArrears: 'GSIS arrears',
  cpl: 'CPL',
  mpl: 'MPL',
  eal: 'EAL',
  mplLite: 'MPL Lite',
  emergencyLoan: 'Emergency loan',
  pagibigFundCont: 'Pag-IBIG fund contribution',
  pagibig2: 'Pag-IBIG 2',
  multiPurpLoan: 'Multi-purpose loan',
  liquidatingCash: 'Liquidating cash',
  landbankSalaryLoan: 'Landbank salary loan',
  earistCreditCoop: 'EARIST credit coop',
  feu: 'FEU',
  rel: 'REL',
  gsl: 'GSL',
  gbk: 'GBK',
  gsisOthers: 'GSIS others',
  pagibigCalLoan: 'Pag-IBIG calamity loan',
  pagibigOthers: 'Pag-IBIG others',
  mtslaSalaryLoan: 'MTSLA salary loan',
  PhilHealthContribution: 'PhilHealth contribution',
};

/** Empty and 0 are the same amount; "1,000.00" and 1000 are the same number. */
const samePayrollValue = (a, b) => {
  const empty = (v) => v === null || v === undefined || String(v).trim() === '';
  const num = (v) => Number(String(v).replace(/,/g, ''));
  if ((empty(a) || num(a) === 0) && (empty(b) || num(b) === 0)) return true;
  if (!empty(a) && !empty(b) && Number.isFinite(num(a)) && Number.isFinite(num(b))) {
    return Math.abs(num(a) - num(b)) < 0.005;
  }
  return String(a ?? '').trim() === String(b ?? '').trim();
};

/** 1000 → "1,000.00"; text as-is. */
const payrollValueText = (field, v) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  if (['department', 'name', 'position'].includes(field)) return String(v);
  if (['h', 'm', 's'].includes(field)) return String(Number(v) || 0); // whole hours / minutes / seconds
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n)
    ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : String(v);
};

/** 'a' · 'a and b' · 'a, b and c' */
const joinList = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * One entry per payroll save. Fields the user changed in the Edit dialog
 * (auditEditedFields) lead the description; fields the page recalculated
 * because of them (totals, net / half pay) are listed as "(recalculated)".
 * Saves with no edit list (Submit, bulk recalculation) read as a recalculation.
 */
const logPayrollRecordUpdate = (req, { id, employeeNumber, startDate, endDate, before, after }) => {
  const edited = new Set(Array.isArray(req.body?.auditEditedFields) ? req.body.auditEditedFields : []);
  const changed = Object.keys(after).filter((f) => !samePayrollValue(before?.[f], after[f]));
  const editedChanged = changed.filter((f) => edited.has(f));
  // Name / department / position not typed in the dialog come from the employee
  // record (this save also writes them back to it) — not recalculated amounts
  const PROFILE_FIELDS = ['name', 'department', 'position'];
  const fromRecord = changed.filter((f) => !edited.has(f) && PROFILE_FIELDS.includes(f));
  const recalculated = changed.filter((f) => !edited.has(f) && !PROFILE_FIELDS.includes(f));
  const label = (f) => PAYROLL_FIELD_LABELS[f] || f;

  const who = (before?.name || after.name || `#${employeeNumber}`).toString();
  const period = payrollPeriodText(startDate);
  let description;
  if (editedChanged.length) {
    description =
      `Updated the ${joinList(editedChanged.map((f) => label(f).toLowerCase()))} on ${who.trim()}'s ${period} payroll` +
      (recalculated.length ? `; the totals were recalculated` : '') +
      (fromRecord.length ? `; ${joinList(fromRecord.map((f) => label(f).toLowerCase()))} synced from the employee record` : '');
  } else if (recalculated.length) {
    description = `Recalculated ${who.trim()}'s ${period} payroll`;
  } else if (fromRecord.length) {
    description = `Updated the ${joinList(fromRecord.map((f) => label(f).toLowerCase()))} on ${who.trim()}'s ${period} payroll from the employee record`;
  } else {
    description = `Saved ${who.trim()}'s ${period} payroll (no change)`;
  }

  // The payroll month on each changed field: "Absent hours (February 2026)"
  const toChange = (f, suffix = '') => ({
    field: f,
    label: `${label(f)} (${period})${suffix}`,
    old: payrollValueText(f, before?.[f]),
    new: payrollValueText(f, after[f]),
  });
  logAudit(req.user, 'Updated payroll record', 'payroll_processing', id, employeeNumber, {
    operation: 'update',
    description,
    period_start: startDate,
    period_end: endDate,
    changes: [
      // Only what the user edited is itemised; recalculated amounts are a count
      // in the description. With no edit list (Submit / bulk recalc) nothing is itemised.
      ...editedChanged.map((f) => toChange(f)),
    ],
  });
};

router.put(
  '/payroll-with-remittance/:employeeNumber/:startDate/:endDate',
  authenticateToken,
  requireAdmin,
  async (req, res) => {
    const { employeeNumber, startDate, endDate } = req.params;
    // Only Pending payroll can change. A Processed / Released payroll keeps its
    // snapshot, and re-saving it would also overwrite the employee's remittance.
    try {
      const stage = await getPayrollStage(employeeNumber, startDate, endDate);
      if (stage.processed) {
        return res.status(409).json({ error: stageLockMessage(stage, 'edit this payroll', startDate) });
      }
    } catch (e) {
      console.error('Error checking payroll stage:', e);
      return res.status(500).json({ error: 'Error checking payroll status' });
    }
    // Audit snapshot: payroll row + remittance deductions as they were before this save
    const [beforePayroll, beforeRemittance] = await Promise.all([
      fetchAuditRowWhere(
        'SELECT * FROM payroll_processing WHERE employeeNumber = ? AND startDate = ? AND endDate = ? LIMIT 1',
        [employeeNumber, startDate, endDate],
      ),
      fetchAuditRowWhere(
        'SELECT * FROM remittance_table WHERE employeeNumber = ? ORDER BY id DESC LIMIT 1',
        [employeeNumber],
      ),
    ]);
    const {
      name,
      rateNbc584,
      rateNbc594,
      nbcDiffl597,
      grossSalary,
      abs,
      h,
      m,
      s,
      netSalary,
      withholdingTax,
      personalLifeRetIns,
      totalGsisDeds,
      totalPagibigDeds,
      totalOtherDeds,
      totalDeductions,
      pay1st,
      pay2nd,
      pay1stCompute,
      pay2ndCompute,
      rtIns,
      ec,
      nbc594,
      increment,
      gsisSalaryLoan,
      gsisPolicyLoan,
      gfal,
      gsisArrears,
      cpl,
      mpl,
      eal,
      mplLite,
      emergencyLoan,
      pagibigFundCont,
      pagibig2,
      multiPurpLoan,
      position,
      liquidatingCash,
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
      PhilHealthContribution,
      department,
    } = req.body;

    const nameExtensionCandidates = ['Jr.', 'Sr.', 'II', 'III', 'IV'];
    let lastName = '';
    let firstName = '';
    let middleName = '';
    let nameExtension = '';

    if (typeof name === 'string') {
      const [last, firstMiddle] = name.split(',').map((part) => part.trim());
      if (last && firstMiddle) {
        lastName = last;
        const nameParts = firstMiddle.split(' ').filter(Boolean);
        if (nameParts.length > 0) {
          firstName = nameParts[0];
          const middleParts = [];
          for (let i = 1; i < nameParts.length; i++) {
            if (nameExtensionCandidates.includes(nameParts[i])) {
              nameExtension = nameParts[i];
            } else {
              middleParts.push(nameParts[i]);
            }
          }
          middleName = middleParts.join(' ');
        }
      }
    } else {
      console.error('Invalid name input:', name);
    }

    // Write the name back to the personal record only when it parsed as
    // "Last, First Middle" — anything else would blank the employee's name.
    const nameParsed = Boolean(lastName && firstName);
    const hasText = (v) => v !== undefined && v !== null && String(v).trim() !== '';

    const payrollQuery = `
      UPDATE payroll_processing
      SET
        department = ?,
        name = ?,
        rateNbc584 = ?,
        rateNbc594 = ?,
        nbcDiffl597 = ?,
        grossSalary = ?,
        abs = ?,
        h = ?,
        m = ?,
        s = ?,
        netSalary = ?,
        withholdingTax = ?,
        personalLifeRetIns = ?,
        totalGsisDeds = ?,
        totalPagibigDeds = ?,
        totalOtherDeds = ?,
        totalDeductions = ?,
        pay1st = ?,
        pay2nd = ?,
        pay1stCompute = ?,
        pay2ndCompute = ?,
        rtIns = ?,
        ec = ?
      WHERE employeeNumber = ? AND startDate = ? AND endDate = ?
    `;

    const payrollValues = [
      department,
      name,
      rateNbc584,
      rateNbc594,
      nbcDiffl597,
      grossSalary,
      abs,
      h,
      m,
      s,
      netSalary,
      withholdingTax,
      personalLifeRetIns,
      totalGsisDeds,
      totalPagibigDeds,
      totalOtherDeds,
      totalDeductions,
      pay1st,
      pay2nd,
      pay1stCompute,
      pay2ndCompute,
      rtIns,
      ec,
      employeeNumber,
      startDate,
      endDate,
    ];

    const remittanceValues = [
      nbc594 || 0,
      increment || 0,
      gsisSalaryLoan || 0,
      gsisPolicyLoan || 0,
      gfal || 0,
      gsisArrears || 0,
      cpl || 0,
      mpl || 0,
      eal || 0,
      mplLite || 0,
      emergencyLoan || 0,
      pagibigFundCont || 0,
      pagibig2 || 0,
      multiPurpLoan || 0,
      liquidatingCash || 0,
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

    let connection;
    let payrollId = null;
    try {
      connection = await db.promise().getConnection();
      await connection.beginTransaction();

      const [payrollResult] = await connection.query(payrollQuery, payrollValues);
      if (payrollResult.affectedRows === 0) {
        await connection.rollback();
        return res.status(404).json({ error: 'Employee not found' });
      }

      const [idRows] = await connection.query(
        'SELECT id FROM payroll_processing WHERE employeeNumber = ? AND startDate = ? AND endDate = ? LIMIT 1',
        [employeeNumber, startDate, endDate],
      );
      payrollId = idRows?.[0]?.id ?? null;

      // Related records: only the latest row of each — the one payroll reads.
      const latestId = async (table, column) => {
        const [rows] = await connection.query(
          `SELECT id FROM ${table} WHERE ${column} = ? ORDER BY id DESC LIMIT 1`,
          [employeeNumber],
        );
        return rows?.[0]?.id ?? null;
      };

      if (hasText(position)) {
        const itemId = await latestId('item_table', 'employeeID');
        if (itemId != null) {
          await connection.query('UPDATE item_table SET item_description = ? WHERE id = ?', [position, itemId]);
        }
      }

      const remittanceId = await latestId('remittance_table', 'employeeNumber');
      if (remittanceId != null) {
        await connection.query(
          `UPDATE remittance_table SET
             nbc594 = ?, increment = ?,
             gsisSalaryLoan = ?, gsisPolicyLoan = ?, gfal = ?, gsisArrears = ?,
             cpl = ?, mpl = ?, eal = ?, mplLite = ?, emergencyLoan = ?,
             pagibigFundCont = ?, pagibig2 = ?, multiPurpLoan = ?,
             liquidatingCash = ?, landbankSalaryLoan = ?,
             earistCreditCoop = ?, feu = ?, rel = ?, gsl = ?, gbk = ?,
             gsisOthers = ?, pagibigCalLoan = ?, pagibigOthers = ?, mtslaSalaryLoan = ?
           WHERE id = ?`,
          [...remittanceValues, remittanceId],
        );
      } else {
        await connection.query(
          `INSERT INTO remittance_table (
             employeeNumber, nbc594, increment,
             gsisSalaryLoan, gsisPolicyLoan, gfal, gsisArrears,
             cpl, mpl, eal, mplLite, emergencyLoan,
             pagibigFundCont, pagibig2, multiPurpLoan,
             liquidatingCash, landbankSalaryLoan,
             earistCreditCoop, feu, rel, gsl, gbk,
             gsisOthers, pagibigCalLoan, pagibigOthers, mtslaSalaryLoan
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [employeeNumber, ...remittanceValues],
        );
      }

      if (nameParsed) {
        await connection.query(
          `UPDATE person_table
           SET firstName = ?, middleName = ?, lastName = ?, nameExtension = ?
           WHERE agencyEmployeeNum = ?`,
          [firstName, middleName, lastName, nameExtension, employeeNumber],
        );
      }

      if (hasText(PhilHealthContribution)) {
        const philhealthId = await latestId('philhealth', 'employeeNumber');
        if (philhealthId != null) {
          await connection.query(
            'UPDATE philhealth SET PhilHealthContribution = ? WHERE id = ?',
            [PhilHealthContribution, philhealthId],
          );
        }
      }

      if (hasText(department)) {
        const assignmentId = await latestId('department_assignment', 'employeeNumber');
        if (assignmentId != null) {
          await connection.query(
            'UPDATE department_assignment SET code = ? WHERE id = ?',
            [department, assignmentId],
          );
        }
      }

      await connection.commit();
    } catch (err) {
      if (connection) {
        try { await connection.rollback(); } catch (rbErr) { console.error('Rollback error:', rbErr); }
      }
      console.error('Error updating payroll data:', err);
      return res.status(500).json({ error: 'Internal server error' });
    } finally {
      if (connection) connection.release();
    }

    notifyPayrollChanged('updated', {
      module: 'payroll-processing',
      employeeNumber,
    });
    try {
      const payrollAfter = {
        department, name, rateNbc584, rateNbc594, nbcDiffl597, grossSalary, abs,
        h, m, s, netSalary, withholdingTax, personalLifeRetIns, totalGsisDeds,
        totalPagibigDeds, totalOtherDeds, totalDeductions, pay1st, pay2nd,
        pay1stCompute, pay2ndCompute, rtIns, ec,
      };
      const remittanceFields = [
        'nbc594', 'increment', 'gsisSalaryLoan', 'gsisPolicyLoan', 'gfal',
        'gsisArrears', 'cpl', 'mpl', 'eal', 'mplLite', 'emergencyLoan',
        'pagibigFundCont', 'pagibig2', 'multiPurpLoan', 'liquidatingCash',
        'landbankSalaryLoan', 'earistCreditCoop', 'feu', 'rel', 'gsl', 'gbk',
        'gsisOthers', 'pagibigCalLoan', 'pagibigOthers', 'mtslaSalaryLoan',
      ];
      const remittanceAfter = Object.fromEntries(
        remittanceFields.map((f) => [f, req.body[f] || 0]),
      );
      logPayrollRecordUpdate(req, {
        id: payrollId,
        employeeNumber,
        startDate,
        endDate,
        before: { ...(beforeRemittance || {}), ...(beforePayroll || {}) },
        after: { ...remittanceAfter, ...payrollAfter },
      });
    } catch (e) { console.error('Audit log error:', e); }
    res.json({
      message: 'Payroll record updated successfully',
    });
  },
);

router.delete(
  '/payroll-with-remittance/:id/:employeeNumber',
  authenticateToken,
  requireAdmin,
  async (req, res) => {
    const { id, employeeNumber } = req.params;
    const before = await fetchAuditRow('payroll_processing', id);
    // Deleting a Processed / Released row would orphan that payroll and unlock
    // the month's attendance and leave, which payroll already used.
    if (before) {
      try {
        const stage = await getPayrollStage(before.employeeNumber, before.startDate, before.endDate);
        if (stage.processed || Number(before.status) === 1) {
          return res.status(409).json({
            error: stageLockMessage(stage, 'delete this payroll', before.startDate),
          });
        }
      } catch (e) {
        console.error('Error checking payroll stage:', e);
        return res.status(500).json({ error: 'Error checking payroll status' });
      }
    }

    const query = `
      DELETE FROM payroll_processing
      WHERE id = ? AND employeeNumber = ?
    `;

    db.query(query, [id, employeeNumber], (err, result) => {
      if (err) {
        console.error('Error deleting payroll data:', err);
        return res.status(500).json({ error: 'Internal server error' });
      }

      if (result.affectedRows === 0) {
        return res
          .status(404)
          .json({ error: 'Payroll record not found or employee mismatch' });
      }

      notifyPayrollChanged('deleted', {
        module: 'payroll-processing',
        id,
        employeeNumber,
      });
      try {
        logAudit(req.user, 'DELETE', 'payroll_processing', id, employeeNumber,
          auditDiff('delete', before, null));
      } catch (e) { console.error('Audit log error:', e); }
      res.json({ message: 'Payroll record deleted successfully' });
    });
  },
);

// ── Payroll submission audit ─────────────────────────────────────────────────
// Default day for audit wording; the real ruler per employee is resolveDeductionDayHours (6 or 8).
const PAYROLL_HOURS_PER_DAY = 8;

/** 5.5 → "5:30 hrs" */
const hoursAsClock = (hours) => {
  const totalMin = Math.round(Math.max(0, Number(hours) || 0) * 60);
  return `${Math.floor(totalMin / 60)}:${String(totalMin % 60).padStart(2, '0')} hrs`;
};
/** 0.625 → "0.625 day" / 2 → "2 days" */
const daysText = (days) => {
  const d = Number(Number(days || 0).toFixed(3));
  return `${d} day${d === 1 ? '' : 's'}`;
};
/** payroll_processing.status in audit entries (1 = Processed, 0 = Pending), same words as Job Order payroll */
const STATUS_PROCESSED = 'Processed';
const STATUS_UNPROCESSED = 'Pending';
const PAYROLL_STATUS_CHANGE = (from, to, label = 'Status') => ({ field: 'status', label, old: from, new: to });

/** "2026-02-01" → "February 2026" */
const payrollPeriodText = (startDate) => {
  // DATE columns arrive as JS Dates (local midnight) — read their calendar month as-is
  if (startDate instanceof Date && !Number.isNaN(startDate.getTime())) {
    return startDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }
  const d = new Date(`${String(startDate || '').slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? String(startDate || '')
    : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/**
 * Absences / undertime of the period and how they were settled (attendance_result):
 * { totalHours, leaveHours, leaveByCode: { SL: 18, VL: 2 }, unpaidHours } — null when unavailable.
 */
const fetchPayrollCoverage = async (employeeNumber, startDate, endDate) => {
  try {
    const [rows] = await db.promise().query(
      `SELECT UPPER(TRIM(ar.leave_used)) AS leave_used,
              COALESCE(SUM(ar.original_hours), 0) AS original_hours,
              COALESCE(SUM(ar.leave_hours_used), 0) AS leave_hours,
              COALESCE(SUM(ar.unpaid_hours), 0) AS unpaid_hours
         FROM attendance_result ar
        WHERE TRIM(CAST(ar.employee_number AS CHAR)) = TRIM(CAST(? AS CHAR))
          AND ar.result_date BETWEEN CAST(? AS DATE) AND CAST(? AS DATE)
        GROUP BY UPPER(TRIM(ar.leave_used))`,
      [employeeNumber, startDate, endDate],
    );
    const out = { totalHours: 0, leaveHours: 0, leaveByCode: {}, unpaidHours: 0 };
    (rows || []).forEach((r) => {
      out.totalHours += Number(r.original_hours) || 0;
      out.unpaidHours += Number(r.unpaid_hours) || 0;
      const lh = Number(r.leave_hours) || 0;
      if (lh > 0 && r.leave_used && r.leave_used !== 'NONE') {
        out.leaveHours += lh;
        out.leaveByCode[r.leave_used] = (out.leaveByCode[r.leave_used] || 0) + lh;
      }
    });
    return out;
  } catch {
    return null;
  }
};

/** "SL 18:00 hrs = 2.25 days, VL 2:00 hrs = 0.25 days" */
const describeLeaveCoverage = (coverage, dayHours = PAYROLL_HOURS_PER_DAY) =>
  Object.entries(coverage?.leaveByCode || {})
    .map(([code, h]) => `${code} ${hoursAsClock(h)} = ${daysText(h / dayHours)}`)
    .join(', ');

/**
 * The sentence for one employee sent to payroll: what will be deducted from
 * salary, or why nothing is (covered by leave / nothing to deduct).
 */
const describePayrollSend = ({ name, employeeNumber, startDate, absDays, coverage, dayHours = PAYROLL_HOURS_PER_DAY }) => {
  const who = name || `#${employeeNumber}`;
  const period = payrollPeriodText(startDate);
  const deductHours = Math.max(0, Number(absDays) || 0) * dayHours;
  const covered = describeLeaveCoverage(coverage, dayHours);
  if (deductHours > 0) {
    return {
      deduction: true,
      text:
        `Sent ${who}'s ${period} attendance to Payroll Processing — ${daysText(absDays)} ` +
        `(${hoursAsClock(deductHours)}) to be deducted from salary` +
        (covered ? `; the rest was covered by leave (${covered})` : ''),
    };
  }
  if (covered) {
    return {
      deduction: false,
      text:
        `Sent ${who}'s ${period} attendance to Payroll Processing — no salary deduction; ` +
        `absences / undertime were covered by leave (${covered})`,
    };
  }
  return {
    deduction: false,
    text: `Sent ${who}'s ${period} attendance to Payroll Processing — no salary deduction (no unpaid absences or undertime)`,
  };
};

router.post('/add-rendered-time', authenticateToken, requireAdmin, async (req, res) => {
  const attendanceData = req.body;

  if (!Array.isArray(attendanceData)) {
    return res.status(400).json({ error: 'Expected an array of data.' });
  }

  let newCount = 0;
  let withDeduction = 0;
  let withoutDeduction = 0;

  try {
    // Check the whole batch before writing anything, so one bad record can't
    // leave the batch half-sent.
    const missingDepartment = [];
    const lockedPeriods = [];
    for (const record of attendanceData) {
      const { employeeNumber, startDate, endDate } = record || {};
      const [deptRows] = await db
        .promise()
        .query('SELECT id FROM department_assignment WHERE employeeNumber = ? LIMIT 1', [employeeNumber]);
      if (deptRows.length === 0) missingDepartment.push(employeeNumber);

      // A Processed / Released payroll must not get a new row or extra absences.
      const [regularRows] = await db
        .promise()
        .query(
          `SELECT id FROM payroll_processing
            WHERE employeeNumber = ? AND startDate = ? AND endDate = ?
              AND (rh IS NULL OR rh = '' OR rh = 0) LIMIT 1`,
          [employeeNumber, startDate, endDate],
        );
      const absRaw = record?.abs ?? record?.absent;
      const addsAbs = absRaw !== undefined && absRaw !== null && absRaw !== '' && Number(absRaw) > 0;
      if (regularRows.length === 0 || addsAbs) {
        const stage = await getPayrollStage(employeeNumber, startDate, endDate);
        if (stage.processed) lockedPeriods.push({ employeeNumber, startDate, stage });
      }
    }
    if (missingDepartment.length > 0) {
      return res.status(404).json({
        error: `Department not found for employee ${missingDepartment.join(', ')}. Nothing was sent to payroll.`,
      });
    }
    if (lockedPeriods.length > 0) {
      const first = lockedPeriods[0];
      const who = lockedPeriods.map((l) => l.employeeNumber).join(', ');
      return res.status(409).json({
        error:
          `${stageLockMessage(first.stage, 'send this attendance to payroll', first.startDate)} ` +
          `(employee ${who}). Nothing was sent to payroll.`,
      });
    }

    for (const record of attendanceData) {
      const { employeeNumber, startDate, endDate } = record;

      const [departmentRows] = await db
        .promise()
        .query(
          'SELECT code FROM department_assignment WHERE employeeNumber = ? ORDER BY id DESC LIMIT 1',
          [employeeNumber],
        );

      if (departmentRows.length === 0) {
        return res
          .status(404)
          .json({
            error: `Department not found for employee ${employeeNumber}.`,
          });
      }

      const departmentCode = departmentRows[0].code;

      let displayName = null;
      try {
        const [personRows] = await db.promise().query(
          `SELECT CONCAT_WS(', ', pt.lastName, CONCAT_WS(' ', pt.firstName, pt.middleName, pt.nameExtension)) AS display_name
           FROM person_table pt
           WHERE pt.agencyEmployeeNum = ?
           LIMIT 1`,
          [employeeNumber],
        );
        if (personRows.length > 0 && personRows[0].display_name) {
          displayName = String(personRows[0].display_name).trim() || null;
        }
      } catch (e) {
        console.error('[add-rendered-time] person name lookup:', e.message);
      }

      /**
       * abs + h/m/s from attendance_result (earnings path), not overall_attendance tardiness.
       * - abs: SUM(unpaid_hours) through the Working Hours Conversion tables of the employee's deduction day (6hr for Academic - 30 Hours, otherwise 8hr)
       * - h,m,s: SUM(unpaid_hours) as clock (e.g. 8.5h charged to salary → 08:30:00); 0 if fully covered by leave
       */
      let absDays = 0;
      let unpaidHoursForClock = 0;
      const { hoursPerDay: payrollDayHours } = await resolveDeductionDayHours(employeeNumber);
      try {
        const [arRows] = await db.promise().query(
          `SELECT
             COALESCE(SUM(ar.unpaid_hours), 0) AS unpaid_hours_total
           FROM attendance_result ar
           WHERE TRIM(CAST(ar.employee_number AS CHAR)) = TRIM(CAST(? AS CHAR))
             AND ar.result_date BETWEEN CAST(? AS DATE) AND CAST(? AS DATE)`,
          [employeeNumber, startDate, endDate],
        );
        if (arRows.length > 0 && arRows[0]) {
          const uh = Number(arRows[0].unpaid_hours_total);
          unpaidHoursForClock = Number.isFinite(uh) ? uh : 0;
          const whRates = await getWorkingHoursRates();
          absDays = hoursToConverterDecimal(
            unpaidHoursForClock,
            payrollDayHours === 6 ? whRates.hours6 : whRates.hours8,
            whRates.minutes,
          );
        }
      } catch (e) {
        if (!String(e.message || "").includes("attendance_result")) {
          console.error("[add-rendered-time] attendance_result:", e.message);
        }
        try {
          const [shortfallRows] = await db.promise().query(
            `SELECT COALESCE(SUM(lss.shortfall_days), 0) AS abs_days
             FROM leave_salary_shortfall lss
             WHERE TRIM(CAST(lss.employee_number AS CHAR)) = TRIM(CAST(? AS CHAR))
               AND lss.voided_at IS NULL
               AND TRIM(IFNULL(lss.entry_type, '')) <> 'No Deduction'
               AND lss.shortfall_days > 0
               AND (
                 (
                   lss.reference_date IS NOT NULL
                   AND CAST(lss.reference_date AS CHAR) NOT IN ('0000-00-00', '1970-01-01')
                   AND lss.reference_date BETWEEN CAST(? AS DATE) AND CAST(? AS DATE)
                 )
                 OR (
                   LAST_DAY(STR_TO_DATE(CONCAT(lss.period_year, '-', LPAD(lss.period_month, 2, '0'), '-01'), '%Y-%m-%d'))
                     >= CAST(? AS DATE)
                   AND STR_TO_DATE(CONCAT(lss.period_year, '-', LPAD(lss.period_month, 2, '0'), '-01'), '%Y-%m-%d')
                     <= CAST(? AS DATE)
                 )
               )`,
            [employeeNumber, startDate, endDate, startDate, endDate],
          );
          if (shortfallRows.length > 0 && shortfallRows[0].abs_days != null) {
            const n = Number(shortfallRows[0].abs_days);
            absDays = Number.isFinite(n) ? n : 0;
          }
        } catch (e2) {
          console.error("[add-rendered-time] leave_salary_shortfall sum (fallback):", e2.message);
        }
        unpaidHoursForClock = 0;
      }

      const bodyName =
        typeof record.name === 'string' && String(record.name).trim()
          ? String(record.name).trim()
          : null;
      const bodyAbsRaw = record.abs ?? record.absent;
      let bodyAbs = null;
      if (bodyAbsRaw !== undefined && bodyAbsRaw !== null && bodyAbsRaw !== '') {
        const n = Number(bodyAbsRaw);
        if (Number.isFinite(n)) bodyAbs = n;
      }

      const nameForRow = bodyName || displayName;
      const absForRow = bodyAbs !== null ? bodyAbs : absDays;

      /**
       * When the client sends explicit `abs` (ABSTRACT / selective send), clock fields must match that
       * slice only — not SUM(attendance_result) for the whole period, or payroll shows both lines' time
       * while `abs` reflected only the first selection.
       */
      const clockHoursForInsert =
        bodyAbs !== null && Number.isFinite(Number(bodyAbs))
          ? Math.max(0, Number(bodyAbs)) * payrollDayHours
          : unpaidHoursForClock;
      const { h, m, s } = decimalHoursToClockParts(clockHoursForInsert);

      const [existingRows] = await db
        .promise()
        .query(
          'SELECT id, rh, rm, rs, abs FROM payroll_processing WHERE employeeNumber = ? AND startDate = ? AND endDate = ? LIMIT 5',
          [employeeNumber, startDate, endDate],
        );

      console.log(`[add-rendered-time] emp=${employeeNumber} start=${startDate} end=${endDate} | found rows:`, JSON.stringify(existingRows));

      const hasRegularRecord = existingRows.some(
        (row) => row.rh === null || row.rh === '' || row.rh === 0,
      );

      if (!hasRegularRecord) {
        await db
          .promise()
          .query(
            'INSERT INTO payroll_processing (employeeNumber, startDate, endDate, h, m, s, rh, rm, rs, department, name, abs) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)',
            [employeeNumber, startDate, endDate, h, m, s, departmentCode, nameForRow, absForRow],
          );
        newCount++;

        // ── audit log per new record: what salary deduction it carries and why ──
        try {
          const coverage = await fetchPayrollCoverage(employeeNumber, startDate, endDate);
          const sent = describePayrollSend({
            name: nameForRow, employeeNumber, startDate, absDays: absForRow, coverage, dayHours: payrollDayHours,
          });
          if (sent.deduction) withDeduction++; else withoutDeduction++;
          const deductHours = Math.max(0, Number(absForRow) || 0) * payrollDayHours;
          logAudit(req.user, 'Created payroll record', 'payroll_processing', null, employeeNumber, {
            operation: 'create',
            description: sent.text,
            period_start: startDate,
            period_end: endDate,
            changes: [
              { field: 'abs', label: 'Salary deduction', old: null, new: deductHours > 0 ? `${daysText(absForRow)} (${hoursAsClock(deductHours)})` : 'None' },
              { field: 'leave_cover', label: 'Covered by leave', old: null, new: describeLeaveCoverage(coverage, payrollDayHours) || 'None' },
              ...(coverage && coverage.totalHours > 0
                ? [{ field: 'absences', label: 'Absences / undertime (period)', old: null, new: hoursAsClock(coverage.totalHours) }]
                : []),
              { field: 'department', label: 'Department', old: null, new: departmentCode },
            ],
          });
        } catch (e) { console.error('Audit log error:', e); }
      } else if (bodyAbs !== null && Number(bodyAbs) > 0) {
        /** Incremental ABSTRACT sends: add only the selected rows' abs onto the existing regular payroll row. */
        const reg = existingRows.find(
          (row) => row.rh === null || row.rh === '' || row.rh === 0,
        );
        if (reg && reg.id != null) {
          const prevAbs = Number(reg.abs);
          const prevA = Number.isFinite(prevAbs) ? prevAbs : 0;
          const addAbs = Number(bodyAbs);
          const addA = Number.isFinite(addAbs) ? addAbs : 0;
          if (addA > 0) {
            const newAbs = prevA + addA;
            const totalHours = newAbs * payrollDayHours;
            const clock = decimalHoursToClockParts(totalHours);
            await db
              .promise()
              .query(
                'UPDATE payroll_processing SET abs = ?, h = ?, m = ?, s = ?, name = COALESCE(?, name) WHERE id = ?',
                [newAbs, clock.h, clock.m, clock.s, nameForRow, reg.id],
              );
            newCount++;
            withDeduction++;
            try {
              const who = nameForRow || `#${employeeNumber}`;
              logAudit(req.user, 'Updated payroll record', 'payroll_processing', reg.id, employeeNumber, {
                operation: 'update',
                description:
                  `Added ${daysText(addA)} (${hoursAsClock(addA * payrollDayHours)}) salary deduction to ` +
                  `${who}'s ${payrollPeriodText(startDate)} payroll record (now ${daysText(newAbs)})`,
                period_start: startDate,
                period_end: endDate,
                changes: [{
                  field: 'abs',
                  label: 'Salary deduction',
                  old: `${daysText(prevA)} (${hoursAsClock(prevA * payrollDayHours)})`,
                  new: `${daysText(newAbs)} (${hoursAsClock(newAbs * payrollDayHours)})`,
                }],
              });
            } catch (e) { console.error('Audit log error:', e); }
          }
        }
      }

    }

    notifyPayrollChanged('imported', {
      module: 'payroll-processing',
      count: newCount,
    });
    try {
      const first = attendanceData[0] || {};
      const already = attendanceData.length - newCount;
      logAudit(req.user, 'Created payroll records', 'payroll_processing', null, null, {
        operation: 'create',
        description:
          `Sent ${attendanceData.length} employee${attendanceData.length === 1 ? '' : 's'}' ` +
          `${payrollPeriodText(first.startDate)} attendance to Payroll Processing — ` +
          `${withDeduction} with salary deductions, ${withoutDeduction} with no deduction` +
          (already > 0 ? `, ${already} already in payroll (unchanged)` : ''),
        period_start: first.startDate || null,
        period_end: first.endDate || null,
        changes: [
          { field: 'records', label: 'Payroll records added / updated', old: null, new: `${newCount} of ${attendanceData.length} submitted` },
        ],
      });
    } catch (e) { console.error('Audit log error:', e); }
    res
      .status(200)
      .json({ message: 'Records added to payroll with time data.', newCount, totalSubmitted: attendanceData.length });
  } catch (err) {
    console.error('Error inserting into payroll:', err);
    res.status(500).json({ error: 'Failed to insert payroll records.' });
  }
});

// ─────────────────────────────────────────────
// GET payroll-processed
// ─────────────────────────────────────────────

router.get('/payroll-processed', authenticateToken, requireAdmin, (req, res) => {
  const query = `
    SELECT pp.*, COALESCE(ec.employmentCategory, -1) AS employmentCategory,
      -- Job Order rows are the ones processed from a payroll_processing row with
      -- rendered hours (rh) — the same rule the JO payroll list uses.
      CASE WHEN pp.rh > 0 OR EXISTS (
        SELECT 1 FROM payroll_processing p
        WHERE p.employeeNumber = pp.employeeNumber
          AND p.startDate = pp.startDate
          AND p.endDate = pp.endDate
          AND p.rh IS NOT NULL AND p.rh != ''
      ) THEN 1 ELSE 0 END AS isJobOrder
    FROM payroll_processed pp
    LEFT JOIN employment_category ec ON CAST(pp.employeeNumber AS CHAR) = CAST(ec.employeeNumber AS CHAR)
    ORDER BY pp.dateCreated DESC
  `;

  db.query(query, (err, results) => {
    if (err) {
      console.error('Error fetching payroll processed:', err);
      return res.status(500).json({ error: 'Internal server error' });
    }

    res.json(results);
  });
});


router.post('/payroll-processed', authenticateToken, requireAdmin, async (req, res) => {
  const payrollData = req.body;

  if (!Array.isArray(payrollData) || payrollData.length === 0) {
    return res.status(400).json({ error: 'No payroll data received.' });
  }

  const connection = await db.promise().getConnection();

  try {
    await connection.beginTransaction();

    // Every row must still be Pending in Payroll Processing, appear once in the
    // batch and not be processed / released yet. FOR UPDATE holds the rows until
    // commit, so a double-click or a second tab waits and is then refused.
    const problems = [];
    const seenKeys = new Set();
    for (const entry of payrollData) {
      const emp = String(entry?.employeeNumber ?? '').trim();
      const key = `${emp}|${String(entry?.startDate ?? '').slice(0, 10)}|${String(entry?.endDate ?? '').slice(0, 10)}`;
      const who = String(entry?.name || '').trim() || `#${emp}`;
      if (!emp || !entry?.startDate || !entry?.endDate) {
        problems.push(`${who}: missing employee number or period`);
        continue;
      }
      if (seenKeys.has(key)) {
        problems.push(`${who}: listed more than once`);
        continue;
      }
      seenKeys.add(key);
      const [pending] = await connection.query(
        `SELECT id, status FROM payroll_processing
          WHERE employeeNumber = ? AND startDate = ? AND endDate = ?
          FOR UPDATE`,
        [entry.employeeNumber, entry.startDate, entry.endDate],
      );
      if (pending.length === 0) {
        problems.push(`${who}: not in Payroll Processing`);
        continue;
      }
      const stage = await getPayrollStage(entry.employeeNumber, entry.startDate, entry.endDate, connection);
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

    const values = payrollData.map((entry) => [
      entry.employeeNumber,
      entry.startDate,
      entry.endDate,
      entry.name,
      entry.rateNbc584,
      entry.nbc594,
      entry.rateNbc594,
      entry.nbcDiffl597,
      entry.grossSalary,
      entry.abs,
      entry.h ?? 0,
      entry.m ?? 0,
      entry.s ?? 0,
      entry.rh ?? 0,
      entry.netSalary,
      entry.netAmountDue ?? null,
      entry.withholdingTax,
      entry.personalLifeRetIns,
      entry.totalGsisDeds,
      entry.totalPagibigDeds,
      entry.totalOtherDeds,
      entry.totalDeductions,
      entry.pay1st,
      entry.pay2nd,
      entry.pay1stCompute,
      entry.pay2ndCompute,
      entry.rtIns,
      entry.ec,
      entry.increment,
      entry.gsisSalaryLoan,
      entry.gsisPolicyLoan,
      entry.gfal,
      entry.gsisArrears,
      entry.cpl,
      entry.mpl,
      entry.eal,
      entry.mplLite,
      entry.emergencyLoan,
      entry.pagibigFundCont,
      entry.pagibig2,
      entry.multiPurpLoan,
      entry.position,
      entry.liquidatingCash,
      entry.landbankSalaryLoan,
      entry.earistCreditCoop,
      entry.feu,
      entry.rel,
      entry.gsl,
      entry.gbk,
      entry.gsisOthers ?? 0,
      entry.pagibigCalLoan ?? 0,
      entry.pagibigOthers ?? 0,
      entry.mtslaSalaryLoan ?? 0,
      entry.PhilHealthContribution,
      entry.department,
    ]);

    const insertQuery = `
      INSERT INTO payroll_processed (
        employeeNumber, startDate, endDate, name,
        rateNbc584, nbc594, rateNbc594, nbcDiffl597, grossSalary,
        abs, h, m, s,
        rh, netSalary, netAmountDue, withholdingTax, personalLifeRetIns,
        totalGsisDeds, totalPagibigDeds, totalOtherDeds,
        totalDeductions, pay1st, pay2nd,
        pay1stCompute, pay2ndCompute, rtIns, ec, increment,
        gsisSalaryLoan, gsisPolicyLoan, gfal, gsisArrears,
        cpl, mpl, eal, mplLite, emergencyLoan,
        pagibigFundCont, pagibig2, multiPurpLoan,
        position, liquidatingCash, landbankSalaryLoan,
        earistCreditCoop, feu, rel, gsl, gbk,
        gsisOthers, pagibigCalLoan, pagibigOthers, mtslaSalaryLoan,
        PhilHealthContribution, department
      ) VALUES ?
    `;

    await connection.query(insertQuery, [values]);

    for (const entry of payrollData) {
      await connection.query(
        `UPDATE payroll_processing
         SET status = 1
         WHERE employeeNumber = ? AND startDate = ? AND endDate = ?`,
        [entry.employeeNumber, entry.startDate, entry.endDate],
      );
    }

    await connection.commit();

    // Lets open Remittances pages pick up the new processed-payroll lock
    notifyPayrollChanged('created', { module: 'payroll-processed' });

    try {
      // Sending only moves the finished payroll forward — no amount changes here,
      // so each entry says what was sent and shows only the status change.
      payrollData.forEach((entry) => {
        const who = String(entry.name || '').trim() || `#${entry.employeeNumber}`;
        logAudit(req.user, 'Created processed payroll', 'payroll_processed', null, entry.employeeNumber || null, {
          operation: 'create',
          description: `Sent ${who}'s ${payrollPeriodText(entry.startDate)} payroll to Payroll Processed`,
          period_start: entry.startDate ? String(entry.startDate).slice(0, 10) : null,
          period_end: entry.endDate ? String(entry.endDate).slice(0, 10) : null,
          changes: [PAYROLL_STATUS_CHANGE(STATUS_UNPROCESSED, STATUS_PROCESSED)],
        });
      });
      if (payrollData.length > 1) {
        const months = [...new Set(payrollData.map((e) => payrollPeriodText(e.startDate)))];
        logAudit(req.user, 'Created processed payroll', 'payroll_processed', null, null, {
          operation: 'create',
          description:
            `Sent ${payrollData.length} employees' ${joinList(months)} payroll to Payroll Processed`,
          changes: [
            PAYROLL_STATUS_CHANGE(STATUS_UNPROCESSED, STATUS_PROCESSED, `Status (${payrollData.length} payroll rows)`),
          ],
        });
      }
    } catch (e) { console.error('Audit log error:', e); }

    res.json({
      message: 'Payroll finalized successfully.',
      processedCount: payrollData.length,
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error finalizing payroll:', error);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    connection.release();
  }
});

// ─────────────────────────────────────────────
// DELETE payroll-processed/:id
// ─────────────────────────────────────────────

router.delete('/payroll-processed/:id', authenticateToken, requireAdmin, async (req, res) => {
  const { id } = req.params;
  // Why the processed payroll was deleted; kept in the audit log when given.
  const remarks = String(req.body?.remarks || '').trim().slice(0, 500) || null;

  const connection = await db.promise().getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      'SELECT * FROM payroll_processed WHERE id = ? LIMIT 1 FOR UPDATE',
      [id],
    );

    if (!rows || rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Payroll record not found' });
    }

    const { employeeNumber, startDate, endDate } = rows[0];

    // A released payroll is final: the employee already has the payslip.
    const stage = await getPayrollStage(employeeNumber, startDate, endDate, connection);
    if (stage.released) {
      await connection.rollback();
      const message = stageLockMessage(stage, 'delete this processed payroll', startDate);
      return res.status(409).json({ message, error: message });
    }

    // Duplicate processed rows for the same period: only the last one returns
    // the period to Pending, so the remaining copy stays consistent.
    const [[{ others }]] = await connection.query(
      `SELECT COUNT(*) AS others FROM payroll_processed
        WHERE employeeNumber = ? AND startDate = ? AND endDate = ? AND id <> ?`,
      [employeeNumber, startDate, endDate, id],
    );

    // ── Delete the record ────────────────────────────────────────────────
    await connection.query('DELETE FROM payroll_processed WHERE id = ?', [id]);

    // ── Revert payroll_processing status ────────────────────────────────
    if (Number(others) === 0) {
      await connection.query(
        `UPDATE payroll_processing
         SET status = 0
         WHERE employeeNumber = ? AND startDate = ? AND endDate = ?`,
        [employeeNumber, startDate, endDate],
      );
    }

    await connection.commit();

    notifyPayrollChanged('deleted', { module: 'payroll-processed', id });

    try {
      // Deleting a processed payroll sends it back to Payroll Processing for changes
      const who = String(rows[0].name || '').trim() || `#${employeeNumber}`;
      logAudit(req.user, 'Deleted processed payroll', 'payroll_processed', id, employeeNumber, {
        operation: 'delete',
        description:
          `Removed ${who}'s ${payrollPeriodText(startDate)} payroll from Payroll Processed ` +
          `and returned it to Payroll Processing${remarks ? `. Remarks: ${remarks}` : ''}`,
        remarks,
        period_start: startDate ? String(startDate).slice(0, 10) : null,
        period_end: endDate ? String(endDate).slice(0, 10) : null,
        changes: [PAYROLL_STATUS_CHANGE(STATUS_PROCESSED, STATUS_UNPROCESSED)],
      });
    } catch (e) { console.error('Audit log error:', e); }

    res.json({
      message: 'Payroll record deleted and status reverted.',
      deleted: 1,
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error deleting payroll processed:', error);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    connection.release();
  }
});

module.exports = router;
