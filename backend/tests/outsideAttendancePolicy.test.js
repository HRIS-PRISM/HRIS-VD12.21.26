const test=require('node:test'),assert=require('node:assert/strict');
const {validatePermission,evaluateAttendanceLocation,savePermission,getPermissions}=require('../services/outsideAttendancePolicy');
const now=Date.parse('2026-10-26T04:00:00Z'),zone={branch:0,latitude:14.6,longitude:120.99,radius_m:100,max_accuracy_m:25,enabled:1};
const fix={latitude:14.61,longitude:120.99,accuracy:10,timestamp:now,mocked:false},permission={enabled:1,starts_on:'2026-01-01',ends_on:'2026-12-31',version:2};
const check=extra=>evaluateAttendanceLocation({zone,fix,assignedBranch:0,now,...extra});
test('campus-only rejects all existing global and employee exceptions',()=>{
 for(const extra of [{},{globalPermission:permission},{employeePermission:permission},{globalPermission:permission,employeePermission:permission}]){assert.equal(check(extra).allowed,false);assert.equal(check(extra).code,'OUTSIDE_CAMPUS');}
 assert.equal(check({fix:{...fix,latitude:14.6}}).code,'INSIDE_CAMPUS');
 for(const extra of [{fix:null},{fix:{...fix,mocked:true}},{fix:{...fix,accuracy:90}},{fix:{...fix,timestamp:now-61000}},{assignedBranch:null},{zone:{...zone,enabled:0}}])assert.equal(check({globalPermission:permission,...extra}).allowed,false);
});
test('retired permission mutations fail closed and effective settings always deny',async()=>{
 assert.throws(()=>validatePermission({enabled:true}),e=>e.status===410);await assert.rejects(savePermission('*',{enabled:true},'ADMIN'),e=>e.status===410);await assert.rejects(savePermission('SELF',{enabled:true},'ADMIN'),e=>e.status===410);
 const p=await getPermissions('SELF');assert.equal(p.global.enabled,0);assert.equal(p.employee.enabled,0);assert.equal(p.policy,'campus_only');
});
test('authorized admins cannot enable outside attendance through old endpoints',async()=>{
 const express=require('express'),{createFacialAttendanceAdminRouter}=require('../routes/facialAttendanceAdmin');const app=express();app.use(express.json());let writes=0;
 const next=(req,res,n)=>{req.user={employeeNumber:'ADMIN'};n();};app.use(createFacialAttendanceAdminRouter({auth:{authenticateToken:next,requireAdmin:next,requirePageAccess:()=>next},service:{ensureFacialAttendanceSchema:async()=>{},hasAccess:async()=>true},outsideService:{savePermission:async()=>writes++}}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}`;
 try{for(const endpoint of ['/outside-permissions/global','/employees/SELF/outside-permission']){const r=await fetch(url+endpoint,{method:'PUT',headers:{'content-type':'application/json'},body:'{"enabled":true}'});assert.equal(r.status,410);}assert.equal(writes,0);}finally{await new Promise(r=>server.close(r));}
});
