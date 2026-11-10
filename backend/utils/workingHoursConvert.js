/** Same result as the Quick Converter (frontend/src/utils/workingHoursConvert.js): table value for the hours + table value for the minutes. */
function hoursToConverterDecimal(hours, hoursTable, minutesTable) {
  const totalMin = Math.round(Math.abs(Number(hours) || 0) * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const hourly = Number(hoursTable.find((r) => Number(r.rate_value) === 1)?.decimal_equivalent) || 0;
  const hRow = hoursTable.find((r) => Number(r.rate_value) === h);
  const mRow = minutesTable.find((r) => Number(r.rate_value) === m);
  const hDec = h === 0 ? 0 : Number(hRow?.decimal_equivalent ?? h * hourly);
  const mDec = m === 0 ? 0 : Number(mRow?.decimal_equivalent ?? 0);
  return Number((hDec + mDec).toFixed(3));
}

module.exports = { hoursToConverterDecimal };
