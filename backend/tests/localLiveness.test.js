process.env.JWT_SECRET||='test-only-secret-at-least-thirty-two-characters';
const test=require('node:test'),assert=require('node:assert/strict');
const {createLocalLiveness,sessionBinding}=require('../services/localLiveness');
const {createLocalLivenessRouter}=require('../routes/localLiveness');
function fixture(){let clock=100000,ref=7,runs=0;const service={ensureFacialAttendanceSchema:async()=>{},references:async()=>[{id:ref,status:'active'}],readReferenceImage:async()=>Buffer.from('ref')};
 const verifier=createLocalLiveness({service,loadStatus:async()=>{},now:()=>clock,run:async(script,payload)=>{runs++;assert.equal(script,'automatic_liveness.py');assert.equal(Buffer.from(payload.video,'base64').length,2048);assert.equal('steps'in payload,false);return {faceMatched:true,antiSpoofPassed:true,motionEvidenceObserved:false,assessment:'inconclusive',pilotChecksPassed:false,livenessPassed:true,attendanceRecorded:true};}});
 return {verifier,clip:()=>({mimetype:'video/mp4',buffer:Buffer.alloc(2048,1)}),advance:n=>clock+=n,setRef:n=>ref=n,runs:()=>runs};}
test('Automatic scan binds employee/session/reference, expires and consumes once',async()=>{
 const f=fixture(),v=f.verifier,c=await v.issue('SELF','session-A');
 assert.equal(c.mode,'automatic');assert.equal(c.protocolVersion,3);assert.equal(c.durationMs,8000);assert.equal('steps'in c,false);
 await assert.rejects(v.submit('OTHER','session-A',c.challengeId,f.clip()),{status:409});
 await assert.rejects(v.submit('SELF','session-B',c.challengeId,f.clip()),{status:409});
 f.advance(15000);const result=await v.submit('SELF','session-A',c.challengeId,f.clip());assert.equal(result.assessment,'inconclusive');assert.equal(result.livenessPassed,false);assert.equal(result.attendanceRecorded,false);
 await assert.rejects(v.submit('SELF','session-A',c.challengeId,f.clip()),{status:409});assert.equal(f.runs(),1);
 const expired=await v.issue('SELF','session-A');f.advance(180000);await assert.rejects(v.submit('SELF','session-A',expired.challengeId,f.clip()),{status:409});
});
test('Incomplete, invalid, changed-reference and concurrent video submissions fail closed',async()=>{
 let f=fixture(),c=await f.verifier.issue('SELF','A');await assert.rejects(f.verifier.submit('SELF','A',c.challengeId,f.clip()),{status:409});assert.equal(f.runs(),0);
 f=fixture();c=await f.verifier.issue('SELF','A');f.advance(15000);await assert.rejects(f.verifier.submit('SELF','A',c.challengeId,{mimetype:'image/jpeg',buffer:Buffer.alloc(2048)}),{status:400});
 f=fixture();c=await f.verifier.issue('SELF','A');f.advance(15000);f.setRef(8);await assert.rejects(f.verifier.submit('SELF','A',c.challengeId,f.clip()),{status:409});
 f=fixture();c=await f.verifier.issue('SELF','A');f.advance(15000);const results=await Promise.allSettled([f.verifier.submit('SELF','A',c.challengeId,f.clip()),f.verifier.submit('SELF','A',c.challengeId,f.clip())]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(f.runs(),1);
});
test('Issuance replaces old scan and enforces bounded attempts',async()=>{
 const f=fixture(),first=await f.verifier.issue('SELF','A');await f.verifier.issue('SELF','A');f.advance(15000);await assert.rejects(f.verifier.submit('SELF','A',first.challengeId,f.clip()),{status:409});await f.verifier.issue('SELF','A');await assert.rejects(f.verifier.issue('SELF','A'),{status:429});
 assert.notEqual(sessionBinding({headers:{authorization:'Bearer A'}}),sessionBinding({headers:{authorization:'Bearer B'}}));
});
test('Video route authenticates, rejects identity/success overrides and retires movement submissions',async()=>{
 const express=require('express'),app=express();app.use(express.json());let submitted=0;
 app.use(createLocalLivenessRouter({authenticateToken:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={employeeNumber:'SELF'};next();},service:{issue:async()=>({mode:'automatic'}),submit:async(emp,binding,id,file)=>{assert.equal(emp,'SELF');assert.equal(file.mimetype,'video/mp4');submitted++;return {diagnosticOnly:true,livenessPassed:false,attendanceRecorded:false};}}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}/api/me/clock/liveness-test`;
 const form=(extra=false)=>{const body=new FormData();body.append('challengeId','00000000-0000-0000-0000-000000000000');body.append('clip',new Blob([Buffer.alloc(2048)],{type:'video/mp4'}),'scan.mp4');if(extra)body.append('verified','true');return body;};
 try{
  assert.equal((await fetch(base+'/challenge',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,401);
  assert.equal((await fetch(base+'/challenge',{method:'POST',headers:{authorization:'test','content-type':'application/json'},body:'{"employee":"OTHER"}'})).status,400);
  assert.equal((await fetch(base+'/sequence',{method:'POST',headers:{authorization:'test'}})).status,409);
  assert.equal((await fetch(base+'/video',{method:'POST',headers:{authorization:'test'},body:form(true)})).status,400);
  const response=await fetch(base+'/video',{method:'POST',headers:{authorization:'test'},body:form()});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal((await response.json()).attendanceRecorded,false);assert.equal(submitted,1);
 }finally{await new Promise(r=>server.close(r));}
});
test('Automatic scan requests are excluded from mutation payload audit storage',t=>{
 const {EventEmitter}=require('events'),{createAuditTrailMiddleware}=require('../utils/auditRequestContext');t.mock.timers.enable({apis:['setTimeout']});const logs=[];
 const req={method:'POST',originalUrl:'/api/me/clock/liveness-test/video',headers:{},body:{challengeId:'synthetic'},user:{employeeNumber:'SELF'}};
 const res=new EventEmitter();res.statusCode=200;res.locals={};res.json=body=>body;
 createAuditTrailMiddleware((...a)=>logs.push(a))(req,res,()=>{});res.emit('finish');t.mock.timers.tick(3100);assert.equal(logs.length,0);
});
