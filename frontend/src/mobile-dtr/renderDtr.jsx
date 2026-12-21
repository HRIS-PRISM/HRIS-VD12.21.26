import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import DTRTemplate from '../components/ATTENDANCE/DTRTemplate';
import { DTR_PRINT_CSS, fitDtrToPageWithSize } from '../utils/dtrPrintLayout';
import { DTR_PRINTABLE_WIDTH_MM, DTR_PRINTABLE_HEIGHT_MM } from '../utils/dtrFormatHelpers';
import { buildOfficialTimeDayMap } from '../utils/officialTimeDayMap';
import { rowsToByDateMap, parseHalfDayDatesSet, enrichDailyLateByDateFromReview } from '../utils/dtrLateUndertimeFromOverall';
import { buildReviewByDate, parseHalfDayReviewJson, MODULE_TYPES } from '../utils/halfDayReview';
import { personnelScopeFromEmployment } from '../utils/earningsEmpCatRules';

export { fitDtrToPageWithSize };
export const dtrPageSize = { widthMm: DTR_PRINTABLE_WIDTH_MM, heightMm: DTR_PRINTABLE_HEIGHT_MM };

// Same exact-period-first selection as the individual web DTR.
export function buildMobileDtrProps(data, period, options = {}) {
  const overall = data.summaries.find(r => String(r.startDate).slice(0,10) === period.startDate && String(r.endDate).slice(0,10) === period.endDate)
    || data.summaries[0] || {};
  let lateRows = overall.daily_late_undertime || [];
  if (typeof lateRows === 'string') lateRows = JSON.parse(lateRows || '[]');
  const moduleType = overall.computation_module_type || undefined;
  const employee = data.employee;
  const last=String(employee.lastName||'').trim().toUpperCase();
  const first=String(employee.firstName||'').trim();
  const middle=String(employee.middleName||'').trim();
  const employeeName=`${last}${last&&first?', ':''}${first?first[0].toUpperCase()+first.slice(1).toLowerCase():''}${middle?' '+middle[0].toUpperCase()+'.':''}`.trim();
  const scope = moduleType === MODULE_TYPES.NON_TEACHING ? 'non_teaching'
    : [MODULE_TYPES.FACULTY_30HRS, MODULE_TYPES.DESIGNATED_40HRS].includes(moduleType) ? 'academic'
    : personnelScopeFromEmployment(data.employment);
  return {
    employeeName, records: data.records.filter(r => r.timeIN || r.timeOUT),
    officialTime: buildOfficialTimeDayMap(data.schedules, period.startDate, period.endDate),
    startDate: period.startDate, endDate: period.endDate, selectedYear: period.year, selectedMonth: period.month - 1,
    dataDayFrom: period.dayFrom, dataDayTo: period.dayTo,
    holidays: data.holidays, suspensions: data.suspensions, approvedLeaves: data.leaves,
    computedLateByDate: enrichDailyLateByDateFromReview(rowsToByDateMap(lateRows), overall.half_day_review, moduleType),
    suggestedHalfDayDatesSet: parseHalfDayDatesSet(overall.halfDayDates),
    halfDayReviewByDate: buildReviewByDate(parseHalfDayReviewJson(overall.half_day_review)),
    computationModuleType: moduleType, employeeScope: scope, employmentCategory: data.employment,
    ...(employee.branch == null || employee.branch === '' ? {} : { employeeBranch: Number(employee.branch) }),
    showOfficialTimeOnDtr: options.showOfficialTime === true,
    showOfficialBreaktimeOnDtr: options.showOfficialBreaktime !== false,
    showDeductions: true, includeBreakDeduction: true, dtrType: 'regular',
    formatTime: value => value ? String(value).replace(/\s+/g,' ').trim().replace(/^(\d{1,2}:\d{2}):\d{2}(\s?[AP]M)?$/i,'$1$2') : '',
  };
}

export function renderMobileDtr(data, period, options) {
  const content = renderToStaticMarkup(<DTRTemplate {...buildMobileDtrProps(data, period, options)} />);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Daily Time Record</title><style>
    html,body { margin:0; padding:0; background:white; font-family:Arial,sans-serif; }
    * { box-sizing:border-box; }
    .dtr-print-area { width:${DTR_PRINTABLE_WIDTH_MM}mm; height:${DTR_PRINTABLE_HEIGHT_MM}mm; overflow:hidden; background:white; }
    .dtr-print-scale { transform-origin:top left; }
    ${DTR_PRINT_CSS}
  </style></head><body><main class="dtr-print-area"><div class="dtr-print-scale">${content}</div></main></body></html>`;
}
