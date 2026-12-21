process.env.JWT_SECRET ||= 'test-only-secret-at-least-thirty-two-characters';
const test=require('node:test'),assert=require('node:assert/strict');
const {validatePunch,timeSeconds,serverStamp,requireServerVerification,createMobileClockWriter}=require('../services/mobileClockSaving');
test('Confirmed first-only punches and latest-only Time Out rules',()=>{
 const row={timeIN:'08:00:00 AM',breaktimeIN:'12:00:00 PM',breaktimeOUT:'01:00:00 PM',timeOUT:'05:00:00 PM'};
 for(const action of ['timeIN','breaktimeIN','breaktimeOUT'])assert.throws(()=>validatePunch(row,action,'staff','06:00:00 PM'),/cannot be replaced/);
 assert.doesNotThrow(()=>validatePunch(row,'timeOUT','staff','06:00:00 PM'));
 for(const time of ['05:00:00 PM','04:00:00 PM'])assert.throws(()=>validatePunch(row,'timeOUT','staff',time));
 assert.throws(()=>validatePunch({timeIN:'08:00:00 AM'},'breaktimeIN','faculty','12:00:00 PM'),e=>e.status===403);
 assert.throws(()=>validatePunch(null,'timeOUT','staff','06:00:00 PM'),/Time In first/);
 assert.throws(()=>validatePunch({timeIN:'08:00:00 AM'},'breaktimeOUT','staff','01:00:00 PM'),/Break Start/);
 assert.throws(()=>validatePunch({...row,manually_modified:1},'timeOUT','staff','06:00:00 PM'),/locked/);
 assert.throws(()=>validatePunch({timeIN:'00:00:00 AM'},'timeOUT','staff','06:00:00 PM'),/HR review/);
 assert.throws(()=>validatePunch(null,'timeIN',null,'08:00:00 AM'),/classification/);
 assert.equal(timeSeconds('12:00:00 AM'),0);assert.equal(timeSeconds('12:00:00 PM'),43200);
 assert.equal(serverStamp(new Date('2026-10-26T16:00:00Z')).time,'12:00:00 AM');
});
test('Writer without a local verifier fails closed without schema or database work',async()=>{
 const save=createMobileClockWriter({pool:{promise:()=>{throw Error('DB must not be touched');}},ensureSchema:async()=>{throw Error('Schema must not be touched');}});
 await assert.rejects(save({employee:'sample',action:'timeIN'}),e=>e.status===503);
});
test('Server proof must match employee, action, day, fresh liveness/face, image and permitted location',()=>{
 const now=new Date('2026-10-26T00:00:00Z');
 const proof={employeeNumber:'001',action:'timeIN',date:'2026-10-26',verifiedAt:now.getTime(),faceMatched:true,livenessPassed:true,referenceId:1,reviewImageId:'sample-image',locationCode:'INSIDE_CAMPUS',verificationId:'00000000-0000-0000-0000-000000000001'};
 assert.doesNotThrow(()=>requireServerVerification(proof,'001','timeIN','2026-10-26',now));
 for(const change of [{employeeNumber:'002'},{action:'timeOUT'},{date:'2026-10-25'},{verifiedAt:now.getTime()-60001},{verifiedAt:now.getTime()+1},{faceMatched:false},{livenessPassed:false},{referenceId:0},{reviewImageId:''},{locationCode:'OUTSIDE_CAMPUS'},{locationCode:'OUTSIDE_CAMPUS_AUTHORIZED'},{verificationId:'bad'}])assert.throws(()=>requireServerVerification({...proof,...change},'001','timeIN','2026-10-26',now),e=>e.status===403);
});
test('Punch route rejects client identity/time/verified claims and defaults to unavailable',async()=>{
 const express=require('express'),{createMobileClockRouter}=require('../routes/mobileClock');
 const app=express();app.use(express.json());app.use(createMobileClockRouter({authenticateToken:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={employeeNumber:'001'};next();},loadStatus:async()=>({})}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}/api/me/clock/punch`;
 const body={action:'timeIN',verificationId:'00000000-0000-0000-0000-000000000001'};
 const send=(value,auth=true)=>fetch(url,{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:'test'}:{})},body:JSON.stringify(value)});
 try{
  assert.equal((await send(body,false)).status,401);
  for(const extra of [{employee:'002'},{time:'08:00:00 AM'},{date:'2026-01-01'},{verified:true},{faceMatched:true}])assert.equal((await send({...body,...extra})).status,400);
  const response=await send(body);assert.equal(response.status,503);assert.equal(response.headers.get('cache-control'),'no-store');
 }finally{await new Promise(r=>server.close(r));}
});

