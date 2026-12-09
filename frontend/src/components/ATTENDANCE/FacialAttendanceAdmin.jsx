import React, { useEffect, useRef, useState } from 'react';
import { Alert, Avatar, Box, Button, Card, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
 FormControlLabel, IconButton, InputAdornment, MenuItem, Pagination, Slider, Snackbar, Stack, Switch, TextField, Tooltip, Typography } from '@mui/material';
import { CameraAltOutlined, Check, CheckCircleOutline, BadgeOutlined, HowToRegOutlined, PlagiarismOutlined, StorageOutlined, VisibilityOutlined, FaceOutlined, LocationOnOutlined, MapOutlined, MyLocation, InfoOutlined, LockOutlined, PersonOffOutlined, VideocamOffOutlined, PersonOutline, Refresh, Search, VideocamOutlined } from '@mui/icons-material';
import axios from 'axios';
import API_BASE_URL from '../../apiConfig';
import { getToken, getUserInfo } from '../../utils/auth';
import CampusAreaMap from './CampusAreaMap';
import FacialAccessPanel from './FacialAccessPanel';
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
const alertSx={bgcolor:'transparent',border:0,fontSize:'0.72rem',color:T.muted,p:0,px:0.5,'& .MuiAlert-icon':{fontSize:16,mr:0.75,py:0.25},'& .MuiAlert-message':{py:0}};
const softButtonSx={'&&':{color:`${T.accent} !important`,backgroundColor:'#fff !important',border:`1px solid ${T.accent} !important`,borderRadius:1.5,px:1.25,fontSize:'0.72rem',fontWeight:700,boxShadow:'0 1px 3px rgba(0,0,0,0.12)'},'&&:hover':{backgroundColor:'#f8ecee !important'},'&&.Mui-disabled':{color:'#8a807c !important',backgroundColor:'#f1eeec !important',border:'1px solid #cfc8c5 !important',boxShadow:'none'}};
const Hint=({text})=><Tooltip title={text} arrow><Box component="span" tabIndex={0} aria-label={text} sx={{display:'inline-flex',ml:0.5,verticalAlign:'middle',color:'#a89c97',cursor:'help'}}><InfoOutlined sx={{fontSize:14}}/></Box></Tooltip>;
const requiredChecks=[['Reference','Active employee photo'],['Liveness','Server-verified'],['Face match','Against the reference'],['Location','Fresh GPS inside campus'],['Review','Photo is reviewed'],['Record','Server saves attendance']];
const checkIcons=[BadgeOutlined,VisibilityOutlined,HowToRegOutlined,LocationOnOutlined,PlagiarismOutlined,StorageOutlined];
const boxSx={border:`1px solid ${T.divider}`,borderRadius:2,px:1.25,py:0.75,minWidth:0};
const boxLabelSx={fontSize:'0.66rem',color:T.muted};
// Borderless number field that sits inside a labelled box.
const plainInputSx={width:'100%','& .MuiOutlinedInput-root':{p:0,bgcolor:'transparent'},'& .MuiOutlinedInput-root fieldset':{border:0},'& input':{p:'2px 0',fontSize:'0.82rem',fontWeight:600,MozAppearance:'textfield'},'& input::-webkit-outer-spin-button, & input::-webkit-inner-spin-button':{WebkitAppearance:'none',m:0}};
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
// Saved JSON -> additional areas in the same shape the form fields use.
const readAreas=value=>{try{const areas=typeof value==='string'?JSON.parse(value):value;return Array.isArray(areas)?areas.map(a=>({latitude:a.latitude??'',longitude:a.longitude??'',radius_m:a.radius_m??'',boundary:a.boundary??null})):[];}catch{return [];}};
const newArea={latitude:'',longitude:'',radius_m:'',boundary:null};
// A starting circle just east of the main area, so a new area only needs to be dragged into place.
const areaBeside=(main,accuracy)=>{
 const radius=Math.min(1000,Math.max(40,(Number(accuracy)||0)+10)),metres=111195;
 let lat,east;
 if(main.boundary?.length){lat=main.boundary.reduce((sum,p)=>sum+p[0],0)/main.boundary.length;east=Math.max(...main.boundary.map(p=>p[1]));}
 else if(main.latitude!==''&&main.longitude!==''){lat=Number(main.latitude);east=Number(main.longitude)+(Number(main.radius_m)||0)/(metres*Math.cos(lat*Math.PI/180));}
 else return {...newArea};
 return {latitude:lat.toFixed(7),longitude:(east+(radius+15)/(metres*Math.cos(lat*Math.PI/180))).toFixed(7),radius_m:String(radius),boundary:null};
};
const packAreas=areas=>areas.map(a=>a.boundary?{boundary:a.boundary}:{latitude:a.latitude,longitude:a.longitude,radius_m:a.radius_m});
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
 // Stays null for anyone who is not a superadmin, which hides the access tab.
 const [access,setAccess]=useState(null);
 const loadAccess=()=>axios.get(`${base}/access`,config()).then(r=>setAccess(r.data)).catch(()=>setAccess(null));
 useEffect(()=>{loadAccess();},[]);
 const [denied,setDenied]=useState(false);
 useEffect(()=>{axios.get(`${base}/me`,config()).then(r=>setDenied(!r.data.allowed)).catch(()=>{});},[]);
 const refresh=()=>{loadAccess();loadOverview().catch(e=>setError(errorMessage(e)));setRevision(v=>v+1);};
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
 const tabs=[['Employee face references',FaceOutlined,overview?count(overview.enrolled):undefined],['Campus attendance areas',LocationOnOutlined,overview?overview.zones.length:undefined],...(access?[['Map Configuration Access',LockOutlined,undefined]]:[])];
 if(denied)return <Box sx={{p:3}}><Alert severity="warning">You do not have access to Facial Attendance Setup. Ask a technical or superadmin account to allow it.</Alert></Box>;
 return <Box sx={{pt:{xs:1,md:2},pb:'60px',mt:{xs:0,md:-2},mb:{xs:0,md:-5},width:'100vw',maxWidth:'100%',position:'relative',left:'63%',transform:'translateX(-61%)',px:{xs:2,sm:3,md:6},...controlsSx}}>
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
  {tab!==2&&<Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',lg:tab===0?'1fr':'1fr 1fr'},gap:2,mb:2}}>
   <Alert severity="info" sx={alertSx}>Campus-only attendance applies to every employee. Face matching, liveness verification and a fresh, accurate GPS reading inside the assigned campus are required.</Alert>
   {tab===1&&<Alert severity="warning" sx={alertSx}>Employees must be within their assigned campus area. Save verified coordinates and a radius before enabling an area. No campus coordinates have been assumed.</Alert>}
  </Box>}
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
  </Box>:<Box ref={columns} sx={{display:'flex',flexDirection:'column',gap:1.5,height:{lg:'var(--fa-fit, 560px)'}}}>
   {tab===2&&access?<FacialAccessPanel access={access} config={config} onChanged={loadAccess} base={base} self={String(getUserInfo()?.employeeNumber||'')}/>:<>
   <Box sx={{flex:{lg:1},minHeight:0,display:'grid',gridTemplateColumns:{xs:'1fr',lg:'1fr 1fr'},gridTemplateRows:{lg:'minmax(0,1fr)'},gap:2}}>{overview?.zones.map(zone=><CampusZoneCard key={`${zone.branch}-${zone.version}`} zone={zone} onSaved={refresh}/>)}</Box>
   <Box sx={{flexShrink:0,px:2,py:0.5}}>
    <Typography sx={{...titleSx,fontSize:'0.8rem',mb:1.5}}>Required checks before a future clock-in/out<Hint text="A photo, video replay, or a client-provided “verified” flag must not be sufficient."/></Typography>
    <Box component="ol" sx={{listStyle:'none',m:0,p:0,display:'grid',gridTemplateColumns:{xs:'repeat(2,1fr)',sm:'repeat(3,1fr)',lg:'repeat(6,1fr)'},rowGap:2}}>
     {requiredChecks.map(([title,sub],index)=>{const Icon=checkIcons[index];return <Box component="li" key={title} sx={{position:'relative',textAlign:'center',px:0.5}}>
      {index<requiredChecks.length-1&&<Box aria-hidden sx={{position:'absolute',top:17,left:'calc(50% + 28px)',right:'calc(-50% + 28px)',borderTop:'1.5px dashed #e6c9ce',display:{xs:'none',lg:'block'}}}/>}
      <Box sx={{position:'relative',width:34,height:34,mx:'auto',borderRadius:2,bgcolor:'#f8ecee',display:'grid',placeItems:'center'}}><Icon sx={{fontSize:17,color:T.accent}}/>
       <Box sx={{position:'absolute',top:-6,right:-8,width:16,height:16,borderRadius:'50%',bgcolor:T.accent,color:'#fff',display:'grid',placeItems:'center',fontSize:'0.58rem',fontWeight:700}}>{index+1}</Box></Box>
      <Typography sx={{mt:0.75,fontSize:'0.74rem',fontWeight:700,color:T.text}}>{title}</Typography><Typography sx={{fontSize:'0.66rem',color:T.muted}}>{sub}</Typography>
     </Box>;})}
    </Box>
   </Box>
   </>}
  </Box>}
 </Box>;
}

function CapturePanel({employee,onSaved,onBusy}){
 const video=useRef(null),stream=useRef(null),generation=useRef(0);
 const [running,setRunning]=useState(false),[opening,setOpening]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const [photo,setPhoto]=useState(null),[photoUrl,setPhotoUrl]=useState(''),[confirmed,setConfirmed]=useState(false),[history,setHistory]=useState([]),[historyLoading,setHistoryLoading]=useState(false);
 const [savedPhoto,setSavedPhoto]=useState(''),[revokeOpen,setRevokeOpen]=useState(false),[reason,setReason]=useState('');
 const active=history.find(reference=>reference.status==='active');
 // An older version being looked at before it is restored.
 const [viewing,setViewing]=useState(null),[viewUrl,setViewUrl]=useState(''),[viewError,setViewError]=useState(''),[sameperson,setSameperson]=useState(false);
 useEffect(()=>{setViewUrl('');setViewError('');setSameperson(false);if(!viewing)return;let alive=true,url;axios.get(`${base}/references/${viewing.id}/image`,{...config(),responseType:'blob'}).then(r=>{if(alive){url=URL.createObjectURL(r.data);setViewUrl(url);}}).catch(()=>{if(alive)setViewError('This saved photo could not be loaded.');});return()=>{alive=false;if(url)URL.revokeObjectURL(url);};},[viewing?.id]);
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
 const restore=async()=>{setSaving(true);setViewError('');try{const r=await axios.post(`${base}/references/${viewing.id}/restore`,{identityConfirmed:true,expectedReferenceId:active?.id??''},config());const from=viewing.version;setViewing(null);await loadHistory();setSuccess(`Version ${from} restored as version ${r.data.version}.`);onSaved();}catch(e){setViewError(errorMessage(e));await loadHistory().catch(()=>{});}finally{setSaving(false);}};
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
 // The camera is sized from the panel height so it and its controls fit without scrolling.
 const cameraWidth='calc((var(--fa-fit, 560px) - 150px) * 4 / 3)';
 const overlayButtonSx={'&&':{color:`${T.accent} !important`,backgroundColor:'#fff !important',border:'0 !important',borderRadius:5,px:2,py:0.7,fontSize:'0.76rem',fontWeight:700,whiteSpace:'nowrap',boxShadow:'0 2px 8px rgba(0,0,0,0.35)'},'&&:hover':{backgroundColor:'#f6eaea !important'},'&&.Mui-disabled':{color:'#8a807c !important',backgroundColor:'#d9d3d1 !important'}};
 return <Card sx={{...cardSx,display:'flex',flexDirection:'column',minHeight:0,overflowY:{xs:'visible',lg:'hidden'}}}>
  <Box sx={{...toolbarSx,gap:1.25,py:1.5}}>
   <Avatar sx={{width:36,height:36,fontSize:'0.75rem',fontWeight:700,bgcolor:'#f6e4e6',color:T.accent}}>{initials(employee)}</Avatar>
   <Box sx={{flex:1,minWidth:0}}><Typography sx={{...titleSx,fontSize:'0.9rem'}}>{employeeName(employee)}</Typography>
    <Box sx={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:0.75,fontSize:'0.7rem',color:T.muted}}><span>#{employee.employeeNumber}</span><span>•</span><LocationOnOutlined sx={{fontSize:13,mr:-0.5}}/><span>{branchName(employee.branch)}</span></Box></Box>
   <StatusPill tone={active?'green':'amber'} label={active?'Reference enrolled':'No active reference'}/>
  </Box>
  <Box sx={{flex:1,minHeight:0,display:'grid',gridTemplateColumns:{xs:'minmax(0,1fr)',lg:'minmax(0,1fr) 320px'},gridTemplateRows:{lg:'minmax(0,1fr)'}}}>
   <Box sx={{minWidth:0,minHeight:0,overflowY:'auto',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'safe center',p:2}}>
    <Box sx={{width:'100%',maxWidth:{xs:640,lg:cameraWidth}}}>
     {error&&<Alert severity="error" sx={{mb:1}}>{error}</Alert>}
     {blocked(employee)&&<Alert severity="warning" sx={{mb:1}}>This employee’s account is inactive. Enrollment is unavailable.</Alert>}
     <Box sx={{aspectRatio:'4 / 3',bgcolor:'#1d1718',borderRadius:3,overflow:'hidden',position:'relative'}}>
      <Box component="video" ref={video} muted playsInline autoPlay sx={{width:'100%',height:'100%',objectFit:'contain',display:photo?'none':'block',transform:'scaleX(-1)'}}/>
      {photoUrl&&<Box component="img" src={photoUrl} alt="Captured reference to review" sx={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain'}}/>}
      {!photo&&<Box sx={{position:'absolute',left:'32%',right:'32%',top:'12%',bottom:'24%',border:`2px dashed rgba(255,255,255,${running?0.75:0.18})`,borderRadius:'50%',pointerEvents:'none'}}/>}
      {!photo&&cornerSx.map((sx,index)=><Box key={index} sx={sx}/>)}
      {!running&&!photo&&<Box sx={{position:'absolute',inset:0,pb:'48px',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',textAlign:'center',color:'#e7ddd2',px:3}}><Box sx={{width:40,height:40,mb:1,borderRadius:'50%',bgcolor:'rgba(255,255,255,0.12)',display:'grid',placeItems:'center'}}><VideocamOffOutlined sx={{fontSize:20}}/></Box><Typography sx={{fontSize:'0.85rem',fontWeight:700,color:'#fff'}}>{opening?'Starting camera…':'Camera is off'}</Typography><Typography sx={{fontSize:'0.72rem'}}>Only start the camera while enrolling this employee.</Typography></Box>}
      {/* Controls sit on the picture, like a phone camera. */}
      <Box sx={{position:'absolute',left:0,right:0,bottom:0,px:2,pt:3,pb:1.5,background:'linear-gradient(transparent, rgba(0,0,0,0.75))'}}>
       {photo?<>
        <FormControlLabel sx={{display:'flex',justifyContent:'center',m:0,mb:0.75}} control={<Checkbox size="small" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={saving} sx={{'&&, &&.Mui-checked':{color:'#fff !important'}}}/>} label={<Typography sx={{fontSize:'0.74rem',color:'#fff'}}>I verified that this photo is {employeeName(employee)} ({employee.employeeNumber}).</Typography>}/>
        <Box sx={{display:'flex',justifyContent:'center',gap:1}}>
         <Button startIcon={<Refresh/>} onClick={start} disabled={saving} sx={overlayButtonSx}>Retake</Button>
         <Button startIcon={saving?<CircularProgress size={14} sx={{color:'#fff'}}/>:<CheckCircleOutline/>} disabled={!confirmed||saving||historyLoading} onClick={save} sx={overlayButtonSx}>{saving?'Saving…':active?'Save replacement':'Save photo'}</Button>
        </Box>
       </>:running?<Box sx={{display:'grid',gridTemplateColumns:'1fr auto 1fr',alignItems:'center'}}>
        <span/>
        <Tooltip title="Capture photo"><IconButton aria-label="Capture photo" onClick={capture} sx={{width:58,height:58,p:0,border:'3px solid #fff','&:hover':{bgcolor:'rgba(255,255,255,0.12)'}}}><Box sx={{width:44,height:44,borderRadius:'50%',bgcolor:'#fff'}}/></IconButton></Tooltip>
        <Box sx={{justifySelf:'end'}}><Button onClick={()=>{generation.current++;stop();setRunning(false);}} sx={overlayButtonSx}>Stop camera</Button></Box>
       </Box>:<Box sx={{display:'flex',justifyContent:'center'}}>
        <Button startIcon={<VideocamOutlined/>} onClick={start} disabled={opening||saving||blocked(employee)||historyLoading} sx={overlayButtonSx}>{opening?'Starting…':'Start camera'}</Button>
       </Box>}
      </Box>
     </Box>
     <Box sx={{display:'flex',justifyContent:'center',gap:0.75,mt:1}}><InfoOutlined sx={{fontSize:15,mt:0.2,color:T.muted}}/><Typography sx={noteSx}>One person, facing forward, face fully visible and evenly lit. Review before saving.</Typography></Box>
    </Box>
   </Box>
   <Box component="aside" aria-label="Saved references" sx={{minWidth:0,minHeight:0,display:'flex',flexDirection:'column',alignItems:'flex-start',overflow:'hidden',p:2,borderLeft:{lg:`1px solid ${T.divider}`},borderTop:{xs:`1px solid ${T.divider}`,lg:0}}}>
    <Typography sx={{...capSx,mb:1}}>Current saved reference{active?` · Version ${active.version}`:''}</Typography>
    {historyLoading&&<Typography sx={noteSx}>Loading enrollment history…</Typography>}
    {active?<>
     {savedPhoto&&<Box component="img" src={savedPhoto} alt="Employee’s current reference" sx={{display:'block',width:'100%',maxWidth:160,flexShrink:0,aspectRatio:'1 / 1',borderRadius:2,objectFit:'cover',mb:1}}/>}
     <Typography sx={{fontSize:'0.76rem'}}>Captured {timestamp(active.capturedAt)}</Typography><Typography sx={noteSx}>By {active.capturedBy}</Typography>
     <Button size="small" color="error" variant="outlined" onClick={()=>setRevokeOpen(true)} disabled={saving} sx={{mt:1}}>Revoke reference</Button>
    </>:!historyLoading&&<Typography sx={noteSx}>No active reference yet.</Typography>}
    {history.length>0&&<Box sx={{alignSelf:'stretch',display:'flex',flexDirection:'column',flex:{lg:1},minHeight:{lg:120},mt:2,pt:1.5,borderTop:`1px solid ${T.divider}`}}><Typography sx={{...capSx,mb:0.5}}>Enrollment history</Typography><Box tabIndex={0} aria-label="Enrollment history list" sx={{flex:{lg:1},minHeight:0,maxHeight:{xs:240,lg:'none'},overflowY:'auto',pr:0.5}}>{history.map(item=><Stack key={item.id} direction="row" justifyContent="space-between" alignItems="center" spacing={1} role="button" tabIndex={0} aria-label={`Preview version ${item.version}`} title="Preview this version" onClick={()=>setViewing(item)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setViewing(item);}}} sx={{py:.5,px:.5,cursor:'pointer',borderRadius:1.5,'&:hover':{bgcolor:T.accentFaint}}}><Box><Typography sx={{fontSize:'0.74rem',fontWeight:600}}>Version {item.version}</Typography><Typography sx={{fontSize:'0.66rem',color:T.muted}}>{timestamp(item.capturedAt)}</Typography></Box><StatusPill tone={item.status==='active'?'green':'grey'} label={item.status}/></Stack>)}</Box></Box>}
   </Box>
  </Box>
  {/* A pop-up notice, so confirming a save does not push the camera down. */}
  <Snackbar open={!!success} autoHideDuration={4000} onClose={(_,reason)=>{if(reason!=='clickaway')setSuccess('');}} anchorOrigin={{vertical:'top',horizontal:'right'}} sx={{'&&':{top:80}}}><Alert severity="success" onClose={()=>setSuccess('')} sx={{boxShadow:'0 6px 20px rgba(0,0,0,0.15)'}}>{success}</Alert></Snackbar>
  <Dialog PaperProps={{sx:{...controlsSx,borderRadius:3}}} open={!!viewing} onClose={()=>{if(!saving)setViewing(null);}} fullWidth maxWidth="xs">
   <DialogTitle sx={{fontSize:'1rem',fontWeight:800,fontFamily:font}}>Version {viewing?.version}</DialogTitle>
   <DialogContent>
    <Typography sx={{fontSize:'0.76rem',color:T.muted,mb:1.5}}>Saved {timestamp(viewing?.capturedAt)} · {viewing?.status}</Typography>
    {viewError&&<Alert severity="error" sx={{mb:1.5}}>{viewError}</Alert>}
    {viewUrl?<Box component="img" src={viewUrl} alt={`Saved face reference version ${viewing?.version}`} sx={{display:'block',width:'100%',maxHeight:'50vh',objectFit:'contain',borderRadius:2,bgcolor:'#000'}}/>:!viewError&&<Box sx={{py:6,textAlign:'center'}}><CircularProgress size={24}/></Box>}
    {viewing?.revocationReason&&<Alert severity="warning" sx={{mt:1.5}}>Revoked: {viewing.revocationReason}</Alert>}
    {viewing&&viewing.status!=='active'&&(blocked(employee)?<Typography sx={{fontSize:'0.76rem',mt:1.5}}>This account is inactive, so no version can be restored.</Typography>
     :<FormControlLabel sx={{mt:1.5,alignItems:'flex-start'}} control={<Checkbox size="small" checked={sameperson} onChange={e=>setSameperson(e.target.checked)} disabled={saving}/>} label={<Typography sx={{fontSize:'0.78rem',pt:0.9}}>I verified this photo is {employeeName(employee)}.</Typography>}/>)}
   </DialogContent>
   <DialogActions>
    <Button onClick={()=>setViewing(null)} disabled={saving}>Close</Button>
    {viewing&&viewing.status!=='active'&&<Button variant="contained" onClick={restore} disabled={!viewUrl||!sameperson||saving||blocked(employee)}>{saving?'Restoring…':'Restore this version'}</Button>}
   </DialogActions>
  </Dialog>
  <Dialog PaperProps={{sx:{...controlsSx,borderRadius:3}}} open={revokeOpen} onClose={()=>{if(!saving)setRevokeOpen(false);}} fullWidth maxWidth="sm"><DialogTitle sx={{fontSize:'1rem',fontWeight:800,fontFamily:font}}>Revoke this face reference?</DialogTitle><DialogContent><Typography sx={{mb:2,fontSize:'0.82rem'}}>The photo remains in the audit history and will no longer be an active reference for this employee.</Typography><TextField label="Reason" fullWidth multiline minRows={2} value={reason} onChange={e=>setReason(e.target.value)} inputProps={{maxLength:500}}/></DialogContent><DialogActions><Button onClick={()=>setRevokeOpen(false)} disabled={saving}>Cancel</Button><Button color="error" variant="outlined" disabled={saving||reason.trim().length<5} onClick={revoke}>Revoke</Button></DialogActions></Dialog>
 </Card>;
}

const savedForm=zone=>({latitude:zone.latitude??'',longitude:zone.longitude??'',radius_m:zone.radius_m??'',max_accuracy_m:zone.max_accuracy_m,enabled:Number(zone.enabled)===1,boundary:readBoundary(zone.boundary),extra:readAreas(zone.extra_areas)});

function CampusZoneCard({zone,onSaved}){
 const [form,setForm]=useState(()=>savedForm(zone));
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[test,setTest]=useState(null);
 const [mapOpen,setMapOpen]=useState(false);
 const [editing,setEditing]=useState(false);
 // Closing the large map locks it again, so reopening it never edits on the first click.
 const [mapLocked,setMapLocked]=useState(false);
 const closeMap=()=>{setMapOpen(false);if(editing)setMapLocked(true);};
 const startEditing=()=>{setEditing(true);setMapLocked(false);};
 // Done keeps what was changed in the large map; Close puts it back as it was when opened.
 const beforeMap=useRef(null);
 const openMap=()=>{beforeMap.current=form;setMapOpen(true);};
 const discardMap=()=>{const before=beforeMap.current;if(before&&before!==form){setForm(before);setSelected(index=>Math.min(index,before.extra.length));setMessage('');setTest(null);}closeMap();};
 const locked=busy||!editing||(mapOpen&&mapLocked);
 // Area 0 is the campus's main area (the original fields); the rest live in form.extra.
 const [selected,setSelected]=useState(0);
 const cancel=()=>{setForm(savedForm(zone));setSelected(0);setEditing(false);setError('');setMessage('');setTest(null);};
 const area=selected?form.extra[selected-1]:form;
 const change=update=>{setForm(update);setMessage('');setTest(null);};
 const patchArea=patch=>change(previous=>selected?{...previous,extra:previous.extra.map((a,i)=>i===selected-1?{...a,...patch}:a)}:{...previous,...patch});
 const set=(field,value)=>change(previous=>({...previous,[field]:value}));
 const addArea=()=>{change(previous=>({...previous,extra:[...previous.extra,areaBeside(previous,previous.max_accuracy_m)]}));setSelected(form.extra.length+1);};
 const removeArea=()=>{change(previous=>({...previous,extra:previous.extra.filter((_,i)=>i!==selected-1)}));setSelected(selected-1);};
 const save=async()=>{setBusy(true);setError('');setMessage('');try{await axios.put(`${base}/zones/${zone.branch}`,{...form,extra:undefined,extra_areas:packAreas(form.extra),version:zone.version},config());onSaved();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const locate=async()=>{setBusy(true);setError('');try{const position=await getPosition();patchArea({latitude:position.latitude.toFixed(7),longitude:position.longitude.toFixed(7)});setMessage({short:`From this device · ±${Math.round(position.accuracy)} m`,full:`Center filled from this device (GPS uncertainty ±${Math.round(position.accuracy)} m). Verify it is the correct campus center before saving.`});}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const testSaved=async()=>{setBusy(true);setError('');setTest(null);try{const position=await getPosition();const response=await axios.post(`${base}/zones/${zone.branch}/check`,position,config());setTest(response.data);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const hasCenter=area.latitude!==''&&area.longitude!==''&&Number.isFinite(Number(area.latitude))&&Number.isFinite(Number(area.longitude));
 const enabled=Number(zone.enabled)===1;
 const shape=area.boundary;
 const others=[form,...form.extra].filter((_,index)=>index!==selected);
 const dirty=form.enabled!==enabled||JSON.stringify(form.boundary)!==JSON.stringify(readBoundary(zone.boundary))||JSON.stringify(packAreas(form.extra))!==JSON.stringify(packAreas(readAreas(zone.extra_areas)))||['latitude','longitude','radius_m','max_accuracy_m'].some(field=>String(form[field]??'')!==String(zone[field]??''));
 const input=(field,label,props={})=><TextField type="number" size="small" placeholder="—" value={field==='max_accuracy_m'?form[field]:area[field]} onChange={e=>field==='max_accuracy_m'?set(field,e.target.value):patchArea({[field]:e.target.value})} disabled={locked} inputProps={{'aria-label':label,...props}} sx={plainInputSx}/>;
 const unit=<Typography component="span" sx={{fontSize:'0.72rem',color:T.muted}}>m</Typography>;
 const enabledLabel=form.enabled===enabled?(enabled?'Area enabled':'Area disabled'):(form.enabled?'Will enable':'Will disable');
 const overlaySx={'&&':{minWidth:0,px:1.5,py:0.4,fontSize:'0.72rem',borderRadius:1.5,whiteSpace:'nowrap'}};
 const areaPicker=(
  <Box sx={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:0.75}}>
   {[form,...form.extra].map((_,index)=><Button key={index} size="small" disableElevation variant={index===selected?'contained':'outlined'} aria-pressed={index===selected} disabled={busy} onClick={()=>{setSelected(index);setMessage('');}} sx={overlaySx}>Area {index+1}</Button>)}
   {form.extra.length<5&&<Button size="small" disabled={locked} onClick={addArea} sx={softButtonSx}>+ Add area</Button>}
   {selected>0&&<Button size="small" variant="outlined" color="error" disabled={locked} onClick={removeArea} sx={overlaySx}>Remove area {selected+1}</Button>}
   <Hint text="Add an area for a part of the campus that is separated, such as a building across a road. Employees can clock in inside any one area; the space between areas is not accepted."/>
  </Box>
 );
 const mapArea=large=>(
  <Box sx={{position:'relative',height:large?'auto':'100%'}}>
   <CampusAreaMap height={large?'70vh':{xs:240,lg:'100%'}} onExpand={large?undefined:openMap} onDone={large?closeMap:undefined} boundary={shape} onBoundary={points=>patchArea({boundary:points})} others={others} branch={zone.branch} latitude={area.latitude} longitude={area.longitude} radius={area.radius_m} disabled={locked} onRadius={value=>patchArea({radius_m:value})}
    onPick={(latitude,longitude)=>patchArea({latitude,longitude})}/>
   {/* On the large map every control sits in one bar at the bottom, near where the pointer is working. */}
   <Box sx={{position:'absolute',...(large?{bottom:44,left:'50%',transform:'translateX(-50%)',width:'max-content',maxWidth:'calc(100% - 20px)',flexWrap:'wrap',justifyContent:'center',alignItems:'center'}:{top:10,left:10}),zIndex:1,display:'flex',gap:0.5,p:0.5,borderRadius:2,bgcolor:'#fff',boxShadow:'0 2px 8px rgba(0,0,0,0.12)'}}>
    {large&&<>{areaPicker}<Box sx={{alignSelf:'stretch',width:'1px',mx:0.5,bgcolor:T.divider}}/></>}
    {[['Circle',!shape,()=>patchArea({boundary:null})],['Custom shape',!!shape,()=>patchArea({boundary:circlePoints(area.latitude,area.longitude,area.radius_m)})]].map(([label,active,choose])=>
     <Button key={label} size="small" disableElevation variant={active?'contained':'outlined'} aria-pressed={active} disabled={locked} onClick={()=>{if(!active)choose();}} sx={overlaySx}>{label}</Button>)}
    {shape&&<Button size="small" variant="outlined" disabled={locked||!shape.length} onClick={()=>patchArea({boundary:[]})} sx={overlaySx}>Clear and redraw</Button>}
    {large&&(!editing||mapLocked)&&<Button size="small" variant="contained" disableElevation onClick={startEditing} sx={overlaySx}>Edit area</Button>}
   </Box>
  </Box>
 );
 return <Card sx={{...cardSx,display:{xs:'flex',lg:'grid'},flexDirection:'column',gridTemplateColumns:'minmax(0,1fr) minmax(0,1fr)',gridTemplateRows:'minmax(0,1fr) auto',minHeight:0}}>
  <Box sx={{flexShrink:0,minHeight:0,gridColumn:{lg:1},gridRow:{lg:'1 / 3'}}}>{mapArea(false)}</Box>
  <Dialog open={mapOpen} onClose={closeMap} fullWidth maxWidth="xl" PaperProps={{sx:{...controlsSx,borderRadius:3}}}>
   <DialogTitle sx={{fontSize:'1rem',fontWeight:800,fontFamily:font}}>{zone.campus_name}</DialogTitle>
   {mapOpen&&mapArea(true)}
   <DialogActions sx={{px:2,py:1.25,gap:1}}><Typography sx={{...noteSx,flex:1}}>Done keeps your changes; Close discards them. Save the campus area to apply.</Typography><Button size="small" variant="outlined" onClick={discardMap}>Close</Button><Button size="small" variant="contained" disableElevation onClick={closeMap}>Done</Button></DialogActions>
  </Dialog>
  <Stack spacing={1.25} sx={{p:2,pb:1,flex:1,minHeight:0,overflowY:{lg:'auto'},gridColumn:{lg:2},gridRow:{lg:1}}}>
   <Box sx={{display:'flex',alignItems:'center',gap:1}}>
    <Typography sx={{...titleSx,fontSize:'0.95rem',flex:1,minWidth:0}}>{zone.campus_name}<Hint text={`Applies to employees whose assigned campus is ${branchName(zone.branch)}. Enabling the area does not enable mobile clock-in; liveness and face matching must also be connected first.`}/></Typography>
    <Box sx={{display:'flex',alignItems:'center',pl:1.25,pr:0.25,borderRadius:5,bgcolor:form.enabled?'#e7f4ea':'#f6f4f3'}}>
     <Typography sx={{fontSize:'0.7rem',fontWeight:700,color:form.enabled?'#1e6b34':T.muted}}>{enabledLabel}</Typography>
     <Switch size="small" checked={form.enabled} onChange={e=>set('enabled',e.target.checked)} disabled={locked} inputProps={{'aria-label':'Enable this campus attendance area'}}
      sx={{'& .Mui-checked':{color:T.accent},'& .Mui-checked + .MuiSwitch-track':{bgcolor:T.accent}}}/>
    </Box>
   </Box>
   {error&&<Alert severity="error">{error}</Alert>}
   {areaPicker}
   {!shape&&<Box sx={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:0.75}}>
    <Typography sx={{flex:1,minWidth:80,fontSize:'0.74rem',fontWeight:700,color:T.text}}>Area center</Typography>
    <Button size="small" startIcon={<MyLocation/>} onClick={locate} disabled={locked} sx={softButtonSx}>Use my location</Button>
    {hasCenter&&<Button size="small" startIcon={<MapOutlined/>} component="a" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${Number(area.latitude)}&mlon=${Number(area.longitude)}#map=18/${Number(area.latitude)}/${Number(area.longitude)}`} sx={softButtonSx}>Open in OpenStreetMap</Button>}
   </Box>}
   {!shape&&<Box sx={{...boxSx,p:0,display:'grid',gridTemplateColumns:'1fr 1fr'}}>
    {[['latitude','Latitude'],['longitude','Longitude']].map(([field,label],index)=><Box key={field} sx={{px:1.25,py:0.75,borderLeft:index?`1px solid ${T.divider}`:0}}><Typography sx={boxLabelSx}>{label}</Typography>{input(field,label,{step:'0.0000001'})}</Box>)}
   </Box>}
   {message&&<Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
    {message&&<Tooltip title={message.full} arrow><Box role="status" tabIndex={0} aria-label={message.full} sx={{display:'flex',alignItems:'center',gap:0.5,px:1.25,py:0.5,borderRadius:5,bgcolor:'#e5f6fb',color:'#0b6a86',fontSize:'0.72rem',fontWeight:600}}><InfoOutlined sx={{fontSize:14}}/>{message.short}</Box></Tooltip>}
   </Stack>}
   <Box sx={{display:'grid',gridTemplateColumns:'minmax(0,1fr)',gap:1}}>
    {!shape&&<Box sx={boxSx}>
     <Typography sx={boxLabelSx}>Allowed radius (metres)<Hint text="20–1,000 m; choose the actual permitted area."/></Typography>
     <Box sx={{display:'flex',alignItems:'center',gap:1.5}}>
      <Slider size="small" min={20} max={1000} value={Math.min(1000,Math.max(20,Number(area.radius_m)||20))} onChange={(_,value)=>patchArea({radius_m:String(value)})} disabled={locked} aria-label="Allowed radius slider" sx={{flex:1,ml:0.5,color:T.accent}}/>
      <Box sx={{display:'flex',alignItems:'center',gap:0.5,width:84,flexShrink:0,px:1,borderRadius:1.5,bgcolor:'#f6f4f3','& input':{textAlign:'right'}}}>{input('radius_m','Allowed radius (metres)')}{unit}</Box>
     </Box>
    </Box>}
    <Box sx={boxSx}>
     <Typography sx={boxLabelSx}>Max GPS uncertainty (metres)<Hint text="A reading’s uncertainty must fit inside the area."/></Typography>
     <Box sx={{display:'flex',alignItems:'center',gap:0.5}}>{input('max_accuracy_m','Maximum GPS uncertainty (metres)')}{unit}</Box>
    </Box>
   </Box>
   {test&&<Alert severity={test.allowed?'success':'warning'}>{test.message}{test.distance_m!=null?` Distance: ${test.distance_m} m; uncertainty: ±${test.accuracy_m} m.`:''}{test.edge_m!=null?` Nearest boundary: ${test.edge_m} m; uncertainty: ±${test.accuracy_m} m.`:''} This test does not record attendance.</Alert>}
  </Stack>
  <Box sx={{display:'flex',alignItems:'center',flexWrap:'wrap',gap:1,px:2,py:1.5,gridColumn:{lg:2},gridRow:{lg:2}}}>
   <Box sx={{flex:1,minWidth:160}}>
    {dirty&&<Typography role="status" title="Click Save campus area, or the changes are lost on reload." sx={{fontSize:'0.7rem',fontWeight:700,color:'#b76e00'}}>● Unsaved changes</Typography>}
    <Typography sx={{fontSize:'0.68rem',color:T.muted}}>Last updated: {timestamp(zone.updated_at)}{zone.updated_by?` by ${zone.updated_by}`:''}</Typography>
   </Box>
   <Button size="small" onClick={testSaved} disabled={busy||!enabled}>Test with my location</Button>
   {editing?<>
    <Button size="small" onClick={cancel} disabled={busy}>Cancel</Button>
    <Button size="small" variant="contained" disableElevation onClick={save} disabled={busy}>{busy?'Working…':'Save campus area'}</Button>
   </>:<Button size="small" variant="contained" disableElevation onClick={startEditing}>Edit area</Button>}
  </Box>
 </Card>;
}
