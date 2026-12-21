const express=require('express');const multer=require('multer');
const outside=require('../services/outsideAttendancePolicy');
function createFacialAttendanceAdminRouter({auth,service,outsideService=outside,reviewService,recordingStatus=()=>false}){
 const router=express.Router();
 router.use(auth.authenticateToken);
 const run=fn=>async(req,res,next)=>{try{await fn(req,res,next);}catch(error){if(!error.status)console.error('facial-attendance:',error.message);res.status(error.status||500).json({error:error.status?error.message:'This change could not be completed. Please try again.'});}};
 const isManager=req=>['superadmin','technical'].includes(String(req.user?.role||'').toLowerCase());
 router.use(async(req,res,next)=>{try{await service.ensureFacialAttendanceSchema();res.set('Cache-Control','no-store');next();}catch(error){console.error('facial-attendance schema:',error.message);res.status(503).json({error:'Facial attendance setup is temporarily unavailable.'});}});
 // Used by the menu; answers for the signed-in account only.
 router.get('/me',run(async(req,res)=>res.json({allowed:await service.hasAccess(req.user.employeeNumber,req.user.role)})));
 router.use(run(async(req,res,next)=>{if(!await service.hasAccess(req.user.employeeNumber,req.user.role))return res.status(403).json({error:'You do not have access to Facial Attendance Setup.'});next();}));
 const id=value=>{if(!/^\d+$/.test(String(value))||Number(value)<1)throw Object.assign(new Error('Invalid reference ID.'),{status:400});return Number(value);};
 const branch=value=>{if(!['0','1'].includes(String(value)))throw Object.assign(new Error('Choose Manila or Cavite.'),{status:400});return Number(value);};
 const employee=value=>{if(typeof value!=='string'||!value.trim()||value.length>64)throw Object.assign(new Error('Invalid employee number.'),{status:400});return value.trim();};
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:3*1024*1024,files:1,fields:3}}).single('photo');
 // Old app versions cannot restore exceptions through retired endpoints.
 router.all(['/outside-permissions','/outside-permissions/global','/employees/:employee/outside-permission'],(req,res)=>res.status(410).json({error:'Outside-campus attendance has been removed. Attendance is restricted to the assigned campus.'}));
 router.post('/employees/:employee/location-check',run(async(req,res)=>res.json(await outsideService.checkEmployeeLocation(employee(req.params.employee),req.body))));
 // Only technical and superadmin accounts that have access can see or change who else does.
 const managers=(req,res,next)=>isManager(req)?next():res.status(403).json({error:'Only technical and superadmin accounts can manage access.'});
 router.get('/access',managers,run(async(req,res)=>res.json(await service.accessList())));
 router.put('/access/:employee',managers,run(async(req,res)=>{
  const emp=employee(req.params.employee),allowed=req.body.allowed;
  if(typeof allowed!=='boolean')return res.status(400).json({error:'Choose whether to allow access.'});
  // Keeps at least the person making changes able to get back in.
  if(!allowed&&emp===String(req.user.employeeNumber))return res.status(400).json({error:'You cannot switch off your own access.'});
  const result=await service.setAccess(emp,allowed);
  auth.logAudit(req.user,allowed?'Allowed facial attendance setup access':'Removed facial attendance setup access','page_access',null,emp,{allowed});
  res.json(result);
 }));
 router.get('/overview',run(async(req,res)=>{const result=await service.overview();if(recordingStatus())result.security={...result.security,mobileAttendanceEnabled:true,faceMatchingStatus:'local_trial',livenessStatus:'local_trial'};res.json(result);}));
 router.get('/employees/:employee/attendance-reviews',run(async(req,res)=>{if(!reviewService)return res.sendStatus(503);res.json(await reviewService.list(employee(req.params.employee)));}));
 router.get('/attendance-reviews/:reviewId/image',run(async(req,res)=>{
  if(!reviewService)return res.sendStatus(503);
  if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(req.params.reviewId))return res.sendStatus(400);
  const photo=await reviewService.image(req.params.reviewId);
  auth.logAudit(req.user,'Viewed attendance verification photo','mobile_attendance_verification',null,photo.employee_number,{reviewId:req.params.reviewId});
  res.set({'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff'}).send(photo.review_image);
 }));
 router.get('/employees',run(async(req,res)=>res.json(await service.listEmployees({search:req.query.q,branch:req.query.branch,enrollment:req.query.enrollment,page:req.query.page}))));
 router.get('/employees/:employee/references',run(async(req,res)=>res.json(await service.references(employee(req.params.employee)))));
 router.get('/references/:id/image',run(async(req,res)=>{res.set({'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff'});res.send(await service.readReferenceImage(id(req.params.id)));}));
 router.post('/employees/:employee/reference',(req,res,next)=>upload(req,res,error=>error?res.status(400).json({error:'Capture one JPEG photo smaller than 3 MB.'}):next()),run(async(req,res)=>{
  if(req.body.identityConfirmed!=='true')return res.status(400).json({error:'Verify that the selected employee is the person in the photo.'});
  const emp=employee(req.params.employee),image=await service.validateReferenceImage(req.file);
  const result=await service.saveReference(emp,image,req.user.employeeNumber,req.body.expectedReferenceId);
  auth.logAudit(req.user,'Enrolled employee face reference','face_reference',result.id,emp,{version:result.version,source:'Admin camera capture'});
  res.status(201).json(result);
 }));
 router.post('/references/:id/restore',run(async(req,res)=>{
  const referenceId=id(req.params.id);
  if(req.body?.identityConfirmed!==true)return res.status(400).json({error:'Verify that the selected employee is the person in the photo.'});
  const result=await service.restoreReference(referenceId,req.user.employeeNumber,req.body.expectedReferenceId);
  auth.logAudit(req.user,'Restored employee face reference','face_reference',result.id,result.employeeNumber,{version:result.version,restoredFrom:result.restoredFrom});
  res.status(201).json(result);
 }));
 router.post('/references/:id/revoke',run(async(req,res)=>{const referenceId=id(req.params.id);const result=await service.revokeReference(referenceId,req.user.employeeNumber,req.body.reason);
  auth.logAudit(req.user,'Revoked employee face reference','face_reference',referenceId,result.employeeNumber,{reason:req.body.reason});res.json({success:true});}));
 router.put('/zones/:branch',run(async(req,res)=>{const b=branch(req.params.branch),result=await service.updateZone(b,req.body,req.user.employeeNumber);
  auth.logAudit(req.user,'Updated campus attendance area','attendance_campus_zone',b,null,{branch:b,latitude:result.latitude,longitude:result.longitude,radius_m:result.radius_m,enabled:result.enabled,boundary:result.boundary,extra_areas:result.extra_areas});res.json(result);}));
 router.post('/zones/:branch/check',run(async(req,res)=>res.json(await service.checkZone(branch(req.params.branch),req.body))));
 return router;
}
module.exports={createFacialAttendanceAdminRouter};
