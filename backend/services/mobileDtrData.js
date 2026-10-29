const db = require('../db');
const { readDtrRecords } = require('../dashboardRoutes/Attendance');

async function loadMobileDtrData(employeeNumber, period) {
  const {startDate,endDate} = period;
  const query = async (sql,params=[]) => (await db.promise().query(sql,params))[0];
  const [records,people,schedules,holidays,suspensions,leaves,summaries,employment] = await Promise.all([
    readDtrRecords(employeeNumber,startDate,endDate),
    query(`SELECT p.firstName,p.middleName,p.lastName,p.nameExtension,u.branch
      FROM person_table p LEFT JOIN users u ON u.employeeNumber=p.agencyEmployeeNum
      WHERE p.agencyEmployeeNum=? LIMIT 1`,[employeeNumber]),
    query('SELECT * FROM officialtime WHERE employeeID=? AND startDate<=? AND endDate>=? ORDER BY id',[employeeNumber,endDate,startDate]),
    query('SELECT * FROM holiday WHERE COALESCE(date_start,date)<=? AND COALESCE(date_end,date)>=?',[endDate,startDate]),
    query('SELECT * FROM suspensions WHERE COALESCE(date_start,date)<=? AND COALESCE(date_end,date)>=?',[endDate,startDate]),
    query('SELECT * FROM leave_request WHERE employeeNumber=? AND status=2',[employeeNumber]),
    query(`SELECT startDate,endDate,daily_late_undertime,halfDayDates,half_day_review,computation_module_type
      FROM overall_attendance_record WHERE personID=? AND startDate<=? AND endDate>=?`,[employeeNumber,endDate,startDate]),
    query(`SELECT ec.employmentCategory,etc.parentGroup,etc.typeName
      FROM employment_category ec LEFT JOIN employment_type_config etc ON etc.id=ec.employmentCategory
      WHERE ec.employeeNumber=? ORDER BY ec.id DESC LIMIT 1`,[employeeNumber]),
  ]);
  if (!people.length) { const error=new Error('Your employee profile is not available. Please contact HR.');error.status=404;throw error; }
  if (!records.length) { const error=new Error('No saved DTR records for this period. HR must prepare the DTR before it can be printed.');error.status=404;throw error; }
  return {records,employee:people[0],schedules,holidays,suspensions,leaves,summaries,employment:employment[0]||null};
}
module.exports = {loadMobileDtrData};
