const path=require('path'),{spawn}=require('child_process');
const fail=(message,status=503)=>Object.assign(new Error(message),{status});
let running=0;
function runLocalWorker(script,payload){
 if(!['match.py','liveness.py','automatic_liveness.py'].includes(script))return Promise.reject(fail('Invalid local worker.'));
 if(running>=2)return Promise.reject(fail('Local verification is busy. Try again shortly.',429));
 running++;
 return new Promise((resolve,reject)=>{
  const root=path.join(__dirname,'..');
  const python=(script!=='match.py'?process.env.HRIS_LIVENESS_PYTHON:process.env.HRIS_FACE_PYTHON)||path.join(root,'private',script!=='match.py'?'liveness-runtime':'face-runtime','venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  const child=spawn(python,[path.join(root,'local-face',script)],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  let output='',done=false;
  const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);running--;error?reject(error):resolve(value);};
  const timer=setTimeout(()=>{child.kill();finish(fail('Local verification timed out. Start a new test.'));},25000);
  child.on('error',()=>finish(fail('Local face runtime is unavailable. Contact the administrator.')));
  child.stdin.on('error',()=>finish(fail('Local face runtime stopped unexpectedly.')));
  child.stderr.resume();
  child.stdout.on('data',chunk=>{output+=chunk;if(output.length>(script==='automatic_liveness.py'&&payload.includeReview===true?2*1024*1024:32768)){child.kill();finish(fail('Invalid local verification response.'));}});
  child.on('close',code=>{
   if(done)return;
   try{
    if(code!==0)throw Error();
    const result=JSON.parse(output);
    if(result.error)return finish(fail(result.error,result.code==='CAPTURE_QUALITY'?422:503));
    if(typeof result.faceMatched!=='boolean'||result.livenessPassed!==false||result.attendanceRecorded!==false||result.diagnosticOnly!==true)throw Error();
    if(script==='match.py'&&!Number.isFinite(result.cosineSimilarity))throw Error();
    if(script==='liveness.py'&&['challengePassed','antiSpoofPassed','pilotChecksPassed'].some(k=>typeof result[k]!=='boolean'))throw Error();
    if(script==='automatic_liveness.py'&&(['antiSpoofPassed','pilotChecksPassed','motionEvidenceObserved','blinkObserved'].some(k=>typeof result[k]!=='boolean')||!['not_matched','screening_not_confirmed','inconclusive','screening_observed'].includes(result.assessment)))throw Error();
    finish(null,result);
   }catch(_){finish(fail('Local verification could not complete. Start a new test.'));}
  });
  child.stdin.end(JSON.stringify(payload));
 });
}
function compareLocalFaces(reference,probe){return runLocalWorker('match.py',{reference:reference.toString('base64'),probe:probe.toString('base64')});}
function createFaceMatchDiagnostic({service,loadStatus,compare=compareLocalFaces,now=Date.now}){
 return async(employee,file)=>{
  await service.ensureFacialAttendanceSchema();
  await loadStatus(employee); // Enforces active account and derives identity server-side.
  const refs=await service.references(employee),active=refs.filter(r=>r.status==='active');
  if(active.length!==1)throw fail('Ask an administrator to enroll one active face reference first.',409);
  const probe=await service.validateReferenceImage(file);
  const reference=await service.readReferenceImage(Number(active[0].id));
  const result=await compare(reference,probe.buffer);
  const current=(await service.references(employee)).filter(r=>r.status==='active');
  if(current.length!==1||Number(current[0].id)!==Number(active[0].id))throw fail('Your reference changed during the test. Capture again.',409);
  return {...result,referenceId:Number(active[0].id),checkedAt:now(),diagnosticOnly:true,livenessPassed:false,attendanceRecorded:false,
   message:result.faceMatched?'The capture matches your enrolled reference in this diagnostic test. Liveness is not verified.':'The capture did not match your enrolled reference. Try better lighting or ask HR to review enrollment.'};
 };
}
module.exports={compareLocalFaces,createFaceMatchDiagnostic,runLocalWorker};
