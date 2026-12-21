process.env.JWT_SECRET||='test-only-secret-at-least-thirty-two-characters';require('dotenv').config({quiet:true});const test=require('node:test'),assert=require('node:assert/strict'),mysql=require('mysql2'),crypto=require('crypto');const {createLeaveWorkflow}=require('../services/leaveWorkflow');
test('isolated leave workflow: manager → HR review → President gate, grouped forms, identity and unchanged credits at review',{skip:process.env.HRIS_CLOCK_INTEGRATION!=='1'},async()=>{
 const config={host:process.env.NODE_ENV==='local'?process.env.DB_HOST_LOCAL:process.env.NODE_ENV==='production'?process.env.DB_HOST_PUBLIC:'localhost',port:process.env.DB_PORT||3306,user:process.env.DB_USER,password:process.env.DB_PASSWORD,dateStrings:true};const admin=mysql.createPool(config),name='hris_leave_form_test_'+crypto.randomBytes(8).toString('hex');assert.match(name,/^hris_leave_form_test_[a-f0-9]{16}$/);let pool;
 try{await admin.promise().query(`CREATE DATABASE \`${name}\``);pool=mysql.createPool({...config,database:name});const q=async(s,a=[])=>(await pool.promise().query(s,a))[0];
 for(const sql of [
 'CREATE TABLE users(employeeNumber VARCHAR(64) PRIMARY KEY,role VARCHAR(30),status VARCHAR(30)) ENGINE=InnoDB',"INSERT INTO users VALUES('M','staff','Active'),('P','staff','Active'),('HR','administrator','Active'),('E','staff','Active'),('X','staff','Active')",
 'CREATE TABLE person_table(agencyEmployeeNum VARCHAR(64),firstName VARCHAR(50),middleName VARCHAR(50),lastName VARCHAR(50),nameExtension VARCHAR(10)) ENGINE=InnoDB',"INSERT INTO person_table VALUES('M','Test',NULL,'Manager',NULL),('P','Test',NULL,'President',NULL),('HR','Test',NULL,'Reviewer',NULL),('E','Test',NULL,'Applicant',NULL)",
 'CREATE TABLE supervisor_assignment(id INT PRIMARY KEY,supervisorEmployeeNumber VARCHAR(64),departmentCode VARCHAR(50),role VARCHAR(30),status INT) ENGINE=InnoDB',"INSERT INTO supervisor_assignment VALUES(1,'M','D1','Dean',0)",
 'CREATE TABLE department_assignment(employeeNumber VARCHAR(64),code VARCHAR(50)) ENGINE=InnoDB',"INSERT INTO department_assignment VALUES('E','D1')",'CREATE TABLE department_table(code VARCHAR(50),description VARCHAR(100)) ENGINE=InnoDB',"INSERT INTO department_table VALUES('D1','Example Department')",
 'CREATE TABLE leave_table(leave_code VARCHAR(10),leave_description VARCHAR(100)) ENGINE=InnoDB',"INSERT INTO leave_table VALUES('VL','Vacation Leave')",
 'CREATE TABLE leave_request(id INT PRIMARY KEY,employeeNumber VARCHAR(64),leave_code VARCHAR(10),leave_date DATE,status INT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP,deduction_applied_hours DECIMAL(10,2),hr_approval_rate DECIMAL(10,3),deduction_charge_to VARCHAR(10),deduction_balance_before_hours DECIMAL(10,2),deduction_balance_after_hours DECIMAL(10,2)) ENGINE=InnoDB',
 "INSERT INTO leave_request(id,employeeNumber,leave_code,leave_date,status) VALUES(1,'E','VL','2026-11-02',0),(2,'E','VL','2026-11-03',0),(3,'E','VL','2020-01-01',2)",
 'CREATE TABLE credit_sentinel(hours INT)','INSERT INTO credit_sentinel VALUES(80)'
 ])await q(sql);
 const wf=createLeaveWorkflow({pool,seedPresident:'P'});await wf.ensure();await q("UPDATE leave_request SET application_id='synthetic-application' WHERE id IN(1,2)");const payload={deduction_hours:8,rate_decimal:1,charge_to:'VL'};
 await assert.rejects(wf.saveReview('HR',1,payload),/Manager pre-approval/);await assert.rejects(wf.managerDecision('X',[1],1),e=>e.status===403);
 await wf.managerDecision('M',[1,2],1);assert.equal((await q('SELECT COUNT(*) n FROM leave_workflow_event'))[0].n,2);
 const reviewed=await wf.saveReview('HR',1,payload);assert.equal(reviewed.creditReviewSaved,true);assert.equal((await q('SELECT status FROM leave_request WHERE id=1'))[0].status,1);assert.equal((await q('SELECT hours FROM credit_sentinel'))[0].hours,80);await assert.rejects(wf.queue('HR'),e=>e.status===403);assert.equal((await wf.queue('P')).length,1);
 const c=await pool.promise().getConnection();try{await c.beginTransaction();const request=(await q('SELECT * FROM leave_request WHERE id=1'))[0];await assert.rejects(wf.authorizeFinal(c,'HR',request,1),e=>e.status===403);await assert.rejects(wf.authorizeFinal(c,'P',request,2),/changed the credit review/);assert.deepEqual(await wf.authorizeFinal(c,'P',request,1),payload);await c.rollback();}finally{c.release();}
 await assert.rejects(wf.form('E','staff',1),/after final approval/);await q('UPDATE leave_request SET status=2,hr_approval_rate=1,deduction_charge_to=\'VL\',deduction_applied_hours=8 WHERE id=1');await assert.rejects(wf.form('E','staff',1),/all dates/);
 await q('UPDATE leave_request SET status=2,hr_approval_rate=1,deduction_charge_to=\'VL\',deduction_applied_hours=8 WHERE id=2');const conn=await pool.promise().getConnection();try{await conn.beginTransaction();await wf.event(conn,1,'president_approved','P','EARIST President');await wf.event(conn,2,'president_approved','P','EARIST President');await conn.commit();}finally{conn.release();}
 const form=await wf.form('E','staff',1);assert.deepEqual(form.dates,['2026-11-02','2026-11-03']);assert.equal(form.manager.actor_name,'Test Manager');assert.equal(form.hr.actor_name,'Test Reviewer');assert.equal(form.president.actor_name,'Test President');assert.equal(form.historical,false);await assert.rejects(wf.form('X','staff',1),e=>e.status===403);assert.equal((await wf.forms('X','staff')).length,0);assert.equal((await wf.form('E','staff',3)).historical,true);
 await q("INSERT INTO leave_request(id,employeeNumber,leave_code,leave_date,status) VALUES(4,'E','VL','2026-11-04',0)");
 const fallbackConn=await pool.promise().getConnection();try{
 await fallbackConn.beginTransaction();const pending=(await fallbackConn.query('SELECT * FROM leave_request WHERE id=4 FOR UPDATE'))[0][0];
 await assert.rejects(wf.authorizeHrFallback(fallbackConn,'X',pending,payload,'Manager is unavailable'),e=>e.status===403);
 await assert.rejects(wf.authorizeHrFallback(fallbackConn,'HR',{...pending,employeeNumber:'HR'},payload,'Manager is unavailable'),/own leave/);
 await assert.rejects(wf.authorizeHrFallback(fallbackConn,'HR',{...pending,status:1},payload,'Manager is unavailable'),/only available/);
 await assert.rejects(wf.authorizeHrFallback(fallbackConn,'HR',pending,payload,''),/reason/);
 assert.deepEqual(await wf.authorizeHrFallback(fallbackConn,'HR',pending,payload,'Manager is away without app access'),payload);
 await fallbackConn.query('UPDATE leave_request SET status=2 WHERE id=4');await fallbackConn.commit();
 }catch(e){await fallbackConn.rollback();throw e;}finally{fallbackConn.release();}
 const fallbackForm=await wf.form('E','staff',4);assert.equal(fallbackForm.president,null);assert.equal(fallbackForm.manager,null);assert.equal(fallbackForm.finalApprover.actor,'HR');assert.equal(fallbackForm.hrFallback.reason,'Manager is away without app access');assert.equal(fallbackForm.historical,false);
 assert.equal((await q('SELECT hours FROM credit_sentinel'))[0].hours,80);
 await q('UPDATE leave_workflow_president SET enabled=0');assert.equal((await wf.context('P')).isPresident,false);
 }finally{if(pool)await pool.promise().end();await admin.promise().query(`DROP DATABASE IF EXISTS \`${name}\``);await admin.promise().end();}
});
test('legacy direct final approval fails before any credit write, including a forged body flag',async()=>{
 const fs=require('fs'),vm=require('vm'),source=fs.readFileSync(require.resolve('../routes/leave'),'utf8');const start=source.indexOf('const transitionLeaveRequest = async');const end=source.indexOf('\nconst ',start+40);const fn=source.slice(start,end);let writes=0;
 const conn={beginTransaction:async()=>{},execute:async(sql)=>{if(sql.startsWith('SELECT'))return [[{id:1,status:1,employeeNumber:'E'}]];writes++;throw Error('Credit write forbidden');},rollback:async()=>{},release:()=>{}};
 const context={leaveWorkflow:{ensure:async()=>{}},getPromiseConnection:async()=>conn,LeaveRuleError:class extends Error{constructor(status,code,message){super(message);this.status=status;}},employeeNumbersMatch:()=>false};vm.createContext(context);vm.runInContext(fn+'\nthis.transition=transitionLeaveRequest;',context);
 await assert.rejects(context.transition({req:{user:{employeeNumber:'HR'},body:{leavePresidentDecision:{requestId:1,version:1}}},requestId:1,newStatus:2,actorEmployeeNumber:'HR',isAdmin:true}),e=>e.status===403);assert.equal(writes,0);
});
