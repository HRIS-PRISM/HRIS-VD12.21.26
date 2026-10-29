const db=require('../db');
const {isBlockedStatus}=require('../middleware/auth');
function attendanceClass(category){
 const text=[category?.parentGroup,category?.typeName].filter(Boolean).join(' ').toLowerCase();
 if(!text.trim())return null;
 if(/non[\s-]*(academic|teaching|faculty)/.test(text))return 'staff';
 if(/\b(faculty|academic|teaching)\b/.test(text))return 'faculty';
 // Recognized non-faculty types can also sit outside the academic parent groups.
 if(/job\s*order|contract\s*of\s*service|\bcos\b|administrative|non[-\s]*teaching/.test(text))return 'staff';
 return null;
}
function manilaDay(now=new Date()){
 const local=new Date(now.getTime()+8*3600000);
 return {date:local.toISOString().slice(0,10),day:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][local.getUTCDay()]};
}
function createMobileClockStatus({query=async(sql,args)=>(await db.promise().query(sql,args))[0],now=()=>new Date(),recordingEnabled=false}={}){
 return async employee=>{
  const users=await query('SELECT employeeNumber,status FROM users WHERE employeeNumber=?',[employee]);
  if(!users.length||isBlockedStatus(users[0].status))throw Object.assign(new Error('An active employee account is required.'),{status:403});
  const categories=await query(`SELECT etc.parentGroup,etc.typeName FROM employment_type_config etc
   JOIN employment_category ec ON ec.employmentCategory=etc.id
   WHERE ec.employeeNumber=? ORDER BY ec.id DESC LIMIT 1`,[employee]);
  const category=categories[0]||null,classification=attendanceClass(category),day=manilaDay(now());
  const records=await query(`SELECT id,timeIN,breaktimeIN,breaktimeOUT,timeOUT,manually_modified FROM attendancerecord
   WHERE personID=? AND date=? ORDER BY id`,[employee,day.date]);
  if(records.length>1)throw Object.assign(new Error('More than one attendance row exists today. HR must reconcile it before mobile attendance can proceed.'),{status:409});
  return {date:day.date,day:day.day,timezone:'Asia/Manila',classification,category,
   actions:classification==='faculty'?['timeIN','timeOUT']:classification==='staff'?['timeIN','breaktimeIN','breaktimeOUT','timeOUT']:[],
   record:records[0]||null,recordingEnabled:recordingEnabled&&!!classification,
   writeRules:{timeIN:'first_only',breaktimeIN:'first_only',breaktimeOUT:'first_only',timeOUT:'latest'},
   unavailableReason:classification&&recordingEnabled?'Choose an attendance card. A successful face, liveness and location check will record the selected time.':classification?'Mobile recording is not enabled yet. Face verification, liveness, location and review capture must be connected before recording.':'Your employment classification needs HR confirmation before attendance actions are available.'};
 };
}
module.exports={attendanceClass,manilaDay,createMobileClockStatus};
