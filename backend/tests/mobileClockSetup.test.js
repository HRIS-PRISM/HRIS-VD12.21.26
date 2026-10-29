process.env.JWT_SECRET ||= 'test-only-secret-at-least-thirty-two-characters';
const test=require('node:test'),assert=require('node:assert/strict');
const {createMobileClockSetup}=require('../services/mobileClockSetup');
const {createMobileClockRouter}=require('../routes/mobileClock');
test('Diagnostic GPS payload is excluded from automatic mutation audit storage',t=>{
 const {EventEmitter}=require('events');
 const {createAuditTrailMiddleware}=require('../utils/auditRequestContext');
 t.mock.timers.enable({apis:['setTimeout']});const logs=[];
 function simulate(url){
  const req={method:'POST',originalUrl:url,headers:{},body:{latitude:14.6,longitude:120.99,accuracy:10,timestamp:123},user:{employeeNumber:'001'}};
  const res=new EventEmitter();res.statusCode=200;res.locals={};res.json=body=>body;
  createAuditTrailMiddleware((...args)=>logs.push(args))(req,res,()=>{});res.emit('finish');
 }
 simulate('/api/me/clock/location-check');t.mock.timers.tick(3100);assert.equal(logs.length,0);
 simulate('/ordinary-write');t.mock.timers.tick(3100);assert.equal(logs.length,1);
});
test('Setup exposes only own readiness metadata and keeps recording disabled',async()=>{
 let refs=[{id:7,version:1}],category='faculty',zone={branch:0,campus_name:'Manila',latitude:14.6,longitude:120.99,radius_m:100,max_accuracy_m:25,enabled:1};
 const permission={enabled:1,starts_on:'2026-10-26',ends_on:'2026-10-26',reason:'PRIVATE reason'};
 const load=createMobileClockSetup({loadStatus:async emp=>{assert.equal(emp,'001');return {date:'2026-10-26',classification:category};},getPermissions:async()=>({global:permission,employee:null}),query:async(sql,args)=>{assert.equal(args[0],'001');assert.ok(sql.trim().startsWith('SELECT'));return sql.includes('face_reference')?refs:[zone];}});
 let result=await load('001');assert.equal(result.recordingEnabled,false);assert.equal(result.checks.find(c=>c.id==='reference').ready,true);assert.equal(result.outsidePermission.scope,null);assert.equal(result.outsidePermission.active,false);assert.equal(result.attendancePolicy,'campus_only');
 assert.equal(result.checks.find(c=>c.id==='verification').ready,false);
 const text=JSON.stringify(result);assert.ok(!text.includes('PRIVATE'));assert.ok(!text.includes('latitude'));assert.ok(!text.includes('"id":7'));
 refs=[];zone={branch:1,enabled:0};category=null;result=await load('001');assert.ok(result.checks.every(c=>!c.ready));
 refs=[{id:1},{id:2}];assert.equal((await load('001')).checks.find(c=>c.id==='reference').ready,false);
});
test('Own diagnostic location route authenticates and cannot select another employee/campus or record attendance',async()=>{
 const express=require('express'),app=express();app.use(express.json());let checked=0;
 app.use(createMobileClockRouter({authenticateToken:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={employeeNumber:'001'};next();},loadSetup:async emp=>{assert.equal(emp,'001');return {recordingEnabled:false};},checkLocation:async(emp,fix)=>{checked++;assert.equal(emp,'001');assert.equal(fix.mocked,true);return {allowed:false,code:'MOCK_LOCATION'};}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}/api/me/clock`;
 const fix={latitude:14.6,longitude:120.99,accuracy:10,timestamp:Date.now(),mocked:true};
 const send=body=>fetch(base+'/location-check',{method:'POST',headers:{authorization:'test','content-type':'application/json'},body:JSON.stringify(body)});
 try{
  assert.equal((await fetch(base+'/setup')).status,401);
  assert.equal((await fetch(base+'/location-check',{method:'POST'})).status,401);
  assert.equal((await fetch(base+'/setup?employee=other',{headers:{authorization:'test'}})).status,400);
  const setup=await fetch(base+'/setup',{headers:{authorization:'test'}});assert.equal(setup.headers.get('cache-control'),'no-store');assert.equal((await setup.json()).recordingEnabled,false);
  for(const extra of [{employee:'other'},{branch:1},{verified:true},{latitude:null},{latitude:[]},{accuracy:-1},{mocked:'false'}])assert.equal((await send({...fix,...extra})).status,400);
  const response=await send(fix);assert.equal(response.headers.get('cache-control'),'no-store');const data=await response.json();assert.equal(data.attendanceRecorded,false);assert.equal(data.diagnosticOnly,true);assert.equal(data.allowed,false);assert.equal(checked,1);
 }finally{await new Promise(r=>server.close(r));}
});
