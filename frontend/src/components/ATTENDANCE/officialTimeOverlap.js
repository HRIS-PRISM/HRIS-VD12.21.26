/**
 * The attendance API flags each row with `officialTimeOverlapCount`: how many Official Time
 * schedules (same employee + weekday) cover that date. More than one means the schedule
 * periods overlap; the API uses only the newest one, but the setup should be corrected.
 */
export const getOfficialTimeOverlapWarning = (rows) => {
  const dates = [
    ...new Set(
      (Array.isArray(rows) ? rows : [])
        .filter((r) => Number(r?.officialTimeOverlapCount) > 1)
        .map((r) => String(r.date || '').slice(0, 10))
        .filter(Boolean),
    ),
  ].sort();
  if (!dates.length) return '';
  const shown = dates.slice(0, 5).join(', ');
  const more = dates.length > 5 ? ` and ${dates.length - 5} more` : '';
  return `Duplicate Official Time period detected: more than one schedule covers ${shown}${more}. Only the latest schedule is used. Please fix the overlapping date ranges in Official Time Management.`;
};
