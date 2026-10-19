import axios from 'axios';
import API_BASE_URL from '../apiConfig';

/**
 * Prints and downloads happen in the browser, so the server never sees them —
 * report each one so it shows in Audit Logs / Admin Action Trail as
 * "Printed …" / "Downloaded …". Fire-and-forget: never blocks the print or file.
 *
 * @param {'print'|'download'} kind
 * @param {{ module: string, item?: string, format?: string, fileName?: string,
 *   targetEmployeeNumber?: string, periodStart?: string, periodEnd?: string,
 *   recordsCount?: number }} entry
 */
export function logOutputAudit(kind, entry = {}) {
  if (!entry.module) return;
  const token = localStorage.getItem('token');
  if (!token) return;

  axios
    .post(
      `${API_BASE_URL}/audit/output`,
      {
        kind,
        module: entry.module,
        item: entry.item || null,
        format: entry.format || null,
        fileName: entry.fileName || null,
        targetEmployeeNumber:
          entry.targetEmployeeNumber != null ? String(entry.targetEmployeeNumber) : null,
        periodStart: entry.periodStart || null,
        periodEnd: entry.periodEnd || null,
        recordsCount: entry.recordsCount ?? null,
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      },
    )
    .catch(() => {});
}

export const logPrintAudit = (entry) => logOutputAudit('print', entry);
export const logDownloadAudit = (entry) => logOutputAudit('download', entry);

/**
 * On/off settings kept in the browser (e.g. the "Break 1:00" missing-break charge)
 * — logged as "Turned on …" / "Turned off …".
 * @param {{ module: string, setting: string, enabled: boolean, auditSource?: string }} entry
 */
export function logSettingAudit({ module, setting, enabled, auditSource }) {
  if (!module || !setting) return;
  const token = localStorage.getItem('token');
  if (!token) return;

  axios
    .post(
      `${API_BASE_URL}/audit/setting`,
      { module, setting, enabled: Boolean(enabled), auditSource: auditSource || null },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      },
    )
    .catch(() => {});
}

/** File format from a file name ("report.xlsx" → "Excel"). */
export const fileFormatOf = (fileName) => {
  const ext = String(fileName || '').split('.').pop().toLowerCase();
  return (
    { xlsx: 'Excel', xls: 'Excel', xlsm: 'Excel', csv: 'CSV', pdf: 'PDF', docx: 'Word', doc: 'Word' }[ext] ||
    (ext ? ext.toUpperCase() : null)
  );
};
