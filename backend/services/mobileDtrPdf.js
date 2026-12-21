const fs=require('fs');
const puppeteer=require('puppeteer-core');
const renderer=require('../generated/mobileDtrRenderer.cjs');
let browserPromise;
let activeJobs=0;

async function browser() {
  if(!browserPromise) {
    const executablePath=[process.env.DTR_CHROME_PATH,
      process.env.PROGRAMFILES && `${process.env.PROGRAMFILES}/Google/Chrome/Application/chrome.exe`,
      process.env['PROGRAMFILES(X86)'] && `${process.env['PROGRAMFILES(X86)']}/Microsoft/Edge/Application/msedge.exe`,
      '/usr/bin/chromium','/usr/bin/google-chrome'].find(p=>p&&fs.existsSync(p));
    if(!executablePath)throw Object.assign(new Error('DTR PDF rendering is not configured on the server.'),{status:503});
    browserPromise=puppeteer.launch({executablePath,headless:true,timeout:20000}).then(instance=>{
      instance.once('disconnected',()=>{browserPromise=null;}); return instance;
    }).catch(error=>{browserPromise=null;throw error;});
  }
  return browserPromise;
}

async function renderMobileDtrPdf(data,period,options) {
  if(activeJobs>=2)throw Object.assign(new Error('DTR printing is busy. Please try again shortly.'),{status:503});
  activeJobs++;
  let page;
  try {
    page=await (await browser()).newPage();
    page.setDefaultTimeout(20000);
    await page.setViewport({width:1000,height:1200});
    // The document is fully self-contained: no remote images, scripts or links.
    await page.setRequestInterception(true);
    page.on('request',request=> /^(data:|about:)/.test(request.url()) ? request.continue() : request.abort());
    await page.setContent(renderer.renderMobileDtr(data,period,options),{waitUntil:'load',timeout:20000});
    await page.emulateMediaType('print');
    await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()));});
    // Invoke the exact web fit function, with the same shared page dimensions.
    await page.evaluate(`(${renderer.fitDtrToPageWithSize.toString()})(document,${renderer.dtrPageSize.widthMm},${renderer.dtrPageSize.heightMm})`);
    return Buffer.from(await page.pdf({format:'A4',printBackground:true,preferCSSPageSize:true,timeout:20000}));
  } finally { if(page)await page.close().catch(()=>{});activeJobs--; }
}
async function closeMobileDtrBrowser(){if(browserPromise){const instance=await browserPromise;await instance.close();browserPromise=null;}}
module.exports={renderMobileDtrPdf,closeMobileDtrBrowser};
