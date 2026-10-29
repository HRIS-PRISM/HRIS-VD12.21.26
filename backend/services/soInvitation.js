const {Worker}=require('worker_threads'),path=require('path');
let running=0;const MAX_BYTES=8*1024*1024;
async function extractInvitation(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.length<8||buffer.length>MAX_BYTES||buffer.subarray(0,5).toString()!=='%PDF-')throw Object.assign(Error('Upload a PDF file up to 8 MB.'),{status:400});
 if(running>=2)throw Object.assign(Error('Invitation processing is busy. Try again shortly.'),{status:503});
 running++;
 try{return await new Promise((resolve,reject)=>{
  const worker=new Worker(path.join(__dirname,'soInvitationWorker.js'),{workerData:buffer,resourceLimits:{maxOldGenerationSizeMb:384}});
  let settled=false;const finish=(err,result)=>{if(settled)return;settled=true;clearTimeout(timer);worker.terminate();err?reject(err):resolve(result);};
  const timer=setTimeout(()=>finish(Object.assign(Error('Invitation processing timed out. Try a shorter or clearer PDF, or enter the purpose manually.'),{status:422})),60000);
  worker.once('message',r=>r.error?finish(Object.assign(Error(r.error),{status:422})):finish(null,r));
  worker.once('error',()=>finish(Object.assign(Error('The PDF could not be read. Use a valid invitation PDF.'),{status:422})));
  worker.once('exit',()=>finish(Object.assign(Error('PDF processing stopped. Try another PDF.'),{status:422})));
 });}finally{running--;}
}
module.exports={extractInvitation,MAX_BYTES};
