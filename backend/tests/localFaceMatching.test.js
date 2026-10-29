process.env.JWT_SECRET ||= 'test-only-secret-at-least-thirty-two-characters';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {createLocalFaceDiagnosticRouter}=require('../routes/localFaceDiagnostic');
const {createFaceMatchDiagnostic}=require('../services/localFaceMatching');
test('Own match test authenticates, limits uploads and rejects client identity/flags',async()=>{
 let calls=0;
 const app=express();app.use(createLocalFaceDiagnosticRouter({authenticateToken:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={employeeNumber:'SELF'};next();},match:async(emp,file)=>{calls++;assert.equal(emp,'SELF');assert.equal(file.originalname,'probe.jpg');return {faceMatched:true,livenessPassed:false,attendanceRecorded:false};}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}/api/me/clock/face-match-test`;
 const form=(extra=false)=>{const f=new FormData();f.append('photo',new Blob(['test'],{type:'image/jpeg'}),'probe.jpg');if(extra)f.append('employeeNumber','OTHER');return f;};
 try{
  assert.equal((await fetch(url,{method:'POST',body:form()})).status,401);
  assert.equal((await fetch(url+'?employee=OTHER',{method:'POST',headers:{authorization:'test'},body:form()})).status,400);
  assert.equal((await fetch(url,{method:'POST',headers:{authorization:'test'},body:form(true)})).status,400);
  const response=await fetch(url,{method:'POST',headers:{authorization:'test'},body:form()});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const data=await response.json();assert.equal(data.livenessPassed,false);assert.equal(data.attendanceRecorded,false);assert.equal(calls,1);
  for(let i=0;i<3;i++)await fetch(url,{method:'POST',headers:{authorization:'test'},body:form()});
  assert.equal((await fetch(url,{method:'POST',headers:{authorization:'test'},body:form()})).status,429);
 }finally{await new Promise(r=>server.close(r));}
});
test('No/multiple references and reference changes fail closed; diagnostic cannot grant liveness',async()=>{
 let refs=[{id:7,status:'active'}],checks=0,compares=0;
 const service={ensureFacialAttendanceSchema:async()=>{},references:async emp=>{assert.equal(emp,'SELF');checks++;return refs;},validateReferenceImage:async file=>({buffer:Buffer.from('probe')}),readReferenceImage:async id=>{assert.equal(id,7);return Buffer.from('ref');}};
 const load=createFaceMatchDiagnostic({service,loadStatus:async emp=>assert.equal(emp,'SELF'),compare:async()=>{compares++;return {faceMatched:true,livenessPassed:true,attendanceRecorded:true};}});
 let data=await load('SELF',{});assert.equal(data.faceMatched,true);assert.equal(data.livenessPassed,false);assert.equal(data.attendanceRecorded,false);assert.equal(data.diagnosticOnly,true);assert.equal(compares,1);
 refs=[];await assert.rejects(load('SELF',{}),{status:409});
 refs=[{id:7,status:'active'},{id:8,status:'active'}];await assert.rejects(load('SELF',{}),{status:409});
 checks=0;service.references=async()=>++checks===1?[{id:7,status:'active'}]:[{id:8,status:'active'}];
 await assert.rejects(load('SELF',{}),{status:409});
});
test('Audit excludes successful photo diagnostic payload from mutation records',t=>{
 const {EventEmitter}=require('events'),{createAuditTrailMiddleware}=require('../utils/auditRequestContext');t.mock.timers.enable({apis:['setTimeout']});const logs=[];
 const req={method:'POST',originalUrl:'/api/me/clock/face-match-test',headers:{},body:{},user:{employeeNumber:'SELF'}};
 const res=new EventEmitter();res.statusCode=200;res.locals={};res.json=body=>body;
 createAuditTrailMiddleware((...a)=>logs.push(a))(req,res,()=>{});res.emit('finish');t.mock.timers.tick(3100);assert.equal(logs.length,0);
});
