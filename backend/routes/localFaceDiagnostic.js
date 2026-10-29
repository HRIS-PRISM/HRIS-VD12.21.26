const express=require('express'),multer=require('multer');
function createLocalFaceDiagnosticRouter({authenticateToken,match,now=Date.now}){
 const router=express.Router(),attempts=new Map();
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:3*1024*1024,files:1,fields:0,parts:2}}).single('photo');
 router.post('/api/me/clock/face-match-test',authenticateToken,(req,res,next)=>{
  res.set('Cache-Control','no-store');
  const employee=String(req.user?.employeeNumber||'').trim();
  if(!employee)return res.status(403).json({error:'Authenticated employee identity is required.'});
  if(Object.keys(req.query).length)return res.status(400).json({error:'This test uses your own enrolled reference only.'});
  const time=now();for(const [key,item] of attempts)if(time-item.start>=60000)attempts.delete(key);
  const item=attempts.get(employee)||{start:time,count:0};item.count++;attempts.set(employee,item);
  if(item.count>5)return res.status(429).json({error:'Too many face tests. Wait one minute before trying again.'});
  upload(req,res,error=>error?res.status(400).json({error:'Capture one JPEG smaller than 3 MB. Do not send identity or success flags.'}):next());
 },async(req,res)=>{
  try{
   if(!req.file||Object.keys(req.body||{}).length)return res.status(400).json({error:'Capture one JPEG photo only.'});
   res.json(await match(String(req.user.employeeNumber).trim(),req.file));
  }catch(error){res.status(error.status||503).json({error:error.status?error.message:'Local matching is unavailable. Try again later.'});}
  finally{if(req.file?.buffer)req.file.buffer.fill(0);}
 });
 return router;
}
module.exports={createLocalFaceDiagnosticRouter};

