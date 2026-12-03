const fs=require('fs/promises');
const path=require('path');
const crypto=require('crypto');
const sharp=require('sharp');
const db=require('../db');
const {isBlockedStatus}=require('../middleware/auth');
const {validateZone,evaluateGeofence}=require('./attendanceGeofence');
const PHOTO_ROOT=path.join(__dirname,'..','private','face-references');
let schemaPromise;
function ensureFacialAttendanceSchema(){
 if(!schemaPromise)schemaPromise=(async()=>{
  const sql=await fs.readFile(path.join(__dirname,'..','migrations','create_facial_attendance_setup.sql'),'utf8');
  for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.promise().query(statement);
  // Tables created before boundaries existed need the column added.
  await db.promise().query('ALTER TABLE attendance_campus_zone ADD COLUMN boundary TEXT NULL').catch(error=>{if(error.code!=='ER_DUP_FIELDNAME')throw error;});
  await fs.mkdir(PHOTO_ROOT,{recursive:true});
 })().catch(error=>{schemaPromise=null;throw error;});
 return schemaPromise;
}
const query=async(sql,args=[]) => (await db.promise().query(sql,args))[0];
function photoPath(key){if(!/^[0-9a-f-]{36}$/.test(key))throw Error('Invalid stored reference key');return path.join(PHOTO_ROOT,key+'.jpg');}
async function validateReferenceImage(file){
 if(!file||file.mimetype!=='image/jpeg'||file.buffer.length>3*1024*1024)throw Object.assign(new Error('Capture a JPEG reference photo smaller than 3 MB.'),{status:400});
 try{
  const image=sharp(file.buffer,{limitInputPixels:4000000,failOn:'warning'});
  const meta=await image.metadata();
  if(meta.format!=='jpeg'||meta.width<320||meta.height<320||meta.width>1920||meta.height>1920)throw Error('Invalid reference dimensions');
  const {data,info}=await image.rotate().jpeg({quality:90}).toBuffer({resolveWithObject:true});
  return {buffer:data,width:info.width,height:info.height,sha256:crypto.createHash('sha256').update(data).digest('hex')};
 }catch(_){throw Object.assign(new Error('Use a clear JPEG camera photo between 320 and 1,920 pixels on each side.'),{status:400});}
}
async function listEmployees({search='',branch='all',enrollment='all',page=1}={}){
 page=Math.max(1,Math.min(100000,Number.parseInt(page,10)||1));
 if(!['all','0','1'].includes(String(branch))||!['all','enrolled','missing'].includes(enrollment))throw Object.assign(new Error('Invalid employee filters.'),{status:400});
 const args=[],where=[];
 const term=String(search).trim().slice(0,100);
 if(term){where.push('(u.employeeNumber LIKE ? OR p.firstName LIKE ? OR p.lastName LIKE ?)');args.push(...Array(3).fill('%'+term+'%'));}
 if(branch!=='all'){where.push('u.branch=?');args.push(Number(branch));}
 if(enrollment==='enrolled')where.push('fr.id IS NOT NULL');
 if(enrollment==='missing')where.push('fr.id IS NULL');
 const from=`FROM users u LEFT JOIN person_table p ON p.agencyEmployeeNum=u.employeeNumber
 LEFT JOIN face_reference fr ON fr.employee_number=u.employeeNumber AND fr.status='active'`;
 const filter=where.length?' WHERE '+where.join(' AND '):'';
 const [counts,employees]=await Promise.all([
  query(`SELECT COUNT(*) AS total ${from}${filter}`,args),
  query(`SELECT u.employeeNumber,u.branch,u.status,p.firstName,p.middleName,p.lastName,p.nameExtension,
   fr.id AS referenceId,fr.version AS referenceVersion,fr.captured_at AS enrolledAt ${from}${filter}
   ORDER BY p.lastName,p.firstName,u.employeeNumber LIMIT 20 OFFSET ?`,[...args,(page-1)*20]),
 ]);
 return {data:employees,total:Number(counts[0].total),page,pageSize:20};
}
async function overview(){
 const [counts,zones]=await Promise.all([
  query(`SELECT COUNT(*) AS employees,SUM(EXISTS(SELECT 1 FROM face_reference fr WHERE fr.employee_number=u.employeeNumber AND fr.status='active')) AS enrolled FROM users u`),
  query('SELECT * FROM attendance_campus_zone ORDER BY branch'),
 ]);
 return {employees:Number(counts[0].employees),enrolled:Number(counts[0].enrolled)||0,zones,
  security:{livenessRequired:true,livenessStatus:'not_configured',faceMatchingStatus:'not_configured',mobileAttendanceEnabled:false,
   campusRule:'assigned_campus',locationMaxAgeSeconds:60,uncertaintyMustFitInside:true}};
}
async function references(employee){
 return query(`SELECT id,employee_number AS employeeNumber,version,status,image_width AS width,image_height AS height,
 captured_by AS capturedBy,captured_at AS capturedAt,revoked_at AS revokedAt,revocation_reason AS revocationReason
 FROM face_reference WHERE employee_number=? ORDER BY version DESC`,[employee]);
}
async function saveReference(employee,image,actor,expectedId){
 const conn=await db.promise().getConnection();let createdPath,committed=false;
 try{
  await conn.beginTransaction();
  const [users]=await conn.query('SELECT employeeNumber,status FROM users WHERE employeeNumber=? FOR UPDATE',[employee]);
  if(!users.length)throw Object.assign(new Error('Employee not found.'),{status:404});
  if(isBlockedStatus(users[0].status))throw Object.assign(new Error('This employee account is inactive. Update its status before enrolling a reference.'),{status:409});
  const [active]=await conn.query("SELECT id FROM face_reference WHERE employee_number=? AND status='active' FOR UPDATE",[employee]);
  if(String(active[0]?.id||'')!==String(expectedId||''))throw Object.assign(new Error('This reference changed while you were capturing. Reload the employee and try again.'),{status:409});
  const [versions]=await conn.query('SELECT COALESCE(MAX(version),0)+1 AS nextVersion FROM face_reference WHERE employee_number=?',[employee]);
  const key=crypto.randomUUID();createdPath=photoPath(key);await fs.writeFile(createdPath,image.buffer,{flag:'wx'});
  await conn.query("UPDATE face_reference SET status='superseded' WHERE employee_number=? AND status='active'",[employee]);
  const [result]=await conn.query(`INSERT INTO face_reference(employee_number,version,storage_key,file_sha256,image_width,image_height,captured_by)
   VALUES(?,?,?,?,?,?,?)`,[employee,versions[0].nextVersion,key,image.sha256,image.width,image.height,actor]);
  await conn.commit();committed=true;
  return {id:result.insertId,version:Number(versions[0].nextVersion),status:'active'};
 }catch(error){await conn.rollback();throw error;}
 finally{conn.release();if(createdPath&&!committed)await fs.unlink(createdPath).catch(()=>{});}
}
async function readReferenceImage(id){
 const rows=await query('SELECT storage_key FROM face_reference WHERE id=?',[id]);
 if(!rows.length)throw Object.assign(new Error('Reference photo not found.'),{status:404});
 try{return await fs.readFile(photoPath(rows[0].storage_key));}
 catch(error){if(error.code==='ENOENT')throw Object.assign(new Error('The saved reference photo is unavailable. Capture a replacement.'),{status:404});throw error;}
}
async function revokeReference(id,actor,reason){
 if(typeof reason!=='string'||reason.trim().length<5||reason.length>500)throw Object.assign(new Error('Enter a reason between 5 and 500 characters.'),{status:400});
 const rows=await query('SELECT employee_number FROM face_reference WHERE id=?',[id]);
 if(!rows.length)throw Object.assign(new Error('Reference not found.'),{status:404});
 const result=await query("UPDATE face_reference SET status='revoked',revoked_by=?,revoked_at=NOW(),revocation_reason=? WHERE id=? AND status='active'",[actor,reason.trim(),id]);
 if(!result.affectedRows)throw Object.assign(new Error('This reference is no longer active. Reload and try again.'),{status:409});
 return {employeeNumber:rows[0].employee_number};
}
async function updateZone(branch,input,actor){
 const zone=validateZone(input);
 const version=Number(input.version);
 if(!Number.isInteger(version)||version<1)throw Object.assign(new Error('Reload the campus settings and try again.'),{status:409});
 const result=await query(`UPDATE attendance_campus_zone SET latitude=?,longitude=?,radius_m=?,max_accuracy_m=?,enabled=?,boundary=?,version=version+1,updated_by=?,updated_at=NOW() WHERE branch=? AND version=?`,
 [zone.latitude,zone.longitude,zone.radius_m,zone.max_accuracy_m,zone.enabled,zone.boundary,actor,branch,version]);
 if(!result.affectedRows)throw Object.assign(new Error('These campus settings were changed by another admin. Reload before saving.'),{status:409});
 return (await query('SELECT * FROM attendance_campus_zone WHERE branch=?',[branch]))[0];
}
async function checkZone(branch,fix){return evaluateGeofence((await query('SELECT * FROM attendance_campus_zone WHERE branch=?',[branch]))[0],fix,branch);}
module.exports={ensureFacialAttendanceSchema,validateReferenceImage,listEmployees,overview,references,saveReference,readReferenceImage,revokeReference,updateZone,checkZone};
