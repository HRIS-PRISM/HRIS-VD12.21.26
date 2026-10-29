const fs=require('fs/promises'),path=require('path'),crypto=require('crypto'),db=require('../db');
const {evaluateAttendanceLocation}=require('./outsideAttendancePolicy');
const fail=(message,status=403)=>Object.assign(new Error(message),{status});
function validateFix(fix){
 if(!fix||Array.isArray(fix)||typeof fix!=='object'||Object.keys(fix).some(k=>!['latitude','longitude','accuracy','timestamp','mocked'].includes(k))||['latitude','longitude','accuracy','timestamp'].some(k=>typeof fix[k]!=='number'||!Number.isFinite(fix[k]))||Math.abs(fix.latitude)>90||Math.abs(fix.longitude)>180||fix.accuracy<0||typeof fix.mocked!=='boolean')throw fail('A fresh precise GPS reading is required.',400);
 return fix;
}
function createVerificationStore({pool=db}={}){
 let schema;
 const ensure=()=>schema||(schema=(async()=>{const sql=await fs.readFile(path.join(__dirname,'../migrations/create_mobile_attendance_verification.sql'),'utf8');for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await pool.promise().query(statement);})().catch(e=>{schema=null;throw e;}));
 return {ensure,
  async purgeExpired(){await ensure();await pool.promise().query('DELETE FROM mobile_attendance_verification WHERE consumed_at_ms IS NULL AND expires_at_ms<?',[Date.now()]);},
  async issue({id,employee,action,date,binding,referenceId,verifiedAt,fix,image,screening}){
   if(screening?.faceMatched!==true||screening.antiSpoofPassed!==true||screening.motionEvidenceObserved!==true||screening.assessment!=='screening_observed'||screening.pilotChecksPassed!==true)throw fail('A successful local screening result is required.');
   await ensure();const reviewId=crypto.randomUUID();
   await pool.promise().query('INSERT INTO mobile_attendance_verification(verification_id,employee_number,action,attendance_date,session_hash,reference_id,verified_at_ms,expires_at_ms,gps_json,screening_json,review_image_id,review_sha256,review_image) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',[id,employee,action,date,binding,referenceId,verifiedAt,verifiedAt+60000,JSON.stringify(validateFix(fix)),JSON.stringify(screening),reviewId,crypto.createHash('sha256').update(image).digest('hex'),image]);
   return reviewId;
  },
  async removeUnconsumed(id){await pool.promise().query('DELETE FROM mobile_attendance_verification WHERE verification_id=? AND consumed_at_ms IS NULL',[id]);},
  async consume({connection,employee,action,date,verificationId,sessionBinding,now}){
   const [rows]=await connection.query("SELECT *,DATE_FORMAT(attendance_date,'%Y-%m-%d') AS day FROM mobile_attendance_verification WHERE verification_id=? FOR UPDATE",[verificationId]);const proof=rows[0],instant=now.getTime();
   if(!proof||proof.employee_number!==employee||proof.action!==action||proof.day!==date||!sessionBinding||proof.session_hash!==sessionBinding||proof.consumed_at_ms!=null||instant<Number(proof.verified_at_ms)||instant>=Number(proof.expires_at_ms))throw fail('A fresh unused scan for this attendance action and session is required.');
   const [refs]=await connection.query("SELECT id FROM face_reference WHERE employee_number=? AND status='active' FOR UPDATE",[employee]);
   if(refs.length!==1||Number(refs[0].id)!==Number(proof.reference_id))throw fail('Your enrolled reference changed. Scan again.');
   const [[user]]=await connection.query('SELECT branch FROM users WHERE employeeNumber=?',[employee]);
   const [zones]=await connection.query('SELECT * FROM attendance_campus_zone WHERE branch=? LOCK IN SHARE MODE',[user.branch]);
   const fix=validateFix(typeof proof.gps_json==='string'?JSON.parse(proof.gps_json):proof.gps_json);
   const location=evaluateAttendanceLocation({zone:zones[0],fix,assignedBranch:user.branch,now:instant});
   if(!location.allowed)throw fail(location.message);
   if(!proof.review_image?.length||crypto.createHash('sha256').update(proof.review_image).digest('hex')!==proof.review_sha256)throw fail('The verification review image is unavailable. Scan again.');
   await connection.query('UPDATE mobile_attendance_verification SET consumed_at_ms=?,gps_json=NULL WHERE verification_id=? AND consumed_at_ms IS NULL',[instant,verificationId]);
   return {employeeNumber:employee,action,date,verificationId,verifiedAt:Number(proof.verified_at_ms),faceMatched:true,livenessPassed:true,referenceId:Number(proof.reference_id),reviewImageId:proof.review_image_id,locationCode:location.code};
  },
  async attach({connection,verificationId,attendanceId}){await connection.query('UPDATE mobile_attendance_verification SET attendance_id=? WHERE verification_id=? AND consumed_at_ms IS NOT NULL',[attendanceId,verificationId]);},
  async list(employee){await ensure();return (await pool.promise().query("SELECT review_image_id AS reviewId,employee_number AS employeeNumber,action,DATE_FORMAT(attendance_date,'%Y-%m-%d') AS date,verified_at_ms AS verifiedAt,attendance_id AS attendanceId FROM mobile_attendance_verification WHERE employee_number=? AND consumed_at_ms IS NOT NULL AND attendance_id IS NOT NULL ORDER BY verified_at_ms DESC LIMIT 30",[employee]))[0];},
  async image(id){await ensure();const [rows]=await pool.promise().query('SELECT employee_number,review_image,review_sha256 FROM mobile_attendance_verification WHERE review_image_id=? AND consumed_at_ms IS NOT NULL AND attendance_id IS NOT NULL',[id]);if(!rows.length)throw fail('Attendance verification photo not found.',404);if(crypto.createHash('sha256').update(rows[0].review_image).digest('hex')!==rows[0].review_sha256)throw fail('The review photo needs administrator attention.',503);return rows[0];},
 };
}
module.exports={createVerificationStore,validateFix};
