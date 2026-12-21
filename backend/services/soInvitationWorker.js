const {parentPort,workerData}=require('worker_threads');
(async()=>{
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const task=getDocument({data:new Uint8Array(workerData),isEvalSupported:false,useSystemFonts:true,disableFontFace:true});let doc,ocr;
 try{
  doc=await task.promise;if(doc.numPages>20)throw Error('Use an invitation PDF of 20 pages or fewer.');
  let text='',ocrPages=0;
  for(let i=1;i<=doc.numPages;i++){
   const page=await doc.getPage(i),content=await page.getTextContent();let pageText='';
   for(const item of content.items)pageText+=(item.str||'')+(item.hasEOL?'\n':' ');
   if(pageText.replace(/\s/g,'').length<30){
    if(++ocrPages>5)throw Error('Scanned invitations are limited to 5 pages. Upload a searchable PDF or enter the purpose manually.');
    if(!ocr){ocr=await require('tesseract.js').createWorker('eng',1,{langPath:require('path').join(__dirname,'../assets/ocr'),gzip:false,cacheMethod:'none'});}
    const {createCanvas}=require('@napi-rs/canvas');const base=page.getViewport({scale:1});const viewport=page.getViewport({scale:Math.min(2,1800/Math.max(base.width,base.height))});
    const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    pageText=(await ocr.recognize(canvas.toBuffer('image/png'))).data.text;
   }
   text+=pageText+'\n';if(text.length>100000)throw Error('The invitation contains too much text. Upload a shorter PDF.');page.cleanup();
  }
  if(text.replace(/\s/g,'').length<30)throw Error('No readable text was found. Use a clearer PDF or enter the purpose manually.');
  parentPort.postMessage({text,ocrPages,pages:doc.numPages});
 }finally{if(ocr)await ocr.terminate();if(doc)await doc.destroy();else await task.destroy();}
})().catch(e=>parentPort.postMessage({error:e.name==='PasswordException'?'Password-protected PDFs are not supported. Upload an unlocked copy.':e.message||'The PDF could not be read.'}));
