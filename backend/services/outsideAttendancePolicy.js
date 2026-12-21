const db=require('../db');
const {evaluateGeofence}=require('./attendanceGeofence');
const unavailable=()=>Object.assign(new Error('Outside-campus attendance has been removed. All employees must be inside their assigned campus.'),{status:410});
function evaluateAttendanceLocation({zone,fix,assignedBranch,now=Date.now()}) {
 return evaluateGeofence(zone,fix,assignedBranch,now);
}
function validatePermission(){throw unavailable();}
async function savePermission(){throw unavailable();}
async function getPermissions(employee){const denied=employee_number=>({employee_number,enabled:0,version:0,reason:'Campus-only policy',starts_on:null,ends_on:null});return {global:denied('*'),employee:employee?denied(employee):null,policy:'campus_only'};}
async function checkEmployeeLocation(employee,fix){
 const [users]=await db.promise().query('SELECT branch,status FROM users WHERE employeeNumber=?',[employee]);
 if(!users.length)throw Object.assign(new Error('Employee not found.'),{status:404});
 const {isBlockedStatus}=require('../middleware/auth');
 if(isBlockedStatus(users[0].status))return {allowed:false,code:'INACTIVE_EMPLOYEE',message:'This employee account is inactive.'};
 const [zones]=await db.promise().query('SELECT * FROM attendance_campus_zone WHERE branch=?',[users[0].branch]);
 return evaluateAttendanceLocation({zone:zones[0],fix,assignedBranch:users[0].branch});
}
module.exports={validatePermission,evaluateAttendanceLocation,getPermissions,savePermission,checkEmployeeLocation};
