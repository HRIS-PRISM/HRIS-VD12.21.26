const test=require('node:test');const assert=require('node:assert/strict');const express=require('express');const sharp=require('sharp');
const {createFacialAttendanceAdminRouter}=require('../routes/facialAttendanceAdmin');
const realService=require('../services/facialAttendanceSetup');

test('Admin setup protects every endpoint and never reports facial clock-in as enabled',async()=>{
 let saves=0;const granted=new Set(['administrator']);const audits=[];
 const service={
  ensureFacialAttendanceSchema:async()=>{},
  overview:async()=>({security:{livenessRequired:true,mobileAttendanceEnabled:false,livenessStatus:'not_configured'}}),
  listEmployees:async()=>({data:[],total:0}),references:async()=>[],
  validateReferenceImage:async file=>{assert.equal(file.mimetype,'image/jpeg');return {buffer:file.buffer};},
  saveReference:async(employee,image,actor,expectedId)=>{saves++;assert.equal(employee,'00123');assert.equal(actor,'admin-1');assert.equal(expectedId,'12');return{id:13,version:2};},
  readReferenceImage:async()=>Buffer.from([255,216,255,217]),
  updateZone:async(branch,input,actor)=>({branch,...input,updated_by:actor}),
  checkZone:async()=>({allowed:false,code:'OUTSIDE_CAMPUS'}),
  accessList:async()=>({people:[]}),
  setAccess:async(employee,allowed)=>({employeeNumber:employee,allowed}),
  hasAccess:async(employee,role)=>role==='superadmin'||role!=='nobody'&&granted.has(role),
  revokeReference:async()=>({employeeNumber:'00123'}),
 };
 const auth={authenticateToken:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={employeeNumber:'admin-1',role:req.headers.authorization,granted:req.headers['x-page-access']==='yes'};next();},
  requireAdmin:(req,res,next)=>['administrator','superadmin','technical'].includes(req.user.role)?next():res.sendStatus(403),
  requirePageAccess:()=> (req,res,next)=>req.user.role!=='administrator'||req.user.granted?next():res.sendStatus(403),
  requireSuperAdmin:(req,res,next)=>req.user.role==='superadmin'?next():res.sendStatus(403),
  logAudit:(...args)=>audits.push(args)};
 const app=express();app.use(express.json());app.use('/admin',createFacialAttendanceAdminRouter({auth,service}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const base=`http://127.0.0.1:${server.address().port}/admin`;
 const headers={authorization:'administrator','x-page-access':'yes'};
 try{
  for(const [method,path] of [['GET','/outside-permissions'],['PUT','/outside-permissions/global'],['GET','/employees/00123/outside-permission'],['PUT','/employees/00123/outside-permission'],['POST','/employees/00123/location-check'],['GET','/overview'],['GET','/employees'],['GET','/references/1/image'],['POST','/employees/00123/reference'],['PUT','/zones/0'],['POST','/references/1/revoke'],['POST','/references/1/restore']]){
   assert.equal((await fetch(base+path,{method})).status,401);
   assert.equal((await fetch(base+path,{method,headers:{authorization:'staff'}})).status,403);
  }
  assert.equal((await fetch(base+'/overview',{headers:{authorization:'technical'}})).status,403);
  assert.equal((await (await fetch(base+'/me',{headers:{authorization:'staff'}})).json()).allowed,false);
  assert.equal((await fetch(base+'/access',{headers})).status,403);
  const manager={authorization:'superadmin','content-type':'application/json'};
  assert.equal((await fetch(base+'/access',{headers:manager})).status,200);
  const put=(employee,body)=>fetch(base+'/access/'+employee,{method:'PUT',headers:manager,body:JSON.stringify(body)});
  assert.equal((await put('00123',{allowed:true})).status,200);
  assert.equal((await put('admin-1',{allowed:false})).status,400);
  assert.equal((await put('00123',{allowed:'yes'})).status,400);
  audits.length=0;
  const overview=await fetch(base+'/overview',{headers});assert.equal((await overview.json()).security.mobileAttendanceEnabled,false);
  assert.equal((await fetch(base+'/references/1/image',{headers})).headers.get('cache-control'),'no-store');
  assert.equal((await fetch(base+'/references/invalid/image',{headers})).status,400);
  const form=new FormData();form.append('photo',new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'}),'reference.jpg');form.append('identityConfirmed','true');form.append('expectedReferenceId','12');
  const save=await fetch(base+'/employees/00123/reference',{method:'POST',headers,body:form});
  assert.equal(save.status,201);assert.equal(saves,1);assert.equal(audits[0][4],'00123');
  const missingConfirmation=new FormData();missingConfirmation.append('photo',new Blob(['x'],{type:'image/jpeg'}),'photo.jpg');
  assert.equal((await fetch(base+'/employees/00123/reference',{method:'POST',headers,body:missingConfirmation})).status,400);assert.equal(saves,1);
  assert.equal((await fetch(base+'/zones/2/check',{method:'POST',headers})).status,400);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Reference images are decoded, dimension-checked and re-encoded as JPEG',async()=>{
 const buffer=await sharp({create:{width:640,height:480,channels:3,background:'#ddd'}}).jpeg().toBuffer();
 const valid=await realService.validateReferenceImage({mimetype:'image/jpeg',buffer});
 assert.equal(valid.width,640);assert.equal(valid.height,480);assert.match(valid.sha256,/^[a-f0-9]{64}$/);
 const png=await sharp({create:{width:640,height:480,channels:3,background:'#ddd'}}).png().toBuffer();
 const tiny=await sharp({create:{width:100,height:100,channels:3,background:'#ddd'}}).jpeg().toBuffer();
 for(const file of [null,{mimetype:'image/svg+xml',buffer:Buffer.from('<svg/>')},{mimetype:'image/jpeg',buffer:png},{mimetype:'image/jpeg',buffer:Buffer.from('not a photograph')},{mimetype:'image/jpeg',buffer:tiny}])await assert.rejects(realService.validateReferenceImage(file));
});

test('Stale references and inactive employees roll back before any photo or reference update',async()=>{
 const db=require('../db'),originalPromise=db.promise;let rolledBack=0,released=0,writes=0;
 let status='Active';
 const connection={beginTransaction:async()=>{},rollback:async()=>{rolledBack++;},release:()=>{released++;},
  query:async sql=>{if(sql.startsWith('SELECT employeeNumber'))return [[{employeeNumber:'00123',status}]];
    if(sql.startsWith('SELECT id FROM face_reference'))return [[{id:12}]];
    writes++;throw Error('No write should occur');}};
 db.promise=()=>({getConnection:async()=>connection});
 try{
  await assert.rejects(realService.saveReference('00123',{buffer:Buffer.alloc(0)},'admin-1','13'),error=>error.status===409&&/changed/.test(error.message));
  status='Inactive';
  await assert.rejects(realService.saveReference('00123',{buffer:Buffer.alloc(0)},'admin-1','12'),error=>error.status===409&&/inactive/.test(error.message));
  assert.equal(writes,0);assert.equal(rolledBack,2);assert.equal(released,2);
 }finally{db.promise=originalPromise;}
});
