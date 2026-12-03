const fs=require('fs'),path=require('path');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function date(value){if(!value)return '';const d=new Date(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T12:00:00+08:00':value);return Number.isNaN(+d)?'':d.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric',timeZone:'Asia/Manila'});}
function letterText(d){
 const blank=value=>d.template?value:'';
 const people=d.employees||[],self=people.length===1&&people[0].employeeNumber===d.requesterNumber;
 const participant=!people.length?blank('[employee name(s)]'):people.length<=5?people.map(p=>`${p.employeeName||p.employeeNumber} (${p.employeeNumber})`).join('; '):`${people.length} employees listed in the attached participant roster`;
 const defaults={subject:'Request for Issuance of Staff Development Order',salutation:'Dear Dr. Mamaradlo:',body:[`I respectfully request the issuance of a Staff Development Order authorizing ${self?'my participation':`the participation of ${participant}`} for the period ${date(d.startDate)||blank('[start date]')}${d.startDate!==d.endDate||(d.template&&!d.startDate)?` to ${date(d.endDate)||blank('[end date]')}`:''}.`,d.purpose||blank('[Purpose / training details]'),d.invitationFilename?`Attached is the invitation (${d.invitationFilename}) for your reference and consideration.`:'The request is submitted for your reference and consideration.','Thank you for your support of our professional development. I respectfully seek your favorable approval of this request.'].filter(Boolean).join('\n\n'),closing:'Respectfully yours,'};
 return {...defaults,...(d.letterEdits||{})};
}
function renderStaffDevelopmentHtml(d){
 const text=letterText(d);
 const seal=fs.readFileSync(path.join(__dirname,'../assets/so-template/image1.png')).toString('base64');
 const bagong=fs.readFileSync(path.join(__dirname,'../assets/so-template/bagong-pilipinas.png')).toString('base64');
 const people=d.employees||[],self=people.length===1&&people[0].employeeNumber===d.requesterNumber;
 const participant=people.length<=5?people.map(p=>`${p.employeeName||p.employeeNumber} (${p.employeeNumber})`).join('; '):`${people.length} employees listed in the attached participant roster`;
 const status=d.template?'TEMPLATE - Fill in the form to complete this letter.':d.status==='draft'?'DRAFT PREVIEW - Not submitted. No request or attendance changes have been saved.':d.status==='preapproved'?'President pre-approved. Awaiting HR verification of hard-copy attachments; attendance is unchanged.':d.status==='approved'?`Final approval recorded ${date(d.decidedAt)}.`:d.status==='denied'?'Request denied.':'For President consideration; this request does not authorize attendance changes.';
 return `<!doctype html><html><head><meta charset="utf-8"><style>
 @page{size:A4;margin:14mm 25.4mm 22mm}*{box-sizing:border-box}body{font-family:'Times New Roman',serif;font-size:12pt;line-height:1.15;color:#000;margin:0}header{position:relative;text-align:center;min-height:27mm;padding:0 23mm}header img{position:absolute;left:0;top:0;width:21mm;height:21mm;object-fit:contain}header img.bagong{left:auto;right:0}header p{margin:0;text-align:center}h2{font-size:12pt;text-align:center;font-style:italic;margin:6mm 0 12mm}p{margin:0 0 4mm;text-align:justify} .date{text-align:right;margin-bottom:9mm}.address{margin-bottom:8mm}.subject{font-weight:bold;margin-bottom:5mm}.sign{break-inside:avoid;margin-top:8mm}.sign p{text-align:left}.name{margin-top:9mm;margin-bottom:0;font-weight:bold}.metadata{font-size:9pt;border-top:0.4pt solid #777;margin-top:6mm;padding-top:2mm;text-align:left}.roster{break-before:page}table{border-collapse:collapse;width:100%;font-size:11pt}th,td{border:0.5pt solid black;text-align:left;padding:2mm}thead{display:table-header-group}tr{break-inside:avoid}
 </style></head><body><header><img src="data:image/png;base64,${seal}"/><img class="bagong" src="data:image/png;base64,${bagong}"/><p>Republic of the Philippines</p><p><b>EULOGIO &ldquo;AMANG&rdquo; RODRIGUEZ<br>INSTITUTE OF SCIENCE AND TECHNOLOGY</b></p><p>Nagtahan, Sampaloc, Manila</p></header>
 <h2>${esc(d.departments||'STAFF DEVELOPMENT REQUEST')}</h2><p class="date">${esc(date(d.createdAt))}</p>
 <p class="address"><b>Dr. ROGELIO T. MAMARADLO</b><br>President<br>Eulogio &ldquo;Amang&rdquo; Rodriguez Institute of Science and Technology<br>Nagtahan, Sampaloc, Manila</p>
 <p class="subject">Subject: <span data-edit="subject">${esc(text.subject)}</span></p><p data-edit="salutation">${esc(text.salutation)}</p>
 <div data-edit="body">${text.body.split(/\n+/).filter(Boolean).map(p=>`<p>${esc(p)}</p>`).join('')}</div>
 ${d.letterEdits&&!d.template?`<p class="metadata">Requested dates: ${esc(date(d.startDate))} to ${esc(date(d.endDate))}. Selected employees: ${people.length<=5?esc(participant):`${people.length} (see participant roster)`}.</p>`:''}
 <div class="sign"><p data-edit="closing">${esc(text.closing)}</p><p class="name">${esc(d.requesterName)}</p><p>${esc(d.requesterRole||'Requesting Dean / Manager')}</p>${d.notedBy?`<p style="margin-top:8mm">Noted by:</p><p class="name">${esc(d.notedBy.name)}</p><p>${esc(d.notedBy.title)}<br>${esc(d.notedBy.officeName)}</p>`:Object.prototype.hasOwnProperty.call(d,'notedBy')?'':`<p style="margin-top:8mm">Noted by:</p><p style="margin-top:8mm">________________________________<br>Name and designation</p>`}</div>
 <p class="metadata">SO request #${esc(d.id)} &bull; ${esc(status)} Recorded names are typed; handwritten signatures are not generated. ${d.notedBy?'A Noted by name identifies the selected signatory and does not record their approval.':''}</p>
 ${people.length>5?`<section class="roster"><p><b>Participants for SO request #${esc(d.id)}</b></p><p>${esc(date(d.startDate))} to ${esc(date(d.endDate))}</p><table><thead><tr><th>Employee number</th><th>Employee name</th><th>Department</th></tr></thead><tbody>${people.map(p=>`<tr><td>${esc(p.employeeNumber)}</td><td>${esc(p.employeeName)}</td><td>${esc(p.departmentName)}</td></tr>`).join('')}</tbody></table></section>`:''}
 </body></html>`;
}
async function renderStaffDevelopmentPdf(data){return require('./leaveFormPdf').renderHtmlPdf(renderStaffDevelopmentHtml(data));}
module.exports={renderStaffDevelopmentHtml,renderStaffDevelopmentPdf,letterText};
