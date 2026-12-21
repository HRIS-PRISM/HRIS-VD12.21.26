import StaffDevelopmentForm from './StaffDevelopmentForm';
import useSoConfirm from './useSoConfirm';
import React,{useEffect,useRef,useState} from 'react';
import {Box,Button,Typography,Alert,TextField,Stack,MenuItem,Card,Chip,IconButton,Tooltip,Avatar,Table,TableHead,TableBody,TableRow,TableCell,TableContainer,Dialog,Popover} from '@mui/material';
import {Assignment as OrderIcon,Refresh as RefreshIcon,FormatListBulleted as ListIcon,PeopleOutline as PeopleIcon,PersonOutline as PersonIcon,Close as CloseIcon,AccessTime as ClockIcon,CalendarToday as CalendarIcon,Event as EventIcon,DescriptionOutlined as LetterIcon,AttachFile as ClipIcon,InfoOutlined as HelpIcon} from '@mui/icons-material';
import {T,font,cardSx,controlsSx,menuProps} from './soStyles';
import axios from 'axios';import API_BASE_URL from '../../apiConfig';import {getToken,getUserInfo} from '../../utils/auth';
const config=()=>({headers:{Authorization:`Bearer ${getToken()}`}});
const api='/api/staff-development';
const labels={reviewer_pending:'Awaiting assigned VP/Manager pre-approval',pending:'Awaiting President pre-approval',preapproved:'President pre-approved - attendance prepared; awaiting HR final approval',approved:'HR final approved',denied:'Denied'};
const statuses={reviewer_pending:{label:'VP / Manager review',step:1,color:'#a15c00',bg:'#fff4e0'},pending:{label:'President pre-approval',step:2,color:'#1a4f9c',bg:'#e8f0fd'},preapproved:{label:'E-DOCS / HR final',step:3,color:'#5b2d91',bg:'#f2eafb'},approved:{label:'Approved by HR',step:4,color:'#1e6b34',bg:'#e7f4ea'},denied:{label:'Denied',color:'#a12622',bg:'#fdeaea'}};
const day=value=>new Date(value+'T00:00:00');
const shortDate=value=>day(value).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const headSx={'& th':{fontSize:'0.65rem',fontWeight:700,color:T.accent,textTransform:'uppercase',letterSpacing:'0.07em',bgcolor:'rgba(109,35,35,0.04)'}};
const cellSx={'& td':{fontSize:'0.82rem'}};
const toolbarSx={display:'flex',alignItems:'center',flexWrap:'wrap',gap:1,px:2,py:1.25,borderBottom:`1px solid ${T.divider}`};
const titleSx={fontSize:'0.85rem',fontWeight:700,color:T.text};
const labelSx={fontSize:'0.75rem',fontWeight:700,mb:0.5};
function IconTile({children}){return <Box sx={{width:26,height:26,borderRadius:'8px',bgcolor:T.accentFaint,display:'flex',alignItems:'center',justifyContent:'center'}}>{children}</Box>;}
// Panels keep one height; long tables scroll inside them instead of stretching the page.
const panelSx={...cardSx,display:'flex',flexDirection:'column',height:'calc(100vh - 300px)',minHeight:460};
const scrollSx={flex:1,minHeight:0,overflow:'auto'};
const shortTime=value=>value?String(value).replace(/^0/,'').replace(/(\d{1,2}:\d{2}):\d{2}/,'$1'):'—';
const longDay=value=>day(value).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
// "07:00:00 AM" -> minutes after midnight
const minutes=value=>{const m=String(value||'').match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?/i);if(!m)return null;const hour=m[3]?Number(m[1])%12+(m[3].toUpperCase()==='PM'?12:0):Number(m[1]);return hour*60+Number(m[2]);};
const workedHours=times=>{const [timeIn,breakOut,breakIn,timeOut]=Object.values(times||{}).map(minutes);if(timeIn==null||timeOut==null)return 0;const rest=breakOut!=null&&breakIn!=null?breakIn-breakOut:0;return Math.max(0,timeOut-timeIn-rest)/60;};
const hoursText=value=>Number(value.toFixed(2));
const capSx={fontSize:'0.65rem',fontWeight:700,textTransform:'uppercase',letterSpacing:'0.06em',color:T.muted};
const pillSx={px:1,py:0.25,borderRadius:5,fontSize:'0.72rem',fontWeight:700,whiteSpace:'nowrap'};
// The app paints table headers maroon; this table keeps a quiet header.
const plainHeadSx={'& th.MuiTableCell-head.MuiTableCell-root':{...capSx,backgroundColor:'#faf8f7',color:T.muted}};
// Plain-language help for each status chip.
const statusHelp={
 reviewer_pending:['Your request has been submitted and is waiting for the assigned VP / Manager to review it.','Next: the President reviews it once the VP / Manager pre-approves.'],
 pending:['The VP / Manager has pre-approved the request. It is now waiting for the President.','Next: E-DOCS processing and HR final approval.'],
 preapproved:['The President has pre-approved the request. The attendance entries are prepared but not yet saved.','Next: HR checks the hard copies and gives final approval.'],
 approved:['HR has given final approval and the attendance has been saved.','No leave credits are deducted.'],
 denied:['The request was denied. No attendance was changed by this request.','Open the request to see the recorded decisions.'],
};
const emptySx={py:4,textAlign:'center',fontSize:'0.85rem',color:T.muted};
export default function StaffDevelopmentReview(){
 // Request letter shown in a pop-up on this page.
 const [letter,setLetter]=useState(null);
 const [ask,confirmDialog]=useSoConfirm();
 const [help,setHelp]=useState(null);
 const [viewAll,setViewAll]=useState(false);
 // Size the three columns to end just above the fixed footer, wherever they start on the page.
 const columns=useRef(null);
 useEffect(()=>{
  const fitColumns=()=>{const node=columns.current;if(!node||!node.offsetParent)return;const top=node.getBoundingClientRect().top+window.scrollY;const footer=document.querySelector('footer')?.offsetHeight||0;node.style.setProperty('--so-fit',`${Math.max(320,window.innerHeight-top-footer-12)}px`);};
  fitColumns();
  const observer=new ResizeObserver(fitColumns);observer.observe(document.body);window.addEventListener('resize',fitColumns);
  return()=>{observer.disconnect();window.removeEventListener('resize',fitColumns);};
 });
 const [tab,setTab]=useState(null),[search,setSearch]=useState(''),[period,setPeriod]=useState('all'),[statusFilter,setStatusFilter]=useState('all'),[officeSearch,setOfficeSearch]=useState('');
 const [formKey,setFormKey]=useState(0),[notice,setNotice]=useState(''),[rows,setRows]=useState([]),[access,setAccess]=useState({}),[detail,setDetail]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[remarks,setRemarks]=useState('');
 const [assignments,setAssignments]=useState(null),[department,setDepartment]=useState(''),[reviewer,setReviewer]=useState('');
 const get=path=>axios.get(`${API_BASE_URL}${api}${path}`,config());
 const refresh=async()=>{const [a,b]=await Promise.all([get('/context'),get('/requests')]);setAccess(a.data);setRows(b.data);if(a.data.isSuperadmin)setAssignments((await get('/reviewer-assignments')).data);};
 useEffect(()=>{refresh().catch(()=>setError('SO requests could not be loaded.'));},[]);
 const open=async id=>{try{setError('');setDetail((await get(`/requests/${id}`)).data);setRemarks('');}catch(e){setError(e.response?.data?.error||'Request unavailable.');}};
 const decide=async(stage,deny=false)=>{const text=stage==='hr-final'?(deny?'Deny finalization? Attendance will not change.':'Confirm hard-copy review and finalize the prepared attendance?'):deny?'Deny this SO?':stage==='reviewer-decision'?'Pre-approve and forward to the President?':'President pre-approve, prepare pending attendance and queue the request for E-DOCS?';if(!(await ask({title:deny?'Deny request':'Confirm approval',message:text,confirmLabel:deny?'Deny':'Approve'})))return;setBusy(true);setError('');try{await axios.post(`${API_BASE_URL}${api}/requests/${detail.request.id}/${stage}`,{decision:deny?'deny':'approve',remarks,...(stage==='decision'?{reviewHash:detail.review?.reviewHash}:{})},config());await refresh();await open(detail.request.id);}catch(e){setError(e.response?.data?.error||'Decision failed. Refresh and retry.');}finally{setBusy(false);}};
 const download=async()=>{setBusy(true);try{const r=await axios.get(`${API_BASE_URL}${api}/requests/${detail.request.id}/issued-pdf`,{...config(),responseType:'blob'});const url=URL.createObjectURL(r.data);const a=document.createElement('a');a.href=url;a.download=`SO-${detail.request.id}.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch{setError('Issued SO PDF is unavailable. Refresh the E-DOCS status.');}finally{setBusy(false);}};
 const current=tab||'requests';
 const today=new Date();today.setHours(0,0,0,0);
 const term=search.trim().toLowerCase();
 const searched=rows.filter(r=>(!term||`so #${r.id} ${r.requesterName||r.requester} ${r.requester} ${r.purpose}`.toLowerCase().includes(term))&&(period==='all'||(period==='upcoming'?day(r.endDate)>=today:day(r.endDate)<today)));
 const shown=searched.filter(r=>statusFilter==='all'||r.status===statusFilter);
 const officeName=code=>assignments?.departments.find(d=>d.code===code)?.description||code;
 const personName=number=>assignments?.people.find(p=>p.employeeNumber===number)?.name||number;
 const assigned=(assignments?.assignments||[]).filter(a=>`${officeName(a.department_code)} ${personName(a.employee_number)} ${a.employee_number}`.toLowerCase().includes(officeSearch.trim().toLowerCase()));
 const viewLetter=async id=>{try{setError('');setLetter({id,...(await get(`/requests/${id}/html`)).data});}catch{setError('The request letter could not be opened. You may not have access to it.');}};
 const saveWording=async(id,text)=>{await axios.post(`${API_BASE_URL}${api}/requests/${id}/wording`,text,config());await viewLetter(id);setNotice(`SO #${id} letter wording saved.`);};
 const downloadLetter=async id=>{try{const r=await axios.get(`${API_BASE_URL}${api}/requests/${id}/pdf`,{...config(),responseType:'blob'});const url=URL.createObjectURL(r.data);const a=document.createElement('a');a.href=url;a.download=`SO-Request-${id}.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch{setLetter(null);setError('The request letter PDF could not be downloaded.');}};
 const closeDetail=()=>{if(busy)return;setDetail(null);setError('');};
 const downloadInvitation=async id=>{try{setError('');const r=await axios.get(`${API_BASE_URL}${api}/requests/${id}/invitation`,{...config(),responseType:'blob'});const url=URL.createObjectURL(r.data);const a=document.createElement('a');a.href=url;a.download=`SO-Invitation-${id}.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch{setError('The invitation PDF could not be downloaded.');}};
 const saveAssignment=async()=>{setBusy(true);setError('');try{await axios.post(`${API_BASE_URL}${api}/reviewer-assignments`,{departmentCode:department,employeeNumber:reviewer},config());await refresh();setNotice('Reviewer assignment saved.');setDepartment('');setReviewer('');}catch(e){setError(e.response?.data?.error||'Assignment failed.');}finally{setBusy(false);}};
 const initials=name=>String(name||'?').replace(/[^\p{L}\p{N} ]/gu,'').split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();
 const me=getUserInfo()?.employeeNumber;
 const go=id=>{setTab(id);setNotice('');setError('');};
 const tiles=[['all','All requests',T.text],...Object.entries(statuses).map(([k,v])=>[k,v.label,v.color])];
 return <Box sx={{pt:{xs:1,md:2},pb:{xs:'64px',lg:current==='requests'?0:'64px'},mb:{lg:current==='requests'?-5:0},mt:{xs:0,md:-2},width:'100vw',maxWidth:'100%',position:'relative',left:'63%',transform:'translateX(-61%)',px:{xs:2,sm:3,md:6},...controlsSx}}>
 <Box sx={{...cardSx,mb:2,background:'linear-gradient(100deg,#5a1d1d 0%,#6d2323 40%,#a8454a 100%)'}}>
 <Box sx={{px:3,py:2,display:'flex',alignItems:'center',flexWrap:'wrap',gap:2}}>
 <Box sx={{width:40,height:40,borderRadius:'10px',bgcolor:'rgba(255,255,255,0.14)',border:'1px solid rgba(255,255,255,0.28)',display:'flex',alignItems:'center',justifyContent:'center'}}><OrderIcon sx={{fontSize:20,color:'#fff'}}/></Box>
 <Box sx={{flex:1,minWidth:240}}><Typography sx={{fontSize:'1.05rem',fontWeight:800,color:'#fff'}}>Staff Development Orders</Typography><Typography sx={{fontSize:'0.7rem',fontWeight:600,color:'rgba(255,255,255,0.85)'}}>Approval flow: VP / Manager, then President, E-DOCS and HR · Leave credits are not deducted</Typography></Box>
 <Typography sx={{fontSize:'0.75rem',fontWeight:600,color:'#fff'}}>{rows.length} {rows.length===1?'record':'records'}</Typography>
 <Tooltip title="Refresh data"><span><IconButton aria-label="Refresh" size="small" disabled={busy} onClick={()=>refresh().catch(()=>setError('Refresh failed.'))} sx={{color:T.accent,bgcolor:'#fff',borderRadius:'8px','&:hover':{bgcolor:'#f6eaea'},'&.Mui-disabled':{bgcolor:'#fff'}}}><RefreshIcon sx={{fontSize:18}}/></IconButton></span></Tooltip>
 </Box>
 <Box role="tablist" sx={{px:2,display:'flex',alignItems:'flex-end',gap:0.5,overflowX:'auto',borderTop:'1px solid rgba(255,255,255,0.16)',pt:0.75}}>
 {[['requests','SO requests',<ListIcon key="i"/>,rows.length],assignments&&['reviewers','Reviewer assignments',<PeopleIcon key="i"/>,assignments.assignments.length]].filter(Boolean).map(([id,label,icon,badge])=>{const active=current===id;return <Box component="button" type="button" role="tab" aria-selected={active} key={id} onClick={()=>go(id)} sx={{display:'flex',alignItems:'center',gap:0.75,py:1,px:2.5,border:0,borderRadius:'8px 8px 0 0',bgcolor:active?'#fff':'transparent',cursor:'pointer',whiteSpace:'nowrap',fontFamily:font,fontSize:'0.78rem',fontWeight:active?700:500,color:active?T.accent:'rgba(255,255,255,0.82)','& svg':{fontSize:15},'&:hover':{bgcolor:active?'#fff':'rgba(255,255,255,0.12)'}}}>{icon}{label}{badge!==undefined&&<Box component="span" sx={{px:0.8,borderRadius:3,fontSize:'0.65rem',fontWeight:700,bgcolor:active?T.accentFaint:'rgba(255,255,255,0.18)'}}>{badge}</Box>}</Box>;})}
 </Box>
 </Box>
 {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}{notice&&<Alert severity="success" sx={{mb:2}}>{notice}</Alert>}
 <Box ref={columns} sx={{display:current==='requests'?'grid':'none',gridTemplateColumns:{xs:'minmax(0,1fr)',lg:access.canFile?'290px minmax(0,1fr)':'minmax(0,1fr)'},gap:2,alignItems:'start',mb:{xs:2,lg:0}}}>
 <Card sx={{...cardSx,display:'flex',flexDirection:'column',order:{xs:2,lg:1},height:{lg:'var(--so-fit, calc(100vh - 330px))'},minHeight:{lg:320},maxHeight:{xs:560,lg:'none'}}}>
 <Box sx={toolbarSx}><IconTile><ListIcon sx={{fontSize:15,color:T.accent}}/></IconTile><Typography sx={{...titleSx,flex:1}}>{tiles.find(t=>t[0]===statusFilter)?.[1]} <Box component="span" sx={{color:T.muted,fontWeight:400}}>({shown.length})</Box></Typography><Button size="small" onClick={()=>setViewAll(true)} sx={{fontSize:'0.72rem',whiteSpace:'nowrap'}}>View all</Button></Box>
 <Stack spacing={1} sx={{p:1.5,borderBottom:`1px solid ${T.divider}`}}><TextField size="small" placeholder="Search employee or purpose" value={search} onChange={e=>setSearch(e.target.value)} inputProps={{'aria-label':'Search employee or purpose'}}/>
 <TextField SelectProps={{MenuProps:menuProps}} select size="small" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} inputProps={{'aria-label':'Filter by status'}}>{tiles.map(([k,label])=><MenuItem key={k} value={k}>{label} ({k==='all'?searched.length:searched.filter(r=>r.status===k).length})</MenuItem>)}</TextField>
 <TextField SelectProps={{MenuProps:menuProps}} select size="small" value={period} onChange={e=>setPeriod(e.target.value)} inputProps={{'aria-label':'Filter by date'}}><MenuItem value="all">All dates</MenuItem><MenuItem value="upcoming">Current and upcoming</MenuItem><MenuItem value="past">Past</MenuItem></TextField></Stack>
 <Box sx={{flex:1,minHeight:0,overflowY:'auto',bgcolor:'#faf8f7',p:shown.length?1.25:0}}>{shown.map(r=>{const s=statuses[r.status]||{label:r.status,color:T.text,bg:'#eee'};const who=r.attendeeName||r.requesterName||r.requester;const active=detail?.request.id===r.id;return <Box key={r.id} sx={{mb:1,borderRadius:2,overflow:'hidden',bgcolor:'#fff',border:`1px solid ${active?T.accent:T.divider}`,transition:'box-shadow .15s, border-color .15s','&:hover':{borderColor:T.accentBorder,boxShadow:'0 4px 14px rgba(0,0,0,0.07)'}}}>
 <Box onClick={()=>open(r.id)} sx={{cursor:'pointer',px:1.5,pt:1.25,pb:1}}>
 <Box sx={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:1,mb:0.75}}><Typography sx={{fontSize:'0.72rem',fontWeight:800,color:T.accent}}>SO #{r.id}</Typography>
 <Tooltip title="What does this status mean?"><Chip size="small" label={s.label} onDelete={e=>{e.stopPropagation();setHelp({anchor:e.currentTarget.parentElement,status:r.status});}} deleteIcon={<HelpIcon/>} onClick={e=>{e.stopPropagation();setHelp({anchor:e.currentTarget,status:r.status});}} sx={{height:22,bgcolor:s.bg,color:s.color,fontWeight:700,fontSize:'0.65rem','&:hover':{bgcolor:s.bg},'& .MuiChip-deleteIcon':{color:s.color,opacity:0.7,fontSize:14,'&:hover':{color:s.color,opacity:1}}}}/></Tooltip></Box>
 <Typography noWrap sx={{fontSize:'0.82rem',fontWeight:700}}>{who}{Number(r.employeeCount)>1&&` +${Number(r.employeeCount)-1}`}</Typography>
 <Typography noWrap sx={{fontSize:'0.75rem',color:T.muted}}>{r.purpose}</Typography>
 <Typography sx={{fontSize:'0.7rem',color:T.muted,mt:0.5}}>{shortDate(r.startDate)}{r.endDate!==r.startDate&&` – ${shortDate(r.endDate)}`}</Typography>
 {r.notedByName&&<Typography noWrap sx={{fontSize:'0.7rem',color:T.muted}}>Noted by {r.notedByName}</Typography>}
 </Box>
 <Box sx={{display:'flex',gap:1,px:1.5,pb:1.25}}><Button fullWidth size="small" variant="contained" disableElevation onClick={()=>open(r.id)} sx={{fontSize:'0.72rem'}}>View details</Button><Button fullWidth size="small" variant="outlined" onClick={()=>viewLetter(r.id)} sx={{fontSize:'0.72rem'}}>Preview letter</Button></Box>
 </Box>;})}
 {!shown.length&&<Typography sx={{...emptySx,px:2}}>{rows.length?'No SO requests match these filters':'No SO requests to show'}</Typography>}</Box>
 </Card>
 {access.canFile&&<Box sx={{minWidth:0,order:{xs:1,lg:2}}}><StaffDevelopmentForm key={formKey} access={access} viewing={letter} onCloseViewing={()=>setLetter(null)} onDownloadViewing={downloadLetter} onSaveViewing={saveWording} onClear={()=>{setFormKey(k=>k+1);setNotice('');}} onSubmitted={async r=>{setFormKey(k=>k+1);setStatusFilter('all');setSearch('');setPeriod('all');setNotice(`SO #${r.id} submitted to the assigned VP/Manager.`);window.scrollTo({top:0,behavior:'smooth'});try{await refresh();await open(r.id);}catch{setError('Request submitted. Refresh to view it.');}}}/></Box>}
 </Box>
 <Popover open={!!help} anchorEl={help?.anchor} onClose={()=>setHelp(null)} anchorOrigin={{vertical:'bottom',horizontal:'left'}} PaperProps={{sx:{...controlsSx,mt:0.5,maxWidth:280,p:1.5,borderRadius:2,border:`1px solid ${T.accentBorder}`}}}>
 <Typography sx={{fontSize:'0.8rem',fontWeight:800,color:statuses[help?.status]?.color}}>{statuses[help?.status]?.label}</Typography>
 {statuses[help?.status]?.step&&<Typography sx={{fontSize:'0.68rem',color:T.muted,mb:0.5}}>Step {statuses[help.status].step} of 4</Typography>}
 {(statusHelp[help?.status]||[]).map(line=><Typography key={line} sx={{fontSize:'0.76rem',mt:0.5}}>{line}</Typography>)}
 </Popover>
 <Dialog PaperProps={{sx:{...controlsSx,borderRadius:3,overflow:'hidden',height:'calc(100vh - 140px)'}}} open={viewAll} onClose={()=>setViewAll(false)} fullWidth maxWidth="lg">
 <Box sx={toolbarSx}><IconTile><ListIcon sx={{fontSize:15,color:T.accent}}/></IconTile><Typography sx={{...titleSx,flex:1}}>{tiles.find(t=>t[0]===statusFilter)?.[1]} <Box component="span" sx={{color:T.muted,fontWeight:400}}>({shown.length})</Box></Typography><IconButton aria-label="Close" size="small" onClick={()=>setViewAll(false)}><CloseIcon sx={{fontSize:16}}/></IconButton></Box>
 <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'2fr 1fr 1fr'},gap:1,p:1.5,borderBottom:`1px solid ${T.divider}`}}><TextField size="small" placeholder="Search employee or purpose" value={search} onChange={e=>setSearch(e.target.value)} inputProps={{'aria-label':'Search all requests'}}/>
 <TextField SelectProps={{MenuProps:menuProps}} select size="small" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} inputProps={{'aria-label':'Filter all requests by status'}}>{tiles.map(([k,label])=><MenuItem key={k} value={k}>{label} ({k==='all'?searched.length:searched.filter(r=>r.status===k).length})</MenuItem>)}</TextField>
 <TextField SelectProps={{MenuProps:menuProps}} select size="small" value={period} onChange={e=>setPeriod(e.target.value)} inputProps={{'aria-label':'Filter all requests by date'}}><MenuItem value="all">All dates</MenuItem><MenuItem value="upcoming">Current and upcoming</MenuItem><MenuItem value="past">Past</MenuItem></TextField></Box>
 <TableContainer sx={scrollSx}><Table stickyHeader size="small"><TableHead><TableRow sx={headSx}>{['SO','Employee','Purpose','Dates','Status'].map(h=><TableCell key={h}>{h}</TableCell>)}<TableCell align="right">Actions</TableCell></TableRow></TableHead>
 <TableBody>{shown.map(r=>{const s=statuses[r.status]||{label:r.status,color:T.text,bg:'#eee'};return <TableRow key={r.id} hover sx={cellSx}><TableCell sx={{fontWeight:800,whiteSpace:'nowrap'}}>#{r.id}</TableCell><TableCell sx={{fontWeight:700}}>{r.attendeeName||r.requesterName||r.requester}{Number(r.employeeCount)>1&&` +${Number(r.employeeCount)-1}`}</TableCell><TableCell sx={{maxWidth:260,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{r.purpose}</TableCell><TableCell sx={{whiteSpace:'nowrap'}}>{shortDate(r.startDate)}{r.endDate!==r.startDate&&` – ${shortDate(r.endDate)}`}</TableCell><TableCell><Box component="span" sx={{...pillSx,bgcolor:s.bg,color:s.color}}>{s.label}</Box></TableCell><TableCell align="right" sx={{whiteSpace:'nowrap'}}><Button size="small" variant="contained" disableElevation onClick={()=>open(r.id)} sx={{mr:1}}>View details</Button><Button size="small" variant="outlined" onClick={()=>{setViewAll(false);viewLetter(r.id);}}>Preview letter</Button></TableCell></TableRow>;})}</TableBody></Table>
 {!shown.length&&<Typography sx={emptySx}>{rows.length?'No SO requests match these filters':'No SO requests to show'}</Typography>}</TableContainer>
 </Dialog>
 {confirmDialog}
 {current==='reviewers'&&assignments&&<Box sx={{display:'grid',gridTemplateColumns:{xs:'minmax(0,1fr)',md:'300px minmax(0,1fr)'},gap:2,alignItems:'stretch'}}>
 <Card sx={{...panelSx,overflowY:'auto'}}><Box sx={toolbarSx}><IconTile><PersonIcon sx={{fontSize:15,color:T.accent}}/></IconTile><Typography sx={{...titleSx,flex:1}}>Assign a reviewer</Typography><Chip size="small" label="SUPERADMIN" sx={{fontSize:'0.6rem',fontWeight:700}}/></Box>
 <Stack spacing={1.5} sx={{p:2,flex:1}}><Typography sx={{fontSize:'0.75rem',color:T.muted}}>SO requests from the office go to this VP / Manager first. Each office has one reviewer.</Typography>
 <Box><Typography sx={labelSx}>Requesting office</Typography><TextField fullWidth SelectProps={{MenuProps:menuProps,displayEmpty:true}} select size="small" value={department} onChange={e=>setDepartment(e.target.value)} inputProps={{'aria-label':'Requesting office'}}><MenuItem value="">Select an office</MenuItem>{assignments.departments.map(d=><MenuItem key={d.code} value={d.code}>{d.description}</MenuItem>)}</TextField></Box>
 <Box><Typography sx={labelSx}>VP / Manager reviewer</Typography><TextField fullWidth SelectProps={{MenuProps:menuProps,displayEmpty:true}} select size="small" value={reviewer} onChange={e=>setReviewer(e.target.value)} inputProps={{'aria-label':'VP / Manager reviewer'}}><MenuItem value="">Select a reviewer</MenuItem>{assignments.people.map(p=><MenuItem key={p.employeeNumber} value={p.employeeNumber}>{p.name||p.employeeNumber} ({p.employeeNumber})</MenuItem>)}</TextField></Box>
 <Stack direction="row" spacing={1}><Button variant="contained" sx={{flex:1}} disabled={busy||!department||!reviewer} onClick={saveAssignment}>Save assignment</Button><Button variant="outlined" disabled={busy} onClick={()=>{setDepartment('');setReviewer('');}}>Reset</Button></Stack></Stack>
 {me&&<Typography sx={{px:2,py:1,borderTop:`1px solid ${T.divider}`,fontSize:'0.7rem',color:T.muted}}>Signed in · #{me}</Typography>}</Card>
 <Card sx={panelSx}><Box sx={toolbarSx}><IconTile><PeopleIcon sx={{fontSize:15,color:T.accent}}/></IconTile><Typography sx={{...titleSx,flex:1}}>Current assignments <Box component="span" sx={{color:T.muted,fontWeight:400}}>({assignments.assignments.length})</Box></Typography><TextField size="small" placeholder="Search offices or reviewers" value={officeSearch} onChange={e=>setOfficeSearch(e.target.value)} inputProps={{'aria-label':'Search offices or reviewers'}}/></Box>
 <TableContainer sx={scrollSx}><Table stickyHeader size="small"><TableHead><TableRow sx={headSx}><TableCell>Office</TableCell><TableCell>VP / Manager reviewer</TableCell><TableCell>Last updated</TableCell><TableCell align="right">Actions</TableCell></TableRow></TableHead>
 <TableBody>{assigned.map(a=><TableRow key={a.department_code} sx={cellSx}><TableCell sx={{fontWeight:700}}>{officeName(a.department_code)}</TableCell><TableCell><Box sx={{display:'flex',alignItems:'center',gap:1}}><Avatar sx={{width:28,height:28,fontSize:'0.65rem',fontWeight:700,bgcolor:'#fbeaec',color:T.accent}}>{initials(personName(a.employee_number))}</Avatar><Box>{personName(a.employee_number)}<Typography sx={{fontSize:'0.7rem',color:T.muted}}>#{a.employee_number}</Typography></Box></Box></TableCell><TableCell>{a.assigned_at?new Date(a.assigned_at).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'—'}</TableCell><TableCell align="right"><Button size="small" variant="outlined" onClick={()=>{setDepartment(a.department_code);setReviewer(a.employee_number);}}>Change</Button></TableCell></TableRow>)}</TableBody></Table></TableContainer>
 {!assigned.length&&<Typography sx={emptySx}>No assignments to show</Typography>}
 </Card></Box>}
 <Dialog PaperProps={{sx:{...controlsSx,borderRadius:3,overflow:'hidden',maxHeight:'calc(100vh - 140px)'}}} open={!!detail} onClose={closeDetail} fullWidth maxWidth="md">
 {detail&&(()=>{const {request,review,delivery}=detail;const s=statuses[request.status]||{label:request.status,color:T.text,bg:'#eee'};
 const items=review?.items||[];const nameOf=number=>items.find(i=>i.employee===number)?.employeeName;
 let notedBy=null;try{notedBy=JSON.parse(request.letter_context)?.notedBy||null;}catch{/* older requests have no letter context */}
 const days=Math.round((day(request.endDate)-day(request.startDate))/86400000)+1;const dayText=`${days} ${days===1?'day':'days'}`;
 const totalHours=items.reduce((sum,i)=>sum+workedHours(i.times),0);
 const approvals=[['VP / Manager decision',request.reviewer_approved_by,request.reviewer_approved_at],['President pre-approval',request.preapproved_by,request.preapproved_at],['HR final approval',request.hr_final_by,request.hr_final_at]].filter(a=>a[1]);
 const presidentTurn=access.isPresident&&request.status==='pending';const canDecide=detail.canReviewerApprove||presidentTurn||detail.canHrFinalize;
 const steps=[['VP / Manager','In review'],['President','Pre-approval'],['E-DOCS','Routing'],['HR final','Saves attendance']];
 const info=[[<CalendarIcon key="i"/>,'Starts',longDay(request.startDate)],[<EventIcon key="i"/>,'Ends',longDay(request.endDate),dayText],[<PersonIcon key="i"/>,'Noted by',notedBy?.name||'—',notedBy?.officeName]];
 return <>
 <Box sx={{display:'flex',alignItems:'center',gap:1.5,px:2.5,py:1.75,background:'linear-gradient(100deg,#5a1d1d 0%,#6d2323 40%,#a8454a 100%)',color:'#fff'}}>
 <Box sx={{width:36,height:36,borderRadius:'10px',bgcolor:'rgba(255,255,255,0.14)',border:'1px solid rgba(255,255,255,0.28)',display:'flex',alignItems:'center',justifyContent:'center'}}><OrderIcon sx={{fontSize:18}}/></Box>
 <Box sx={{flex:1,minWidth:0}}><Box sx={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:1}}><Typography sx={{fontSize:'1rem',fontWeight:800}}>SO #{request.id}</Typography><Box sx={{px:1,py:0.25,borderRadius:5,bgcolor:'rgba(0,0,0,0.28)',fontSize:'0.65rem',fontWeight:700,textTransform:'uppercase'}}>● {s.label}</Box></Box>
 <Typography sx={{fontSize:'0.72rem',fontWeight:600,textTransform:'uppercase',color:'rgba(255,255,255,0.85)'}}>{shortDate(request.startDate)}{request.endDate!==request.startDate&&` – ${shortDate(request.endDate)}`} · {dayText}</Typography></Box>
 <IconButton aria-label="Close" size="small" disabled={busy} onClick={closeDetail} sx={{color:'#fff',bgcolor:'rgba(0,0,0,0.22)','&:hover':{bgcolor:'rgba(0,0,0,0.35)'}}}><CloseIcon sx={{fontSize:16}}/></IconButton>
 </Box>
 <Stack spacing={2} sx={{p:2.5,overflowY:'auto','& > *':{flexShrink:0}}}>
 {error&&<Alert severity="error">{error}</Alert>}
 {s.step&&<Box sx={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:1}}>{steps.map(([title,sub],n)=>{const reached=n<s.step||request.status==='approved';return <Box key={title} sx={{borderTop:`3px solid ${reached?s.color:'rgba(0,0,0,0.1)'}`,pt:0.75}}><Typography sx={{fontSize:'0.75rem',fontWeight:700,color:n===s.step-1?s.color:T.text}}>{title}</Typography><Typography sx={{fontSize:'0.66rem',color:T.muted}}>{sub}</Typography></Box>;})}</Box>}
 <Box sx={{display:'flex',alignItems:'center',gap:1,px:1.5,py:1,borderRadius:2,bgcolor:s.bg,color:s.color}}><ClockIcon sx={{fontSize:16}}/><Typography sx={{fontSize:'0.78rem',fontWeight:700}}>{labels[request.status]}</Typography></Box>
 <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'1fr 1fr 1.4fr'},border:`1px solid ${T.divider}`,borderRadius:2}}>{info.map(([icon,label,value,sub],n)=><Box key={label} sx={{p:1.5,borderLeft:{sm:n?`1px solid ${T.divider}`:'none'}}}><Box sx={{display:'flex',alignItems:'center',gap:0.5,color:T.muted,'& svg':{fontSize:13}}}>{icon}<Typography sx={capSx}>{label}</Typography></Box><Typography sx={{fontSize:'0.82rem',fontWeight:700,mt:0.5}}>{value}</Typography>{sub&&<Typography sx={{fontSize:'0.7rem',color:T.muted}}>{sub}</Typography>}</Box>)}</Box>
 <Box><Typography sx={{...capSx,mb:0.75}}>Purpose / training details</Typography><Typography sx={{fontSize:'0.82rem',whiteSpace:'pre-wrap',p:1.5,borderRadius:2,bgcolor:'#faf8f7',border:`1px solid ${T.divider}`}}>{request.purpose}</Typography></Box>
 <Box><Typography sx={{...capSx,mb:0.75}}>Employees · {request.employees.length}</Typography><Box sx={{display:'flex',flexWrap:'wrap',gap:0.75}}>{request.employees.map(e=>{const name=nameOf(e.employeeNumber);return <Box key={e.employeeNumber} sx={{display:'flex',alignItems:'center',gap:0.75,pl:0.5,pr:1.25,py:0.5,borderRadius:5,bgcolor:'#faf8f7',border:`1px solid ${T.divider}`}}><Avatar sx={{width:24,height:24,fontSize:'0.6rem',fontWeight:700,bgcolor:T.accent}}>{initials(name||e.employeeNumber)}</Avatar><Typography sx={{fontSize:'0.75rem',fontWeight:700}}>{name||e.employeeNumber}</Typography>{name&&<Typography sx={{fontSize:'0.68rem',color:T.muted}}>#{e.employeeNumber}</Typography>}</Box>;})}</Box></Box>
 {approvals.length>0&&<Box><Typography sx={{...capSx,mb:0.5}}>Approvals</Typography>{approvals.map(([label,by,at])=><Typography key={label} sx={{fontSize:'0.78rem'}}>{label}: {by}{at&&<Box component="span" sx={{color:T.muted}}> · {new Date(at).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})}</Box>}</Typography>)}</Box>}
 {delivery&&<Box><Typography sx={{...capSx,mb:0.5}}>E-DOCS generation</Typography><Typography sx={{fontSize:'0.78rem'}}>Status: {delivery.external_status||delivery.state} · {delivery.document_number||'No official number yet'} · Attempts: {delivery.attempts}</Typography><Typography sx={{fontSize:'0.78rem'}}>Invitation delivery: {delivery.attachment_state}</Typography>{delivery.last_error&&<Alert severity="warning">{delivery.last_error}</Alert>}{(access.isHr||access.isPresident)&&<Button size="small" disabled={busy} onClick={async()=>{setBusy(true);try{await axios.post(`${API_BASE_URL}${api}/requests/${request.id}/edocs-sync`,{},config());await open(request.id);}catch{setError('E-DOCS refresh failed.');}finally{setBusy(false);}}}>Refresh E-DOCS status</Button>}{detail.canDownloadRequest&&delivery.external_status==='issued'&&<Button size="small" disabled={busy} onClick={download}>Download issued SO</Button>}</Box>}
 {review?.error&&<Alert severity="warning">{review.error}</Alert>}
 {items.length>0&&<Box><Box sx={{display:'flex',justifyContent:'space-between',flexWrap:'wrap',gap:1,mb:0.75}}><Typography sx={capSx}>{request.status==='preapproved'?'Prepared attendance awaiting HR approval':'Proposed official times'}</Typography><Typography sx={{fontSize:'0.7rem',fontWeight:700}}>{items.length} {items.length===1?'entry':'entries'} · {hoursText(totalHours)} hrs</Typography></Box>
 <TableContainer sx={{maxHeight:240,border:`1px solid ${T.divider}`,borderRadius:2}}><Table stickyHeader size="small"><TableHead><TableRow sx={plainHeadSx}>{['Employee','Date','Time in','Break','Time out'].map(h=><TableCell key={h}>{h}</TableCell>)}<TableCell align="right">Hours</TableCell></TableRow></TableHead><TableBody>{items.map((i,n)=>{const [timeIn,breakOut,breakIn,timeOut]=Object.values(i.times||{});return <TableRow key={n} sx={cellSx}><TableCell sx={{fontWeight:700}}>{i.employeeName||i.employee}</TableCell><TableCell sx={{whiteSpace:'nowrap'}}>{longDay(i.date)}</TableCell><TableCell><Box component="span" sx={{...pillSx,bgcolor:'#e7f4ea',color:'#1e6b34'}}>{shortTime(timeIn)}</Box></TableCell><TableCell sx={{color:T.muted}}>{breakOut&&breakIn?`${shortTime(breakOut)} – ${shortTime(breakIn)}`:'None'}</TableCell><TableCell><Box component="span" sx={{...pillSx,bgcolor:'#fdeaea',color:'#a12622'}}>{shortTime(timeOut)}</Box></TableCell><TableCell align="right" sx={{fontWeight:700}}>{hoursText(workedHours(i.times))}</TableCell></TableRow>;})}</TableBody></Table></TableContainer></Box>}
 {canDecide&&<TextField fullWidth multiline size="small" label="Remarks (optional)" value={remarks} onChange={e=>setRemarks(e.target.value)} inputProps={{maxLength:500}}/>}
 {detail.canHrFinalize&&<Typography sx={{fontSize:'0.78rem'}}>After checking the hard copies, approve the prepared attendance or deny finalization.</Typography>}
 </Stack>
 <Box sx={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:1,px:2.5,py:1.5,borderTop:`1px solid ${T.divider}`,bgcolor:'#faf8f7'}}>
 {detail.canDownloadRequest&&<Button size="small" variant="outlined" startIcon={<LetterIcon/>} disabled={busy} onClick={()=>{const id=request.id;closeDetail();setViewAll(false);viewLetter(id);}}>Preview letter</Button>}
 {detail.canDownloadRequest&&request.invitation_id&&<Button size="small" variant="outlined" startIcon={<ClipIcon/>} disabled={busy} onClick={()=>downloadInvitation(request.id)}>Invitation PDF</Button>}
 <Box sx={{flex:1}}/>
 {detail.canReviewerApprove&&<><Button size="small" color="error" disabled={busy} onClick={()=>decide('reviewer-decision',true)}>Deny</Button><Button size="small" variant="contained" disabled={busy} onClick={()=>decide('reviewer-decision')}>VP/Manager pre-approve</Button></>}
 {presidentTurn&&<><Button size="small" color="error" disabled={busy} onClick={()=>decide('decision',true)}>Deny</Button><Button size="small" variant="contained" disabled={busy||!review?.reviewHash} onClick={()=>decide('decision')}>President pre-approve</Button></>}
 {detail.canHrFinalize&&<><Button size="small" color="error" disabled={busy} onClick={()=>decide('hr-final',true)}>HR deny</Button><Button size="small" variant="contained" disabled={busy||!review?.reviewHash} onClick={()=>decide('hr-final')}>HR approve</Button></>}
 <Button size="small" variant={canDecide?'outlined':'contained'} disabled={busy} onClick={closeDetail}>Close</Button>
 </Box></>;})()}
 </Dialog>
 </Box>;
}
