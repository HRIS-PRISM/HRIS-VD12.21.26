process.env.JWT_SECRET ||= 'test-only-secret-at-least-thirty-two-characters';
const test=require('node:test'),assert=require('node:assert/strict');
const {attendanceClass,manilaDay,createMobileClockStatus}=require('../services/mobileClockStatus');
const {createMobileClockRouter}=require('../routes/mobileClock');
test('Faculty classification excludes non-academic and never guesses unknown types',()=>{
 for(const parentGroup of ['Academic','Teaching','Faculty'])assert.equal(attendanceClass({parentGroup}),'faculty');
 for(const parentGroup of ['Non-Academic','Non Teaching','Non-Faculty','Job Order'])assert.equal(attendanceClass({parentGroup}),'staff');
 assert.equal(attendanceClass(null),null);assert.equal(attendanceClass({typeName:'unmapped'}),null);
 assert.deepEqual(manilaDay(new Date('2026-10-26T16:00:00Z')),{date:'2026-10-27',day:'Tuesday'});
});
test('Status uses server date and employee scope, reads daily row without writing, and refuses duplicates',async()=>{
 let rows=[],category={parentGroup:'Academic',typeName:'30 Hours'};
 const query=async(sql,args)=>{
  assert.ok(sql.startsWith('SELECT'));assert.equal(args[0],'00123');
  if(sql.includes('FROM users'))return [{employeeNumber:'00123',status:'Active',employmentCategory:3}];
  if(sql.includes('FROM employment_type_config'))return [category];
  assert.equal(args[1],'2026-10-27');return rows;
 };
 const load=createMobileClockStatus({query,now:()=>new Date('2026-10-26T16:00:00Z')});
 const faculty=await load('00123');assert.deepEqual(faculty.actions,['timeIN','timeOUT']);assert.equal(faculty.record,null);assert.equal(faculty.recordingEnabled,false);
 category={parentGroup:'Non-Academic'};rows=[{id:1,timeIN:'08:00:00 AM'}];
 const staff=await load('00123');assert.equal(staff.actions.length,4);assert.equal(staff.record.id,1);
 rows=[{id:1},{id:2}];await assert.rejects(load('00123'),e=>e.status===409);
});
test('Daily status endpoint requires authentication and disallows identity/date overrides',async()=>{
 const express=require('express'),app=express();let reads=0;
 app.use(createMobileClockRouter({authenticateToken:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={employeeNumber:'00123'};next();},loadStatus:async emp=>{reads++;assert.equal(emp,'00123');return {recordingEnabled:false};}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}/api/me/clock/today`;
 try{
  assert.equal((await fetch(base)).status,401);
  for(const query of ['?employeeNumber=other','?date=2020-01-01'])assert.equal((await fetch(base+query,{headers:{authorization:'test'}})).status,400);
  const response=await fetch(base,{headers:{authorization:'test'}});assert.equal(response.headers.get('cache-control'),'no-store');assert.equal((await response.json()).recordingEnabled,false);assert.equal(reads,1);
 }finally{await new Promise(r=>server.close(r));}
});
