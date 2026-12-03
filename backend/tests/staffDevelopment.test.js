process.env.JWT_SECRET||='test-only-secret-at-least-thirty-two-characters';require('dotenv').config({quiet:true});
const test=require('node:test'),assert=require('node:assert/strict'),mysql=require('mysql2'),crypto=require('crypto');
const {createStaffDevelopment,datesBetween,officialTime,scheduleFor}=require('../services/staffDevelopment');const {createProspectiveDailyGuard}=require('../services/mobileDailyGuard');
test('SO schedule rules validate dates/times and use the latest applicable weekday schedule',()=>{
 assert.equal(datesBetween('2026-10-26','2026-10-27').length,2);assert.throws(()=>datesBetween('2026-02-30','2026-03-01'));assert.equal(officialTime('13:00').text,'01:00:00 PM');assert.equal(officialTime('08:00 AM').text,'08:00:00 AM');assert.equal(officialTime('00:00:00 AM'),null);
 const row={id:1,day:'Monday',startDate:'2026-10-01',endDate:'2026-10-31',officialTimeIN:'08:00 AM',officialBreaktimeIN:'12:00 PM',officialBreaktimeOUT:'01:00 PM',officialTimeOUT:'05:00 PM'};
 assert.equal(scheduleFor([row],'2026-10-27').skip,'No official schedule');assert.equal(scheduleFor([row,{...row,id:2,officialTimeIN:'09:00 AM'}],'2026-10-26').times.timeIN,'09:00:00 AM');assert.throws(()=>scheduleFor([{...row,officialBreaktimeOUT:null}],'2026-10-26'));assert.throws(()=>scheduleFor([{...row,officialTimeOUT:'07:00 AM'}],'2026-10-26'));
});
test('isolated SO workflow: department scope, President authority, atomic official-time overwrite, audit, conflicts and no leave deductions',{skip:process.env.HRIS_CLOCK_INTEGRATION!=='1'},async()=>{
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
 await q("INSERT INTO users VALUES('R','Active','staff')");
 await q("INSERT INTO staff_development_reviewer(department_code,employee_number,assigned_by) VALUES('D1','R','TEST'),('D2','R','TEST')");
 const submitOriginal=service.submit.bind(service);service.submit=async(actor,body)=>{const result=await submitOriginal(actor,body);const [request]=await q('SELECT status FROM staff_development_request WHERE id=?',[result.id]);if(request.status==='reviewer_pending')await service.reviewerDecision('R',result.id,{decision:'approve',remarks:'Test first-stage approval'});return result;};
 assert.equal((await service.context('P')).isPresident,true);assert.equal((await service.context('ADMIN')).isPresident,false);assert.equal((await service.context('M')).isManager,true);assert.deepEqual((await service.employees('M')).map(e=>e.employeeNumber),['A','B','M']);assert.deepEqual((await service.employees('X')).map(e=>e.employeeNumber),['X']);
 const pdfService=require('../services/leaveFormPdf');let invitationPdf;try{const {createCanvas}=require('@napi-rs/canvas'),canvas=createCanvas(600,600),ctx=canvas.getContext('2d'),image=ctx.createImageData(600,600),noise=require('crypto').randomBytes(image.data.length);image.data.set(noise);for(let i=3;i<image.data.length;i+=4)image.data[i]=255;ctx.putImageData(image,0,0);invitationPdf=await pdfService.renderHtmlPdf(`<html><body><h1>Training Title: Digital Safety Workshop</h1><p>Venue: Google Meet</p><img width="400" src="data:image/png;base64,${canvas.toBuffer('image/png').toString('base64')}"/></body></html>`);assert.ok(invitationPdf.length>1024*1024);} finally{await pdfService.closeLeaveBrowser();}
 // Active employees may now upload invitations for solo SO filing.
 const invitation=await service.uploadInvitation('M',{originalname:'../../training.pdf',buffer:invitationPdf});assert.equal(invitation.filename,'training.pdf');assert.ok((await q('SELECT COUNT(*) n FROM staff_development_invitation_chunk WHERE invitation_id=?',[invitation.invitationId]))[0].n>1);assert.match(invitation.purpose,/Digital Safety Workshop/);
 await q('ALTER TABLE person_table ADD COLUMN middleName VARCHAR(50), ADD COLUMN nameExtension VARCHAR(10)');
 const body={employees:['A','B'],startDate:'2026-10-26',endDate:'2026-10-27',purpose:'Staff development training',requestKey:'synthetic-request-key-0001'};
 await assert.rejects(service.preview('M',{...body,employees:['X']}),e=>e.status===403);await assert.rejects(service.submit('A',body),e=>e.status===403);await assert.rejects(service.submit('M',{...body,status:'approved'}),e=>e.status===400);
 await assert.rejects(service.preview('M',{...body,invitationId:'00000000-0000-0000-0000-000000000000'}),e=>e.status===403);
 const countBeforeDraft=(await q('SELECT COUNT(*) n FROM staff_development_request'))[0].n;const draftLetter=await service.draftDocument('M',{...body,employees:['M','A'],invitationId:invitation.invitationId});assert.equal(draftLetter.status,'draft');assert.equal(draftLetter.employees.length,2);assert.equal(draftLetter.invitationFilename,'training.pdf');assert.equal((await q('SELECT COUNT(*) n FROM staff_development_request'))[0].n,countBeforeDraft);await assert.rejects(service.draftDocument('X',body),e=>e.status===403);await assert.rejects(service.draftDocument('M',{...body,employees:['X']}),e=>e.status===403);
 const selfPreview=await service.preview('M',{...body,employees:['M','A']});assert.equal(selfPreview.items.length,4);assert.equal(selfPreview.employees.find(e=>e.employeeNumber==='M').departmentCode,'D1');
 // The requester has no own department assignment, but remains eligible through their manager assignment.
 const selfRequest=await service.submit('M',{...body,employees:['M'],invitationId:invitation.invitationId,requestKey:'synthetic-self-request-key'});
 const requestDocument=await service.requestDocument('M',selfRequest.id);assert.equal(requestDocument.invitationFilename,'training.pdf');assert.equal(requestDocument.employees[0].employeeNumber,'M');assert.deepEqual((await service.invitation('P',selfRequest.id)).pdf,invitationPdf);await assert.rejects(service.invitation('X',selfRequest.id),e=>e.status===403);
 const selfDetail=await service.detail('P',selfRequest.id);await assert.rejects(service.decide('M',selfRequest.id,{decision:'approve',remarks:'Reviewed self inclusion',reviewHash:selfDetail.review.reviewHash}),e=>e.status===403);
 await service.decide('P',selfRequest.id,{decision:'approve',remarks:'Reviewed self inclusion',reviewHash:selfDetail.review.reviewHash});
 await service.decide('ADMIN',selfRequest.id,{decision:'approve',remarks:'Verified',reviewHash:(await service.detail('ADMIN',selfRequest.id)).review.reviewHash,hardcopiesReceived:true,documents:'All hard-copy documents received'},true);
 assert.equal((await q("SELECT COUNT(*) n FROM attendancerecord WHERE personID='M'"))[0].n,2);
 // Keep original attendance-count assertions independent of the self-only case.
 await q('DELETE FROM staff_development_fill WHERE request_id=?',[selfRequest.id]);await q("DELETE FROM attendancerecord WHERE personID='M'");
 const preview=await service.preview('M',body);assert.equal(preview.items.length,4);assert.equal((await q('SELECT COUNT(*) n FROM attendancerecord'))[0].n,1);
 const request=await service.submit('M',body);assert.equal((await service.submit('M',body)).id,request.id);await assert.rejects(service.submit('M',{...body,purpose:'Changed payload'}),/different details/);
 await assert.rejects(service.requestDocument('A',request.id),e=>e.status===403);assert.equal((await service.detail('A',request.id)).canDownloadRequest,false);
 const review=await service.detail('P',request.id),decision={decision:'approve',remarks:'Approved',reviewHash:review.review.reviewHash};assert.equal(review.request.status,'pending');assert.equal((await q('SELECT COUNT(*) n FROM staff_development_fill'))[0].n,0);
 await assert.rejects(service.decide('ADMIN',request.id,decision),e=>e.status===403);await assert.rejects(service.detail('X',request.id),e=>e.status===403);assert.equal((await service.detail('A',request.id)).request.employees.length,1);
 await q("UPDATE officialtime SET officialTimeIN='06:30 AM' WHERE employeeID='A'");await assert.rejects(service.decide('P',request.id,decision),/changed since review/);assert.equal((await q('SELECT COUNT(*) n FROM staff_development_fill'))[0].n,0);
 decision.reviewHash=(await service.detail('P',request.id)).review.reviewHash;
 const outcomes=await Promise.allSettled([service.decide('P',request.id,decision),service.decide('P',request.id,decision)]);assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
 await service.decide('ADMIN',request.id,{...decision,hardcopiesReceived:true,documents:'All hard-copy documents received'},true);
 const saved=await q("SELECT * FROM attendancerecord WHERE personID='A' AND date='2026-10-26'");assert.equal(saved.length,1);assert.equal(saved[0].timeIN,'06:30:00 AM');assert.equal(saved[0].breaktimeIN,'11:00:00 AM');assert.equal(saved[0].breaktimeOUT,'12:00:00 PM');assert.equal(saved[0].timeOUT,'04:00:00 PM');assert.equal(saved[0].remarks,'original');assert.equal(saved[0].manually_modified,1);assert.equal(saved[0].mobile_clock_managed,1);
 const [audit]=await q("SELECT before_json FROM staff_development_fill WHERE employee_number='A' AND attendance_date='2026-10-26'");assert.equal(JSON.parse(audit.before_json).timeIN,'08:30:00 AM');assert.equal((await q('SELECT COUNT(*) n FROM staff_development_fill'))[0].n,4);assert.equal((await service.detail('A',request.id)).fills.length,2);
 assert.equal(Number((await q('SELECT remaining_hours FROM leave_assignment'))[0].remaining_hours),80);assert.equal((await q('SELECT COUNT(*) n FROM leave_credit_usage'))[0].n,1);
 // Weekends without official work are explicit skipped dates.
 const weekend=await service.preview('M',{...body,startDate:'2026-10-26',endDate:'2026-11-01'});assert.equal(weekend.items.length,6);assert.equal(weekend.skipped.length,8);
 // One conflicting employee rolls back every attendance write in a new approval.
 const second=await service.submit('M',{...body,startDate:'2026-10-28',endDate:'2026-10-28',requestKey:'synthetic-request-key-0002'});const secondDecision={decision:'approve',remarks:'',reviewHash:(await service.detail('P',second.id)).review.reviewHash};
 await service.decide('P',second.id,secondDecision);
 await q("INSERT INTO leave_request(employeeNumber,leave_date,status) VALUES('B','2026-10-28',2)");await assert.rejects(service.decide('ADMIN',second.id,{...secondDecision,hardcopiesReceived:true,documents:'All hard-copy documents received'},true),/pending or approved leave/);assert.equal((await q("SELECT COUNT(*) n FROM attendancerecord WHERE date='2026-10-28'"))[0].n,0);await q('DELETE FROM leave_request');
 await q("INSERT INTO payroll_processing(employeeNumber,startDate,endDate) VALUES('B','2026-10-01','2026-10-31')");await assert.rejects(service.decide('ADMIN',second.id,{...secondDecision,hardcopiesReceived:true,documents:'All hard-copy documents received'},true),/payroll/);await q('DELETE FROM payroll_processing');
 await q('UPDATE supervisor_assignment SET status=1');await assert.rejects(service.decide('ADMIN',second.id,{...secondDecision,hardcopiesReceived:true,documents:'All hard-copy documents received'},true),e=>e.status===403);await q('UPDATE supervisor_assignment SET status=0');
 const denied=await service.decide('P',second.id,{decision:'deny',remarks:'Not approved'});assert.equal(denied.status,'denied');assert.equal((await q("SELECT COUNT(*) n FROM attendancerecord WHERE date='2026-10-28'"))[0].n,0);
 await q("INSERT INTO attendancerecord(personID,date,Day) VALUES('B','2026-10-05','Monday'),('B','2026-10-05','Monday')");
 const third=await service.submit('M',{...body,startDate:'2026-10-05',endDate:'2026-10-05',requestKey:'synthetic-request-key-0003'});
 const thirdDecision={decision:'approve',remarks:'',reviewHash:(await service.detail('P',third.id)).review.reviewHash};
 await assert.rejects(service.decide('P',third.id,{...thirdDecision,times:{timeIN:'forged'}}),e=>e.status===400);
 await service.decide('P',third.id,thirdDecision);
 await assert.rejects(service.decide('ADMIN',third.id,{...thirdDecision,hardcopiesReceived:true,documents:'All hard-copy documents received'},true),/duplicate attendance/);
 assert.equal((await q("SELECT COUNT(*) n FROM attendancerecord WHERE personID='A' AND date='2026-10-05'"))[0].n,0);
 assert.equal((await q('SELECT COUNT(*) n FROM staff_development_fill WHERE request_id=?',[third.id]))[0].n,0);
 assert.equal((await service.detail('P',third.id)).request.status,'preapproved');
 await q('UPDATE staff_development_approver SET enabled=0');await assert.rejects(service.decide('P',third.id,thirdDecision),e=>e.status===403);await q('UPDATE staff_development_approver SET enabled=1');
 assert.equal((await q('SELECT COUNT(*) n FROM staff_development_request'))[0].n,4);
 // Cross-office sub-department lifecycle and new SO signatory scope.
 const org=require('../services/organizationUnits').createOrganizationUnits({pool});await org.ensure();
 await q("INSERT INTO users VALUES('SA','Active','superadmin'),('N','Active','staff'),('H','Active','staff')");
 await q("INSERT INTO person_table(agencyEmployeeNum,firstName,lastName) VALUES('N','Test','MIS Manager'),('H','Test','Program Chair')");
 await q("INSERT INTO department_table VALUES('D2','Management Information Services','office')");
 await q("INSERT INTO department_assignment VALUES('N','D2'),('H','D2')");
 await q("INSERT INTO supervisor_assignment VALUES(2,'N','D2','Manager',0)");
 await q("ALTER TABLE supervisor_assignment ADD COLUMN start VARCHAR(40),ADD COLUMN end VARCHAR(40)");await q("UPDATE supervisor_assignment SET start='2000-01-01 08:00 AM',end='2099-12-31 05:00 PM' WHERE id=2");
 await assert.rejects(q("INSERT INTO department_assignment VALUES('A','D2')"),/already has a main department/);
 const unit=await org.create('N',{parentCode:'D2',code:'SYS',name:'Systems Unit',headEmployee:'H',headTitle:'Program Chair'});assert.equal(unit.status,'pending');
 assert.equal((await org.access('H')).mode,'employee');await assert.rejects(org.decide('ADMIN',unit.id,{decision:'approve'}),e=>e.status===403);await assert.rejects(org.assign('ADMIN',{employee:'A',subdepartmentId:unit.id}),/approved active/);
 await org.decide('SA',unit.id,{decision:'approve'});assert.equal((await org.access('H')).mode,'head');
 await assert.rejects(org.assign('N',{employee:'A',subdepartmentId:unit.id}),e=>e.status===403);
 await org.assign('ADMIN',{employee:'A',subdepartmentId:unit.id,designation:'System Analyst'});
 assert.ok((await service.employees('N')).some(e=>e.employeeNumber==='A'));assert.deepEqual((await service.employees('H')).map(e=>e.employeeNumber),['A','H']);assert.deepEqual((await service.employees('A')).map(e=>e.employeeNumber),['A']);
 const choices=await org.choices('A');assert.ok(choices.notedBy.some(c=>c.employee==='M'));assert.ok(choices.notedBy.some(c=>c.employee==='N'));assert.ok(choices.notedBy.some(c=>c.employee==='H'));
 const solo={employees:['A'],startDate:'2026-11-02',endDate:'2026-11-02',purpose:'Cross office development workshop',notedByKey:'manager:2'};
 const soloDraft=await service.draftDocument('A',solo);assert.equal(soloDraft.departments,'Management Information Services');assert.equal(soloDraft.requesterRole,'System Analyst');assert.equal(soloDraft.notedBy.employee,'N');await assert.rejects(service.preview('A',{...solo,employees:['A','B']}),e=>e.status===403);
 const headDraft=await service.draftDocument('H',solo);assert.equal(headDraft.requesterRole,'Program Chair');assert.equal(headDraft.notedBy.employee,'N');
 const managerDraft=await service.draftDocument('N',{...solo,notedByKey:undefined});assert.equal(managerDraft.notedBy,null);const staleNoted=await service.draftDocument('N',{...solo,notedByKey:'manager:1'});assert.equal(staleNoted.notedBy,null);assert.equal(staleNoted.requesterRole,'Manager');assert.equal(managerDraft.departments,'Management Information Services');
 const letterEdits={subject:'Request to attend the updated workshop',salutation:'Dear Dr. Mamaradlo:',body:'I request authorization for the selected employees to attend.\n\nThese are my revised training details, replacing the generated wording.',closing:'Respectfully submitted,'};
 const editedDraft=await service.draftDocument('A',{...solo,letterEdits});assert.deepEqual(editedDraft.letterEdits,letterEdits);await assert.rejects(service.draftDocument('A',{...solo,letterEdits:{...letterEdits,notedBy:'FORGED'}}),e=>e.status===400);await assert.rejects(service.preview('A',{...solo,letterEdits:{...letterEdits,body:''}}),e=>e.status===400);
 const savedSolo=await service.submit('A',{...solo,letterEdits,requestKey:'synthetic-solo-subdepartment'});const soloPdf=await service.requestDocument('A',savedSolo.id);assert.equal(soloPdf.notedBy.employee,'N');assert.equal(soloPdf.requesterRole,'System Analyst');assert.deepEqual(soloPdf.letterEdits,letterEdits);
 const soloReview=(await service.detail('P',savedSolo.id)).review;await assert.rejects(service.decide('H',savedSolo.id,{decision:'approve',remarks:'',reviewHash:soloReview.reviewHash}),e=>e.status===403);await service.decide('P',savedSolo.id,{decision:'approve',remarks:'Approved solo SO',reviewHash:soloReview.reviewHash});await service.decide('ADMIN',savedSolo.id,{decision:'approve',remarks:'Verified',reviewHash:(await service.detail('ADMIN',savedSolo.id)).review.reviewHash,hardcopiesReceived:true,documents:'All hard-copy documents received'},true);assert.equal((await q("SELECT COUNT(*) n FROM attendancerecord WHERE personID='A' AND date='2026-11-02'"))[0].n,1);assert.equal(Number((await q('SELECT remaining_hours FROM leave_assignment'))[0].remaining_hours),80);
 const unit2=await org.create('N',{parentCode:'D2',code:'OTHER',name:'Other Unit',headTitle:'Head'});await org.decide('SA',unit2.id,{decision:'approve'});await assert.rejects(org.assign('ADMIN',{employee:'A',subdepartmentId:unit2.id}),/already has a sub-department/);await assert.rejects(org.remove('ADMIN','H'),/replacement head/);
 await org.remove('ADMIN','A');assert.equal((await service.employees('N')).some(e=>e.employeeNumber==='A'),false);await assert.rejects(service.draftDocument('A',solo),/Select a current related/);

 }finally{if(pool)await pool.promise().end();await admin.promise().query(`DROP DATABASE IF EXISTS \`${name}\``);await admin.promise().end();}
});
