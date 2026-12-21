const express=require('express'),multer=require('multer');
const {sessionBinding}=require('../services/localLiveness');
const {validateFix}=require('../services/mobileAttendanceVerification');
function createMobileAttendanceRouter({authenticateToken,service}){
 const router=express.Router();let inflight=0;const attempts=new Map();
 const identity=(req,res,next)=>{res.set('Cache-Control','no-store');if(!String(req.user?.employeeNumber||'').trim())return res.status(403).json({error:'Authenticated employee identity is required.'});if(Object.keys(req.query).length)return res.status(400).json({error:'Attendance identity and date come from your session and the server.'});next();};
 const run=fn=>async(req,res)=>{try{await fn(req,res);}catch(error){if(!error.status)console.error('mobile-attendance:',error.code||'verification unavailable');res.status(error.status||503).json({error:error.status?error.message:'Attendance could not be confirmed. Refresh attendance before retrying.'});}};
 router.post('/api/me/clock/attendance/challenge',authenticateToken,identity,run(async(req,res)=>{
  if(!req.body||Object.keys(req.body).some(k=>!['action','fix'].includes(k))||!['timeIN','breaktimeIN','breaktimeOUT','timeOUT'].includes(req.body.action))return res.status(400).json({error:'Choose an attendance action and send a fresh GPS reading only.'});
  res.json(await service.issue(String(req.user.employeeNumber).trim(),sessionBinding(req),req.body.action,validateFix(req.body.fix)));
 }));
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:12*1024*1024,files:1,fields:2,fieldSize:1000,parts:4}}).single('clip');
 router.post('/api/me/clock/attendance/video',authenticateToken,identity,(req,res,next)=>{
  const time=Date.now();for(const [key,a]of attempts)if(time-a.start>=60000)attempts.delete(key);const key=String(req.user.employeeNumber),a=attempts.get(key)||{start:time,count:0};a.count++;attempts.set(key,a);
  if(a.count>3||inflight>=2)return res.status(429).json({error:'Attendance verification is busy. Wait before starting a new scan.'});inflight++;let released=false;const release=()=>{if(!released){released=true;inflight--;}};res.once('finish',release);res.once('close',release);
  upload(req,res,error=>{if(error){req.file?.buffer?.fill(0);return res.status(400).json({error:'Send one camera scan, its server scan ID and a fresh GPS reading only.'});}next();});
 },run(async(req,res)=>{try{
  const {challengeId,fix}=req.body||{};
  if(Object.keys(req.body||{}).length!==2||typeof challengeId!=='string'||! /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(challengeId)||typeof fix!=='string'||!req.file)return res.status(400).json({error:'Use the server scan ID, current GPS reading and camera clip only.'});
  let location;try{location=JSON.parse(fix);}catch(_){return res.status(400).json({error:'A valid current GPS reading is required.'});}
  res.json(await service.submit(String(req.user.employeeNumber).trim(),sessionBinding(req),challengeId,req.file,validateFix(location)));
 }finally{req.file?.buffer?.fill(0);}}));
 return router;
}
module.exports={createMobileAttendanceRouter};
