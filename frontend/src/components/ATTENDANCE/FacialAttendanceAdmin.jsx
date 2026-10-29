import React, { useEffect, useRef, useState } from 'react';
import { Alert, Avatar, Box, Button, Card, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
 FormControlLabel, InputAdornment, MenuItem, Pagination, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { CameraAltOutlined, CheckCircleOutline, FaceOutlined, LocationOnOutlined, MyLocation, Refresh, Search, VideocamOutlined } from '@mui/icons-material';
import axios from 'axios';
import API_BASE_URL from '../../apiConfig';
import { getToken } from '../../utils/auth';

const base=`${API_BASE_URL}/api/facial-attendance/admin`;
const config=()=>({headers:{Authorization:`Bearer ${getToken()}`}});
const errorMessage=error=>error?.response?.data?.error||error.message||'This request could not be completed.';
const employeeName=employee=>[employee?.lastName, [employee?.firstName,employee?.middleName,employee?.nameExtension].filter(Boolean).join(' ')].filter(Boolean).join(', ')||employee?.employeeNumber||'';
const branchName=branch=>branch==null?'No campus assigned':Number(branch)===0?'Manila':Number(branch)===1?'Cavite':'No campus assigned';
const blocked=employee=>['inactive','resigned','terminated','retired'].includes(String(employee?.status||'').toLowerCase());
const timestamp=value=>value?new Date(String(value).includes('T')?value:String(value).replace(' ','T')+'+08:00').toLocaleString('en-PH',{timeZone:'Asia/Manila'}):'—';
const cardSx={p:{xs:2,md:3},border:'1px solid #e8e1dc',boxShadow:'none',borderRadius:3};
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
 return <Box sx={{p:{xs:2,md:4},maxWidth:1550,mx:'auto'}}>
  <Stack direction={{xs:'column',sm:'row'}} justifyContent="space-between" spacing={2} sx={{mb:3}}>
   <Box><Typography variant="overline" sx={{color:'#6d2323',letterSpacing:2}}>ATTENDANCE ADMINISTRATION</Typography>
    <Typography variant="h4" sx={{fontWeight:750}}>Facial attendance setup</Typography>
    <Typography color="text.secondary" sx={{mt:1}}>Enroll employee reference photos and define the permitted campus areas.</Typography></Box>
   <Button startIcon={<Refresh/>} onClick={refresh} disabled={captureBusy}>Refresh</Button>
  </Stack>
  <Alert severity="info" sx={{mb:3}}>Campus-only attendance applies to every employee. Face matching, liveness verification and a fresh, accurate GPS reading inside the assigned campus are required.</Alert>
  {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}
  <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'repeat(3,1fr)'},gap:2,mb:3}}>
   {[['Employees',overview?.employees],['Reference photos enrolled',overview?.enrolled],['Campus areas enabled',overview?`${overview.zones.filter(z=>Number(z.enabled)===1).length} / 2`:null]].map(([label,value])=>
    <Card key={label} sx={cardSx}><Typography color="text.secondary" variant="body2">{label}</Typography><Typography variant="h4" sx={{mt:1,fontWeight:750,color:'#6d2323'}}>{value??'—'}</Typography></Card>)}
  </Box>
  <Tabs value={tab} onChange={(_,v)=>{if(!captureBusy)setTab(v);}} sx={{mb:3,borderBottom:'1px solid #e8e1dc'}}>
   <Tab icon={<FaceOutlined/>} iconPosition="start" label="Employee face references" disabled={captureBusy}/>
   <Tab icon={<LocationOnOutlined/>} iconPosition="start" label="Campus attendance areas" disabled={captureBusy}/>
  </Tabs>
  {tab===0?<Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',lg:'minmax(0,1.1fr) minmax(360px,1fr)'},gap:3,alignItems:'start'}}>
   <Card sx={cardSx}>
    <Box sx={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:1.5,mb:2}}>
     <TextField sx={{gridColumn:'1 / -1'}} label="Search employee" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} fullWidth size="small" disabled={captureBusy}
      InputProps={{startAdornment:<InputAdornment position="start"><Search fontSize="small"/></InputAdornment>}}/>
     <TextField select label="Campus" value={branch} onChange={e=>{setBranch(e.target.value);setPage(1);}} size="small" sx={{minWidth:135}} disabled={captureBusy}>
      <MenuItem value="all">All campuses</MenuItem><MenuItem value="0">Manila</MenuItem><MenuItem value="1">Cavite</MenuItem></TextField>
     <TextField select label="Reference" value={enrollment} onChange={e=>{setEnrollment(e.target.value);setPage(1);}} size="small" sx={{minWidth:145}} disabled={captureBusy}>
      <MenuItem value="all">All employees</MenuItem><MenuItem value="enrolled">Enrolled</MenuItem><MenuItem value="missing">Not enrolled</MenuItem></TextField>
    </Box>
    {loading?<Box sx={{py:6,textAlign:'center'}}><CircularProgress size={30}/></Box>:employees.data.length===0?<Typography sx={{py:6,textAlign:'center'}} color="text.secondary">No employees match these filters.</Typography>:
     <Stack spacing={1}>{employees.data.map(employee=><Box key={employee.employeeNumber} component="button" disabled={captureBusy}
      onClick={()=>setSelected(employee)} sx={{width:'100%',textAlign:'left',p:2,borderRadius:2,border:'1px solid',borderColor:selected?.employeeNumber===employee.employeeNumber?'#6d2323':'#ebe6e1',
      bgcolor:selected?.employeeNumber===employee.employeeNumber?'#fef9e1':'white',cursor:'pointer',fontFamily:'inherit','&:hover':{borderColor:'#6d2323'},'&:focus-visible':{outline:'2px solid #6d2323'},opacity:captureBusy ? 0.6 : 1}}>
      <Stack direction="row" spacing={1.5} alignItems="center"><Avatar sx={{bgcolor:'#f5ebe6',color:'#6d2323'}}>{(employee.lastName||employee.employeeNumber)[0]}</Avatar>
       <Box sx={{flex:1,minWidth:0}}><Typography sx={{fontWeight:650}}>{employeeName(employee)}</Typography><Typography variant="caption" color="text.secondary">{employee.employeeNumber} · {branchName(employee.branch)}{blocked(employee)?' · Inactive account':''}</Typography></Box>
       <Chip size="small" label={employee.referenceId?'Enrolled':'Not enrolled'} color={employee.referenceId?'success':'default'} variant="outlined"/>
      </Stack></Box>)}</Stack>}
    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{mt:2}}><Typography variant="caption" color="text.secondary">{employees.total} employees</Typography>
     <Pagination size="small" page={page} count={Math.max(1,Math.ceil(employees.total/20))} onChange={(_,v)=>setPage(v)} disabled={captureBusy||loading}/></Stack>
   </Card>
   <CapturePanel key={selected?.employeeNumber||'none'} employee={selected} onSaved={refresh} onBusy={setCaptureBusy}/>
  </Box>:<>
   <Alert severity="warning" sx={{mb:3}}>Employees must be within their assigned campus area. Save verified coordinates and a radius before enabling an area. No campus coordinates have been assumed.</Alert>
   <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',lg:'1fr 1fr'},gap:3}}>{overview?.zones.map(zone=><CampusZoneCard key={`${zone.branch}-${zone.version}`} zone={zone} onSaved={refresh}/>)}</Box>
   <Card sx={{...cardSx,mt:3}}><Typography sx={{fontWeight:700,mb:1}}>Required checks before a future clock-in/out</Typography>
    <Typography color="text.secondary">Active employee reference → server-verified liveness → face match → fresh GPS inside the assigned campus → review photo → server records attendance. A photo, video replay, or a client-provided “verified” flag must not be sufficient.</Typography>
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
 if(!employee)return <Card sx={{...cardSx,textAlign:'center',py:8}}><FaceOutlined sx={{fontSize:52,color:'#bdb3aa',mb:2}}/><Typography variant="h6">Select an employee</Typography><Typography color="text.secondary">Choose a person to capture or review their reference photo.</Typography></Card>;
 return <Card sx={cardSx}>
  <Stack direction="row" justifyContent="space-between" alignItems="center"><Box><Typography variant="h6" sx={{fontWeight:700}}>{employeeName(employee)}</Typography><Typography variant="body2" color="text.secondary">{employee.employeeNumber} · {branchName(employee.branch)}</Typography></Box><Chip size="small" label={active?'Reference enrolled':'No active reference'} color={active?'success':'default'} variant="outlined"/></Stack>
  {error&&<Alert severity="error" sx={{mt:2}}>{error}</Alert>}{success&&<Alert severity="success" sx={{mt:2}}>{success}</Alert>}
  {blocked(employee)&&<Alert severity="warning" sx={{mt:2}}>This employee’s account is inactive. Enrollment is unavailable.</Alert>}
  <Box sx={{mt:2,aspectRatio:'4 / 3',bgcolor:'#211a18',borderRadius:2,overflow:'hidden',position:'relative'}}>
   <Box component="video" ref={video} muted playsInline autoPlay sx={{width:'100%',height:'100%',objectFit:'contain',display:photo?'none':'block',transform:'scaleX(-1)'}}/>
   {photoUrl&&<Box component="img" src={photoUrl} alt="Captured reference to review" sx={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain'}}/>}
   {running&&!photo&&<Box sx={{position:'absolute',left:'28%',right:'28%',top:'10%',bottom:'14%',border:'2px dashed rgba(255,255,255,.75)',borderRadius:'48%',pointerEvents:'none'}}/>}
   {!running&&!photo&&<Box sx={{position:'absolute',inset:0,display:'grid',placeContent:'center',textAlign:'center',color:'#e7ddd2',p:3}}><VideocamOutlined sx={{fontSize:45,mx:'auto',mb:1}}/><Typography>{opening?'Starting camera…':'Camera is off'}</Typography><Typography variant="caption">Only start the camera while enrolling this employee.</Typography></Box>}
  </Box>
  <Typography variant="body2" color="text.secondary" sx={{mt:1.5}}>Capture one person, facing forward, with their face fully visible and evenly lit. Review the photo before saving.</Typography>
  <Stack direction="row" spacing={1} sx={{mt:2}}>
   {photo?<Button variant="outlined" startIcon={<Refresh/>} onClick={start} disabled={saving}>Retake</Button>:running?<><Button variant="contained" startIcon={<CameraAltOutlined/>} onClick={capture}>Capture photo</Button><Button onClick={()=>{generation.current++;stop();setRunning(false);}}>Stop camera</Button></>:<Button variant="outlined" startIcon={<VideocamOutlined/>} onClick={start} disabled={opening||saving||blocked(employee)||historyLoading}>{opening?'Starting…':'Start camera'}</Button>}
  </Stack>
  {photo&&<><FormControlLabel sx={{mt:1}} control={<Checkbox checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={saving}/>} label={`I verified that this photo is ${employeeName(employee)} (${employee.employeeNumber}).`}/>
   <Button fullWidth variant="contained" startIcon={saving?<CircularProgress size={16}/>:<CheckCircleOutline/>} disabled={!confirmed||saving||historyLoading} onClick={save} sx={{mt:1}}>{saving?'Saving…':active?'Save replacement reference':'Save reference photo'}</Button></>}
  {historyLoading&&<Typography variant="caption" color="text.secondary" sx={{display:'block',mt:2}}>Loading enrollment history…</Typography>}
  {active&&<Box sx={{mt:3,pt:2,borderTop:'1px solid #eee'}}><Typography sx={{fontWeight:650,mb:1}}>Current saved reference · Version {active.version}</Typography>
   <Stack direction="row" spacing={2} alignItems="center">{savedPhoto&&<Box component="img" src={savedPhoto} alt="Employee’s current reference" sx={{width:100,height:100,borderRadius:2,objectFit:'cover'}}/>}<Box><Typography variant="caption" display="block">Captured {timestamp(active.capturedAt)}</Typography><Typography variant="caption" color="text.secondary">By {active.capturedBy}</Typography><Button size="small" color="error" onClick={()=>setRevokeOpen(true)} disabled={saving} sx={{display:'block',mt:1}}>Revoke reference</Button></Box></Stack>
  </Box>}
  {history.length>0&&<Box sx={{mt:2}}><Typography variant="subtitle2" sx={{mb:1}}>Enrollment history</Typography>{history.slice(0,5).map(item=><Stack key={item.id} direction="row" justifyContent="space-between" sx={{py:.75}}><Typography variant="caption">Version {item.version} · {timestamp(item.capturedAt)}</Typography><Chip size="small" label={item.status} color={item.status==='active'?'success':'default'} variant="outlined"/></Stack>)}</Box>}
  <Dialog open={revokeOpen} onClose={()=>{if(!saving)setRevokeOpen(false);}} fullWidth maxWidth="sm"><DialogTitle>Revoke this face reference?</DialogTitle><DialogContent><Typography sx={{mb:2}}>The photo remains in the audit history and will no longer be an active reference for this employee.</Typography><TextField label="Reason" fullWidth multiline minRows={2} value={reason} onChange={e=>setReason(e.target.value)} inputProps={{maxLength:500}}/></DialogContent><DialogActions><Button onClick={()=>setRevokeOpen(false)} disabled={saving}>Cancel</Button><Button color="error" variant="contained" disabled={saving||reason.trim().length<5} onClick={revoke}>Revoke</Button></DialogActions></Dialog>
 </Card>;
}

function CampusZoneCard({zone,onSaved}){
 const [form,setForm]=useState({latitude:zone.latitude??'',longitude:zone.longitude??'',radius_m:zone.radius_m??'',max_accuracy_m:zone.max_accuracy_m,enabled:Number(zone.enabled)===1});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[test,setTest]=useState(null);
 const set=(field,value)=>{setForm(previous=>({...previous,[field]:value}));setMessage('');setTest(null);};
 const save=async()=>{setBusy(true);setError('');setMessage('');try{await axios.put(`${base}/zones/${zone.branch}`,{...form,version:zone.version},config());onSaved();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const locate=async()=>{setBusy(true);setError('');try{const position=await getPosition();setForm(previous=>({...previous,latitude:position.latitude.toFixed(7),longitude:position.longitude.toFixed(7)}));setMessage(`Center filled from this device (GPS uncertainty ±${Math.round(position.accuracy)} m). Verify it is the correct campus center before saving.`);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const testSaved=async()=>{setBusy(true);setError('');setTest(null);try{const position=await getPosition();const response=await axios.post(`${base}/zones/${zone.branch}/check`,position,config());setTest(response.data);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const hasCenter=form.latitude!==''&&form.longitude!==''&&Number.isFinite(Number(form.latitude))&&Number.isFinite(Number(form.longitude));
 return <Card sx={cardSx}>
  <Stack direction="row" justifyContent="space-between" alignItems="center"><Typography variant="h6" sx={{fontWeight:700}}>{zone.campus_name}</Typography><Chip label={Number(zone.enabled)?'Area enabled':'Area disabled'} color={Number(zone.enabled)?'success':'default'} size="small" variant="outlined"/></Stack>
  <Typography variant="body2" color="text.secondary" sx={{mt:1,mb:2}}>Applies to employees whose assigned campus is {branchName(zone.branch)}. The area is a circle around the coordinates below.</Typography>
  {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}{message&&<Alert severity="info" sx={{mb:2}}>{message}</Alert>}
  <Stack direction={{xs:'column',sm:'row'}} spacing={2} sx={{mb:2}}>{[['latitude','Latitude'],['longitude','Longitude']].map(([field,label])=><TextField key={field} type="number" fullWidth label={label} value={form[field]} onChange={e=>set(field,e.target.value)} disabled={busy} inputProps={{step:'0.0000001'}}/>)}</Stack>
  <Stack direction={{xs:'column',sm:'row'}} spacing={2} sx={{mb:2}}><TextField fullWidth type="number" label="Allowed radius (metres)" value={form.radius_m} onChange={e=>set('radius_m',e.target.value)} disabled={busy} helperText="20–1,000 m; choose the actual permitted area."/><TextField fullWidth type="number" label="Maximum GPS uncertainty (metres)" value={form.max_accuracy_m} onChange={e=>set('max_accuracy_m',e.target.value)} disabled={busy} helperText="A reading’s uncertainty must fit inside the area."/></Stack>
  <Stack direction="row" spacing={1} flexWrap="wrap" sx={{mb:2}}><Button size="small" startIcon={<MyLocation/>} onClick={locate} disabled={busy}>Use my location as center</Button>{hasCenter&&<Button size="small" component="a" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${Number(form.latitude)}&mlon=${Number(form.longitude)}#map=18/${Number(form.latitude)}/${Number(form.longitude)}`}>Check center on map</Button>}</Stack>
  <FormControlLabel control={<Checkbox checked={form.enabled} onChange={e=>set('enabled',e.target.checked)} disabled={busy}/>} label="Enable this campus attendance area"/>
  <Typography variant="caption" color="text.secondary" display="block" sx={{mb:2}}>Enabling the area does not enable mobile clock-in. Liveness and face matching must also be connected first.</Typography>
  <Stack direction="row" spacing={1} flexWrap="wrap"><Button variant="contained" onClick={save} disabled={busy}>{busy?'Working…':'Save campus area'}</Button><Button onClick={testSaved} disabled={busy||!Number(zone.enabled)}>Test saved area with my location</Button></Stack>
  {test&&<Alert severity={test.allowed?'success':'warning'} sx={{mt:2}}>{test.message}{test.distance_m!=null?` Distance: ${test.distance_m} m; uncertainty: ±${test.accuracy_m} m.`:''} This test does not record attendance.</Alert>}
  <Typography variant="caption" color="text.secondary" display="block" sx={{mt:2}}>Last updated: {timestamp(zone.updated_at)}{zone.updated_by?` by ${zone.updated_by}`:''}</Typography>
 </Card>;
}
