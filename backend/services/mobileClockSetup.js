const db=require('../db');
const {createMobileClockStatus}=require('./mobileClockStatus');
const outside=require('./outsideAttendancePolicy');
function createMobileClockSetup({query=async(sql,args)=>(await db.promise().query(sql,args))[0],loadStatus=createMobileClockStatus(),getPermissions=outside.getPermissions}={}){
 return async employee=>{
  const status=await loadStatus(employee);
  const [references,zones]=await Promise.all([
   query("SELECT id,version FROM face_reference WHERE employee_number=? AND status='active' ORDER BY version DESC",[employee]),
   query(`SELECT u.branch,z.campus_name,z.enabled,z.latitude,z.longitude,z.radius_m,z.max_accuracy_m,z.boundary
    FROM users u LEFT JOIN attendance_campus_zone z ON z.branch=u.branch WHERE u.employeeNumber=?`,[employee]),

  ]);
  const zone=zones[0],referenceReady=references.length===1;
  const campusReady=zone&&[0,1].includes(Number(zone.branch))&&zone.branch!=null&&Number(zone.enabled)===1&&(!!zone.boundary||zone.latitude!=null&&zone.longitude!=null&&Number(zone.radius_m)>0);
  return {date:status.date,classification:status.classification,recordingEnabled:status.recordingEnabled===true,
   campus:{name:zone?.campus_name||'No configured campus',configured:!!campusReady,maxAccuracyMetres:zone?.max_accuracy_m==null?null:Number(zone.max_accuracy_m)},
   attendancePolicy:'campus_only',outsidePermission:{active:false,scope:null,endsOn:null},
   checks:[
    {id:'classification',label:'Employment category',ready:!!status.classification,message:status.classification==='faculty'?'Faculty: Time In and Time Out only.':status.classification==='staff'?'Non-teaching: all four attendance actions.':'Ask HR to confirm your employment category.'},
    {id:'reference',label:'Enrolled reference photo',ready:referenceReady,message:referenceReady?'An active reference is enrolled.':references.length>1?'HR must resolve multiple active references.':'Ask an authorized administrator to enroll your reference.'},
    {id:'campus',label:'Assigned campus area',ready:!!campusReady,message:campusReady?`${zone.campus_name} area is enabled.`:'An administrator must configure and enable your assigned campus area.'},
    {id:'verification',label:'Local face and liveness verification',ready:status.recordingEnabled===true,message:status.recordingEnabled?'Attendance scanning is connected for controlled testing. Face, screening, location and review capture are required.':'Local matching, anti-spoofing and review capture are not connected yet. Camera/location tests do not record attendance.'},
   ]};
 };
}
module.exports={createMobileClockSetup};
