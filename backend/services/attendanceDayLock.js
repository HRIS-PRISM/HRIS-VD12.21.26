const crypto=require('crypto');
function dayLockKey(employee,date){return 'attendance:'+crypto.createHash('sha256').update(JSON.stringify([String(employee).trim(),date])).digest('hex').slice(0,48);}
async function lockAttendanceDay(connection,employee,date){
 const name=dayLockKey(employee,date);
 const [rows]=await connection.query('SELECT GET_LOCK(?,5) AS acquired',[name]);
 if(Number(rows[0]?.acquired)!==1)throw Object.assign(new Error('Attendance is busy. Please try again.'),{status:409});
 return name;
}
async function unlockAttendanceDay(connection,name){if(name)await connection.query('SELECT RELEASE_LOCK(?)',[name]);}
module.exports={dayLockKey,lockAttendanceDay,unlockAttendanceDay};
