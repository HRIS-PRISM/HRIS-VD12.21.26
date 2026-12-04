process.env.JWT_SECRET||='test-only-secret-at-least-thirty-two-characters';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {createMobileAttendanceRouter}=require('../routes/mobileAttendance');
test('attendance API uses session identity, rejects face-success overrides and requires GPS with the video',async()=>{
 const app=express();app.use(express.json());let issued=0,submitted=0;
 const fix={latitude:14.6,longitude:121,accuracy:5,timestamp:Date.now(),mocked:false};
 app.use(createMobileAttendanceRouter({authenticateToken:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={employeeNumber:'SELF'};next();},service:{issue:async(emp,binding,action,location)=>{assert.equal(emp,'SELF');assert.equal(binding.length,64);assert.equal(action,'timeIN');assert.deepEqual(location,fix);issued++;return {challengeId:'00000000-0000-0000-0000-000000000000'};},submit:async(emp,binding,id,file,location)=>{assert.equal(emp,'SELF');assert.equal(file.mimetype,'video/mp4');assert.deepEqual(location,fix);submitted++;return {attendanceRecorded:true};}}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}/api/me/clock/attendance`;
 const send=(body,query='')=>fetch(base+'/challenge'+query,{method:'POST',headers:{authorization:'Bearer TEST','content-type':'application/json'},body:JSON.stringify(body)});
 try{
  assert.equal((await fetch(base+'/challenge',{method:'POST'})).status,401);
  assert.equal((await send({action:'timeIN',fix,faceMatched:true})).status,400);
  assert.equal((await send({action:'timeIN',fix},'?employee=OTHER')).status,400);
  assert.equal((await send({action:'timeIN',fix:{...fix,mocked:'false'}})).status,400);
  assert.equal((await send({action:'timeIN',fix})).status,200);assert.equal(issued,1);
  const form=extra=>{const f=new FormData();f.append('challengeId','00000000-0000-0000-0000-000000000000');f.append('fix',JSON.stringify(fix));f.append('clip',new Blob([Buffer.alloc(2048)],{type:'video/mp4'}),'scan.mp4');if(extra)f.append('verified','true');return f;};
  assert.equal((await fetch(base+'/video',{method:'POST',headers:{authorization:'Bearer TEST'},body:form(true)})).status,400);
  const response=await fetch(base+'/video',{method:'POST',headers:{authorization:'Bearer TEST'},body:form(false)});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal((await response.json()).attendanceRecorded,true);assert.equal(submitted,1);
 }finally{await new Promise(r=>server.close(r));}
});
test('attendance audit records outcome without GPS or biometric request content',t=>{
 const {EventEmitter}=require('events'),{createAuditTrailMiddleware}=require('../utils/auditRequestContext');t.mock.timers.enable({apis:['setTimeout']});const logs=[];
 const req={method:'POST',originalUrl:'/api/me/clock/attendance/video',headers:{},body:{fix:'PRIVATE-GPS',clip:'PRIVATE-VIDEO',challengeId:'PRIVATE-ID'},user:{employeeNumber:'SELF'}};
 const res=new EventEmitter();res.statusCode=200;res.locals={};res.json=body=>body;
 createAuditTrailMiddleware((...a)=>logs.push(a))(req,res,()=>{});res.emit('finish');t.mock.timers.tick(3100);assert.equal(logs.length,1);assert.deepEqual(logs[0][5].changes,[]);assert.equal(JSON.stringify(logs).includes('PRIVATE-'),false);
});
test('review images require admin + page authorization, are non-cacheable and audited',async()=>{
 const {createFacialAttendanceAdminRouter}=require('../routes/facialAttendanceAdmin');let accessed=0,audits=0;
 const app=express();app.use('/admin',createFacialAttendanceAdminRouter({auth:{authenticateToken:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={employeeNumber:'ADMIN',role:req.headers.authorization==='admin'&&req.headers['x-page']==='yes'?'granted':'none'};next();},requireAdmin:(req,res,next)=>req.headers.authorization==='admin'?next():res.sendStatus(403),requirePageAccess:()=> (req,res,next)=>req.headers['x-page']==='yes'?next():res.sendStatus(403),logAudit:()=>audits++},service:{ensureFacialAttendanceSchema:async()=>{},hasAccess:async(employee,role)=>role==='granted'},reviewService:{image:async()=>{accessed++;return {employee_number:'SELF',review_image:Buffer.from('SYNTHETIC-JPEG')};},list:async()=>[]}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}/admin/attendance-reviews/00000000-0000-0000-0000-000000000000/image`;
 try {assert.equal((await fetch(url)).status,401);assert.equal((await fetch(url,{headers:{authorization:'employee','x-page':'yes'}})).status,403);assert.equal((await fetch(url,{headers:{authorization:'admin'}})).status,403);assert.equal(accessed,0);const response=await fetch(url,{headers:{authorization:'admin','x-page':'yes'}});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('content-type').split(';')[0],'image/jpeg');assert.equal(accessed,1);assert.equal(audits,1);}finally{await new Promise(r=>server.close(r));}
});
