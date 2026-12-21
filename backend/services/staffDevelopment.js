const db=require('../db'),fs=require('fs/promises'),path=require('path'),crypto=require('crypto');
const {isBlockedStatus,isAdminRole}=require('../middleware/auth');
const {empMatchSql,bindEmpMatchParams}=require('../utils/supervisorPageAccess');
const {lockAttendanceDay,unlockAttendanceDay}=require('./attendanceDayLock');
const {ensureMobileClockSchema}=require('./mobileClockSaving');
const {createProspectiveDailyGuard}=require('./mobileDailyGuard');
const fail=(message,status=409)=>Object.assign(new Error(message),{status});
const fields=['timeIN','breaktimeIN','breaktimeOUT','timeOUT'];
function datesBetween(start,end){
 const valid=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 if(!valid(start)||!valid(end)||start>end||(Date.parse(end)-Date.parse(start))/86400000>365)throw fail('Choose a valid date range of up to 366 days.',400);
 const dates=[];for(let d=Date.parse(start);d<=Date.parse(end);d+=86400000)dates.push(new Date(d).toISOString().slice(0,10));return dates;
}
function officialTime(value){
 const s=String(value||'').trim();if(!s||/^0{1,2}:00(?::00)?\s*(AM)?$/i.test(s))return null;
 let m=s.match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*(AM|PM)$/i),hour;
 if(m){hour=Number(m[1]);if(hour<1||hour>12)throw fail('An official schedule contains an invalid time. Ask HR to correct it.');hour=hour%12+(m[4].toUpperCase()==='PM'?12:0);}
 else {m=s.match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/);if(!m||Number(m[1])>23)throw fail('An official schedule contains an invalid time. Ask HR to correct it.');hour=Number(m[1]);}
 const seconds=hour*3600+Number(m[2])*60+Number(m[3]||0);return {seconds,text:`${String(hour%12||12).padStart(2,'0')}:${m[2]}:${m[3]||'00'} ${hour>=12?'PM':'AM'}`};
}
function scheduleFor(rows,date){
 const day=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(date+'T00:00:00Z').getUTCDay()];
 const row=rows.filter(r=>String(r.day).trim().toLowerCase()===day.toLowerCase()&&String(r.startDate).slice(0,10)<=date&&String(r.endDate).slice(0,10)>=date).sort((a,b)=>Number(b.id)-Number(a.id))[0];
 if(!row)return {skip:'No official schedule',day};
 const times=[row.officialTimeIN,row.officialBreaktimeIN,row.officialBreaktimeOUT,row.officialTimeOUT].map(officialTime);
 if(!times[0]&&!times[3]&&!times[1]&&!times[2])return {skip:'No scheduled work',day};
 if(!times[0]||!times[3]||Boolean(times[1])!==Boolean(times[2]))throw fail(`Official schedule is incomplete for ${date}. Ask HR to correct it.`);
 const present=times.filter(Boolean);if(present.some((t,i)=>i&&t.seconds<present[i-1].seconds))throw fail(`Official times are out of order on ${date}. Ask HR to correct the schedule.`);
 return {day,officialtimeId:Number(row.id),times:Object.fromEntries(fields.map((f,i)=>[f,times[i]?.text||null])),breaksConfigured:!!times[1]};
}
function createStaffDevelopment({pool=db,ensureAttendance=ensureMobileClockSchema,ensureDaily=createProspectiveDailyGuard({pool}),seedPresident='20131150'}={}){
 const org=require('./organizationUnits').createOrganizationUnits({pool});
 let schema;
 const q=async(sql,args=[],connection)=>(await (connection||pool.promise()).query(sql,args))[0];
 const ensure=()=>schema||(schema=(async()=>{await org.ensure();for(const sql of (await fs.readFile(path.join(__dirname,'../migrations/create_staff_development_order.sql'),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await q(sql);if(seedPresident)await q("INSERT IGNORE INTO staff_development_approver(id,employee_number) SELECT 1,employeeNumber FROM users WHERE employeeNumber=?",[seedPresident]);})().catch(e=>{schema=null;throw e;}));
 const active=async(employee,c)=>{const rows=await q('SELECT employeeNumber,status FROM users WHERE employeeNumber=?'+(c?' LOCK IN SHARE MODE':''),[employee],c);if(rows.length!==1||isBlockedStatus(rows[0].status))throw fail('An active employee account is required.',403);};
 const departments=async(employee,c)=>q(`SELECT departmentCode,role FROM supervisor_assignment sa WHERE ${empMatchSql('sa.supervisorEmployeeNumber')} AND sa.status=0${c?' LOCK IN SHARE MODE':''}`,bindEmpMatchParams(employee),c);
 const president=async(employee,c)=>{await active(employee,c);const rows=await q('SELECT employee_number FROM staff_development_approver WHERE id=1 AND enabled=1'+(c?' LOCK IN SHARE MODE':''),[],c);return rows[0]?.employee_number===employee;};
 const hr=async(actor,c)=>{const rows=await q('SELECT role,status FROM users WHERE employeeNumber=?'+(c?' LOCK IN SHARE MODE':''),[actor],c);return rows.length===1&&isAdminRole(rows[0].role)&&!isBlockedStatus(rows[0].status);};
 // Technical staff hold the highest role, equal to superadmin (see middleware/auth.js).
 const isSuperRole=role=>['superadmin','technical'].includes(String(role||'').toLowerCase());
 const isSuper=async(actor)=>{const rows=await q('SELECT role,status FROM users WHERE employeeNumber=?',[actor]);return rows.length===1&&isSuperRole(rows[0].role)&&!isBlockedStatus(rows[0].status);};
 const assigned=async(actor,office,c)=>{const rows=await q('SELECT a.* FROM staff_development_reviewer a JOIN users u ON u.employeeNumber=a.employee_number WHERE a.department_code=?'+(c?' LOCK IN SHARE MODE':''),[office],c);const a=rows[0];if(!a)throw fail('Superadmin must assign a VP/Manager SO reviewer for this office before filing.');await active(a.employee_number,c);if(a.employee_number===actor)throw fail('The requester cannot pre-approve their own SO. Ask Superadmin to assign another reviewer.');return a;};
 const scopedEmployees=(manager,employees,c)=>org.soEmployees(manager,employees,c);
 function validate(body){
  if(!body||Array.isArray(body)||Object.keys(body).some(k=>!['employees','startDate','endDate','purpose','requestKey','invitationId','officeCode','notedByKey','letterEdits'].includes(k)))throw fail('Send employees, date range and purpose only.',400);
  datesBetween(body.startDate,body.endDate);
  if(!Array.isArray(body.employees)||!body.employees.length||body.employees.length>100||body.employees.some(e=>typeof e!=='string'||!e.trim()||e.length>64))throw fail('Select between 1 and 100 employees.',400);
  if(typeof body.purpose!=='string'||body.purpose.trim().length<5||body.purpose.length>1000)throw fail('Enter the SO purpose (5 to 1,000 characters).',400);
  if(body.invitationId!=null&&!/^[0-9a-f-]{36}$/.test(body.invitationId))throw fail('Invalid invitation. Upload it again.',400);
  for(const k of ['officeCode','notedByKey'])if(body[k]!=null&&(typeof body[k]!=='string'||body[k].length>100))throw fail('Invalid office or signatory selection.',400);
  let letterEdits;
  if(body.letterEdits!=null){const e=body.letterEdits,limits={subject:200,salutation:150,body:10000,closing:150};if(typeof e!=='object'||Array.isArray(e)||Object.keys(e).some(k=>!Object.hasOwn(limits,k))||Object.keys(limits).some(k=>typeof e[k]!=='string'||!e[k].trim()||e[k].length>limits[k]||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(e[k])))throw fail('Complete the letter subject, salutation, body and closing within the length limits.',400);letterEdits=Object.fromEntries(Object.keys(limits).map(k=>[k,e[k].trim()]));}
  return {...(letterEdits?{letterEdits}:{}),...(body.officeCode?{officeCode:body.officeCode}:{}),...(body.notedByKey?{notedByKey:body.notedByKey}:{}),...(body.invitationId?{invitationId:body.invitationId}:{}),employees:[...new Set(body.employees.map(e=>e.trim()))].sort(),startDate:body.startDate,endDate:body.endDate,purpose:body.purpose.trim()};
 }
 const plan=async(manager,input,c)=>{
  await active(manager,c);if(input.invitationId){const invitation=await q('SELECT id FROM staff_development_invitation WHERE id=? AND owner=?',[input.invitationId,manager],c);if(!invitation.length)throw fail('Invitation not found in your account. Upload it again.',403);}
  const employees=await scopedEmployees(manager,input.employees,c);
  const chosen=input.employees.map(id=>employees.find(r=>r.employeeNumber===id));
  if(chosen.some(e=>!e||isBlockedStatus(e.status)))throw fail('Every selected employee must be active and either yourself or under your assigned department.',403);
  const letter=await org.letter(manager,input,c);if(input.letterEdits)letter.textEdits=input.letterEdits;
  const dates=datesBetween(input.startDate,input.endDate),items=[],skipped=[];if(dates.length*chosen.length>5000)throw fail('This range is too large. Split it into smaller SO requests.',400);
  for(const employee of chosen){
   const schedules=await q("SELECT *,DATE_FORMAT(startDate,'%Y-%m-%d') AS startDate,DATE_FORMAT(endDate,'%Y-%m-%d') AS endDate FROM officialtime WHERE employeeID=? AND startDate<=? AND endDate>=? ORDER BY id"+(c?' FOR UPDATE':''),[employee.employeeNumber,input.endDate,input.startDate],c);
   for(const date of dates){const schedule=scheduleFor(schedules,date);if(schedule.skip){skipped.push({employee:employee.employeeNumber,date,reason:schedule.skip});continue;}items.push({employee:employee.employeeNumber,employeeName:employee.employeeName,departmentCode:employee.departmentCode,date,...schedule});}
  }
  if(!items.length)throw fail('No selected employee has a working official schedule in this range. Ask HR to configure official times.');
  if(items.length>1000)throw fail('This order exceeds 1,000 scheduled employee-days. Split it into smaller orders.',400);
  return {input,letter,employees:chosen,items,skipped,reviewHash:crypto.createHash('sha256').update(JSON.stringify({items,skipped,letter})).digest('hex')};
 };
 const list=async actor=>{
  await ensure();await active(actor);const isPresident=await president(actor);
  const rows=await q(`SELECT r.id,r.requester,r.letter_context,(SELECT CONCAT_WS(' ',ap.firstName,ap.lastName) FROM staff_development_employee ae LEFT JOIN person_table ap ON ap.agencyEmployeeNum=ae.employee_number WHERE ae.request_id=r.id ORDER BY ae.employee_number LIMIT 1) attendeeName,CONCAT_WS(' ',p.firstName,p.lastName) requesterName,DATE_FORMAT(r.start_date,'%Y-%m-%d') startDate,DATE_FORMAT(r.end_date,'%Y-%m-%d') endDate,r.purpose,r.status,r.created_at,r.decided_by,r.decision_remarks,r.reviewer_employee,(SELECT COUNT(*) FROM staff_development_employee e WHERE e.request_id=r.id) employeeCount FROM staff_development_request r LEFT JOIN person_table p ON p.agencyEmployeeNum=r.requester WHERE ?=1 OR r.requester=? OR r.reviewer_employee=? OR EXISTS(SELECT 1 FROM staff_development_employee e WHERE e.request_id=r.id AND e.employee_number=?) ORDER BY r.id DESC LIMIT 100`,[(isPresident||await hr(actor))?1:0,actor,actor,actor]);
  return rows.map(({letter_context,...row})=>{let notedByName=null;try{notedByName=JSON.parse(letter_context)?.notedBy?.name||null;}catch{/* older requests have no letter context */}return {...row,notedByName};});
 };
 const detail=async(actor,id,c)=>{
  const rows=await q("SELECT *,DATE_FORMAT(start_date,'%Y-%m-%d') startDate,DATE_FORMAT(end_date,'%Y-%m-%d') endDate FROM staff_development_request WHERE id=?"+(c?' FOR UPDATE':''),[id],c);if(!rows.length)throw fail('SO request not found.',404);
  const r=rows[0],people=await q('SELECT employee_number employeeNumber,department_code departmentCode FROM staff_development_employee WHERE request_id=? ORDER BY employee_number',[id],c);
  if(r.requester!==actor&&r.reviewer_employee!==actor&&!people.some(e=>e.employeeNumber===actor)&&!await president(actor,c)&&!await hr(actor,c))throw fail('You cannot view this SO request.',403);
  return {...r,employees:people};
 };
 return {ensure,
  async assignments(actor){await ensure();if(!await isSuper(actor))throw fail('Superadmin access required.',403);return {departments:await q('SELECT code,description FROM department_table ORDER BY description'),people:await q("SELECT u.employeeNumber,NULLIF(CONCAT_WS(', ',NULLIF(UPPER(TRIM(CONCAT_WS(' ',p.lastName,p.nameExtension))),''),NULLIF(TRIM(p.firstName),''),NULLIF(TRIM(p.middleName),'')),'') name FROM users u LEFT JOIN person_table p ON p.agencyEmployeeNum=u.employeeNumber ORDER BY u.employeeNumber"),assignments:await q('SELECT * FROM staff_development_reviewer')};},
  async assignReviewer(actor,body){await ensure();if(!await isSuper(actor))throw fail('Only Superadmin can assign SO reviewers.',403);if(!body||Object.keys(body).some(k=>!['departmentCode','employeeNumber'].includes(k))||typeof body.departmentCode!=='string'||typeof body.employeeNumber!=='string')throw fail('Select an office and reviewer.',400);await active(body.employeeNumber);const offices=await q('SELECT code FROM department_table WHERE code=?',[body.departmentCode]);if(!offices.length)throw fail('Office not found.',400);const c=await pool.promise().getConnection();try{await c.beginTransaction();const u=await q('SELECT role FROM users WHERE employeeNumber=? FOR UPDATE',[actor],c);if(!isSuperRole(u[0]?.role))throw fail('Superadmin access required.',403);await active(body.employeeNumber,c);await c.query('INSERT INTO staff_development_reviewer(department_code,employee_number,assigned_by) VALUES(?,?,?) ON DUPLICATE KEY UPDATE employee_number=VALUES(employee_number),assigned_by=VALUES(assigned_by),assigned_at=NOW()',[body.departmentCode,body.employeeNumber,actor]);await c.query("UPDATE staff_development_request SET reviewer_employee=? WHERE reviewer_department=? AND status='reviewer_pending' AND requester<>?",[body.employeeNumber,body.departmentCode,body.employeeNumber]);await c.query('INSERT INTO staff_development_assignment_audit(actor,department_code,reviewer) VALUES(?,?,?)',[actor,body.departmentCode,body.employeeNumber]);await c.commit();return {saved:true};}catch(e){await c.rollback();throw e;}finally{c.release();}},
  async reviewerDecision(actor,id,body){await ensure();if(!body||Object.keys(body).some(k=>!['decision','remarks'].includes(k))||!['approve','deny'].includes(body.decision)||typeof body.remarks!=='string'||body.remarks.length>500)throw fail('Invalid reviewer decision.',400);const c=await pool.promise().getConnection();try{await c.beginTransaction();await active(actor,c);const r=await detail(actor,id,c);if(r.status!=='reviewer_pending'||r.reviewer_employee!==actor||r.requester===actor)throw fail('Assigned VP/Manager review access required.',403);const a=await assigned(r.requester,r.reviewer_department,c);if(a.employee_number!==actor)throw fail('The reviewer assignment changed. Contact Superadmin.');await c.query("UPDATE staff_development_request SET status=?,reviewer_approved_by=?,reviewer_approved_at=NOW(),reviewer_remarks=? WHERE id=?",[body.decision==='approve'?'pending':'denied',actor,body.remarks.trim(),id]);await c.commit();return {id,status:body.decision==='approve'?'pending':'denied'};}catch(e){await c.rollback();throw e;}finally{c.release();}},

  async uploadInvitation(actor,file){await ensure();await active(actor);await org.access(actor);
   await q('DELETE i FROM staff_development_invitation i LEFT JOIN staff_development_request r ON r.invitation_id=i.id WHERE r.id IS NULL AND i.created_at<DATE_SUB(NOW(),INTERVAL 1 DAY)');
   const counts=await q('SELECT COUNT(*) n FROM staff_development_invitation WHERE owner=? AND created_at>DATE_SUB(NOW(),INTERVAL 1 DAY)',[actor]);if(counts[0].n>=10)throw fail('Daily invitation upload limit reached. Reuse your uploaded invitation or try tomorrow.',429);
   const extracted=await require('./soInvitation').extractInvitation(file.buffer),draft=require('./soInvitationDraft').draftInvitation(extracted.text),id=crypto.randomUUID();
   const filename=String(file.originalname||'invitation.pdf').split(/[\\/]/).pop().replace(/[^a-zA-Z0-9 ._()-]/g,'_').slice(0,175)||'invitation.pdf';
   const sha256=crypto.createHash('sha256').update(file.buffer).digest('hex');const c=await pool.promise().getConnection();try{await c.beginTransaction();await c.query('INSERT INTO staff_development_invitation(id,owner,filename,sha256,pdf,draft_json) VALUES(?,?,?,?,?,?)',[id,actor,filename,sha256,Buffer.alloc(0),JSON.stringify({...draft,pages:extracted.pages,ocrPages:extracted.ocrPages})]);for(let offset=0,index=0;offset<file.buffer.length;offset+=128*1024,index++)await c.query('INSERT INTO staff_development_invitation_chunk VALUES(?,?,?)',[id,index,file.buffer.subarray(offset,offset+128*1024)]);await c.commit();}catch(e){await c.rollback();throw e;}finally{c.release();}return {invitationId:id,filename,...draft,pages:extracted.pages,ocrPages:extracted.ocrPages};
  },
  async invitation(actor,id){await ensure();await active(actor);const r=await detail(actor,id);if(r.requester!==actor&&r.reviewer_employee!==actor&&!await president(actor)&&!await hr(actor))throw fail('Only the requester and President can download the invitation.',403);const rows=await q('SELECT filename,pdf FROM staff_development_invitation WHERE id=?',[r.invitation_id]);if(!rows.length)throw fail('No invitation is attached to this request.',404);if(!rows[0].pdf.length){const chunks=await q('SELECT data FROM staff_development_invitation_chunk WHERE invitation_id=? ORDER BY chunk_index',[r.invitation_id]);rows[0].pdf=Buffer.concat(chunks.map(c=>c.data));}return rows[0];},
  async requestDocument(actor,id){await ensure();await active(actor);const r=await detail(actor,id);if(r.requester!==actor&&r.reviewer_employee!==actor&&!await president(actor)&&!await hr(actor))throw fail('Only the requester and President can download the full request letter.',403);
   const people=await q("SELECT e.employee_number employeeNumber,CONCAT_WS(' ',p.firstName,p.middleName,p.lastName,p.nameExtension) employeeName,dt.description departmentName FROM staff_development_employee e LEFT JOIN person_table p ON p.agencyEmployeeNum=e.employee_number LEFT JOIN department_table dt ON dt.code=e.department_code WHERE e.request_id=? ORDER BY e.employee_number",[id]);
   const names=await q("SELECT CONCAT_WS(' ',firstName,middleName,lastName,nameExtension) name FROM person_table WHERE agencyEmployeeNum=? LIMIT 1",[r.requester]);const depts=await departments(r.requester);const invitations=r.invitation_id?await q('SELECT filename FROM staff_development_invitation WHERE id=?',[r.invitation_id]):[];
   const letter=r.letter_context?JSON.parse(r.letter_context):null;
   return {...(letter?{letterEdits:letter.textEdits||null,notedBy:letter.notedBy,filingMode:letter.mode}:{}),id:r.id,startDate:r.startDate,endDate:r.endDate,purpose:r.purpose,status:r.status,createdAt:r.created_at,decidedAt:r.decided_at,requesterName:letter?.requesterName||names[0]?.name||r.requester,requesterNumber:r.requester,requesterRole:letter?.requesterRole||[...new Set(depts.map(d=>d.role))].join(' / '),departments:letter?.officeName||[...new Set(people.map(p=>p.departmentName).filter(Boolean))].join(' / '),employees:people,invitationFilename:invitations[0]?.filename||null};
  },
  async context(actor){await ensure();await active(actor);const depts=await departments(actor),access=await org.access(actor);return {isSuperadmin:await isSuper(actor),isManager:access.mode==='manager',isHead:access.mode==='head',canFile:true,isPresident:await president(actor),isHr:await hr(actor),departments:depts,...await org.choices(actor)};},
  async employees(actor){await ensure();await active(actor);const rows=await scopedEmployees(actor);const distinct=new Map();for(const row of rows)if(!isBlockedStatus(row.status)&&!distinct.has(row.employeeNumber))distinct.set(row.employeeNumber,row);return [...distinct.values()];},
  async liveDocument(actor,body){await ensure();await active(actor);
   const text=(v,max)=>typeof v==='string'?v.slice(0,max):'';const input=body||{},noted=input.notedBy;
   const names=await q("SELECT CONCAT_WS(' ',firstName,middleName,lastName,nameExtension) name FROM person_table WHERE agencyEmployeeNum=? LIMIT 1",[actor]);const depts=await departments(actor);
   const employees=(Array.isArray(input.employees)?input.employees:[]).slice(0,100).map(e=>({employeeNumber:text(e?.employeeNumber,64),employeeName:text(e?.employeeName,200),departmentName:text(e?.departmentName,200)}));
   const edits=input.letterEdits&&Object.fromEntries(Object.entries({subject:200,salutation:150,body:10000,closing:150}).filter(([k])=>text(input.letterEdits[k],1)).map(([k,max])=>[k,text(input.letterEdits[k],max)]));
   const filled=employees.length&&input.startDate&&input.endDate&&text(input.purpose,1000).trim();
   return {template:!filled,id:'DRAFT',status:'draft',createdAt:new Date(),employees,startDate:text(input.startDate,10),endDate:text(input.endDate,10),purpose:text(input.purpose,1000).trim(),letterEdits:edits||null,departments:text(input.officeName,200)||'[Requesting office]',requesterNumber:actor,requesterName:names[0]?.name||actor,requesterRole:[...new Set(depts.map(d=>d.role))].join(' / '),invitationFilename:text(input.invitationFilename,175)||null,...(input.managerFiling?{notedBy:null}:{notedBy:noted?{name:text(noted.name,200),title:text(noted.title,200),officeName:text(noted.officeName,200)}:{name:'[Noted by]',title:'[Position]',officeName:'[Office]'}})};
  },
  // Wording may be changed only by the requester, and only before anyone has reviewed the request.
  async saveWording(actor,id,body){await ensure();await active(actor);const limits={subject:200,salutation:150,body:10000,closing:150};
   if(!body||Object.keys(body).some(k=>!Object.hasOwn(limits,k))||Object.entries(limits).some(([k,max])=>typeof body[k]!=='string'||!body[k].trim()||body[k].length>max))throw fail('Complete the subject, salutation, body and closing within their length limits.',400);
   const c=await pool.promise().getConnection();try{await c.beginTransaction();const r=await detail(actor,id,c);
    if(r.requester!==actor)throw fail('Only the requester can edit this letter.',403);
    if(r.status!=='reviewer_pending')throw fail('This request has already been reviewed, so its wording can no longer change.',409);
    const text=Object.fromEntries(Object.keys(limits).map(k=>[k,body[k]]));const parse=v=>v?JSON.parse(v):{};
    await c.query('UPDATE staff_development_request SET letter_context=?,filing_context=? WHERE id=?',[JSON.stringify({...parse(r.letter_context),textEdits:text}),JSON.stringify({...parse(r.filing_context),letterEdits:text}),id]);
    await c.commit();return {id,saved:true};}catch(e){await c.rollback();throw e;}finally{c.release();}
  },
  async draftDocument(actor,body){await ensure();const prepared=await plan(actor,validate(body));
   const names=await q("SELECT CONCAT_WS(' ',firstName,middleName,lastName,nameExtension) name FROM person_table WHERE agencyEmployeeNum=? LIMIT 1",[actor]);const depts=await departments(actor);const invitations=prepared.input.invitationId?await q('SELECT filename FROM staff_development_invitation WHERE id=? AND owner=?',[prepared.input.invitationId,actor]):[];
   return {letterEdits:prepared.letter.textEdits||null,notedBy:prepared.letter.notedBy,filingMode:prepared.letter.mode,id:'DRAFT',status:'draft',createdAt:new Date(),startDate:prepared.input.startDate,endDate:prepared.input.endDate,purpose:prepared.input.purpose,requesterName:prepared.letter.requesterName,requesterNumber:actor,requesterRole:prepared.letter.requesterRole,departments:prepared.letter.officeName,employees:prepared.employees,invitationFilename:invitations[0]?.filename||null};
  },
  async preview(actor,body){await ensure();return plan(actor,validate(body));},
  async submit(actor,body){await ensure();const input=validate(body);if(typeof body.requestKey!=='string'||! /^[a-zA-Z0-9-]{16,64}$/.test(body.requestKey))throw fail('A request key is required. Reopen the SO form.',400);
   const hash=crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');const existing=await q('SELECT id,payload_hash FROM staff_development_request WHERE requester=? AND request_key=?',[actor,body.requestKey]);if(existing.length){if(existing[0].payload_hash!==hash)throw fail('This request key was already used for different details. Reopen the form.');return {id:existing[0].id,reused:true};}
   const prepared=await plan(actor,input);const reviewer=await assigned(actor,prepared.letter.officeCode);const c=await pool.promise().getConnection();try{await c.beginTransaction();const lockedReviewer=await assigned(actor,prepared.letter.officeCode,c);if(lockedReviewer.employee_number!==reviewer.employee_number)throw fail('Reviewer assignment changed. Review and submit again.');const [insert]=await c.query('INSERT INTO staff_development_request(requester,request_key,payload_hash,start_date,end_date,purpose,invitation_id,letter_context,filing_context,status,reviewer_department,reviewer_employee) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',[actor,body.requestKey,hash,input.startDate,input.endDate,input.purpose,input.invitationId||null,JSON.stringify(prepared.letter),JSON.stringify({officeCode:prepared.letter.officeCode,notedByKey:prepared.letter.notedByKey,...(input.letterEdits?{letterEdits:input.letterEdits}:{})}),'reviewer_pending',prepared.letter.officeCode,reviewer.employee_number]);for(const e of prepared.employees)await c.query('INSERT INTO staff_development_employee VALUES(?,?,?)',[insert.insertId,e.employeeNumber,e.departmentCode]);await c.commit();return {id:insert.insertId,status:'reviewer_pending',scheduledDays:prepared.items.length,skippedDays:prepared.skipped.length};}catch(e){await c.rollback();if(e.code==='ER_DUP_ENTRY'){const rows=await q('SELECT id,payload_hash FROM staff_development_request WHERE requester=? AND request_key=?',[actor,body.requestKey]);if(rows[0]?.payload_hash===hash)return {id:rows[0].id,reused:true};}throw e;}finally{c.release();}
  },list,
  async detail(actor,id){await ensure();await active(actor);const request=await detail(actor,id);let review=null;if(['reviewer_pending','pending','preapproved'].includes(request.status)&&(request.requester===actor||request.reviewer_employee===actor||await president(actor)||await hr(actor))){try{review=request.status==='preapproved'&&request.pending_attendance?JSON.parse(request.pending_attendance):await plan(request.requester,{...(request.filing_context?JSON.parse(request.filing_context):{}),employees:request.employees.map(e=>e.employeeNumber),startDate:request.startDate,endDate:request.endDate,purpose:request.purpose});}catch(e){review={error:e.message};}}
   const fills=await q('SELECT employee_number employeeNumber,DATE_FORMAT(attendance_date,\'%Y-%m-%d\') date,officialtime_id officialtimeId,before_json beforeTimes,after_json afterTimes FROM staff_development_fill WHERE request_id=? ORDER BY employee_number,attendance_date',[id]);const canSeeAll=request.requester===actor||request.reviewer_employee===actor||await president(actor)||await hr(actor);const {request_key,payload_hash,pending_attendance,...publicRequest}=request;const delivery=(await q('SELECT state,attempts,external_order_id,document_number,external_status,issued_at,attachment_state,last_error FROM staff_development_delivery WHERE request_id=?',[id]))[0]||null;return {delivery:canSeeAll?delivery:null,canReviewerApprove:request.status==='reviewer_pending'&&request.reviewer_employee===actor,canHrFinalize:await hr(actor)&&request.status==='preapproved'&&request.requester!==actor,canDownloadRequest:canSeeAll,request:{...publicRequest,employees:canSeeAll?request.employees:request.employees.filter(e=>e.employeeNumber===actor)},review,fills:canSeeAll?fills:fills.filter(f=>f.employeeNumber===actor)};
  },
  async decide(actor,id,body,hrFinal=false){
   await ensure();if(!body||Object.keys(body).some(k=>!['decision','remarks','reviewHash',...(hrFinal?['hardcopiesReceived','documents']:[])].includes(k))||!['approve','deny'].includes(body.decision)||typeof body.remarks!=='string'||body.remarks.length>500)throw fail('Choose approve or deny and valid remarks.',400);
   if(hrFinal?!await hr(actor):!await president(actor))throw fail(hrFinal?'HR final approval access required.':'Only the designated President account may decide SO requests.',403);

   await ensureAttendance();await ensureDaily();const c=await pool.promise().getConnection(),locks=[];let requestLock;
   try{
    requestLock='so-request:'+crypto.createHash('sha256').update(String(id)).digest('hex').slice(0,40);const [[lock]]=await c.query('SELECT GET_LOCK(?,5) acquired',[requestLock]);if(Number(lock.acquired)!==1)throw fail('This SO request is being reviewed. Try again.');
    await c.beginTransaction();if(hrFinal?!await hr(actor,c):!await president(actor,c))throw fail('Approval authority changed. Refresh the request.',403);
    const request=await detail(actor,id,c);if(!(request.status===(hrFinal?'preapproved':'pending')||(!hrFinal&&body.decision==='deny'&&request.status==='preapproved')))throw fail('This SO request already has a decision. Refresh the list.');
    if(hrFinal&&request.requester===actor)throw fail('HR cannot finalize their own SO request.',403);
    if(body.decision==='deny'){await c.query("UPDATE staff_development_request SET status='denied',decided_by=?,decided_at=NOW(),decision_remarks=? WHERE id=?",[actor,body.remarks.trim(),id]);await c.commit();return {id,status:'denied',filled:0};}
    if(!hrFinal&&(typeof body.reviewHash!=='string'||! /^[a-f0-9]{64}$/.test(body.reviewHash)))throw fail('Review the latest official times before approving.',400);
    const input={...(request.filing_context?JSON.parse(request.filing_context):{}),employees:request.employees.map(e=>e.employeeNumber),startDate:request.startDate,endDate:request.endDate,purpose:request.purpose};
    // Plan under a current read; the final plan is reloaded after employee/day locks.
    const proposed=await plan(request.requester,input,c);
    if(hrFinal&&request.pending_attendance&&JSON.parse(request.pending_attendance).reviewHash!==proposed.reviewHash)throw fail('Official times or assignments changed after President pre-approval. This SO must be denied and refiled for review.');
    if(!hrFinal){
     if(body.reviewHash!==proposed.reviewHash)throw fail('Official schedules changed since review. Reload the request before approving.');
     await c.query("UPDATE staff_development_request SET status='preapproved',preapproved_by=?,preapproved_at=NOW(),preapproval_remarks=?,pending_attendance=? WHERE id=?",[actor,body.remarks.trim(),JSON.stringify({items:proposed.items,skipped:proposed.skipped,reviewHash:proposed.reviewHash}),id]);
     await require('./soEdocs').enqueue(c,request,proposed,actor,body.remarks.trim());
     await c.commit();return {id,status:'preapproved',filled:0};
    }
    for(const item of proposed.items.sort((a,b)=>(a.employee+a.date).localeCompare(b.employee+b.date)))locks.push(await lockAttendanceDay(c,item.employee,item.date));
    for(const employee of proposed.employees){
     const [accounts]=await c.query('SELECT status FROM users WHERE employeeNumber=? FOR UPDATE',[employee.employeeNumber]);if(!accounts.length||isBlockedStatus(accounts[0].status))throw fail('A selected employee is no longer active.');
     const [leaves]=await c.query('SELECT id FROM leave_request WHERE employeeNumber=? AND leave_date BETWEEN ? AND ? AND status IN (0,1,2) FOR UPDATE',[employee.employeeNumber,input.startDate,input.endDate]);if(leaves.length)throw fail(`Employee ${employee.employeeNumber} has pending or approved leave in this range. HR must resolve it before SO approval.`);
     const [payroll]=await c.query('SELECT id FROM payroll_processing WHERE TRIM(CAST(employeeNumber AS CHAR)) IN (?,?) AND LEFT(startDate,10)<=? AND LEFT(endDate,10)>=? FOR UPDATE',[employee.employeeNumber,employee.employeeNumber.replace(/^0+/,''),input.endDate,input.startDate]);if(payroll.length)throw fail(`Employee ${employee.employeeNumber} has payroll processing in this range. HR must resolve the payroll lock first.`);
    }
    const final=await plan(request.requester,input,c);if(JSON.stringify(final.items)!==JSON.stringify(proposed.items))throw fail('Official schedules changed during approval. Review the request again.');
    if((!hrFinal||!request.pending_attendance)&&body.reviewHash!==final.reviewHash)throw fail('Official schedules changed since review. Reload the request before approving.');
    for(const item of final.items){
     const [existing]=await c.query('SELECT * FROM attendancerecord WHERE personID=? AND date=? FOR UPDATE',[item.employee,item.date]);if(existing.length>1)throw fail(`Employee ${item.employee} has duplicate attendance on ${item.date}. HR must reconcile it first.`);
     const row=existing[0]||null;if(row?.leave_fill)throw fail('An attendance row has leave-fill evidence. HR must resolve it before applying SO.');
     const before=row?Object.fromEntries(['id',...fields,'remarks','manually_modified','modified_at','modified_by','mobile_clock_managed','autofill_remarks'].map(f=>[f,row[f]??null])):null;
     let attendanceId=row?.id;const values=fields.map(f=>item.times[f]);
     if(row)await c.query("UPDATE attendancerecord SET timeIN=?,breaktimeIN=?,breaktimeOUT=?,timeOUT=?,manually_modified=1,modified_at=NOW(),modified_by=?,mobile_clock_managed=1,autofill_remarks=CONCAT_WS('\n',NULLIF(autofill_remarks,''),?) WHERE id=?",[...values,actor,'Staff Development Order #'+id+' - HR final approved after hard-copy verification',attendanceId]);
     else {const [saved]=await c.query('INSERT INTO attendancerecord(personID,date,Day,timeIN,breaktimeIN,breaktimeOUT,timeOUT,manually_modified,modified_at,modified_by,mobile_clock_managed,autofill_remarks) VALUES(?,?,?,?,?,?,?,1,NOW(),?,1,?)',[item.employee,item.date,item.day,...values,actor,'Staff Development Order #'+id+' - HR final approved after hard-copy verification']);attendanceId=saved.insertId;}
     await c.query('INSERT INTO staff_development_fill(request_id,employee_number,attendance_date,attendance_id,officialtime_id,before_json,after_json,approved_by) VALUES(?,?,?,?,?,?,?,?)',[id,item.employee,item.date,attendanceId,item.officialtimeId,JSON.stringify(before),JSON.stringify(item.times),actor]);
    }
    await c.query("UPDATE staff_development_request SET status='approved',decided_by=?,decided_at=NOW(),decision_remarks=?,hr_final_by=?,hr_final_at=NOW(),hardcopy_receipt=? WHERE id=?",[actor,body.remarks.trim(),actor,JSON.stringify({allEmployees:true,confirmedByFinalApproval:true}),id]);await c.commit();return {id,status:'approved',filled:final.items.length,skipped:final.skipped.length};
   }catch(e){await c.rollback();throw e;}finally{for(const lock of locks.reverse())await unlockAttendanceDay(c,lock).catch(()=>{});if(requestLock)await c.query('SELECT RELEASE_LOCK(?)',[requestLock]).catch(()=>{});c.release();}
  },
 };
}
module.exports={createStaffDevelopment,datesBetween,officialTime,scheduleFor};

