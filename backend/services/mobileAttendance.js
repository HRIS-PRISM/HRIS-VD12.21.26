const crypto=require('crypto'),fs=require('fs/promises'),path=require('path'),db=require('../db');
const {manilaDay,createMobileClockStatus}=require('./mobileClockStatus');
const {serverStamp,validatePunch,createMobileClockWriter,ensureMobileClockSchema}=require('./mobileClockSaving');
const {createProspectiveDailyGuard}=require('./mobileDailyGuard');
const {createVerificationStore,validateFix}=require('./mobileAttendanceVerification');
const {runLocalWorker}=require('./localFaceMatching');
const fail=(message,status=409)=>Object.assign(new Error(message),{status});
function createMobileAttendance({faceService,checkLocation,pool=db,run=runLocalWorker,now=()=>new Date(),loadStatus,store,writer,prepare}={}){
 const guard=createProspectiveDailyGuard({pool,now});store=store||createVerificationStore({pool});
 let prepared,ready=false;
 const initialize=prepare||(async()=>{await faceService.ensureFacialAttendanceSchema();await ensureMobileClockSchema();await guard();await store.ensure();await store.purgeExpired();await fs.access(process.env.HRIS_LIVENESS_PYTHON||path.join(__dirname,'../private/liveness-runtime/venv',process.platform==='win32'?'Scripts/python.exe':'bin/python'));});
 const ensure=()=>prepared||(prepared=Promise.resolve().then(initialize).then(()=>{ready=true;}).catch(e=>{prepared=null;ready=false;throw e;}));
 const rawStatus=loadStatus||createMobileClockStatus({query:async(sql,args)=>(await pool.promise().query(sql,args))[0],now,recordingEnabled:true});
 const status=async employee=>{await ensure();return rawStatus(employee);};
 writer=writer||createMobileClockWriter({pool,ensureDaily:guard,now,consumeVerification:store.consume,recordVerification:store.attach});
 const challenges=new Map(),attempts=new Map();
 const reference=async employee=>{const rows=(await faceService.references(employee)).filter(r=>r.status==='active');if(rows.length!==1)throw fail('Ask HR to enroll one active face reference before recording attendance.');return Number(rows[0].id);};
 const location=async(employee,fix)=>{validateFix(fix);const result=await checkLocation(employee,fix);if(!result.allowed)throw fail(result.message,403);return result;};
 return {prepare:ensure,status,writer,store,isReady:()=>ready,
  async issue(employee,binding,action,fix){
   const instant=now().getTime();for(const [id,c]of challenges)if(c.expiresAt<=instant)challenges.delete(id);for(const [key,a]of attempts)if(instant-a.start>=60000)attempts.delete(key);
   const attempt=attempts.get(employee)||{start:instant,count:0};attempt.count++;attempts.set(employee,attempt);if(attempt.count>3)throw fail('Wait one minute before starting another attendance scan.',429);
   const today=await status(employee);if(store.purgeExpired)await store.purgeExpired();validatePunch(today.record,action,today.classification,serverStamp(now()).time);
   const referenceId=await reference(employee);await location(employee,fix);
   if(challenges.size>=1000)throw fail('Attendance verification is busy. Try again later.',503);
   for(const [id,c]of challenges)if(c.employee===employee&&c.binding===binding)challenges.delete(id);
   const id=crypto.randomUUID(),date=manilaDay(now()).date;challenges.set(id,{employee,binding,action,date,referenceId,issuedAt:instant,expiresAt:instant+180000});
   return {challengeId:id,action,date,mode:'automatic_attendance',protocolVersion:4,durationMs:8000,expiresAt:instant+180000};
  },
  async submit(employee,binding,id,file,fix){
   const challenge=challenges.get(id);if(!challenge||challenge.employee!==employee||challenge.binding!==binding)throw fail('This attendance scan is unavailable for your session. Start again.');
   challenges.delete(id);const time=now().getTime();
   if(time>=challenge.expiresAt||time-challenge.issuedAt<7000||manilaDay(now()).date!==challenge.date)throw fail('This attendance scan expired or is incomplete. Start again.');
   if(!file||file.mimetype!=='video/mp4'||!Buffer.isBuffer(file.buffer)||file.buffer.length<1024||file.buffer.length>12*1024*1024)throw fail('Send a short camera MP4 scan under 12 MB.',400);
   await ensure();if(await reference(employee)!==challenge.referenceId)throw fail('Your enrollment changed. Scan again.');await location(employee,fix);
   const photo=await faceService.readReferenceImage(challenge.referenceId);
   const result=await run('automatic_liveness.py',{reference:photo.toString('base64'),video:file.buffer.toString('base64'),includeReview:true});
   const {reviewImageBase64,...screening}=result;
   if(screening.faceMatched!==true||screening.antiSpoofPassed!==true||screening.motionEvidenceObserved!==true||screening.assessment!=='screening_observed'||screening.pilotChecksPassed!==true)throw fail(screening.message||'The scan did not conclusively verify your face and liveness. Attendance was not recorded.',422);
   if(now().getTime()>=challenge.expiresAt||manilaDay(now()).date!==challenge.date||await reference(employee)!==challenge.referenceId)throw fail('The attendance scan expired or enrollment changed. Scan again.');
   await location(employee,fix);
   if(typeof reviewImageBase64!=='string'||reviewImageBase64.length>1500000)throw fail('A review photo could not be captured. Scan again.',503);
   const image=await faceService.validateReferenceImage({mimetype:'image/jpeg',buffer:Buffer.from(reviewImageBase64,'base64')});
   let issued=false;
   try{
    await store.issue({id,employee,action:challenge.action,date:challenge.date,binding,referenceId:challenge.referenceId,verifiedAt:now().getTime(),fix,image:image.buffer,screening});issued=true;
    const attendance=await writer({employee,action:challenge.action,verificationId:id,sessionBinding:binding});
    return {attendanceRecorded:true,attendance,faceMatched:true,livenessPassed:true,locationPassed:true,message:'Attendance recorded successfully.'};
   }catch(error){if(issued)await store.removeUnconsumed(id).catch(()=>{});throw error;}
  },
 };
}
module.exports={createMobileAttendance};
