const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const clockLabel = (value) => {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})/);
  if (!match) return '';
  const hour = Number(match[1]);
  return `${hour % 12 || 12}:${match[2]}`;
};

const rangeLabel = (indexes) => {
  const parts = [];
  let i = 0;
  while (i < indexes.length) {
    let j = i;
    while (j + 1 < indexes.length && indexes[j + 1] === indexes[j] + 1) j += 1;
    parts.push(j > i ? `${DAY_ABBR[indexes[i]]}-${DAY_ABBR[indexes[j]]}` : DAY_ABBR[indexes[i]]);
    i = j + 1;
  }
  return parts.join(',');
};

/** { Monday: {officialTimeIN, officialTimeOUT} } → "Mon-Fri 8:00-5:00" (one group per distinct hours). */
export const formatOfficialTime = (dayMap) => {
  if (!dayMap) return '';
  const groups = new Map();
  DAYS.forEach((day, index) => {
    const row = dayMap[day];
    const timeIn = clockLabel(row?.officialTimeIN);
    const timeOut = clockLabel(row?.officialTimeOUT);
    if (!timeIn || !timeOut) return;
    const key = `${timeIn}-${timeOut}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(index);
  });
  return [...groups.entries()].map(([hours, indexes]) => `${rangeLabel(indexes)} ${hours}`).join('; ');
};

/** The letter header should not repeat the "Non-Academic" category label. */
export const stripNonAcademic = (text) => {
  const value = String(text || '').trim();
  const stripped = value.replace(/^non[\s-]*academic\s*[|:/\-–—]*\s*/i, '').trim();
  return stripped || value;
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const dayRanges = (list) => {
  const sorted = [...new Set(list)].sort((a, b) => a - b);
  const parts = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
    parts.push(j > i ? `${sorted[i]}-${sorted[j]}` : `${sorted[i]}`);
    i = j + 1;
  }
  return parts.join(',');
};

const durationLabel = (hoursValue) => {
  const total = Math.round(hoursValue * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return [h ? `${h}hr${h === 1 ? '' : 's'}` : '', m ? `${m}min${m === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ');
};

/**
 * One line per month from the per-day attendance results, in the abstract's own style:
 *   "1/29-30 Absent"
 *   "2/10,12-13 Absent; late 6hrs 50mins"
 *   "3/1-31/2026 late 10hrs 23mins"
 *   "7/1-31/2026 absences incurred- offset; late 9hrs 38mins"  (absences covered by credits, late to salary)
 *   "7/1-31/2026 late incurred- offset"                         (late covered by credits)
 * Late time shown is only the part deducted from salary.
 * Returns [] when there are no absent/tardiness rows (caller falls back to the remarks).
 */
export const buildAbstractDateLines = (sources, realAbsentDays = null) => {
  const months = new Map();
  (sources || []).forEach((row) => {
    const state = String(row?.source_state || '').toLowerCase();
    if (state === 'voided' || state === 'missing') return;
    const type = String(row?.source_type || '').toUpperCase();
    if (type !== 'ABSENT' && type !== 'TARDINESS') return;
    const match = String(row?.result_date || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return;
    const key = `${match[1]}-${match[2]}`;
    if (!months.has(key)) {
      months.set(key, {
        year: Number(match[1]), month: Number(match[2]),
        absent: [], absentOffset: false, half: [], halfOffset: false,
        lateUnpaid: 0, lateCovered: 0,
      });
    }
    const entry = months.get(key);
    const day = Number(match[3]);
    const unpaid = num(row.unpaid_hours);
    const covered = num(row.leave_hours_used);
    // Half-day announcements are stored as ABSENT rows (HALF_DAY_DDL:*) but are not full absences.
    const isHalf = String(row?.source_key || '').startsWith('HALF_DAY_DDL:');
    if (type === 'ABSENT') {
      const target = isHalf ? 'half' : 'absent';
      // Charged to salary → list the date. Fully covered by credits → just "offset".
      if (unpaid > 1e-6 || covered <= 1e-6) entry[target].push(day);
      else entry[`${target}Offset`] = true;
    } else {
      entry.lateUnpaid += unpaid;
      entry.lateCovered += covered;
    }
  });

  return [...months.values()]
    .sort((a, b) => a.year - b.year || a.month - b.month)
    .map((entry) => {
      // An absence deduction is saved per month (anchored on the last day), not per day, so its
      // result_date is not a real absent date. Use the dates from the DTR summary instead.
      let undatedAbsence = false;
      if (typeof realAbsentDays === 'function' && entry.absent.length) {
        const real = realAbsentDays(entry.year, entry.month);
        if (Array.isArray(real)) {
          if (real.length) entry.absent = real;
          else { entry.absent = []; undatedAbsence = true; }
        }
      }
      // Same wording HR uses: covered by leave credits → "incurred- offset";
      // charged to salary → the dates / the late time that is deducted.
      const parts = [];
      const dated = [];
      if (entry.absent.length) dated.push(`${dayRanges(entry.absent)} Absent`);
      if (entry.half.length) dated.push(`${dayRanges(entry.half)} Half day`);
      const offsets = [];
      if (undatedAbsence) offsets.push('absences incurred');
      if (entry.absentOffset) offsets.push('absences incurred- offset');
      if (entry.halfOffset) offsets.push('half day incurred- offset');
      if (entry.lateCovered > 1e-6 && entry.lateUnpaid < 1e-6) offsets.push('late incurred- offset');
      const lateSalary = entry.lateUnpaid > 1e-6 ? `late ${durationLabel(entry.lateUnpaid)}` : '';

      let prefix;
      if (dated.length) {
        prefix = `${entry.month}/${dated.join('; ')}`;
        parts.push(...offsets);
      } else {
        const last = new Date(entry.year, entry.month, 0).getDate();
        prefix = `${entry.month}/1-${last}/${entry.year}`;
        parts.push(...offsets);
      }
      if (lateSalary) parts.push(lateSalary);
      if (dated.length) return [prefix, ...parts].join('; ');
      return `${prefix} ${parts.join('; ')}`.trim();
    });
};

const CREDIT_PART_RE =
  /^Tardiness deduction \(part(?:; split: ([\d.]+)h from (\w+), ([\d.]+)h to [\w ]+)?\):\s*([\d.]+)d for ([A-Za-z]+ \d{4})$/i;
const SALARY_RE =
  /^Attendance tardiness charged to salary:\s*([\d.]+)d(?: \(([\d.]+)h\))? for ([A-Za-z]+ \d{4})/i;

const days = (n) => `${Number(n.toFixed(3))}d`;
const hours = (n) => `${n.toFixed(2)}h`;

/**
 * Turns the raw per-entry remarks into one readable line per month, e.g.
 * "Sep 2026 late/undertime: 1.25d (10.00h) from VL credits; 0.433d (3.46h) charged to salary".
 * Remarks that are not tardiness postings are kept as written.
 */
export const summarizeAbstractRemarks = (remarks, hoursPerDay = 8) => {
  const months = new Map();
  const other = [];
  const bucket = (month) => {
    if (!months.has(month)) months.set(month, { credit: 0, codes: new Set(), salary: 0 });
    return months.get(month);
  };

  (remarks || []).forEach((raw) => {
    const text = String(raw || '').trim();
    if (!text) return;
    const credit = text.match(CREDIT_PART_RE);
    if (credit) {
      const entry = bucket(credit[5]);
      entry.credit += Number(credit[4]);
      if (credit[2]) entry.codes.add(credit[2].toUpperCase());
      return;
    }
    const salary = text.match(SALARY_RE);
    if (salary) {
      bucket(salary[3]).salary += Number(salary[1]);
      return;
    }
    other.push(text);
  });

  const lines = [...months.entries()].map(([month, entry]) => {
    const parts = [];
    if (entry.credit > 1e-6) {
      const source = entry.codes.size ? `${[...entry.codes].join('/')} credits` : 'leave credits';
      parts.push(`${days(entry.credit)} (${hours(entry.credit * hoursPerDay)}) from ${source}`);
    }
    if (entry.salary > 1e-6) {
      parts.push(`${days(entry.salary)} (${hours(entry.salary * hoursPerDay)}) charged to salary`);
    }
    return `${month} late/undertime: ${parts.join('; ')}`;
  });
  return [...lines, ...other];
};
