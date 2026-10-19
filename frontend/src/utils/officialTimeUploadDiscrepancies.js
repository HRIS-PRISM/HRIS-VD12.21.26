/**
 * Discrepancies in a validated Official Time Excel upload, shown before the
 * upload is confirmed so the user can double-check the file.
 *
 *  - Name checks come from the validate route (`discrepancies`): the Excel Name
 *    does not match the record for that Employee ID, the ID has no record, or
 *    the employee has no name on record.
 *  - Every validate warning except "already has an active schedule … set to
 *    Inactive", which is the expected effect of an upload (and what the
 *    acknowledge checkbox covers): skipped rows, employees outside the chosen
 *    department / category / the supervisor's departments, statuses that will
 *    be changed to active.
 */

const NAME_KIND = {
  name_mismatch: 'Name does not match',
  not_found: 'Employee ID not found',
  no_name: 'No name on record',
};

const EXPECTED_WARNING_RE = /already has an active schedule/i;

export function collectUploadDiscrepancies(result) {
  if (!result?.ok) return [];
  const names = (result.discrepancies || []).map((d) => ({
    group: 'Employee names',
    label: NAME_KIND[d.kind] || 'Check employee',
    employeeID: d.employeeID,
    detail:
      d.kind === 'name_mismatch'
        ? `File: "${d.fileName}" · On record: "${d.systemName}"`
        : d.kind === 'not_found'
          ? `No employee record for this ID${d.fileName ? ` (file says "${d.fileName}")` : ''}`
          : `Cannot confirm the name${d.fileName ? ` "${d.fileName}"` : ''} — the employee has no name on record`,
  }));
  const others = (result.warnings || [])
    .filter((w) => !EXPECTED_WARNING_RE.test(String(w)))
    .map((w) => ({ group: 'Rows and employees', label: null, employeeID: null, detail: String(w) }));
  return [...names, ...others];
}
