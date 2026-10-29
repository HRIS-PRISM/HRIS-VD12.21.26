const express=require('express');
function createMobileRecordsRouter({authenticateToken,loadRecords}){
 const router=express.Router();
 router.post('/api/me/clock/records',authenticateToken,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{
   const employee=String(req.user?.employeeNumber||'').trim();if(!employee)return res.sendStatus(403);
   if(Object.keys(req.query).length)return res.status(400).json({error:'Employee identity comes from your session.'});
   res.json(await loadRecords(employee,req.body));
  }catch(error){if(!error.status)console.error('mobile-records:',error.code||'query unavailable');res.status(error.status||503).json({error:error.status?error.message:'Attendance records could not be loaded. Contact the administrator.'});}
 });return router;
}
module.exports={createMobileRecordsRouter};
