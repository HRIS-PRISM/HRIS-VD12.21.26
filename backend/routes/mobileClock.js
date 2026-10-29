const express=require('express');
const {sessionBinding}=require('../services/localLiveness');
function createMobileClockRouter({authenticateToken,loadStatus,savePunch,loadSetup,checkLocation}){
 const router=express.Router();
 router.get('/api/me/clock/setup',authenticateToken,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   const employee=String(req.user?.employeeNumber||'').trim();
   if(!employee)return res.status(403).json({error:'Authenticated employee identity is unavailable.'});
   if(Object.keys(req.query).length)return res.status(400).json({error:'Employee identity comes from your authenticated session.'});
   if(!loadSetup)return res.status(503).json({error:'Attendance setup checks are unavailable.'});
   res.json(await loadSetup(employee));
  }catch(error){if(!error.status)console.error('mobile-clock-setup:',error.message);res.status(error.status||503).json({error:error.status?error.message:'Attendance setup checks are unavailable. Contact HR.'});}
 });
 router.post('/api/me/clock/location-check',authenticateToken,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   const employee=String(req.user?.employeeNumber||'').trim(),fix=req.body;
   if(!employee)return res.status(403).json({error:'Authenticated employee identity is unavailable.'});
   if(Object.keys(req.query).length||!fix||Array.isArray(fix)||Object.keys(fix).some(k=>!['latitude','longitude','accuracy','timestamp','mocked'].includes(k))||
    ['latitude','longitude','accuracy','timestamp'].some(k=>typeof fix[k]!=='number'||!Number.isFinite(fix[k]))||
    Math.abs(fix.latitude)>90||Math.abs(fix.longitude)>180||fix.accuracy<0||('mocked' in fix&&typeof fix.mocked!=='boolean')){
    return res.status(400).json({error:'Send a fresh GPS reading only. Employee and campus come from the server.'});
   }
   if(!checkLocation)return res.status(503).json({error:'Attendance location checks are unavailable.'});
   const result=await checkLocation(employee,fix);
   res.json({...result,diagnosticOnly:true,attendanceRecorded:false});
  }catch(error){if(!error.status)console.error('mobile-clock-location:',error.message);res.status(error.status||503).json({error:error.status?error.message:'The location check is unavailable. Try again later.'});}
 });
 router.get('/api/me/clock/today',authenticateToken,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   if(Object.keys(req.query).length)return res.status(400).json({error:'Employee identity and attendance date come from the server.'});
   const employee=String(req.user?.employeeNumber||'').trim();
   if(!employee)return res.status(403).json({error:'Authenticated employee identity is unavailable.'});
   res.json(await loadStatus(employee));
  }catch(error){if(!error.status)console.error('mobile-clock:',error.message);res.status(error.status||500).json({error:error.status?error.message:'Today’s attendance could not be loaded.'});}
 });
 router.post('/api/me/clock/punch',authenticateToken,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   const employee=String(req.user?.employeeNumber||'').trim();
   if(!employee)return res.status(403).json({error:'Authenticated employee identity is unavailable.'});
   if(Object.keys(req.query).length||!req.body||Array.isArray(req.body)||Object.keys(req.body).some(k=>!['action','verificationId'].includes(k))||
    !['timeIN','breaktimeIN','breaktimeOUT','timeOUT'].includes(req.body.action)||typeof req.body.verificationId!=='string'||! /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(req.body.verificationId)){
    return res.status(400).json({error:'Send only the attendance action and its verification session ID. Identity, date and time come from the server.'});
   }
   if(!savePunch)return res.status(503).json({error:'Mobile recording is not enabled yet.'});
   res.json(await savePunch({employee,action:req.body.action,verificationId:req.body.verificationId,sessionBinding:sessionBinding(req)}));
  }catch(error){if(!error.status)console.error('mobile-clock-punch:',error.message);res.status(error.status||500).json({error:error.status?error.message:'Attendance could not be recorded. Refresh before trying again.'});}
 });
 return router;
}
module.exports={createMobileClockRouter};
