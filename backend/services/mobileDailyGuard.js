const crypto=require('crypto'),db=require('../db');
const {manilaDay}=require('./mobileClockStatus');
const fail=message=>Object.assign(new Error(message),{status:503});
function createProspectiveDailyGuard({pool=db,now=()=>new Date()}={}){
 let ready;
 return ()=>ready||(ready=(async()=>{
  const connection=await pool.promise().getConnection();let lock;
  try{
   const [[database]]=await connection.query('SELECT DATABASE() AS name');
   lock='hris-day-schema-'+crypto.createHash('sha256').update(database.name).digest('hex').slice(0,40);
   const [[result]]=await connection.query('SELECT GET_LOCK(?,10) acquired',[lock]);if(Number(result.acquired)!==1)throw fail('Attendance database preparation is busy.');
   await connection.query('CREATE TABLE IF NOT EXISTS mobile_attendance_day_guard(id TINYINT PRIMARY KEY,from_date DATE NOT NULL) ENGINE=InnoDB');
   await connection.query('INSERT IGNORE INTO mobile_attendance_day_guard(id,from_date) VALUES(1,?)',[manilaDay(now()).date]);
   const [[state]]=await connection.query("SELECT DATE_FORMAT(from_date,'%Y-%m-%d') from_date FROM mobile_attendance_day_guard WHERE id=1");
   if(!/^\d{4}-\d{2}-\d{2}$/.test(state.from_date)||state.from_date>manilaDay(now()).date)throw fail('The attendance uniqueness start date needs administrator review.');
   const expression=`CASE WHEN date REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND date >= '${state.from_date}' THEN date ELSE NULL END`;
   const [columns]=await connection.query("SELECT GENERATION_EXPRESSION FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='attendancerecord' AND COLUMN_NAME='mobile_enforced_date'");
   const normalize=value=>String(value).toLowerCase().replace(/[\s`()]/g,'');
   if(columns.length&&normalize(columns[0].GENERATION_EXPRESSION)!==normalize(expression))throw fail('The attendance uniqueness column needs database administrator review.');
   const [duplicates]=await connection.query("SELECT 1 FROM attendancerecord WHERE date REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND date>=? GROUP BY personID,date HAVING COUNT(*)>1 LIMIT 1",[state.from_date]);
   if(duplicates.length)throw fail('Duplicate attendance days exist in the mobile recording period. HR must reconcile them first.');
   if(!columns.length)await connection.query(`ALTER TABLE attendancerecord ADD COLUMN mobile_enforced_date VARCHAR(10) GENERATED ALWAYS AS (${expression}) PERSISTENT`);
   const [indexes]=await connection.query("SHOW INDEX FROM attendancerecord WHERE Key_name='uq_mobile_person_day_from'");
   if(!indexes.length)await connection.query('ALTER TABLE attendancerecord ADD UNIQUE KEY uq_mobile_person_day_from(personID,mobile_enforced_date)');
   else{
    const ordered=indexes.sort((a,b)=>a.Seq_in_index-b.Seq_in_index);
    if(ordered.length!==2||ordered.some(r=>Number(r.Non_unique)!==0)||ordered[0].Column_name!=='personID'||ordered[1].Column_name!=='mobile_enforced_date')throw fail('The mobile attendance unique index needs administrator review.');
   }
   return {fromDate:state.from_date};
  }finally{if(lock)await connection.query('SELECT RELEASE_LOCK(?)',[lock]).catch(()=>{});connection.release();}
 })().catch(error=>{ready=null;throw error;}));
}
module.exports={createProspectiveDailyGuard};
