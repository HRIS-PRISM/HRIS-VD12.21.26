const db=require('../db');
const labels={timeIN:'Time In',breaktimeIN:'Break Start',breaktimeOUT:'Break Return',timeOUT:'Time Out'};
const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
function createMobileRecords({query=async(sql,args)=>(await db.promise().query(sql,args))[0]}={}){
 return async(employee,body)=>{
  if(!body||Array.isArray(body)||Object.keys(body).some(k=>!['startDate','endDate','page','pageSize','sort'].includes(k)))throw Object.assign(new Error('Send a date range and pagination only. Identity comes from your session.'),{status:400});
  const {startDate:start,endDate:end}=body;
  if(!validDate(start)||!validDate(end)||start>end||(Date.parse(end)-Date.parse(start))>366*86400000)throw Object.assign(new Error('Choose a valid attendance range of up to one year.'),{status:400});
  const page=body.page??1,size=body.pageSize??25,sort=body.sort??'desc';
  if(!Number.isInteger(page)||page<1||page>100000||!Number.isInteger(size)||size<1||size>100||!['asc','desc'].includes(sort))throw Object.assign(new Error('Invalid pagination.'),{status:400});
  const from=Date.parse(start+'T00:00:00+08:00'),to=Date.parse(end+'T00:00:00+08:00')+86400000-1;
  // Keep raw punches intact. Only the most recent mobile event per action/day is displayed.
  const raw='FROM attendancerecordinfo WHERE PersonID=? AND AttendanceDateTime BETWEEN ? AND ?';
  const mobile=`FROM mobile_attendance_event e WHERE e.employee_number=? AND e.attendance_date BETWEEN ? AND ? AND e.id=(SELECT MAX(last.id) FROM mobile_attendance_event last WHERE last.employee_number=e.employee_number AND last.attendance_date=e.attendance_date AND last.action=e.action)`;
  const so=`FROM staff_development_fill f JOIN staff_development_request r ON r.id=f.request_id CROSS JOIN (SELECT 'timeIN' field_name UNION ALL SELECT 'breaktimeIN' UNION ALL SELECT 'breaktimeOUT' UNION ALL SELECT 'timeOUT') a WHERE f.employee_number=? AND f.attendance_date BETWEEN ? AND ? AND r.status='approved' AND f.id=(SELECT MAX(newest.id) FROM staff_development_fill newest JOIN staff_development_request nr ON nr.id=newest.request_id AND nr.status='approved' WHERE newest.employee_number=f.employee_number AND newest.attendance_date=f.attendance_date) AND JSON_TYPE(JSON_EXTRACT(f.after_json,CONCAT('$.',a.field_name)))='STRING'`;
  const limit=page*size;
  const soSelect=`SELECT 'so' Source,TIMESTAMPDIFF(MICROSECOND,'1970-01-01 00:00:00',STR_TO_DATE(CONCAT(DATE_FORMAT(f.attendance_date,'%Y-%m-%d'),' ',JSON_UNQUOTE(JSON_EXTRACT(f.after_json,CONCAT('$.',a.field_name)))),'%Y-%m-%d %h:%i:%s %p'))/1000-28800000 AttendanceDateTime,NULL AttendanceState,CONCAT('SO #',f.request_id) DeviceName,a.field_name Action,f.id EventId ${so}`;
  const sources=[
   {name:'Device punches',count:`SELECT COUNT(*) total ${raw}`,sql:`SELECT 'device' Source,AttendanceDateTime,AttendanceState,DeviceName,NULL Action,NULL EventId ${raw}`,args:[employee,from,to]},
   {name:'Mobile attendance',count:`SELECT COUNT(*) total ${mobile}`,sql:`SELECT 'mobile' Source,TIMESTAMPDIFF(MICROSECOND,'1970-01-01 00:00:00',e.recorded_at)/1000-28800000 AttendanceDateTime,NULL AttendanceState,NULL DeviceName,e.action Action,e.id EventId ${mobile}`,args:[employee,start,end]},
   {name:'SO attendance',count:`SELECT COUNT(*) total ${so}`,sql:soSelect,args:[employee,start,end]},
  ];
  const results=await Promise.allSettled(sources.map(async source=>{
   const [count,rows]=await Promise.all([query(source.count,source.args),query(`${source.sql} ORDER BY AttendanceDateTime ${sort.toUpperCase()},COALESCE(EventId,0) ${sort.toUpperCase()} LIMIT ?`,[...source.args,limit])]);
   return {total:Number(count[0].total),rows};
  }));
  const warnings=[];let total=0,available=0,combined=[];
  results.forEach((result,index)=>{if(result.status==='fulfilled'){available++;total+=result.value.total;combined.push(...result.value.rows);}else warnings.push(`${sources[index].name} are temporarily unavailable. Contact the administrator. Other available records are shown.`);});
  if(!available)throw Object.assign(new Error('Attendance records are unavailable. Contact the administrator.'),{status:503});
  const direction=sort==='asc'?1:-1;
  combined.sort((a,b)=>direction*(Number(a.AttendanceDateTime)-Number(b.AttendanceDateTime))||String(a.Source).localeCompare(String(b.Source))||direction*(Number(a.EventId||0)-Number(b.EventId||0)));
  return {data:combined.slice((page-1)*size,page*size).map(r=>{const date=new Date(Number(r.AttendanceDateTime));return {...r,AttendanceDateTime:Number(r.AttendanceDateTime),Date:date.toLocaleDateString('en-PH',{timeZone:'Asia/Manila'}),Time:date.toLocaleTimeString('en-PH',{timeZone:'Asia/Manila'}),ActionLabel:labels[r.Action]||null};}),total,page,pageSize:size,warnings,partial:warnings.length>0};
 };
}
module.exports={createMobileRecords};
