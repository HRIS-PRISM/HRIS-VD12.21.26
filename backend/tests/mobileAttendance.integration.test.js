process.env.JWT_SECRET ||= 'test-only-secret-at-least-thirty-two-characters';
require('dotenv').config({quiet:true});
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('crypto'),fs=require('fs/promises'),path=require('path'),mysql=require('mysql2');
const {createProspectiveDailyGuard}=require('../services/mobileDailyGuard');
const {createVerificationStore}=require('../services/mobileAttendanceVerification');
const {createMobileClockWriter}=require('../services/mobileClockSaving');
const {createMobileAttendance}=require('../services/mobileAttendance');
const screening={faceMatched:true,antiSpoofPassed:true,motionEvidenceObserved:true,assessment:'screening_observed',pilotChecksPassed:true};
test('isolated attendance DB: historical duplicates preserved, bound one-use verification, atomic photo/event, failed gates', {skip:process.env.HRIS_CLOCK_INTEGRATION!=='1'},async()=>{
 const config={host:process.env.NODE_ENV==='local'?process.env.DB_HOST_LOCAL:process.env.NODE_ENV==='production'?process.env.DB_HOST_PUBLIC:'localhost',port:process.env.DB_PORT||3306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectionLimit:8,dateStrings:true};
 const admin=mysql.createPool(config),name='hris_attendance_test_'+crypto.randomBytes(8).toString('hex');assert.match(name,/^hris_attendance_test_[a-f0-9]{16}$/);let pool;
 try{
  await admin.promise().query(`CREATE DATABASE \`${name}\``);pool=mysql.createPool({...config,database:name});const q=async(s,a=[])=>(await pool.promise().query(s,a))[0];
  for(const sql of [
   'CREATE TABLE users(employeeNumber VARCHAR(64) PRIMARY KEY,status VARCHAR(30),branch INT) ENGINE=InnoDB',
   'CREATE TABLE employment_type_config(id INT PRIMARY KEY,parentGroup VARCHAR(100),typeName VARCHAR(100)) ENGINE=InnoDB',
   'CREATE TABLE employment_category(id INT PRIMARY KEY,employeeNumber VARCHAR(64),employmentCategory INT) ENGINE=InnoDB',
   'CREATE TABLE attendancerecord(id INT AUTO_INCREMENT PRIMARY KEY,personID VARCHAR(64),date VARCHAR(255),Day VARCHAR(11),timeIN VARCHAR(255),breaktimeIN VARCHAR(255),breaktimeOUT VARCHAR(255),timeOUT VARCHAR(255),manually_modified TINYINT DEFAULT 0) ENGINE=InnoDB',
   "INSERT INTO users VALUES('TEST','Active',0)","INSERT INTO employment_type_config VALUES(1,'Non-Academic','General Administration')","INSERT INTO employment_category VALUES(1,'TEST',1)",
   "INSERT INTO attendancerecord(personID,date,Day) VALUES('OLD','2020-01-01','Wednesday'),('OLD','2020-01-01','Wednesday')",
   "CREATE TABLE face_reference(id BIGINT UNSIGNED PRIMARY KEY,employee_number VARCHAR(64),status VARCHAR(20)) ENGINE=InnoDB","INSERT INTO face_reference VALUES(1,'TEST','active')",
   'CREATE TABLE attendance_campus_zone(branch INT PRIMARY KEY,latitude DOUBLE,longitude DOUBLE,radius_m INT,max_accuracy_m INT,enabled TINYINT) ENGINE=InnoDB',
   'INSERT INTO attendance_campus_zone VALUES(0,14.6,121.0,100,25,1)',
   'CREATE TABLE attendance_outside_permission(employee_number VARCHAR(64) PRIMARY KEY,enabled TINYINT,starts_on DATE,ends_on DATE,version INT) ENGINE=InnoDB'
  ])await q(sql);
  for(const sql of (await fs.readFile(path.join(__dirname,'../migrations/create_mobile_clock_saving.sql'),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await q(sql);
  let instant=new Date('2026-10-26T00:00:00Z');const now=()=>instant,guard=createProspectiveDailyGuard({pool,now});assert.equal((await guard()).fromDate,'2026-10-26');
  // Reinitialization must recognize MariaDB's generated expression and keep the original cutoff.
  await createProspectiveDailyGuard({pool,now:()=>new Date('2026-10-27T00:00:00Z')})();
  assert.equal((await q("SELECT COUNT(*) n FROM attendancerecord WHERE personID='OLD'"))[0].n,2);
  await q("INSERT INTO attendancerecord(personID,date,Day) VALUES('DIRECT','2026-10-26','Monday')");await assert.rejects(q("INSERT INTO attendancerecord(personID,date,Day) VALUES('DIRECT','2026-10-26','Monday')"),e=>e.code==='ER_DUP_ENTRY');
  const store=createVerificationStore({pool});await store.ensure();const binding='a'.repeat(64),image=Buffer.from('SYNTHETIC-PRIVATE-PHOTO');
  const fix=()=>({latitude:14.6,longitude:121,accuracy:5,timestamp:instant.getTime(),mocked:false});
  const issue=async(action,overrides={})=>{const id=crypto.randomUUID();await store.issue({id,employee:'TEST',action,date:'2026-10-26',binding,referenceId:1,verifiedAt:instant.getTime(),fix:fix(),image,screening,...overrides});return id;};
  await assert.rejects(issue('timeIN',{screening:{...screening,motionEvidenceObserved:false}}),/successful local/);
  const writer=createMobileClockWriter({pool,ensureSchema:async()=>{},ensureDaily:guard,now,consumeVerification:store.consume,recordVerification:store.attach});
  const save=(action,id,sessionBinding=binding)=>writer({employee:'TEST',action,verificationId:id,sessionBinding});
  const id=await issue('timeIN');await assert.rejects(save('timeIN',id,'b'.repeat(64)),/session/);assert.equal((await q('SELECT consumed_at_ms FROM mobile_attendance_verification WHERE verification_id=?',[id]))[0].consumed_at_ms,null);
  const first=await Promise.allSettled([save('timeIN',id),save('timeIN',id)]);assert.equal(first.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await q("SELECT COUNT(*) n FROM attendancerecord WHERE personID='TEST'"))[0].n,1);
  const reviews=await store.list('TEST');assert.equal(reviews.length,1);assert.deepEqual((await store.image(reviews[0].reviewId)).review_image,image);
  assert.equal((await q('SELECT gps_json FROM mobile_attendance_verification WHERE verification_id=?',[id]))[0].gps_json,null);
  instant=new Date('2026-10-26T09:00:00Z');const out=await issue('timeOUT');await save('timeOUT',out);
  instant=new Date('2026-10-26T10:00:00Z');await assert.rejects(save('timeOUT',out),/unused scan/);await save('timeOUT',await issue('timeOUT'));
  let row=(await q("SELECT * FROM attendancerecord WHERE personID='TEST'"))[0];assert.equal(row.timeIN,'08:00:00 AM');assert.equal(row.timeOUT,'06:00:00 PM');
  instant=new Date('2026-10-26T11:00:00Z');const revoked=await issue('timeOUT');await q("UPDATE face_reference SET status='revoked'");await assert.rejects(save('timeOUT',revoked),/reference changed/);await q("UPDATE face_reference SET status='active'");await store.removeUnconsumed(revoked);
  const outside=await issue('timeOUT',{fix:{...fix(),latitude:15}});await assert.rejects(save('timeOUT',outside),/outside/);await store.removeUnconsumed(outside);
  const mocked=await issue('timeOUT',{fix:{...fix(),mocked:true}});await assert.rejects(save('timeOUT',mocked),/Mock/);await store.removeUnconsumed(mocked);
  const stale=await issue('timeOUT');instant=new Date(instant.getTime()+60001);await assert.rejects(save('timeOUT',stale),/fresh unused/);await store.removeUnconsumed(stale);
  assert.equal((await q('SELECT COUNT(*) n FROM mobile_attendance_event'))[0].n,3);
  // Worker results are injected only in this isolated test: still match / inconclusive never calls the writer.
  let result={...screening,motionEvidenceObserved:false,assessment:'inconclusive'},writes=0;
  const runtime=createMobileAttendance({pool,now,prepare:async()=>{},faceService:{references:async()=>[{id:1,status:'active'}],readReferenceImage:async()=>image,validateReferenceImage:async()=>({buffer:image})},checkLocation:async()=>({allowed:true}),run:async()=>result,loadStatus:async()=>({record:row,classification:'staff'}),writer:async()=>{writes++;return {id:row.id};},store});
  let challenge=await runtime.issue('TEST',binding,'timeOUT',fix());instant=new Date(instant.getTime()+8000);
  await assert.rejects(runtime.submit('TEST',binding,challenge.challengeId,{mimetype:'video/mp4',buffer:Buffer.alloc(2048)},fix()),e=>e.status===422);assert.equal(writes,0);
  await assert.rejects(runtime.submit('TEST',binding,challenge.challengeId,{mimetype:'video/mp4',buffer:Buffer.alloc(2048)},fix()),/unavailable/);
  challenge=await runtime.issue('TEST',binding,'timeOUT',fix());instant=new Date(instant.getTime()+8000);result={...screening,reviewImageBase64:image.toString('base64')};
  await assert.rejects(runtime.submit('TEST','wrong',challenge.challengeId,{mimetype:'video/mp4',buffer:Buffer.alloc(2048)},fix()),/session/);assert.equal(writes,0);
  // Complete service -> persisted verification -> real transactional writer.
  const complete=createMobileAttendance({pool,now,prepare:async()=>{},faceService:{references:async()=>[{id:1,status:'active'}],readReferenceImage:async()=>image,validateReferenceImage:async()=>({buffer:image})},checkLocation:async()=>({allowed:true}),run:async()=>result,loadStatus:async()=>({record:row,classification:'staff'}),writer,store});
  const good=await complete.issue('TEST',binding,'timeOUT',fix());instant=new Date(instant.getTime()+8000);
  const saved=await complete.submit('TEST',binding,good.challengeId,{mimetype:'video/mp4',buffer:Buffer.alloc(2048)},fix());assert.equal(saved.attendanceRecorded,true);assert.equal((await store.list('TEST')).length,4);
  instant=new Date(instant.getTime()+2000);const allowedOutside=await issue('timeOUT',{fix:{...fix(),latitude:15}});
  await q("INSERT INTO attendance_outside_permission VALUES('TEST',1,'2026-10-26','2026-10-26',1)");
  await assert.rejects(save('timeOUT',allowedOutside),/outside/);
  await q("UPDATE attendance_outside_permission SET enabled=0 WHERE employee_number='TEST'");
  await assert.rejects(save('timeOUT',allowedOutside),/outside/);await store.removeUnconsumed(allowedOutside);
  // Failure after a good screening removes unconsumed private material.
  const failing=createMobileAttendance({pool,now,prepare:async()=>{},faceService:{references:async()=>[{id:1,status:'active'}],readReferenceImage:async()=>image,validateReferenceImage:async()=>({buffer:image})},checkLocation:async()=>({allowed:true}),run:async()=>result,loadStatus:async()=>({record:row,classification:'staff'}),writer:async()=>{throw Error('transaction rejected');},store});
  const failed=await failing.issue('TEST',binding,'timeOUT',fix());instant=new Date(instant.getTime()+8000);await assert.rejects(failing.submit('TEST',binding,failed.challengeId,{mimetype:'video/mp4',buffer:Buffer.alloc(2048)},fix()),/transaction rejected/);assert.equal((await q('SELECT COUNT(*) n FROM mobile_attendance_verification WHERE verification_id=?',[failed.challengeId]))[0].n,0);
 }finally{if(pool)await pool.promise().end();await admin.promise().query(`DROP DATABASE IF EXISTS \`${name}\``);await admin.promise().end();}
});

