import React, { useEffect, useRef, useState } from 'react';
import { Alert, Avatar, Box, Button, Card, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
 FormControlLabel, IconButton, InputAdornment, MenuItem, Pagination, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { ApartmentOutlined, CameraAltOutlined, Check, CheckCircleOutline, FaceOutlined, LocationOnOutlined, MapOutlined, MyLocation, InfoOutlined, PersonOffOutlined, VideocamOffOutlined, PersonOutline, Refresh, Search, VideocamOutlined } from '@mui/icons-material';
import axios from 'axios';
import API_BASE_URL from '../../apiConfig';
import { getToken } from '../../utils/auth';
import CampusAreaMap from './CampusAreaMap';
import { T, font, cardSx as soCardSx, controlsSx, menuProps } from '../LEAVE/soStyles';

const base=`${API_BASE_URL}/api/facial-attendance/admin`;
const config=()=>({headers:{Authorization:`Bearer ${getToken()}`}});
const errorMessage=error=>error?.response?.data?.error||error.message||'This request could not be completed.';
const employeeName=employee=>[employee?.lastName, [employee?.firstName,employee?.middleName,employee?.nameExtension].filter(Boolean).join(' ')].filter(Boolean).join(', ')||employee?.employeeNumber||'';
const branchName=branch=>branch==null?'No campus assigned':Number(branch)===0?'Manila':Number(branch)===1?'Cavite':'No campus assigned';
const blocked=employee=>['inactive','resigned','terminated','retired'].includes(String(employee?.status||'').toLowerCase());
const timestamp=value=>value?new Date(String(value).includes('T')?value:String(value).replace(' ','T')+'+08:00').toLocaleString('en-PH',{timeZone:'Asia/Manila'}):'—';
// Same tokens as the SO Request pages; panel headers mirror HomeAdmin.
// Doubled selector and !important beat the app-wide card outline.
const cardSx={...soCardSx,'&&':{border:'0 !important',boxShadow:'0 1px 2px rgba(15,23,42,0.04), 0 4px 12px rgba(15,23,42,0.06), 0 14px 28px rgba(15,23,42,0.07) !important'}};
const toolbarSx={display:'flex',alignItems:'center',flexWrap:'wrap',gap:1,px:2,py:1.25,minHeight:48,borderBottom:`1px solid ${T.divider}`};
const titleSx={fontSize:'0.85rem',fontWeight:700,color:T.text};
const capSx={fontSize:'0.65rem',fontWeight:700,textTransform:'uppercase',letterSpacing:'0.06em',color:T.muted};
const labelSx={fontSize:'0.75rem',fontWeight:700,mb:0.5,color:T.text};
const noteSx={fontSize:'0.75rem',color:T.muted};
const alertSx={borderRadius:2,border:0,fontSize:'0.76rem',alignItems:'center',py:0.25};
const requiredChecks=[['Reference','Active employee photo'],['Liveness','Server-verified'],['Face match','Against the reference'],['Location','Fresh GPS inside campus'],['Review','Photo is reviewed'],['Record','Server saves attendance']];
const photoTips=['Face centred, looking straight at the camera','Even lighting, no strong shadows or backlight','No sunglasses, masks or caps'];
const Field=({label,children})=><Box sx={{minWidth:0}}><Typography sx={labelSx}>{label}</Typography>{children}</Box>;
const IconTile=({icon:Icon})=><Box sx={{width:26,height:26,flexShrink:0,borderRadius:'8px',bgcolor:T.accentFaint,display:'flex',alignItems:'center',justifyContent:'center'}}><Icon sx={{fontSize:15,color:T.accent}}/></Box>;
const PanelHeader=({icon,title,right})=><Box sx={toolbarSx}><IconTile icon={icon}/><Typography sx={{...titleSx,flex:1,minWidth:0}}>{title}</Typography>{right}</Box>;
const pillTones={green:['#e7f4ea','#1e6b34','#2e9e4f'],amber:['#fff4e0','#8a5200','#e08a00'],grey:['#f1efee','#6b6b6b','#a8a09c']};
const StatusPill=({tone,label})=>{const [bg,color,dot]=pillTones[tone];return <Box component="span" sx={{display:'inline-flex',alignItems:'center',gap:0.75,flexShrink:0,px:1.25,py:0.4,borderRadius:5,bgcolor:bg,color,fontSize:'0.68rem',fontWeight:700,whiteSpace:'nowrap',textTransform:'capitalize'}}><Box component="span" sx={{width:6,height:6,borderRadius:'50%',bgcolor:dot}}/>{label}</Box>;};
const CountBadge=({children})=><Box component="span" sx={{px:0.9,borderRadius:3,bgcolor:'#f1efee',color:T.muted,fontSize:'0.68rem',fontWeight:700,lineHeight:1.8}}>{children}</Box>;
const initials=employee=>[employee.firstName,employee.lastName].filter(Boolean).map(part=>part[0]).join('').toUpperCase()||String(employee.employeeNumber)[0];
const cornerSx=[['top','left'],['top','right'],['bottom','left'],['bottom','right']].map(([y,x])=>({position:'absolute',[y]:12,[x]:12,width:18,height:18,pointerEvents:'none',[`border${y==='top'?'Top':'Bottom'}`]:'2px solid rgba(255,255,255,.4)',[`border${x==='left'?'Left':'Right'}`]:'2px solid rgba(255,255,255,.4)'}));
// Saved boundary text -> corner list; null means the area is a circle.
const readBoundary=value=>{try{const points=typeof value==='string'?JSON.parse(value):value;return Array.isArray(points)?points:null;}catch{return null;}};
// Starting corners for a custom shape: the current circle, if there is one.
const circlePoints=(latitude,longitude,radius)=>{
 if(latitude===''||longitude===''||!(Number(radius)>0))return [];
 const lat=Number(latitude),lng=Number(longitude),step=Number(radius)/111195;
 return Array.from({length:8},(_,i)=>[Number((lat+step*Math.cos(i*Math.PI/4)).toFixed(7)),Number((lng+step*Math.sin(i*Math.PI/4)/Math.cos(lat*Math.PI/180)).toFixed(7))]);
};
const getPosition=()=>new Promise((resolve,reject)=>{
 if(!window.isSecureContext||!navigator.geolocation)return reject(new Error('Location access requires HTTPS or localhost.'));
 navigator.geolocation.getCurrentPosition(position=>resolve({latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:position.coords.accuracy,timestamp:position.timestamp}),
  error=>reject(new Error(error.code===1?'Location permission was denied. Allow location access in your browser.':'A reliable GPS reading could not be obtained. Try again outside.')),
  {enableHighAccuracy:true,maximumAge:0,timeout:15000});
});

export default function FacialAttendanceAdmin(){
 const [tab,setTab]=useState(0),[overview,setOverview]=useState(null),[error,setError]=useState('');
 const [query,setQuery]=useState(''),[branch,setBranch]=useState('all'),[enrollment,setEnrollment]=useState('all'),[page,setPage]=useState(1);
 const [employees,setEmployees]=useState({data:[],total:0}),[loading,setLoading]=useState(true),[selected,setSelected]=useState(null),[revision,setRevision]=useState(0);
 const [captureBusy,setCaptureBusy]=useState(false);
 const loadOverview=()=>axios.get(`${base}/overview`,config()).then(r=>setOverview(r.data));
 const refresh=()=>{loadOverview().catch(e=>setError(errorMessage(e)));setRevision(v=>v+1);};
 useEffect(()=>{let active=true;axios.get(`${base}/overview`,config()).then(r=>{if(active)setOverview(r.data);}).catch(e=>{if(active)setError(errorMessage(e));});return()=>{active=false;};},[]);
 useEffect(()=>{
  const controller=new AbortController();
  const timer=setTimeout(()=>{setLoading(true);setError('');
   axios.get(`${base}/employees`,{...config(),signal:controller.signal,params:{q:query,branch,enrollment,page}})
    .then(r=>setEmployees(r.data)).catch(e=>{if(!axios.isCancel(e))setError(errorMessage(e));}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  },250);
  return()=>{clearTimeout(timer);controller.abort();};
 },[query,branch,enrollment,page,revision]);
 const count=value=>value==null?'—':Number(value).toLocaleString('en-PH');
 const enabledZones=overview?overview.zones.filter(z=>Number(z.enabled)===1).length:null;
 const missing=overview?Math.max(0,Number(overview.employees)-Number(overview.enrolled)):null;
 const noneEnrolled=enrollment==='enrolled'&&!query&&branch==='all'&&overview&&Number(overview.enrolled)===0;
 const showMissing=()=>{setEnrollment('missing');setPage(1);};
 const columns=useRef(null);
 useEffect(()=>{
  const fit=()=>{const node=columns.current;if(!node)return;const top=node.getBoundingClientRect().top+window.scrollY;const footer=document.querySelector('footer')?.offsetHeight||0;node.style.setProperty('--fa-fit',`${Math.max(520,window.innerHeight-top-footer-16)}px`);};
  fit();
  const observer=new ResizeObserver(fit);observer.observe(document.body);window.addEventListener('resize',fit);
  return()=>{observer.disconnect();window.removeEventListener('resize',fit);};
 });
 const tabs=[['Employee face references',FaceOutlined,overview?count(overview.enrolled):undefined],['Campus attendance areas',LocationOnOutlined,overview?overview.zones.length:undefined]];
 return <Box sx={{pt:{xs:1,md:2},pb:'80px',mt:{xs:0,md:-2},width:'100vw',maxWidth:'100%',position:'relative',left:'63%',transform:'translateX(-61%)',px:{xs:2,sm:3,md:6},...controlsSx}}>
  <Box sx={{borderRadius:3,bgcolor:'#732327',px:2,pt:1.5,mb:1.5}}>
   <Box sx={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:1.5}}>
    <Box sx={{width:40,height:40,borderRadius:'10px',bgcolor:'rgba(255,255,255,0.12)',border:'1px solid rgba(255,255,255,0.24)',display:'flex',alignItems:'center',justifyContent:'center'}}><FaceOutlined sx={{fontSize:20,color:'#fff'}}/></Box>
    <Box sx={{flex:1,minWidth:240}}><Typography sx={{fontSize:'1.05rem',fontWeight:800,color:'#fff'}}>Facial attendance setup</Typography>
     <Typography sx={{fontSize:'0.72rem',color:'rgba(255,255,255,0.85)'}}>Enroll employee reference photos and define the permitted campus areas</Typography></Box>
    {[[count(overview?.employees),'employees'],[`${enabledZones??'—'} of 2`,'campus areas enabled']].map(([value,label])=><Box key={label} sx={{px:1.25,py:0.5,borderRadius:2,bgcolor:'rgba(255,255,255,0.1)',color:'#fff',fontSize:'0.72rem'}}><Box component="span" sx={{fontWeight:800}}>{value}</Box> {label}</Box>)}
    <Tooltip title="Refresh data"><span><IconButton aria-label="Refresh" size="small" onClick={refresh} disabled={captureBusy} sx={{color:T.accent,bgcolor:'#fff',borderRadius:'8px','&:hover':{bgcolor:'#f6eaea'},'&.Mui-disabled':{bgcolor:'#fff'}}}><Refresh sx={{fontSize:18}}/></IconButton></span></Tooltip>
   </Box>
   <Box role="tablist" sx={{display:'flex',alignItems:'flex-end',gap:0.5,overflowX:'auto',mx:-2,px:2,mt:1.5,pt:0.75,borderTop:'1px solid rgba(255,255,255,0.16)'}}>
    {tabs.map(([label,Icon,badge],index)=>{const active=tab===index;return <Box component="button" type="button" role="tab" aria-selected={active} key={label} disabled={captureBusy} onClick={()=>setTab(index)}
     sx={{display:'flex',alignItems:'center',gap:0.75,py:1,px:2.5,border:0,borderRadius:'8px 8px 0 0',bgcolor:active?'#fff':'transparent',cursor:'pointer',whiteSpace:'nowrap',fontFamily:font,fontSize:'0.78rem',fontWeight:active?700:500,color:active?T.accent:'rgba(255,255,255,0.82)','&:hover':{bgcolor:active?'#fff':'rgba(255,255,255,0.12)'}}}>
     <Icon sx={{fontSize:15}}/>{label}{badge!==undefined&&<Box component="span" sx={{px:0.8,borderRadius:3,fontSize:'0.65rem',fontWeight:700,bgcolor:active?T.accentFaint:'rgba(255,255,255,0.18)'}}>{badge}</Box>}</Box>;})}
   </Box>
  </Box>
  <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',lg:tab===0?'1fr':'1fr 1fr'},gap:2,mb:2}}>
   <Alert severity="info" sx={alertSx}>Campus-only attendance applies to every employee. Face matching, liveness verification and a fresh, accurate GPS reading inside the assigned campus are required.</Alert>
   {tab===1&&<Alert severity="warning" sx={alertSx}>Employees must be within their assigned campus area. Save verified coordinates and a radius before enabling an area. No campus coordinates have been assumed.</Alert>}
  </Box>
  {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}
  {tab===0?<Box ref={columns} sx={{display:'grid',gridTemplateColumns:{xs:'minmax(0,1fr)',lg:'340px minmax(0,1fr)'},gridTemplateRows:{lg:'var(--fa-fit, 560px)'},gap:2}}>
   <Card sx={{...cardSx,display:'flex',flexDirection:'column',minHeight:0}}>
    <Box sx={{display:'flex',alignItems:'center',gap:1,px:1.5,pt:1.5}}><Typography sx={{...titleSx,fontSize:'0.9rem'}}>Employees</Typography><CountBadge>{count(employees.total)}</CountBadge></Box>
    <Box sx={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:1,p:1.5}}>
     <TextField sx={{gridColumn:'1 / -1'}} size="small" placeholder="Search name or employee ID" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} disabled={captureBusy}
      inputProps={{'aria-label':'Search employee'}} InputProps={{startAdornment:<InputAdornment position="start"><Search fontSize="small"/></InputAdornment>}}/>
     <TextField select size="small" value={branch} onChange={e=>{setBranch(e.target.value);setPage(1);}} disabled={captureBusy} SelectProps={{MenuProps:menuProps,inputProps:{'aria-label':'Campus'}}}>
      <MenuItem value="all">All campuses</MenuItem><MenuItem value="0">Manila</MenuItem><MenuItem value="1">Cavite</MenuItem></TextField>
     <TextField select size="small" value={enrollment} onChange={e=>{setEnrollment(e.target.value);setPage(1);}} disabled={captureBusy} SelectProps={{MenuProps:menuProps,inputProps:{'aria-label':'Reference status'}}}>
      <MenuItem value="all">All reference statuses</MenuItem><MenuItem value="enrolled">Enrolled</MenuItem><MenuItem value="missing">Not enrolled</MenuItem></TextField>
    </Box>
    <Box sx={{flex:{lg:1},height:{xs:420,lg:'auto'},minHeight:0,overflowY:'auto',bgcolor:'#f6f4f3',borderRadius:2,mx:1,p:1}}>
     {loading?<Box sx={{py:6,textAlign:'center'}}><CircularProgress size={28} sx={{color:T.accent}}/></Box>:employees.data.length===0?
      <Stack alignItems="center" justifyContent="center" sx={{height:'100%',px:2,textAlign:'center'}}>
       <Box sx={{width:40,height:40,mb:1.25,borderRadius:'50%',bgcolor:'#fff',display:'grid',placeItems:'center'}}><PersonOffOutlined sx={{fontSize:20,color:'#a89c97'}}/></Box>
       <Typography sx={titleSx}>{noneEnrolled?'No enrolled employees yet':'No employees match these filters'}</Typography>
       <Typography sx={{...noteSx,mt:0.5}}>{noneEnrolled?`None of your ${count(overview.employees)} employees has a reference photo.`:'Try a different name, campus or reference status.'}</Typography>
       {noneEnrolled&&<Button size="small" variant="outlined" onClick={showMissing} disabled={captureBusy} sx={{mt:2}}>Show not enrolled ({count(missing)})</Button>}
      </Stack>:
      employees.data.map(employee=>{const active=selected?.employeeNumber===employee.employeeNumber;return <Box key={employee.employeeNumber} component="button" type="button" disabled={captureBusy} onClick={()=>setSelected(employee)}
       sx={{width:'100%',display:'flex',alignItems:'center',gap:1.25,textAlign:'left',mb:1,p:1.25,borderRadius:2,bgcolor:'#fff',border:`1px solid ${active?T.accent:T.divider}`,cursor:'pointer',fontFamily:font,opacity:captureBusy?0.6:1,transition:'box-shadow .15s, border-color .15s','&:hover':{borderColor:T.accentBorder,boxShadow:'0 4px 14px rgba(0,0,0,0.07)'},'&:focus-visible':{outline:`2px solid ${T.accent}`}}}>
       <Avatar sx={{width:32,height:32,fontSize:'0.75rem',fontWeight:700,bgcolor:'#fbeaec',color:T.accent}}>{initials(employee)}</Avatar>
       <Box sx={{flex:1,minWidth:0}}><Typography noWrap sx={{fontSize:'0.8rem',fontWeight:700,color:T.text}}>{employeeName(employee)}</Typography><Typography noWrap sx={{fontSize:'0.68rem',color:T.muted}}>#{employee.employeeNumber} · {branchName(employee.branch)}{blocked(employee)?' · Inactive account':''}</Typography></Box>
       <StatusPill tone={employee.referenceId?'green':'grey'} label={employee.referenceId?'Enrolled':'Not enrolled'}/>
      </Box>;})}
    </Box>
    <Box sx={{display:'flex',justifyContent:'center',py:1}}>
     <Pagination size="small" shape="rounded" siblingCount={0} page={page} count={Math.max(1,Math.ceil(employees.total/20))} onChange={(_,v)=>setPage(v)} disabled={captureBusy||loading}
      sx={{'& .MuiPaginationItem-root.Mui-selected':{bgcolor:T.accent,color:'#fff','&:hover':{bgcolor:T.accentDark}}}}/></Box>
   </Card>
   <CapturePanel key={selected?.employeeNumber||'none'} employee={selected} onSaved={refresh} onBusy={setCaptureBusy}/>
  </Box>:<>
   <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',lg:'1fr 1fr'},gap:2}}>{overview?.zones.map(zone=><CampusZoneCard key={`${zone.branch}-${zone.version}`} zone={zone} onSaved={refresh}/>)}</Box>
   <Card sx={{...cardSx,mt:2}}>
    <PanelHeader icon={CheckCircleOutline} title="Required checks before a future clock-in/out"/>
    <Box sx={{p:2}}>
     <Box component="ol" sx={{listStyle:'none',m:0,p:0,display:'grid',gridTemplateColumns:{xs:'1fr 1fr',sm:'repeat(3,1fr)',lg:'repeat(6,1fr)'},rowGap:2}}>
      {requiredChecks.map(([title,sub],index)=><Box component="li" key={title} sx={{pr:1}}>
       <Box sx={{display:'flex',alignItems:'center',gap:1,mr:-1}}><Box sx={{width:24,height:24,flexShrink:0,borderRadius:'50%',bgcolor:T.accent,color:'#fff',display:'grid',placeItems:'center',fontSize:'0.68rem',fontWeight:700}}>{index+1}</Box>
        {index<requiredChecks.length-1&&<Box sx={{flex:1,mr:1,height:'1px',bgcolor:T.divider,display:{xs:'none',lg:'block'}}}/>}</Box>
       <Typography sx={{mt:0.75,fontSize:'0.75rem',fontWeight:700,color:T.text}}>{title}</Typography><Typography sx={{fontSize:'0.66rem',color:T.muted}}>{sub}</Typography></Box>)}
     </Box>
     <Typography sx={{...noteSx,mt:1.5}}>A photo, video replay, or a client-provided “verified” flag must not be sufficient.</Typography>
    </Box>
   </Card>
  </>}
 </Box>;
}

function CapturePanel({employee,onSaved,onBusy}){
 const video=useRef(null),stream=useRef(null),generation=useRef(0);
 const [running,setRunning]=useState(false),[opening,setOpening]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const [photo,setPhoto]=useState(null),[photoUrl,setPhotoUrl]=useState(''),[confirmed,setConfirmed]=useState(false),[history,setHistory]=useState([]),[historyLoading,setHistoryLoading]=useState(false);
 const [savedPhoto,setSavedPhoto]=useState(''),[revokeOpen,setRevokeOpen]=useState(false),[reason,setReason]=useState('');
 const active=history.find(reference=>reference.status==='active');
 const stop=()=>{stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;if(video.current)video.current.srcObject=null;};
 const loadHistory=async()=>{setHistoryLoading(true);try{const r=await axios.get(`${base}/employees/${encodeURIComponent(employee.employeeNumber)}/references`,config());setHistory(r.data);return r.data;}finally{setHistoryLoading(false);}};
 useEffect(()=>{onBusy(opening||saving);return()=>onBusy(false);},[opening,saving]);
 useEffect(()=>{if(!employee)return;let mounted=true;setHistoryLoading(true);axios.get(`${base}/employees/${encodeURIComponent(employee.employeeNumber)}/references`,config()).then(r=>{if(mounted)setHistory(r.data);}).catch(e=>{if(mounted)setError(errorMessage(e));}).finally(()=>{if(mounted)setHistoryLoading(false);});
  return()=>{mounted=false;generation.current++;stop();};},[employee?.employeeNumber]);
 useEffect(()=>{if(!photo){setPhotoUrl('');return;}const url=URL.createObjectURL(photo);setPhotoUrl(url);return()=>URL.revokeObjectURL(url);},[photo]);
 useEffect(()=>{setSavedPhoto('');if(!active)return;let alive=true,url;axios.get(`${base}/references/${active.id}/image`,{...config(),responseType:'blob'}).then(r=>{if(alive){url=URL.createObjectURL(r.data);setSavedPhoto(url);}}).catch(e=>{if(alive)setError(errorMessage(e));});return()=>{alive=false;if(url)URL.revokeObjectURL(url);};},[active?.id]);
 const start=async()=>{
  setError('');setSuccess('');setPhoto(null);setConfirmed(false);
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){setError('Camera access requires HTTPS or http://localhost. Open HRIS using a secure address.');return;}
  const request=++generation.current;setOpening(true);
  try{const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:960}},audio:false});
   if(request!==generation.current){media.getTracks().forEach(track=>track.stop());return;}
   stop();stream.current=media;video.current.srcObject=media;await video.current.play();setRunning(true);
  }catch(e){stop();setError(e.name==='NotAllowedError'?'Camera permission was denied. Allow camera access in your browser.':e.name==='NotFoundError'?'No camera was found. Connect a webcam and try again.':'The camera could not be started. Close other apps using it, then try again.');}
  finally{if(request===generation.current)setOpening(false);}
 };
 const capture=async()=>{
  const source=video.current;if(!source?.videoWidth||!source?.videoHeight){setError('Wait for the live camera preview, then try again.');return;}
  const canvas=document.createElement('canvas'),scale=Math.min(1,1280/Math.max(source.videoWidth,source.videoHeight));canvas.width=Math.round(source.videoWidth*scale);canvas.height=Math.round(source.videoHeight*scale);
  canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
  const request=generation.current;const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
  if(request!==generation.current)return;
  if(!blob){setError('The photo could not be captured. Try again.');return;}
  setPhoto(blob);setConfirmed(false);stop();setRunning(false);
 };
 const save=async()=>{
  setSaving(true);setError('');setSuccess('');
  try{const data=new FormData();data.append('photo',photo,'reference.jpg');data.append('identityConfirmed','true');data.append('expectedReferenceId',active?String(active.id):'');
   await axios.post(`${base}/employees/${encodeURIComponent(employee.employeeNumber)}/reference`,data,config());setPhoto(null);setConfirmed(false);await loadHistory();setSuccess('Reference photo enrolled.');onSaved();
  }catch(e){setError(errorMessage(e));}finally{setSaving(false);}
 };
 const revoke=async()=>{setSaving(true);setError('');try{await axios.post(`${base}/references/${active.id}/revoke`,{reason},config());setRevokeOpen(false);setReason('');await loadHistory();setSuccess('Reference revoked. This photo will not be used for future verification.');onSaved();}catch(e){setError(errorMessage(e));}finally{setSaving(false);}};
 if(!employee)return <Card sx={{...cardSx,display:'flex',flexDirection:'column'}}>
  <PanelHeader icon={CameraAltOutlined} title="Reference photo"/>
  <Box sx={{flex:1,display:'flex',flexDirection:'column',justifyContent:'center',px:2,py:3,textAlign:'center',bgcolor:'#faf8f7'}}>
   <Box sx={{width:72,height:72,mx:'auto',mb:1.5,borderRadius:'50%',bgcolor:T.accentFaint,display:'grid',placeItems:'center'}}><PersonOutline sx={{fontSize:34,color:T.accent}}/></Box>
   <Typography sx={titleSx}>Select an employee</Typography>
   <Typography sx={{...noteSx,mt:0.5}}>Choose someone from the list to capture or review their reference photo.</Typography>
   <Box sx={{maxWidth:340,mx:'auto',mt:3,p:1.5,borderRadius:2,bgcolor:'#fff',border:`1px solid ${T.divider}`,textAlign:'left'}}>
    <Typography sx={capSx}>Good reference photo</Typography>
    {photoTips.map(tip=><Stack key={tip} direction="row" spacing={1} alignItems="center" sx={{mt:0.75}}><Check sx={{fontSize:15,color:'#1e6b34'}}/><Typography sx={{fontSize:'0.75rem'}}>{tip}</Typography></Stack>)}
   </Box>
  </Box>
 </Card>;
 return <Card sx={{...cardSx,overflowY:'auto'}}>
  <Box sx={{...toolbarSx,gap:1.25,py:1.5}}>
   <Avatar sx={{width:36,height:36,fontSize:'0.75rem',fontWeight:700,bgcolor:'#f6e4e6',color:T.accent}}>{initials(employee)}</Avatar>
   <Box sx={{flex:1,minWidth:0}}><Typography sx={{...titleSx,fontSize:'0.9rem'}}>{employeeName(employee)}</Typography>
    <Box sx={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:0.75,fontSize:'0.7rem',color:T.muted}}><span>#{employee.employeeNumber}</span><span>•</span><LocationOnOutlined sx={{fontSize:13,mr:-0.5}}/><span>{branchName(employee.branch)}</span></Box></Box>
   <StatusPill tone={active?'green':'amber'} label={active?'Reference enrolled':'No active reference'}/>
  </Box>
  <Box sx={{p:2,maxWidth:640,mx:'auto'}}>
  {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}{success&&<Alert severity="success" sx={{mb:2}}>{success}</Alert>}
  {blocked(employee)&&<Alert severity="warning" sx={{mb:2}}>This employee’s account is inactive. Enrollment is unavailable.</Alert>}
  <Box sx={{aspectRatio:'4 / 3',bgcolor:'#1d1718',borderRadius:2,overflow:'hidden',position:'relative'}}>
   <Box component="video" ref={video} muted playsInline autoPlay sx={{width:'100%',height:'100%',objectFit:'contain',display:photo?'none':'block',transform:'scaleX(-1)'}}/>
   {photoUrl&&<Box component="img" src={photoUrl} alt="Captured reference to review" sx={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain'}}/>}
   {!photo&&<Box sx={{position:'absolute',left:'35%',right:'35%',top:'20%',bottom:'20%',border:`2px dashed rgba(255,255,255,${running?0.75:0.18})`,borderRadius:'50%',pointerEvents:'none'}}/>}
   {!photo&&cornerSx.map((sx,index)=><Box key={index} sx={sx}/>)}
   {!running&&!photo&&<Box sx={{position:'absolute',inset:0,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',textAlign:'center',color:'#e7ddd2',p:3}}><Box sx={{width:40,height:40,mb:1,borderRadius:'50%',bgcolor:'rgba(255,255,255,0.12)',display:'grid',placeItems:'center'}}><VideocamOffOutlined sx={{fontSize:20}}/></Box><Typography sx={{fontSize:'0.85rem',fontWeight:700,color:'#fff'}}>{opening?'Starting camera…':'Camera is off'}</Typography><Typography sx={{fontSize:'0.72rem'}}>Only start the camera while enrolling this employee.</Typography></Box>}
  </Box>
  <Box sx={{display:'flex',gap:0.75,mt:1.25}}><InfoOutlined sx={{fontSize:15,mt:0.2,color:T.muted}}/><Typography sx={noteSx}>Capture one person, facing forward, with their face fully visible and evenly lit. Review the photo before saving.</Typography></Box>
  <Stack direction="row" spacing={1} sx={{mt:1.5}}>
   {photo?<Button variant="outlined" startIcon={<Refresh/>} onClick={start} disabled={saving}>Retake</Button>:running?<><Button variant="contained" disableElevation startIcon={<CameraAltOutlined/>} onClick={capture}>Capture photo</Button><Button variant="outlined" onClick={()=>{generation.current++;stop();setRunning(false);}}>Stop camera</Button></>:<Button variant="contained" disableElevation startIcon={<VideocamOutlined/>} onClick={start} disabled={opening||saving||blocked(employee)||historyLoading}>{opening?'Starting…':'Start camera'}</Button>}
  </Stack>
  {photo&&<><FormControlLabel sx={{mt:1}} control={<Checkbox checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={saving}/>} label={<Typography sx={{fontSize:'0.78rem'}}>I verified that this photo is {employeeName(employee)} ({employee.employeeNumber}).</Typography>}/>
   <Button fullWidth variant="contained" disableElevation startIcon={saving?<CircularProgress size={16}/>:<CheckCircleOutline/>} disabled={!confirmed||saving||historyLoading} onClick={save} sx={{mt:1}}>{saving?'Saving…':active?'Save replacement reference':'Save reference photo'}</Button></>}
  {historyLoading&&<Typography sx={{...noteSx,mt:2}}>Loading enrollment history…</Typography>}
  {active&&<Box sx={{mt:2,pt:2,borderTop:`1px solid ${T.divider}`}}><Typography sx={{...capSx,mb:1}}>Current saved reference · Version {active.version}</Typography>
   <Stack direction="row" spacing={2} alignItems="center">{savedPhoto&&<Box component="img" src={savedPhoto} alt="Employee’s current reference" sx={{width:100,height:100,borderRadius:2,objectFit:'cover'}}/>}<Box><Typography sx={{fontSize:'0.78rem'}}>Captured {timestamp(active.capturedAt)}</Typography><Typography sx={noteSx}>By {active.capturedBy}</Typography><Button size="small" color="error" onClick={()=>setRevokeOpen(true)} disabled={saving} sx={{mt:0.5}}>Revoke reference</Button></Box></Stack>
  </Box>}
  {history.length>0&&<Box sx={{mt:2}}><Typography sx={{...capSx,mb:0.5}}>Enrollment history</Typography>{history.slice(0,5).map(item=><Stack key={item.id} direction="row" justifyContent="space-between" alignItems="center" sx={{py:.5}}><Typography sx={{fontSize:'0.75rem'}}>Version {item.version} · {timestamp(item.capturedAt)}</Typography><StatusPill tone={item.status==='active'?'green':'grey'} label={item.status}/></Stack>)}</Box>}
  </Box>
  <Dialog PaperProps={{sx:{...controlsSx,borderRadius:3}}} open={revokeOpen} onClose={()=>{if(!saving)setRevokeOpen(false);}} fullWidth maxWidth="sm"><DialogTitle sx={{fontSize:'1rem',fontWeight:800,fontFamily:font}}>Revoke this face reference?</DialogTitle><DialogContent><Typography sx={{mb:2,fontSize:'0.82rem'}}>The photo remains in the audit history and will no longer be an active reference for this employee.</Typography><TextField label="Reason" fullWidth multiline minRows={2} value={reason} onChange={e=>setReason(e.target.value)} inputProps={{maxLength:500}}/></DialogContent><DialogActions><Button onClick={()=>setRevokeOpen(false)} disabled={saving}>Cancel</Button><Button color="error" variant="outlined" disabled={saving||reason.trim().length<5} onClick={revoke}>Revoke</Button></DialogActions></Dialog>
 </Card>;
}

function CampusZoneCard({zone,onSaved}){
 const [form,setForm]=useState({latitude:zone.latitude??'',longitude:zone.longitude??'',radius_m:zone.radius_m??'',max_accuracy_m:zone.max_accuracy_m,enabled:Number(zone.enabled)===1,boundary:readBoundary(zone.boundary)});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[test,setTest]=useState(null);
 const set=(field,value)=>{setForm(previous=>({...previous,[field]:value}));setMessage('');setTest(null);};
 const save=async()=>{setBusy(true);setError('');setMessage('');try{await axios.put(`${base}/zones/${zone.branch}`,{...form,version:zone.version},config());onSaved();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const locate=async()=>{setBusy(true);setError('');try{const position=await getPosition();setForm(previous=>({...previous,latitude:position.latitude.toFixed(7),longitude:position.longitude.toFixed(7)}));setMessage(`Center filled from this device (GPS uncertainty ±${Math.round(position.accuracy)} m). Verify it is the correct campus center before saving.`);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const testSaved=async()=>{setBusy(true);setError('');setTest(null);try{const position=await getPosition();const response=await axios.post(`${base}/zones/${zone.branch}/check`,position,config());setTest(response.data);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const hasCenter=form.latitude!==''&&form.longitude!==''&&Number.isFinite(Number(form.latitude))&&Number.isFinite(Number(form.longitude));
 const enabled=Number(zone.enabled)===1;
 const shape=form.boundary;
 const dirty=form.enabled!==enabled||JSON.stringify(shape)!==JSON.stringify(readBoundary(zone.boundary))||['latitude','longitude','radius_m','max_accuracy_m'].some(field=>String(form[field]??'')!==String(zone[field]??''));
 const input=(field,label,props={},helperText)=><Field label={label}><TextField type="number" size="small" fullWidth value={form[field]} onChange={e=>set(field,e.target.value)} disabled={busy} helperText={helperText} inputProps={{'aria-label':label,...props}} FormHelperTextProps={{sx:{mx:0,fontSize:'0.68rem'}}}/></Field>;
 const pairSx={display:'grid',gridTemplateColumns:{xs:'1fr',sm:'1fr 1fr'},gap:1.5};
 return <Card sx={{...cardSx,display:'flex',flexDirection:'column'}}>
  <Box sx={{display:'flex',alignItems:'flex-start',gap:1.25,px:1.5,pt:1.5}}>
   <Box sx={{width:34,height:34,flexShrink:0,borderRadius:2,bgcolor:'#f6e4e6',display:'grid',placeItems:'center'}}><ApartmentOutlined sx={{fontSize:18,color:T.accent}}/></Box>
   <Box sx={{flex:1,minWidth:0}}><Typography sx={{...titleSx,fontSize:'0.92rem'}}>{zone.campus_name}</Typography>
    <Typography sx={{fontSize:'0.7rem',color:T.muted}}>Applies to employees whose assigned campus is {branchName(zone.branch)}. The area is a circle or a custom campus outline.</Typography></Box>
   <StatusPill tone={enabled?'green':'grey'} label={enabled?'Area enabled':'Area disabled'}/>
  </Box>
  <Stack spacing={1.5} sx={{p:1.5,flex:1}}>
   {error&&<Alert severity="error">{error}</Alert>}{message&&<Alert severity="info">{message}</Alert>}
   <Stack direction="row" spacing={1}>
    {[['Circle',!shape,()=>set('boundary',null)],['Custom shape',!!shape,()=>set('boundary',circlePoints(form.latitude,form.longitude,form.radius_m))]].map(([label,active,choose])=>
     <Button key={label} size="small" fullWidth disableElevation variant={active?'contained':'outlined'} aria-pressed={active} disabled={busy} onClick={()=>{if(!active)choose();}}>{label}</Button>)}
    {shape&&<Button size="small" variant="outlined" disabled={busy||!shape.length} onClick={()=>set('boundary',[])} sx={{whiteSpace:'nowrap',flexShrink:0}}>Clear and redraw</Button>}
   </Stack>
   <CampusAreaMap boundary={shape} onBoundary={points=>set('boundary',points)} branch={zone.branch} latitude={form.latitude} longitude={form.longitude} radius={form.radius_m} disabled={busy} onRadius={value=>set('radius_m',value)}
    onPick={(latitude,longitude)=>{setForm(previous=>({...previous,latitude,longitude}));setMessage('');setTest(null);}}/>
   {!shape&&<Stack spacing={1} sx={{p:1,borderRadius:2,border:`1px solid ${T.divider}`}}>
    <Box sx={pairSx}>{input('latitude','Latitude',{step:'0.0000001'})}{input('longitude','Longitude',{step:'0.0000001'})}</Box>
    <Stack direction={{xs:'column',sm:'row'}} spacing={1}>
     <Button fullWidth size="small" variant="outlined" startIcon={<MyLocation/>} onClick={locate} disabled={busy}>Use my location as center</Button>
     {hasCenter&&<Button fullWidth size="small" variant="outlined" startIcon={<MapOutlined/>} component="a" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${Number(form.latitude)}&mlon=${Number(form.longitude)}#map=18/${Number(form.latitude)}/${Number(form.longitude)}`}>Check center on map</Button>}
    </Stack>
   </Stack>}
   <Box sx={shape?undefined:pairSx}>{!shape&&input('radius_m','Allowed radius (metres)',{},'20–1,000 m; choose the actual permitted area.')}{input('max_accuracy_m','Maximum GPS uncertainty (metres)',{},'A reading’s uncertainty must fit inside the area.')}</Box>
   <Stack direction="row" spacing={2} alignItems="center" justifyContent="space-between" sx={{p:1.5,borderRadius:2,bgcolor:'#faf8f7',border:`1px solid ${T.divider}`}}>
    <Box><Typography sx={{...labelSx,mb:0}}>Enable this campus attendance area</Typography>
     <Typography sx={{fontSize:'0.68rem',color:T.muted}}>Enabling the area does not enable mobile clock-in. Liveness and face matching must also be connected first.</Typography></Box>
    <Switch checked={form.enabled} onChange={e=>set('enabled',e.target.checked)} disabled={busy} inputProps={{'aria-label':'Enable this campus attendance area'}}
     sx={{'& .Mui-checked':{color:T.accent},'& .Mui-checked + .MuiSwitch-track':{bgcolor:T.accent}}}/>
   </Stack>
   {test&&<Alert severity={test.allowed?'success':'warning'}>{test.message}{test.distance_m!=null?` Distance: ${test.distance_m} m; uncertainty: ±${test.accuracy_m} m.`:''}{test.edge_m!=null?` Nearest boundary: ${test.edge_m} m; uncertainty: ±${test.accuracy_m} m.`:''} This test does not record attendance.</Alert>}
  </Stack>
  {dirty&&<Alert severity="warning" sx={{...alertSx,mx:1.5,mb:1.5}}>Unsaved changes. Click “Save campus area” to apply them, or they will be lost on reload.</Alert>}
  <Box sx={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:1,px:2,py:1.25,borderTop:`1px solid ${T.divider}`}}>
   <Typography sx={{flex:1,minWidth:160,fontSize:'0.68rem',color:T.muted}}>Last updated: {timestamp(zone.updated_at)}{zone.updated_by?` by ${zone.updated_by}`:''}</Typography>
   <Button size="small" variant="outlined" onClick={testSaved} disabled={busy||!enabled}>Test with my location</Button>
   <Button size="small" variant="contained" disableElevation onClick={save} disabled={busy}>{busy?'Working…':'Save campus area'}</Button>
  </Box>
 </Card>;
}
