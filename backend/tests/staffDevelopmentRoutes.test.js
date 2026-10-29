const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');const {createStaffDevelopmentRouter}=require('../routes/staffDevelopment');
test('SO endpoints require authentication and server session identity',async()=>{
 const app=express();app.use(express.json());let called=0;const auth={authenticateToken:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={employeeNumber:'SELF'};next();},logAudit:()=>{}};
 const service={};for(const method of ['context','employees','list','preview','submit','detail','decide'])service[method]=async(actor)=>{assert.equal(actor,'SELF');called++;return {id:1,status:'pending'};};app.use(createStaffDevelopmentRouter({auth,service}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}/api/staff-development`;
 try{for(const [method,url]of [['GET','/context'],['GET','/employees'],['GET','/requests'],['GET','/requests/1'],['GET','/requests/1/pdf'],['GET','/requests/1/invitation'],['POST','/invitations'],['POST','/preview'],['POST','/preview/pdf'],['POST','/preview/letter'],['POST','/requests'],['POST','/requests/1/decision']])assert.equal((await fetch(base+url,{method})).status,401);assert.equal(called,0);assert.equal((await fetch(base+'/context?employee=OTHER',{headers:{authorization:'test'}})).status,400);assert.equal((await fetch(base+'/requests/not-an-id',{headers:{authorization:'test'}})).status,400);const r=await fetch(base+'/context',{headers:{authorization:'test'}});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(called,1);}finally{await new Promise(r=>server.close(r));}
});

test('SO invitation multipart upload accepts one file and rejects extra identity fields',async()=>{
 const app=express();let calls=0;
 const auth={authenticateToken:(req,res,next)=>{req.user={employeeNumber:'M'};next();},logAudit:()=>{}};
 const service={uploadInvitation:async(actor,file)=>{assert.equal(actor,'M');assert.equal(file.buffer.toString(),'%PDF-synthetic');calls++;return {invitationId:'test'};},invitation:async()=>({pdf:Buffer.from('%PDF-synthetic')})};
 app.use(createStaffDevelopmentRouter({auth,service}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base=`http://127.0.0.1:${server.address().port}/api/staff-development`;
 try{
  const form=new FormData();form.append('invitation',new Blob(['%PDF-synthetic'],{type:'application/pdf'}),'invite.pdf');
  assert.equal((await fetch(base+'/invitations',{method:'POST',body:form})).status,200);assert.equal(calls,1);
  const forged=new FormData();forged.append('employeeNumber','OTHER');forged.append('invitation',new Blob(['%PDF-synthetic']),'invite.pdf');
  assert.equal((await fetch(base+'/invitations',{method:'POST',body:forged})).status,400);assert.equal(calls,1);
  const response=await fetch(base+'/requests/1/invitation');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('content-type'),'application/pdf');
 }finally{await new Promise(r=>server.close(r));}
});
