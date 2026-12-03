process.env.JWT_SECRET||='test-only-secret-at-least-thirty-two-characters';require('dotenv').config({quiet:true});
const test=require('node:test'),assert=require('node:assert/strict'),mysql=require('mysql2'),crypto=require('crypto');
const {createStaffDevelopment,datesBetween,officialTime,scheduleFor}=require('../services/staffDevelopment');const {createProspectiveDailyGuard}=require('../services/mobileDailyGuard');
test('SO schedule rules validate dates/times and use the latest applicable weekday schedule',()=>{
 assert.equal(datesBetween('2026-10-26','2026-10-27').length,2);assert.throws(()=>datesBetween('2026-02-30','2026-03-01'));assert.equal(officialTime('13:00').text,'01:00:00 PM');assert.equal(officialTime('08:00 AM').text,'08:00:00 AM');assert.equal(officialTime('00:00:00 AM'),null);
 const row={id:1,day:'Monday',startDate:'2026-10-01',endDate:'2026-10-31',officialTimeIN:'08:00 AM',officialBreaktimeIN:'12:00 PM',officialBreaktimeOUT:'01:00 PM',officialTimeOUT:'05:00 PM'};
 assert.equal(scheduleFor([row],'2026-10-27').skip,'No official schedule');assert.equal(scheduleFor([row,{...row,id:2,officialTimeIN:'09:00 AM'}],'2026-10-26').times.timeIN,'09:00:00 AM');assert.throws(()=>scheduleFor([{...row,officialBreaktimeOUT:null}],'2026-10-26'));assert.throws(()=>scheduleFor([{...row,officialTimeOUT:'07:00 AM'}],'2026-10-26'));
});
test('SO assigned review, frozen pending attendance, idempotent E-DOCS delivery and HR final decisions',{skip:process.env.HRIS_CLOCK_INTEGRATION!=='1'},async()=>{
 const config={host:process.env.NODE_ENV==='local'?process.env.DB_HOST_LOCAL:process.env.NODE_ENV==='production'?process.env.DB_HOST_PUBLIC:'localhost',port:process.env.DB_PORT||3306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,dateStrings:true,connectionLimit:8};const admin=mysql.createPool(config),name='hris_so_test_'+crypto.randomBytes(8).toString('hex');assert.match(name,/^hris_so_test_[a-f0-9]{16}$/);let pool;
 try{await admin.promise().query(`CREATE DATABASE \`${name}\``);pool=mysql.createPool({...config,database:name});const q=async(s,a=[])=>(await pool.promise().query(s,a))[0];
 for(const sql of [
 'CREATE TABLE users(employeeNumber VARCHAR(64) PRIMARY KEY,status VARCHAR(30),role VARCHAR(30)) ENGINE=InnoDB',"INSERT INTO users VALUES('M','Active','staff'),('P','Active','staff'),('A','Active','staff'),('B','Active','staff'),('X','Active','staff'),('ADMIN','Active','administrator')",
 'CREATE TABLE person_table(agencyEmployeeNum VARCHAR(64),firstName VARCHAR(50),lastName VARCHAR(50)) ENGINE=InnoDB',"INSERT INTO person_table VALUES('A','Employee','A'),('B','Employee','B'),('P','President','Account')",
 'CREATE TABLE department_assignment(employeeNumber VARCHAR(64),code VARCHAR(50)) ENGINE=InnoDB',"INSERT INTO department_assignment VALUES('A','D1'),('B','D1'),('X','D2')",
 'CREATE TABLE department_table(code VARCHAR(50),description VARCHAR(100)) ENGINE=InnoDB',"INSERT INTO department_table VALUES('D1','Test Department')",
 'CREATE TABLE supervisor_assignment(id INT PRIMARY KEY,supervisorEmployeeNumber VARCHAR(64),departmentCode VARCHAR(50),role VARCHAR(50),status INT) ENGINE=InnoDB',"INSERT INTO supervisor_assignment VALUES(1,'M','D1','Dean',0)",
 'CREATE TABLE officialtime(id INT AUTO_INCREMENT PRIMARY KEY,employeeID VARCHAR(64),startDate DATE,endDate DATE,day VARCHAR(11),officialTimeIN VARCHAR(12),officialBreaktimeIN VARCHAR(12),officialBreaktimeOUT VARCHAR(12),officialTimeOUT VARCHAR(12)) ENGINE=InnoDB',
 'CREATE TABLE attendancerecord(id INT AUTO_INCREMENT PRIMARY KEY,personID VARCHAR(64),date VARCHAR(255),Day VARCHAR(11),timeIN VARCHAR(255),breaktimeIN VARCHAR(255),breaktimeOUT VARCHAR(255),timeOUT VARCHAR(255),remarks TEXT,autofill_remarks TEXT,manually_modified INT DEFAULT 0,modified_at DATETIME,modified_by VARCHAR(100),mobile_clock_managed INT DEFAULT 0,leave_fill LONGTEXT) ENGINE=InnoDB',
 'CREATE TABLE leave_request(id INT AUTO_INCREMENT PRIMARY KEY,employeeNumber VARCHAR(64),leave_date DATE,status INT) ENGINE=InnoDB',
 'CREATE TABLE payroll_processing(id INT AUTO_INCREMENT PRIMARY KEY,employeeNumber VARCHAR(64),startDate VARCHAR(255),endDate VARCHAR(255)) ENGINE=InnoDB',
 'CREATE TABLE leave_assignment(id INT PRIMARY KEY,remaining_hours DECIMAL(10,2)) ENGINE=InnoDB','INSERT INTO leave_assignment VALUES(1,80)',
 'CREATE TABLE leave_credit_usage(id INT PRIMARY KEY,hours DECIMAL(10,2)) ENGINE=InnoDB','INSERT INTO leave_credit_usage VALUES(1,8)',
 "INSERT INTO attendancerecord(personID,date,Day,timeIN,breaktimeIN,breaktimeOUT,timeOUT,remarks,manually_modified) VALUES('A','2026-10-26','Monday','08:30:00 AM','12:00:00 PM','01:00:00 PM','05:00:00 PM','original',1)"
 ])await q(sql);
 for(const employee of ['A','B','M'])for(const day of ['Monday','Tuesday','Wednesday'])await q('INSERT INTO officialtime(employeeID,startDate,endDate,day,officialTimeIN,officialBreaktimeIN,officialBreaktimeOUT,officialTimeOUT) VALUES(?,?,?,?,?,?,?,?)',[employee,'2026-10-01','2026-12-31',day,'07:00 AM','11:00 AM','12:00 PM','04:00 PM']);
 const service=createStaffDevelopment({pool,seedPresident:'P',ensureAttendance:async()=>{},ensureDaily:createProspectiveDailyGuard({pool,now:()=>new Date('2026-10-26T00:00:00Z')})});await service.ensure();
 assert.equal((await service.context('P')).isPresident,true);assert.equal((await service.context('ADMIN')).isPresident,false);assert.equal((await service.context('M')).isManager,true);assert.deepEqual((await service.employees('M')).map(e=>e.employeeNumber),['A','B','M']);assert.deepEqual((await service.employees('X')).map(e=>e.employeeNumber),['X']);

 await q('ALTER TABLE person_table ADD COLUMN middleName VARCHAR(50), ADD COLUMN nameExtension VARCHAR(10)');

 await q("INSERT INTO users VALUES('SUPER','Active','superadmin')");
 const body={employees:['A','B'],startDate:'2026-10-26',endDate:'2026-10-27',purpose:'Training workflow test',requestKey:'synthetic-three-stage-0001'};
 await assert.rejects(service.submit('M',body),/assign a VP/);
 await assert.rejects(service.assignReviewer('ADMIN',{departmentCode:'D1',employeeNumber:'X'}),e=>e.status===403);
 await service.assignReviewer('SUPER',{departmentCode:'D1',employeeNumber:'X'});
 const saved=await service.submit('M',body);assert.equal(saved.status,'reviewer_pending');
 const beforePresident={decision:'approve',remarks:'Reviewed',reviewHash:(await service.detail('P',saved.id)).review.reviewHash};
 await assert.rejects(service.decide('P',saved.id,beforePresident),/already has a decision/);
 await assert.rejects(service.reviewerDecision('M',saved.id,{decision:'approve',remarks:''}),e=>e.status===403);
 assert.equal((await service.list('X')).length,1);
 await service.reviewerDecision('X',saved.id,{decision:'approve',remarks:'Reviewed by assigned manager'});
 const decision={decision:'approve',remarks:'Pre-approved',reviewHash:(await service.detail('P',saved.id)).review.reviewHash};
 await assert.rejects(service.decide('ADMIN',saved.id,decision),e=>e.status===403);
 const pre=await service.decide('P',saved.id,decision);assert.equal(pre.status,'preapproved');assert.equal(pre.filled,0);
 assert.equal((await q('SELECT COUNT(*) n FROM staff_development_fill'))[0].n,0);
 const snapshot=JSON.parse((await q('SELECT pending_attendance FROM staff_development_request WHERE id=?',[saved.id]))[0].pending_attendance);assert.equal(snapshot.items.length,4);
 const [job]=await q('SELECT * FROM staff_development_delivery WHERE request_id=?',[saved.id]);assert.equal(job.state,'queued');const payload=JSON.parse(job.payload);assert.equal(payload.approval.employee_number,'P');assert.equal(payload.request_id,saved.id);assert.equal(payload.employees.length,2);
 const captured=[];let unavailable=true;
 const delivery=require('../services/soEdocs').createDelivery({pool,base:'http://localhost/api/v1',key:'test-key-only',fetcher:async(url,options)=>{if(options.method==='POST')captured.push(options.body);if(unavailable)return new Response('{}',{status:500});return new Response(JSON.stringify({data:{external_ref:'EARIST_HRIS:'+saved.id,external_order_id:'TEST-1',document_number:'TEST SO 1',status:'issued',issued_at:'2026-12-03T10:00:00+08:00',document_url:'https://example.invalid/test.pdf'}}),{status:201});}});
 await delivery.run(saved.id);assert.equal((await q('SELECT state FROM staff_development_delivery WHERE request_id=?',[saved.id]))[0].state,'retry');unavailable=false;await delivery.run(saved.id);assert.equal(captured.length,2);assert.equal(captured[0],captured[1]);assert.equal((await service.detail('ADMIN',saved.id)).delivery.external_status,'issued');
 assert.equal((await q('SELECT COUNT(*) n FROM staff_development_fill'))[0].n,0);
 await assert.rejects(service.decide('P',saved.id,{decision:'approve',remarks:''},true),e=>e.status===403);
 await q("INSERT INTO leave_request(employeeNumber,leave_date,status) VALUES('B','2026-10-26',2)");await assert.rejects(service.decide('ADMIN',saved.id,{decision:'approve',remarks:''},true),/pending or approved leave/);await q('DELETE FROM leave_request');
 await q("UPDATE officialtime SET officialTimeIN='06:30 AM' WHERE employeeID='A'");await assert.rejects(service.decide('ADMIN',saved.id,{decision:'approve',remarks:''},true),/changed after President/);await q("UPDATE officialtime SET officialTimeIN='07:00 AM' WHERE employeeID='A'");
 const outcomes=await Promise.allSettled([service.decide('ADMIN',saved.id,{decision:'approve',remarks:''},true),service.decide('ADMIN',saved.id,{decision:'approve',remarks:''},true)]);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
 assert.equal((await q('SELECT COUNT(*) n FROM staff_development_fill'))[0].n,4);assert.equal(Number((await q('SELECT remaining_hours FROM leave_assignment'))[0].remaining_hours),80);
 const denied=await service.submit('M',{...body,startDate:'2026-10-28',endDate:'2026-10-28',requestKey:'synthetic-three-stage-0002'});await service.reviewerDecision('X',denied.id,{decision:'approve',remarks:''});await service.decide('P',denied.id,{decision:'approve',remarks:'',reviewHash:(await service.detail('P',denied.id)).review.reviewHash});await service.decide('ADMIN',denied.id,{decision:'deny',remarks:''},true);assert.equal((await q('SELECT COUNT(*) n FROM staff_development_fill WHERE request_id=?',[denied.id]))[0].n,0);assert.equal((await service.detail('M',denied.id)).request.status,'denied');
 }finally{if(pool)await pool.promise().end();await admin.promise().query('DROP DATABASE IF EXISTS '+name);await admin.promise().end();}
});
