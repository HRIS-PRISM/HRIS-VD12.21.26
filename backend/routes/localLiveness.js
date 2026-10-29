const express=require('express'),multer=require('multer');
const {sessionBinding}=require('../services/localLiveness');
function createLocalLivenessRouter({authenticateToken,service}){
 const router=express.Router(),uploads=new Map();let inflight=0;
 const budget=(req,res,next)=>{
  const time=Date.now();for(const [key,value]of uploads)if(time-value.start>=60000)uploads.delete(key);
  const key=String(req.user.employeeNumber),entry=uploads.get(key)||{start:time,count:0};entry.count++;uploads.set(key,entry);
  if(entry.count>3||inflight>=2)return res.status(429).json({error:'Automatic screening is busy. Wait before starting another scan.'});
  inflight++;let released=false;const release=()=>{if(!released){released=true;inflight--;}};res.once('finish',release);res.once('close',release);next();
 };
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:12*1024*1024,files:1,fields:1,fieldSize:100,parts:3}}).single('clip');
 const identity=(req,res,next)=>{
  res.set('Cache-Control','no-store');
  if(!String(req.user?.employeeNumber||'').trim())return res.status(403).json({error:'Authenticated employee identity is required.'});
  if(Object.keys(req.query).length)return res.status(400).json({error:'Employee identity comes from your signed-in session.'});
  next();
 };
 const run=fn=>async(req,res)=>{try{await fn(req,res);}catch(error){res.status(error.status||503).json({error:error.status?error.message:'Automatic screening is unavailable. Start a new scan.'});}};
 router.post('/api/me/clock/liveness-test/challenge',authenticateToken,identity,run(async(req,res)=>{
  if(!req.body||Array.isArray(req.body)||Object.keys(req.body).length)return res.status(400).json({error:'Send an empty scan request.'});
  res.json(await service.issue(String(req.user.employeeNumber).trim(),sessionBinding(req)));
 }));
 router.post('/api/me/clock/liveness-test/sequence',authenticateToken,identity,(req,res)=>res.status(409).json({error:'Update the app to use automatic camera scanning. Requested movements are no longer used.'}));
 router.post('/api/me/clock/liveness-test/video',authenticateToken,identity,budget,(req,res,next)=>upload(req,res,error=>{
  if(error){req.file?.buffer?.fill(0);return res.status(400).json({error:'Send one camera MP4 clip under 12 MB and the server scan ID only.'});}next();
 }),run(async(req,res)=>{
  try{
   const id=req.body?.challengeId;
   if(Object.keys(req.body||{}).length!==1||typeof id!=='string'||! /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)||!req.file)return res.status(400).json({error:'Send the camera clip and server-issued scan ID only.'});
   res.json(await service.submit(String(req.user.employeeNumber).trim(),sessionBinding(req),id,req.file));
  }finally{req.file?.buffer?.fill(0);}
 }));
 return router;
}
module.exports={createLocalLivenessRouter};
