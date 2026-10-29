const crypto=require('crypto');
const {runLocalWorker}=require('./localFaceMatching');
const fail=(message,status=409)=>Object.assign(new Error(message),{status});
function sessionBinding(req){return crypto.createHash('sha256').update(String(req.headers.authorization||'')).digest('hex');}
function createLocalLiveness({service,loadStatus,run=runLocalWorker,now=Date.now}){
 const challenges=new Map(),attempts=new Map();
 function clean(){const time=now();for(const [id,c]of challenges)if(c.expiresAt<=time)challenges.delete(id);for(const [key,a]of attempts)if(time-a.start>=60000)attempts.delete(key);}
 async function activeReference(employee){
  await service.ensureFacialAttendanceSchema();await loadStatus(employee);
  const active=(await service.references(employee)).filter(r=>r.status==='active');
  if(active.length!==1)throw fail('Ask an administrator to enroll one active reference before scanning.');
  return Number(active[0].id);
 }
 return {
  async issue(employee,binding){
   clean();const time=now(),attempt=attempts.get(employee)||{count:0,start:time};attempt.count++;attempts.set(employee,attempt);
   if(attempt.count>3)throw fail('Wait one minute before starting another camera scan.',429);
   const referenceId=await activeReference(employee);
   if(challenges.size>=1000)throw fail('Screening is busy. Try again later.',503);
   for(const [id,c]of challenges)if(c.employee===employee&&c.binding===binding)challenges.delete(id);
   const id=crypto.randomUUID(),challenge={employee,binding,referenceId,issuedAt:time,expiresAt:time+180000};challenges.set(id,challenge);
   return {challengeId:id,mode:'automatic',protocolVersion:3,durationMs:8000,expiresAt:challenge.expiresAt,minimumCaptureMs:7000,diagnosticOnly:true,attendanceRecorded:false};
  },
  async submit(employee,binding,id,file){
   const challenge=challenges.get(id);
   if(!challenge||challenge.employee!==employee||challenge.binding!==binding)throw fail('This scan is unavailable for your session. Start a new scan.');
   challenges.delete(id); // Synchronous consumption prevents concurrent/repeated reuse.
   if(now()>=challenge.expiresAt)throw fail('The scan expired. Start a new scan.');
   if(now()-challenge.issuedAt<7000)throw fail('The camera scan was incomplete. Start a new scan.');
   if(!file||file.mimetype!=='video/mp4'||!Buffer.isBuffer(file.buffer)||file.buffer.length<1024||file.buffer.length>12*1024*1024)throw fail('Send one short camera MP4 clip under 12 MB.',400);
   if(await activeReference(employee)!==challenge.referenceId)throw fail('Your enrollment changed. Start a new scan.');
   const reference=await service.readReferenceImage(challenge.referenceId);
   const result=await run('automatic_liveness.py',{reference:reference.toString('base64'),video:file.buffer.toString('base64')});
   if(now()>=challenge.expiresAt||await activeReference(employee)!==challenge.referenceId)throw fail('The scan expired or enrollment changed. Start a new scan.');
   return {...result,mode:'automatic',diagnosticOnly:true,livenessPassed:false,attendanceRecorded:false};
  },
 };
}
module.exports={createLocalLiveness,sessionBinding};
