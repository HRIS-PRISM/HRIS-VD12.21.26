const fs=require('fs/promises'),path=require('path'),db=require('../db');
const {isBlockedStatus}=require('../middleware/auth');
const {attendanceClass,manilaDay}=require('./mobileClockStatus');
const {lockAttendanceDay,unlockAttendanceDay}=require('./attendanceDayLock');
const ACTIONS=['timeIN','breaktimeIN','breaktimeOUT','timeOUT'];
const fail=(message,status=409)=>Object.assign(new Error(message),{status});
let schema;
let uniqueness;
function ensureDailyUniqueness(){
 if(!uniqueness)uniqueness=(async()=>{
  const [indexes]=await db.promise().query("SHOW INDEX FROM attendancerecord WHERE Key_name='uq_attendancerecord_person_day'");
  if(indexes.length){
   const columns=indexes.sort((a,b)=>a.Seq_in_index-b.Seq_in_index);
   if(columns.length!==2||columns.some(r=>Number(r.Non_unique)!==0)||columns[0].Column_name!=='personID'||columns[1].Column_name!=='date')throw fail('The daily attendance uniqueness index needs database administrator review.',503);
   return;
  }
  const [duplicates]=await db.promise().query('SELECT 1 AS duplicate_day FROM attendancerecord GROUP BY personID,date HAVING COUNT(*)>1 LIMIT 1');
  if(duplicates.length)throw fail('Existing duplicate attendance days must be reconciled by HR before mobile recording can be enabled.',503);
  // Required before activating the writer: legacy/admin paths must also obey one row/day.
  // No rows are merged/deleted. A concurrent conflicting insert makes this DDL fail closed.
  await db.promise().query('ALTER TABLE attendancerecord ADD UNIQUE KEY uq_attendancerecord_person_day(personID,date)');
 })().catch(error=>{uniqueness=null;throw error;});
 return uniqueness;
}
function ensureMobileClockSchema(){
 if(!schema)schema=(async()=>{
  const sql=await fs.readFile(path.join(__dirname,'../migrations/create_mobile_clock_saving.sql'),'utf8');
  for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.promise().query(statement);
 })().catch(e=>{schema=null;throw e;});
 return schema;
}
function timeSeconds(value){
 const match=String(value||'').trim().match(/^(0?[1-9]|1[0-2]):([0-5]\d):([0-5]\d)\s*(AM|PM)$/i);
 if(!match)return null;
 return (Number(match[1])%12+(match[4].toUpperCase()==='PM'?12:0))*3600+Number(match[2])*60+Number(match[3]);
}
function serverStamp(now){
 const local=new Date(now.getTime()+8*3600000),hour=local.getUTCHours();
 const pad=v=>String(v).padStart(2,'0');
 return {time:`${pad(hour%12||12)}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())} ${hour>=12?'PM':'AM'}`,sql:local.toISOString().replace('T',' ').replace('Z','')};
}
function validatePunch(row,action,classification,time){
 if(!ACTIONS.includes(action))throw fail('Choose a valid attendance action.',400);
 if(!classification)throw fail('Your employment classification needs HR confirmation.');
 if(classification==='faculty'&&['breaktimeIN','breaktimeOUT'].includes(action))throw fail('Faculty attendance only allows Time In and Time Out.',403);
 if(Number(row?.manually_modified)===1)throw fail('HR has locked this attendance row. Contact HR for a correction.');
 const present=v=>v!=null&&String(v).trim()!=='';
 if(action!=='timeOUT'&&present(row?.[action]))throw fail('This attendance time is already recorded and cannot be replaced.');
 if(action!=='timeIN'&&!present(row?.timeIN))throw fail('Record Time In first.');
 if(action==='breaktimeOUT'&&!present(row?.breaktimeIN))throw fail('Record Break Start before Break Return.');
 if(['breaktimeIN','breaktimeOUT'].includes(action)&&present(row?.timeOUT))throw fail('Break times cannot be recorded after Time Out.');
 const next=timeSeconds(time);
 for(const field of ACTIONS){
  if(!present(row?.[field]))continue;
  const prior=timeSeconds(row[field]);
  if(prior===null)throw fail('An existing attendance time needs HR review before recording.');
  if(prior>next)throw fail('Server time is earlier than an existing punch. Contact HR.');
 }
 if(action==='timeOUT'&&present(row?.timeOUT)&&timeSeconds(row.timeOUT)>=next)throw fail('Time Out already contains the latest recorded time.');
}
function requireServerVerification(proof,employee,action,date,now){
 // This object must come from a trusted, transactionally consumed server result.
 // HTTP clients cannot supply liveness/face/location success flags to the writer.
 if(!proof||proof.employeeNumber!==employee||proof.action!==action||proof.date!==date||
  !Number.isFinite(proof.verifiedAt)||now.getTime()-proof.verifiedAt>60000||now.getTime()<proof.verifiedAt||
  proof.faceMatched!==true||proof.livenessPassed!==true||!Number.isInteger(proof.referenceId)||proof.referenceId<1||
  typeof proof.reviewImageId!=='string'||!proof.reviewImageId.trim()||proof.reviewImageId.length>100||
  proof.locationCode!=='INSIDE_CAMPUS'||
  typeof proof.verificationId!=='string'||! /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(proof.verificationId)){
  throw fail('A fresh server-verified face, liveness, review image and location result is required.',403);
 }
}
function createMobileClockWriter({pool=db,ensureSchema=ensureMobileClockSchema,ensureDaily=ensureDailyUniqueness,now=()=>new Date(),consumeVerification,recordVerification}={}){
 return async({employee,action,verificationId,sessionBinding})=>{
  if(!ACTIONS.includes(action))throw fail('Choose a valid attendance action.',400);
  // Deliberately fail closed. No production verifier is wired until local checks exist.
  if(typeof consumeVerification!=='function')throw fail('Mobile recording is not enabled. Local face, liveness and location verification must be connected first.',503);
  await ensureSchema();
  await ensureDaily();
  const connection=await pool.promise().getConnection();let lock,committed=false;
  try{
   const day=manilaDay(now());
   lock=await lockAttendanceDay(connection,employee,day.date);
   await connection.beginTransaction();
   const [users]=await connection.query('SELECT employeeNumber,status FROM users WHERE employeeNumber=? FOR UPDATE',[employee]);
   if(!users.length||isBlockedStatus(users[0].status))throw fail('An active employee account is required.',403);
   const [categories]=await connection.query(`SELECT etc.parentGroup,etc.typeName FROM employment_type_config etc JOIN employment_category ec ON ec.employmentCategory=etc.id WHERE ec.employeeNumber=? ORDER BY ec.id DESC LIMIT 1`,[employee]);
   const [rows]=await connection.query('SELECT * FROM attendancerecord WHERE personID=? AND date=? ORDER BY id FOR UPDATE',[employee,day.date]);
   if(rows.length>1)throw fail('More than one attendance row exists today. HR must reconcile it before mobile recording.');
   const instant=now(),stamp=serverStamp(instant);
   if(manilaDay(instant).date!==day.date)throw fail('The Philippine date changed. Start a new verification.');
   const row=rows[0]||null;
   validatePunch(row,action,attendanceClass(categories[0]),stamp.time);
   // Future verifier must check current active reference, fresh server location policy,
   // session/action/date binding and consume the result using this SAME transaction.
   const proof=await consumeVerification({connection,employee,action,date:day.date,verificationId,sessionBinding,now:instant});
   requireServerVerification(proof,employee,action,day.date,instant);
   if(proof.verificationId!==verificationId)throw fail('Verification session does not match.',403);
   let id=row?.id;
   if(row){
    await connection.query(`UPDATE attendancerecord SET ${action}=?,mobile_clock_managed=1 WHERE id=?`,[stamp.time,id]);
   }else{
    const [insert]=await connection.query(`INSERT INTO attendancerecord (personID,date,Day,${action},mobile_clock_managed) VALUES(?,?,?,?,1)`,[employee,day.date,day.day,stamp.time]);
    id=insert.insertId;
   }
   await connection.query(`INSERT INTO mobile_attendance_event(attendance_id,employee_number,attendance_date,action,previous_time,recorded_time,recorded_at,verification_id,reference_id,review_image_id,location_code) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,[id,employee,day.date,action,row?.[action]??null,stamp.time,stamp.sql,proof.verificationId,proof.referenceId,proof.reviewImageId,proof.locationCode]);
   if(recordVerification)await recordVerification({connection,verificationId,attendanceId:id});
   await connection.commit();committed=true;
   return {id,date:day.date,action,time:stamp.time,updated:!!row,timezone:'Asia/Manila'};
  }catch(error){
   if(!committed)await connection.rollback();
   if(error.code==='ER_DUP_ENTRY')throw fail('This verification has already been used. Refresh attendance before trying again.');
   throw error;
  }finally{
   try{await unlockAttendanceDay(connection,lock);connection.release();}catch(_){connection.destroy();}
  }
 };
}
module.exports={ensureMobileClockSchema,ensureDailyUniqueness,timeSeconds,serverStamp,validatePunch,requireServerVerification,createMobileClockWriter};
