process.env.JWT_SECRET ||= 'test-only-secret-at-least-thirty-two-characters';
require('dotenv').config();
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('crypto'),fs=require('fs/promises'),path=require('path');
const mysql=require('mysql2'),db=require('../db');
const {createMobileClockWriter,ensureDailyUniqueness}=require('../services/mobileClockSaving');
const {createMobileClockStatus}=require('../services/mobileClockStatus');
const {insertDeviceDayIfMissing,syncAggregatedDeviceDays}=require('../services/deviceAttendanceSyncService');
test('Isolated MariaDB: concurrent first punch, later Time Out, rollback, faculty and device-sync protection', {skip:process.env.HRIS_CLOCK_INTEGRATION!=='1'},async()=>{
 const config={host:process.env.NODE_ENV==='local'?process.env.DB_HOST_LOCAL:process.env.NODE_ENV==='production'?process.env.DB_HOST_PUBLIC:'localhost',port:process.env.DB_PORT||3306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectionLimit:12,dateStrings:true};
 const admin=mysql.createPool(config),name='hris_clock_test_'+crypto.randomBytes(8).toString('hex');
 assert.match(name,/^hris_clock_test_[a-f0-9]{16}$/);
 const originalPromise=db.promise,originalQuery=db.query;let pool;
 try{
  await admin.promise().query(`CREATE DATABASE \`${name}\``);
  pool=mysql.createPool({...config,database:name});db.promise=()=>pool.promise();db.query=pool.query.bind(pool);
  for(const sql of [
   'CREATE TABLE users(employeeNumber VARCHAR(64) PRIMARY KEY,status VARCHAR(30),employmentCategory INT) ENGINE=InnoDB',
   'CREATE TABLE employment_type_config(id INT PRIMARY KEY,parentGroup VARCHAR(100),typeName VARCHAR(100)) ENGINE=InnoDB',
   'CREATE TABLE employment_category(id INT PRIMARY KEY,employeeNumber VARCHAR(64),employmentCategory INT) ENGINE=InnoDB',
   'CREATE TABLE officialtime(employeeID VARCHAR(64),day VARCHAR(11),startDate DATE,endDate DATE,officialTimeIN VARCHAR(30),officialTimeOUT VARCHAR(30),officialBreaktimeIN VARCHAR(30),officialBreaktimeOUT VARCHAR(30),officialHonorariumTimeIN VARCHAR(30),officialHonorariumTimeOUT VARCHAR(30),officialServiceCreditTimeIN VARCHAR(30),officialServiceCreditTimeOUT VARCHAR(30),officialOverTimeIN VARCHAR(30),officialOverTimeOUT VARCHAR(30)) ENGINE=InnoDB',
   'CREATE TABLE attendancerecord(id INT AUTO_INCREMENT PRIMARY KEY,personID VARCHAR(64),date VARCHAR(255),Day VARCHAR(11),timeIN VARCHAR(255),breaktimeIN VARCHAR(255),breaktimeOUT VARCHAR(255),timeOUT VARCHAR(255),specialType VARCHAR(30),specialTimeIN VARCHAR(255),specialTimeOUT VARCHAR(255),manually_modified TINYINT DEFAULT 0,KEY idx_person_date(personID,date)) ENGINE=InnoDB',
   "INSERT INTO users VALUES('TEST-STAFF','Active',1),('TEST-FACULTY','Active',1),('TEST-SYNC','Active',1),('TEST-RACE','Active',1),('TEST-UNKNOWN','Active',2)",
   "INSERT INTO employment_type_config VALUES(1,'Non-Academic','General Administration'),(2,'Academic - 30 Hours','Full Time')",
   "INSERT INTO employment_category VALUES(1,'TEST-STAFF',1),(2,'TEST-FACULTY',2),(3,'TEST-SYNC',1),(4,'TEST-RACE',1)"
  ])await pool.promise().query(sql);
  const migration=await fs.readFile(path.join(__dirname,'../migrations/create_mobile_clock_saving.sql'),'utf8');
  for(const sql of migration.split(';').map(s=>s.trim()).filter(Boolean))await pool.promise().query(sql);
  await pool.promise().query("INSERT INTO attendancerecord(personID,date,Day) VALUES('TEST-DUPLICATE','2020-01-01','Wednesday'),('TEST-DUPLICATE','2020-01-01','Wednesday')");
  await assert.rejects(ensureDailyUniqueness(),e=>e.status===503);
  await pool.promise().query("DELETE FROM attendancerecord WHERE personID='TEST-DUPLICATE'");
  let instant=new Date('2026-10-26T00:00:00Z'),badProof=false;
  const consumeVerification=async({employee,action,date,verificationId,now})=>({employeeNumber:employee,action,date,verificationId,verifiedAt:now.getTime(),faceMatched:true,livenessPassed:!badProof,referenceId:1,reviewImageId:'SYNTHETIC-REVIEW',locationCode:'INSIDE_CAMPUS'});
  const writer=createMobileClockWriter({pool,ensureSchema:async()=>{},now:()=>instant,consumeVerification});
  const save=(employee,action,verificationId=crypto.randomUUID())=>writer({employee,action,verificationId});
  const status=createMobileClockStatus({now:()=>instant});
  assert.equal((await status('TEST-FACULTY')).classification,'faculty');
  assert.equal((await status('TEST-UNKNOWN')).classification,null);
  await assert.rejects(save('TEST-UNKNOWN','timeIN'),/classification/);
  const first=await Promise.allSettled([save('TEST-STAFF','timeIN'),save('TEST-STAFF','timeIN')]);
  assert.equal(first.filter(r=>r.status==='fulfilled').length,1);assert.equal(first.filter(r=>r.status==='rejected').length,1);
  const read=async emp=>(await pool.promise().query('SELECT * FROM attendancerecord WHERE personID=?',[emp]))[0];
  assert.equal((await read('TEST-STAFF')).length,1);
  instant=new Date('2026-10-26T04:00:00Z');await save('TEST-STAFF','breaktimeIN');
  await assert.rejects(save('TEST-STAFF','breaktimeIN'),/cannot be replaced/);
  instant=new Date('2026-10-26T05:00:00Z');await save('TEST-STAFF','breaktimeOUT');
  instant=new Date('2026-10-26T09:00:00Z');const used=crypto.randomUUID();await save('TEST-STAFF','timeOUT',used);
  instant=new Date('2026-10-26T10:00:00Z');await assert.rejects(save('TEST-STAFF','timeOUT',used),/already been used/);
  assert.equal((await read('TEST-STAFF'))[0].timeOUT,'05:00:00 PM');
  await save('TEST-STAFF','timeOUT');const saved=(await read('TEST-STAFF'))[0];
  assert.equal(saved.timeIN,'08:00:00 AM');assert.equal(saved.breaktimeIN,'12:00:00 PM');assert.equal(saved.breaktimeOUT,'01:00:00 PM');assert.equal(saved.timeOUT,'06:00:00 PM');assert.equal(saved.manually_modified,0);assert.equal(saved.mobile_clock_managed,1);
  assert.equal((await read('TEST-STAFF')).length,1);
  instant=new Date('2026-10-26T11:00:00Z');badProof=true;await assert.rejects(save('TEST-STAFF','timeOUT'),e=>e.status===403);badProof=false;
  assert.equal((await read('TEST-STAFF'))[0].timeOUT,'06:00:00 PM');
  const helper={formatTime:v=>v,toManilaTime:v=>v,getDayOfWeek:()=> 'Monday',determineSpecialType:()=>({type:null}),safeSpecialTypeForDb:()=>null};
  const stats=await syncAggregatedDeviceDays([{PersonID:'TEST-STAFF',Date:'2026-10-26',Time1:'09:00:00 AM',Time4:'07:00:00 PM'}],helper);
  assert.equal(stats.skipped,1);assert.equal((await read('TEST-STAFF'))[0].timeOUT,'06:00:00 PM');
  // A stale sync insert after a mobile save cannot add a second row.
  assert.equal(await insertDeviceDayIfMissing(['TEST-STAFF','2026-10-26','Monday','09:00:00 AM',null,null,'07:00:00 PM',null,null,null]),false);
  instant=new Date('2026-10-26T00:00:00Z');await save('TEST-FACULTY','timeIN');
  instant=new Date('2026-10-26T04:00:00Z');await assert.rejects(save('TEST-FACULTY','breaktimeIN'),e=>e.status===403);
  // Device and mobile first punches race using the same lock; at most one row survives.
  await Promise.allSettled([save('TEST-SYNC','timeIN'),insertDeviceDayIfMissing(['TEST-SYNC','2026-10-26','Monday','08:00:00 AM',null,null,null,null,null,null])]);
  assert.equal((await read('TEST-SYNC')).length,1);
  await pool.promise().query("INSERT INTO attendancerecord(personID,date,Day,timeIN) VALUES('TEST-RACE','2026-10-26','Monday','08:00:00 AM')");
  instant=new Date('2026-10-26T10:00:00Z');
  const deviceQuery=db.query;
  db.query=(sql,args,callback)=>{
   if(sql.includes('SELECT id, personID'))return deviceQuery(sql,args,async(error,rows)=>{
    try{await save('TEST-RACE','timeOUT');callback(error,rows);}catch(failure){callback(failure);}
   });
   return deviceQuery(sql,args,callback);
  };
  const race=await syncAggregatedDeviceDays([{PersonID:'TEST-RACE',Date:'2026-10-26',Time1:'09:00:00 AM',Time4:'07:00:00 PM'}],helper);
  db.query=deviceQuery;
  assert.equal(race.skipped,1);assert.equal((await read('TEST-RACE'))[0].timeOUT,'06:00:00 PM');
  const [events]=await pool.promise().query("SELECT COUNT(*) AS total FROM mobile_attendance_event WHERE employee_number='TEST-STAFF'");assert.equal(events[0].total,5);
 }finally{
  db.promise=originalPromise;db.query=originalQuery;
  if(pool)await pool.promise().end();
  await admin.promise().query(`DROP DATABASE IF EXISTS \`${name}\``);await admin.promise().end();
 }
});
