import React, {useEffect, useRef, useState} from 'react';
import {Alert, Autocomplete, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, TextField, Typography, LinearProgress, Chip, Tooltip} from '@mui/material';
import {DescriptionOutlined as DocIcon,AssignmentOutlined as DetailsIcon,EditOutlined as EditIcon,UploadFileOutlined as UploadIcon,AccessTime as ClockIcon,PrintOutlined as PrintIcon,FileDownloadOutlined as DownloadIcon,ArrowBack as BackIcon} from '@mui/icons-material';
import axios from 'axios';
import useSoConfirm from './useSoConfirm';
import {T,cardSx,controlsSx,dialogProps,menuProps,hideScrollbar,printLetter} from './soStyles';
import API_BASE_URL from '../../apiConfig';
import {getToken} from '../../utils/auth';
const auth=()=>({headers:{Authorization:`Bearer ${getToken()}`}});
const endpoint='/api/staff-development';
const key=()=>{const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');};
async function message(error){if(error.response?.data instanceof Blob){try{return JSON.parse(await error.response.data.text()).error||'The PDF could not be generated.';}catch{return 'The PDF could not be generated.';}}return error.response?.data?.error||error.message||'The request could not be completed.';}
const headerSx={display:'flex',alignItems:'center',flexWrap:'wrap',gap:1,px:2,py:1.25,borderBottom:`1px solid ${T.divider}`};
const titleSx={fontSize:'0.85rem',fontWeight:700,color:T.text};
const chipSx={height:20,fontSize:'0.6rem',fontWeight:700};
function IconTile({children}){return <Box sx={{width:26,height:26,borderRadius:'8px',bgcolor:T.accentFaint,display:'flex',alignItems:'center',justifyContent:'center'}}>{children}</Box>;}
// "07:00:00 AM" -> "7:00 AM"
const shortTime=value=>String(value).replace(/^0/,'').replace(/(\d{1,2}:\d{2}):\d{2}/,'$1');
const shortDay=value=>new Date(value+'T00:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
function OfficialTimes({review}){
 const items=review.items||[],skipped=review.skipped||[];
 const groups=[...new Set(items.map(i=>i.employeeName||i.employee))].map(name=>[name,items.filter(i=>(i.employeeName||i.employee)===name)]);
 return <Box>
 <Box sx={{display:'flex',alignItems:'baseline',justifyContent:'space-between',flexWrap:'wrap',gap:1,mb:1}}><Typography sx={titleSx}>Proposed official times</Typography><Typography sx={{fontSize:'0.7rem',color:T.muted}}>{items.length} employee-{items.length===1?'day':'days'} · {skipped.length} skipped</Typography></Box>
 <Box sx={{maxHeight:260,overflow:'auto',display:'flex',flexDirection:'column',gap:1}}>
 {groups.map(([name,days])=><Box key={name} sx={{flexShrink:0,border:`1px solid ${T.accentBorder}`,borderRadius:2,overflow:'hidden'}}>
 <Typography sx={{px:1.25,py:0.75,fontSize:'0.75rem',fontWeight:700,color:T.accent,bgcolor:T.accentFaint}}>{name}</Typography>
 {days.map((i,n)=>{const [timeIn,breakOut,breakIn,timeOut]=Object.values(i.times||{});return <Box key={n} sx={{display:'flex',justifyContent:'space-between',gap:1,px:1.25,py:0.75,borderTop:`1px solid ${T.divider}`}}><Typography sx={{fontSize:'0.75rem',fontWeight:600,whiteSpace:'nowrap'}}>{shortDay(i.date)}</Typography><Box sx={{textAlign:'right'}}><Typography sx={{fontSize:'0.75rem',fontWeight:700}}>{[timeIn,timeOut].filter(Boolean).map(shortTime).join(' – ')}</Typography><Typography sx={{fontSize:'0.68rem',color:T.muted}}>{breakOut&&breakIn?`Break ${shortTime(breakOut)} – ${shortTime(breakIn)}`:'No break scheduled'}</Typography></Box></Box>;})}
 </Box>)}
 {skipped.length>0&&<Box sx={{flexShrink:0,border:`1px solid ${T.divider}`,borderRadius:2,px:1.25,py:0.75,bgcolor:'#faf8f7'}}><Typography sx={{fontSize:'0.72rem',fontWeight:700}}>Skipped dates</Typography>{skipped.map((i,n)=><Typography key={n} sx={{fontSize:'0.7rem',color:T.muted}}>{i.employee} · {shortDay(i.date)} · {i.reason}</Typography>)}</Box>}
 </Box></Box>;
}
export default function StaffDevelopmentForm({access,onClear,onSubmitted,viewing,onCloseViewing,onDownloadViewing,onSaveViewing}){
 // A submitted request picked from the list takes over the preview panel.
 const previewPanel=useRef(null);
 useEffect(()=>{if(viewing)previewPanel.current?.scrollIntoView({behavior:'smooth',block:'nearest'});},[viewing?.id]);
 const [people,setPeople]=useState([]),[loading,setLoading]=useState(true),[selected,setSelected]=useState([]),[start,setStart]=useState(''),[end,setEnd]=useState(''),[purpose,setPurpose]=useState(''),[office,setOffice]=useState(access.offices?.length===1?access.offices[0].code:''),[noted,setNoted]=useState('');
 const [invitation,setInvitation]=useState(null),[draft,setDraft]=useState(null),[edits,setEdits]=useState(null),[editor,setEditor]=useState(null),[review,setReview]=useState(null),[reviewedBody,setReviewedBody]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const requestKey=useRef(null),submittedBody=useRef(null);
 const [ask,confirmDialog]=useSoConfirm();
 useEffect(()=>{let alive=true;axios.get(`${API_BASE_URL}${endpoint}/employees`,auth()).then(r=>{if(alive)setPeople(r.data);}).catch(async e=>{if(alive)setError(await message(e));}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[]);
 const body={employees:selected.map(p=>p.employeeNumber).sort(),startDate:start,endDate:end,purpose:purpose.trim(),...(office?{officeCode:office}:{}),...(noted?{notedByKey:noted}:{}),...(invitation?{invitationId:invitation.invitationId}:{}),...(edits?{letterEdits:edits}:{})};
 const serialized=JSON.stringify(body);
 const ready=!loading&&selected.length>0&&selected.length<=100&&start&&end&&start<=end&&purpose.trim().length>=5&&purpose.length<=1000&&(access.mode==='manager'?!!office:!!noted);
 const currentReview=reviewedBody===serialized?review:null;
 // On-screen letter: follows every field as it is typed.
 const [paper,setPaper]=useState('');
 const signatory=(access.notedBy||[]).find(n=>n.key===noted);
 const partial=JSON.stringify({employees:selected.map(p=>({employeeNumber:p.employeeNumber,employeeName:p.employeeName,departmentName:p.departmentName})),startDate:start,endDate:end,purpose,invitationFilename:invitation?.filename,letterEdits:edits,managerFiling:access.mode==='manager',officeName:access.mode==='manager'?(access.offices||[]).find(o=>o.code===office)?.name:signatory?.officeName,notedBy:signatory?{name:signatory.name,title:signatory.title,officeName:signatory.officeName}:null});
 useEffect(()=>{const controller=new AbortController();const timer=setTimeout(()=>{axios.post(`${API_BASE_URL}${endpoint}/preview/live`,JSON.parse(partial),{...auth(),signal:controller.signal}).then(r=>{rememberScroll();setPaper(r.data.html);}).catch(()=>{});},300);return()=>{clearTimeout(timer);controller.abort();};},[partial]);
 const [live,setLive]=useState(null),[liveBusy,setLiveBusy]=useState(false),[liveError,setLiveError]=useState('');
 useEffect(()=>{
  setLiveError('');
  if(!ready){setLive(null);setLiveBusy(false);return undefined;}
  const controller=new AbortController();setLiveBusy(true);
  const timer=setTimeout(async()=>{try{const r=await axios.post(`${API_BASE_URL}${endpoint}/preview/pdf`,JSON.parse(serialized),{...auth(),responseType:'blob',signal:controller.signal});if(!controller.signal.aborted)setLive(URL.createObjectURL(r.data));}catch(e){const text=await message(e);if(!controller.signal.aborted){setLive(null);setLiveError(text);}}finally{if(!controller.signal.aborted)setLiveBusy(false);}},900);
  return()=>{clearTimeout(timer);controller.abort();};
 },[serialized,ready]);
 useEffect(()=>()=>{if(live)URL.revokeObjectURL(live);},[live]);
 const missing=[!selected.length&&'Choose the employee(s)',access.mode==='manager'?!office&&'Choose the requesting office':!noted&&'Choose who it is noted by',(!start||!end||start>end)&&'Set a valid start and end date',purpose.trim().length<5&&'Write the purpose / training details'].filter(Boolean);
 // Each new draft reloads the frame, so its scroll position is carried over.
 const paperFrame=useRef(null),paperScroll=useRef(0);
 const rememberScroll=()=>{const frame=paperFrame.current,page=frame?.contentDocument?.scrollingElement;if(page&&frame.dataset.draft)paperScroll.current=page.scrollTop;};
 useEffect(()=>{setEditor(null);setError('');},[viewing?.id]);
 const onPaperLoad=()=>{const doc=paperFrame.current?.contentDocument;if(!doc)return;if(!viewing&&doc.scrollingElement)doc.scrollingElement.scrollTop=paperScroll.current;if(!editor)return;doc.querySelectorAll('[data-edit]').forEach(node=>{node.setAttribute('contenteditable','plaintext-only');node.setAttribute('spellcheck','true');node.style.cssText+=';outline:1.5px dashed #6d2323;outline-offset:3px;background:#fff8f0;cursor:text';});};
 const saveWordingEdits=()=>{
  const doc=paperFrame.current?.contentDocument,text={},limits={subject:200,salutation:150,body:10000,closing:150};
  for(const [name,max] of Object.entries(limits)){text[name]=(doc?.querySelector(`[data-edit="${name}"]`)?.innerText||'').replace(/ /g,' ').trim();if(!text[name]){setError(`The ${name} cannot be empty.`);return;}if(text[name].length>max){setError(`The ${name} is too long (limit ${max} characters).`);return;}}
  setError('');
  if(viewing){perform(async()=>{await onSaveViewing(viewing.id,text);setEditor(null);});return;}
  setEdits(text);setEditor(null);setConfirmed(false);
 };
 const perform=async fn=>{setBusy(true);setError('');try{await fn();}catch(e){setError(await message(e));}finally{setBusy(false);}};
 const upload=file=>{if(!file)return;if(file.size>8*1024*1024||!file.name.toLowerCase().endsWith('.pdf')){setError('Select one PDF invitation up to 8 MB.');return;}perform(async()=>{const data=new FormData();data.append('invitation',file);const r=await axios.post(`${API_BASE_URL}${endpoint}/invitations`,data,auth());setInvitation({invitationId:r.data.invitationId,filename:r.data.filename});setDraft(r.data);setReview(null);setConfirmed(false);});};
 const submit=()=>perform(async()=>{if(!currentReview||!confirmed)return;if(submittedBody.current!==serialized){requestKey.current=key();submittedBody.current=serialized;}const r=await axios.post(`${API_BASE_URL}${endpoint}/requests`,{...body,requestKey:requestKey.current},auth());onSubmitted(r.data);});
 const done=[selected.length>0,access.mode==='manager'?!!office:!!noted,!!(start&&end&&start<=end),purpose.trim().length>=5].filter(Boolean).length;
 return <Box component="section" sx={{...controlsSx,display:'grid',gridTemplateColumns:{xs:'minmax(0,1fr)',md:'minmax(0,1fr) 340px'},gap:2}}>
 <Box ref={previewPanel} sx={{...cardSx,display:'flex',flexDirection:'column',height:{md:'var(--so-fit, calc(100vh - 330px))'},minHeight:{xs:'80vh',md:320}}}>
 <Box sx={headerSx}><IconTile><DocIcon sx={{fontSize:15,color:T.accent}}/></IconTile><Typography sx={titleSx}>Letter preview</Typography><Chip size="small" label={viewing?`SO #${viewing.id}`:'DRAFT'} sx={chipSx}/><Box sx={{flex:1}}/>
 {editor&&<><Button size="small" variant="outlined" disabled={busy} onClick={()=>{setEditor(null);setError('');}}>Cancel</Button><Button size="small" variant="contained" disabled={busy} onClick={saveWordingEdits}>{viewing?'Save wording':'Use edited wording'}</Button></>}
 {!editor&&<>
 {viewing&&<Button size="small" variant="contained" startIcon={<BackIcon/>} onClick={onCloseViewing}>Back to draft</Button>}
 {(viewing||ready)&&<Tooltip title={viewing?(viewing.canEdit?'':'Only the requester can edit, and only before the VP / Manager reviews it.'):(ready?'':'Fill in all required fields first.')}><span><Button size="small" variant="outlined" startIcon={<EditIcon/>} disabled={busy||(viewing?!viewing.canEdit:!ready)} onClick={()=>{setError('');rememberScroll();setEditor({html:viewing?viewing.html:paper});}}>Edit letter wording</Button></span></Tooltip>}
 <Button size="small" variant="outlined" startIcon={<PrintIcon/>} disabled={viewing?false:!ready||!paper} onClick={()=>printLetter(viewing?viewing.html:paper)}>Print</Button>
 <Button size="small" variant="outlined" startIcon={<DownloadIcon/>} disabled={viewing?false:!live} {...(viewing?{onClick:()=>onDownloadViewing(viewing.id)}:{component:'a',href:live||undefined,download:'SO-request-draft.pdf'})}>Download PDF</Button></>}
 </Box>
 {editor&&<Alert severity={error?'error':'info'} sx={{borderRadius:0,flexShrink:0}}>{error||'Click inside a dashed box on the letter and type. Press Enter for a new line.'}</Alert>}
 {!viewing&&liveBusy&&<LinearProgress sx={{flexShrink:0}}/>}
 <Box sx={{flex:1,minHeight:0,bgcolor:'#f1eeed',display:'flex',flexDirection:'column',alignItems:'center',p:2,overflow:'auto'}}>
 {!viewing&&liveError&&<Alert severity="warning" sx={{width:'100%',maxWidth:794,mb:1,flexShrink:0}}>{liveError}</Alert>}
 {viewing||paper?<Box component="iframe" key={editor?'edit':'view'} ref={paperFrame} onLoad={onPaperLoad} data-draft={viewing?undefined:'true'} title="SO request letter" sandbox="allow-same-origin" srcDoc={hideScrollbar(editor?editor.html:viewing?viewing.html:paper)} sx={{width:'100%',maxWidth:794,flex:1,minHeight:0,border:0,bgcolor:'#fff',boxShadow:2}}/>:<Box sx={{width:'100%',maxWidth:600,flex:1,bgcolor:'#fff',boxShadow:2,display:'flex',alignItems:'center',justifyContent:'center'}}><Typography sx={{fontSize:'0.85rem',color:T.muted}}>Loading the letter preview...</Typography></Box>}
 </Box></Box>

 <Box sx={{...cardSx,display:'flex',flexDirection:'column',height:{md:'var(--so-fit, calc(100vh - 330px))'},minHeight:{md:320},'& .MuiAutocomplete-tag':{maxWidth:'calc(100% - 8px)'}}}>
 <Box sx={headerSx}><IconTile><DetailsIcon sx={{fontSize:15,color:T.accent}}/></IconTile><Typography sx={titleSx}>Request details</Typography><Box sx={{flex:1}}/><Typography sx={{fontSize:'0.75rem',fontWeight:700}}>{done} / 4</Typography></Box>
 <Stack spacing={2} sx={{flex:1,minHeight:0,overflowY:{md:'auto'},overflowX:'hidden',p:2,'& > *':{flexShrink:0}}}>
 <Box sx={{p:1.5,borderRadius:2,bgcolor:'#faf8f7',border:`1px solid ${T.divider}`}}><Box sx={{display:'flex',justifyContent:'space-between',mb:0.75}}><Typography sx={{fontSize:'0.75rem',fontWeight:600}}>Completion</Typography><Typography sx={{fontSize:'0.85rem',fontWeight:800,color:T.accent}}>{done*25}%</Typography></Box><LinearProgress variant="determinate" value={done*25} sx={{height:6,borderRadius:3,bgcolor:'rgba(109,35,35,0.1)','& .MuiLinearProgress-bar':{bgcolor:T.accent}}}/></Box>
 {error&&<Alert severity="error">{error}</Alert>}
 <fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><Stack spacing={2}>
 <Step n="1" title="Who is attending"/>
 <Field label="Employee(s) *"><Autocomplete multiple loading={loading} options={people} value={selected} onChange={(_,v)=>{setSelected(v);setConfirmed(false);}} isOptionEqualToValue={(a,b)=>a.employeeNumber===b.employeeNumber} getOptionLabel={p=>`${p.employeeName||p.employeeNumber} (${p.employeeNumber})${p.departmentName?' - '+p.departmentName:''}`} renderInput={params=><TextField {...params} size="small" placeholder={selected.length?'':'Add an employee...'} inputProps={{...params.inputProps,'aria-label':'Employee(s)'}} helperText="Yourself and/or employees in your assigned scope."/>}/></Field>
 {access.mode==='manager'?<Field label="Requesting department / office *"><TextField SelectProps={{MenuProps:menuProps}} fullWidth size="small" select required inputProps={{'aria-label':'Requesting department / office'}} value={office} onChange={e=>{setOffice(e.target.value);setConfirmed(false);}}>{(access.offices||[]).map(o=><MenuItem key={o.code} value={o.code}>{o.name}</MenuItem>)}</TextField></Field>:<Field label="Noted by *"><TextField SelectProps={{MenuProps:menuProps}} fullWidth size="small" select required inputProps={{'aria-label':'Noted by'}} value={noted} onChange={e=>{setNoted(e.target.value);setConfirmed(false);}} helperText="The requesting office is set automatically from this person.">{(access.notedBy||[]).map(n=><MenuItem key={n.key} value={n.key}>{n.name} - {n.title} ({n.officeName})</MenuItem>)}</TextField></Field>}
 {access.mode!=='manager'&&!(access.notedBy||[]).length&&<Alert severity="warning">No current related signatory is available. Ask HR to confirm your department and supervisor assignments.</Alert>}
 <Step n="2" title="Dates and invitation"/>
 <Stack direction="row" spacing={1.5}><Field label="Start date *"><TextField fullWidth size="small" required type="date" inputProps={{'aria-label':'Start date'}} value={start} onChange={e=>{setStart(e.target.value);setConfirmed(false);}}/></Field><Field label="End date *"><TextField fullWidth size="small" required type="date" inputProps={{'aria-label':'End date'}} value={end} onChange={e=>{setEnd(e.target.value);setConfirmed(false);}}/></Field></Stack>
 <Button component="label" variant="outlined" startIcon={<UploadIcon/>} sx={{justifyContent:'flex-start',py:1,textAlign:'left'}}><Box>Upload invitation PDF<Typography sx={{fontSize:'0.7rem',color:T.muted}}>Optional · PDF up to 8 MB</Typography></Box><input type="file" accept="application/pdf,.pdf" hidden onChange={e=>{upload(e.target.files?.[0]);e.target.value='';}}/></Button>
 {invitation&&<Typography sx={{fontSize:'0.8rem'}}>Attached: {invitation.filename} <Button size="small" onClick={()=>{setInvitation(null);setDraft(null);setConfirmed(false);}}>Remove attachment</Button></Typography>}
 <Step n="3" title="Purpose and official times"/>
 <Field label="Purpose / training details *"><TextField fullWidth required multiline minRows={4} placeholder="e.g. Regional workshop on data privacy, organized by ..." value={purpose} onChange={e=>{setPurpose(e.target.value);setConfirmed(false);}} inputProps={{maxLength:1000,'aria-label':'Purpose / training details'}} helperText={`Shown in the letter as written · ${purpose.length}/1000`}/></Field>
 {edits&&<Alert severity="info">Custom letter wording is active. After changing dates, employees or purpose, review that wording again.<Button onClick={async()=>{if(await ask({title:'Use generated wording?',message:'Your custom wording will be discarded and the letter will return to the generated version.',confirmLabel:'Discard wording'})){setEdits(null);setConfirmed(false);}}}>Use generated wording</Button></Alert>}
 <Button variant="outlined" startIcon={<ClockIcon/>} disabled={!ready||busy} onClick={()=>perform(async()=>{const r=await axios.post(`${API_BASE_URL}${endpoint}/preview`,body,auth());setReview(r.data);setReviewedBody(serialized);setConfirmed(false);})}>Review official times</Button>
 </Stack></fieldset>
 {currentReview&&<><OfficialTimes review={currentReview}/><Box sx={{p:1,borderRadius:2,bgcolor:confirmed?T.accentFaint:'#faf8f7',border:`1px solid ${confirmed?T.accent:T.divider}`}}><FormControlLabel sx={{m:0,alignItems:'flex-start',gap:0.5}} control={<Checkbox size="small" sx={{p:0.25}} checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>} label={<Typography sx={{fontSize:'0.75rem',lineHeight:1.5}}>I reviewed the employees, dates, purpose, signatories and proposed official times.</Typography>}/></Box></>}
 {!currentReview&&review&&<Alert severity="info">Details changed. Review official times again before submitting.</Alert>}
 </Stack>
 <Box sx={{display:'flex',alignItems:'center',gap:1,px:2,py:1.25,borderTop:`1px solid ${T.divider}`}}><Typography title={missing.join(' · ')} sx={{flex:1,fontSize:'0.72rem',color:T.muted}}>{missing.length?`${missing.length} required ${missing.length===1?'item':'items'} left`:!currentReview?'Review official times':!confirmed?'Tick the confirmation':'Ready to submit'}</Typography><Button size="small" variant="outlined" disabled={busy} onClick={async()=>{if(await ask({title:'Clear the form?',message:'Everything you entered in this request form will be removed.',confirmLabel:'Clear form'}))onClear();}}>Clear</Button><Button size="small" variant="contained" disabled={busy||!ready||!currentReview||!confirmed} onClick={submit}>{busy?'Processing...':'Submit request'}</Button></Box>
 </Box>
 {confirmDialog}
 <Dialog PaperProps={dialogProps} open={!!draft} onClose={()=>setDraft(null)} fullWidth maxWidth="sm"><DialogTitle>Invitation draft for review</DialogTitle><DialogContent><Typography variant="h6">{draft?.details?.title||'No reliable title detected'}</Typography><Typography sx={{whiteSpace:'pre-wrap',my:2}}>{draft?.purpose}</Typography>{draft?.dateRange&&<Typography>Detected dates: {draft.dateRange.startDate} to {draft.dateRange.endDate}</Typography>}{draft?.warnings?.map((w,i)=><Alert key={i} severity="warning" sx={{my:1}}>{w}</Alert>)}</DialogContent><DialogActions><Button onClick={()=>setDraft(null)}>Keep current details</Button><Button onClick={()=>{if(draft.purpose)setPurpose(draft.purpose);if(draft.dateRange?.startDate&&draft.dateRange?.endDate){setStart(draft.dateRange.startDate);setEnd(draft.dateRange.endDate);}setDraft(null);setConfirmed(false);}}>Use draft and detected dates</Button></DialogActions></Dialog>
 </Box>;
}
function Field({label,children}){return <Box sx={{flex:1,minWidth:0}}><Typography sx={{fontSize:'0.78rem',fontWeight:700,color:T.accent,mb:0.75}}>{label}</Typography>{children}</Box>;}
function Step({n,title}){return <Box sx={{display:'flex',alignItems:'center',gap:1,pb:0.75,borderBottom:`1px solid ${T.accentBorder}`}}><Box sx={{width:20,height:20,borderRadius:'6px',bgcolor:T.accentFaint,color:T.accent,display:'flex',alignItems:'center',justifyContent:'center',fontSize:'0.7rem',fontWeight:700}}>{n}</Box><Typography sx={{fontSize:'0.7rem',fontWeight:700,color:T.accent,textTransform:'uppercase',letterSpacing:'0.07em'}}>{title}</Typography></Box>;}
