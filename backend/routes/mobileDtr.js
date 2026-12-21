const express=require('express');

function dtrPeriod(query) {
  const year=Number(query.year),month=Number(query.month),kind=query.period||'full';
  if(!/^\d{4}$/.test(String(query.year))||!Number.isInteger(year)||year<2000||year>2100||
      !/^\d{1,2}$/.test(String(query.month))||!Number.isInteger(month)||month<1||month>12||!['full','first','second'].includes(kind)) {
    throw Object.assign(new Error('Choose a valid month, year and DTR period.'),{status:400});
  }
  const last=new Date(Date.UTC(year,month,0)).getUTCDate();
  const dayFrom=kind==='second'?16:1,dayTo=kind==='first'?15:last;
  const ymd=day=>`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  return {year,month,dayFrom,dayTo,startDate:ymd(dayFrom),endDate:ymd(dayTo)};
}

function createMobileDtrRouter({authenticateToken,loadData,renderPdf,logAudit}) {
  const router=express.Router();
  router.get('/api/me/dtr/pdf',authenticateToken,async(req,res)=>{
    try {
      if(Object.keys(req.query).some(k=>!['year','month','period','showOfficialTime','showOfficialBreaktime'].includes(k))) {
        return res.status(400).json({error:'Only period and display options are accepted; employee identity comes from your session.'});
      }
      const employeeNumber=String(req.user?.employeeNumber||'').trim();
      if(!employeeNumber)return res.status(403).json({error:'Authenticated employee identity is unavailable.'});
      const period=dtrPeriod(req.query);
      const data=await loadData(employeeNumber,period);
      const pdf=await renderPdf(data,period,{showOfficialTime:req.query.showOfficialTime==='true',showOfficialBreaktime:req.query.showOfficialBreaktime!=='false'});
      logAudit?.(req.user,'Generated own DTR PDF','attendancerecord',null,employeeNumber,{periodStart:period.startDate,periodEnd:period.endDate,source:'Mobile DTR'});
      res.set({'Content-Type':'application/pdf','Content-Disposition':`inline; filename="DTR-${period.startDate}-${period.endDate}.pdf"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.send(pdf);
    }catch(error){
      if(!error.status)console.error('mobile-dtr:',error.message);
      res.status(error.status||500).json({error:error.status?error.message:'The DTR could not be generated. Please try again or contact HR.'});
    }
  });
  return router;
}
module.exports={createMobileDtrRouter,dtrPeriod};
