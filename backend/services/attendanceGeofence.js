const fail=(code,message,extra={})=>({allowed:false,code,message,...extra});
function numeric(value){return ['number','string'].includes(typeof value)&&String(value).trim()!==''&&Number.isFinite(Number(value));}
const invalid=message=>Object.assign(new Error(message),{status:400});
// Metres east/north of an origin. Accurate enough across one campus.
function project([lat,lng],originLat,originLng){
 const metres=6371000*Math.PI/180;
 return [(lng-originLng)*metres*Math.cos(originLat*Math.PI/180),(lat-originLat)*metres];
}
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const between=(a,b,p)=>Math.min(a[0],b[0])<=p[0]&&p[0]<=Math.max(a[0],b[0])&&Math.min(a[1],b[1])<=p[1]&&p[1]<=Math.max(a[1],b[1]);
function segmentsTouch(a,b,c,d){
 const d1=cross(c,d,a),d2=cross(c,d,b),d3=cross(a,b,c),d4=cross(a,b,d);
 if(d1*d2<0&&d3*d4<0)return true;
 return d1===0&&between(c,d,a)||d2===0&&between(c,d,b)||d3===0&&between(a,b,c)||d4===0&&between(a,b,d);
}
// A campus outline: 3-50 [latitude, longitude] corners, stored as JSON. null means "use the circle".
function parseBoundary(value){
 if(value==null||value==='')return null;
 let points=value;
 if(typeof value==='string'){try{points=JSON.parse(value);}catch{throw invalid('The campus boundary could not be read. Draw it again.');}}
 if(points===null)return null;
 if(!Array.isArray(points)||points.length<3||points.length>50)throw invalid('A campus boundary needs between 3 and 50 points.');
 if(!points.every(p=>Array.isArray(p)&&p.length===2&&numeric(p[0])&&numeric(p[1])&&Math.abs(Number(p[0]))<=90&&Math.abs(Number(p[1]))<=180))throw invalid('The campus boundary has an invalid point.');
 return points.map(p=>[Number(p[0]),Number(p[1])]);
}
function validateBoundary(value,accuracy,minArea=Math.max(400,Math.PI*accuracy*accuracy)){
 const points=parseBoundary(value);
 if(!points)return null;
 const flat=points.map(p=>project(p,points[0][0],points[0][1])),n=flat.length;
 if(flat.some(p=>Math.hypot(p[0],p[1])>2000))throw invalid('Campus boundary points must be within 2,000 metres of each other.');
 for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){
  if(i===0&&j===n-1)continue;
  if(segmentsTouch(flat[i],flat[i+1],flat[j],flat[(j+1)%n]))throw invalid('The campus boundary lines must not cross each other.');
 }
 const area=Math.abs(flat.reduce((sum,p,i)=>sum+p[0]*flat[(i+1)%n][1]-flat[(i+1)%n][0]*p[1],0))/2;
 if(area<minArea)throw invalid('The campus boundary is too small for the allowed GPS uncertainty.');
 return points;
}
// Whether the reading is inside the outline, and how far it is from the nearest edge.
function boundaryPosition(points,lat,lng){
 const flat=points.map(p=>project(p,lat,lng));
 let inside=false,edge=Infinity;
 flat.forEach((a,i)=>{
  const b=flat[(i+1)%flat.length],dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
  const t=length?Math.max(0,Math.min(1,-(a[0]*dx+a[1]*dy)/length)):0;
  edge=Math.min(edge,Math.hypot(a[0]+t*dx,a[1]+t*dy));
  if((a[1]>0)!==(b[1]>0)&&a[0]-a[1]*dx/dy>0)inside=!inside;
 });
 return {inside,edge};
}
// Additional areas of the same campus, e.g. a building across a public road. Each is a circle or an outline.
function parseExtraAreas(value){
 if(value==null||value==='')return [];
 let areas=value;
 if(typeof value==='string'){try{areas=JSON.parse(value);}catch{throw invalid('The additional campus areas could not be read. Draw them again.');}}
 if(areas===null)return [];
 if(!Array.isArray(areas)||areas.length>5)throw invalid('A campus can have up to 5 additional areas.');
 return areas.map(area=>{
  if(area&&area.boundary!=null){
   if(!Array.isArray(area.boundary)||area.boundary.length>=3){
    const boundary=parseBoundary(area.boundary);
    if(boundary)return {boundary};
   }
  }else if(area&&numeric(area.latitude)&&numeric(area.longitude)&&numeric(area.radius_m)){
   const latitude=Number(area.latitude),longitude=Number(area.longitude),radius_m=Number(area.radius_m);
   if(Math.abs(latitude)<=90&&Math.abs(longitude)<=180&&radius_m>=20&&radius_m<=1000)return {latitude,longitude,radius_m};
  }
  throw invalid('Finish each additional area (a center with a 20 to 1,000 metre radius, or at least 3 corners), or remove it.');
 });
}
function validateExtraAreas(value,accuracy){
 return parseExtraAreas(value).map((area,index)=>{
  try{
   // An additional area may be a single building, so it only has to be a real shape.
   if(area.boundary)validateBoundary(area.boundary,accuracy,100);
   else if(accuracy>=area.radius_m)throw invalid('GPS uncertainty must be smaller than the attendance radius.');
  }catch(error){throw invalid(`Area ${index+2}: ${error.message}`);}
  return area;
 });
}
function validateZone(input){
 const lat=input.latitude==null||input.latitude===''?null:Number(input.latitude);
 const lng=input.longitude==null||input.longitude===''?null:Number(input.longitude);
 const radius=input.radius_m==null||input.radius_m===''?null:Number(input.radius_m);
 const accuracy=Number(input.max_accuracy_m);
 const enabled=input.enabled===true||input.enabled===1;
 if((lat===null)!==(lng===null)||lat!==null&&(!numeric(input.latitude)||lat< -90||lat>90||!numeric(input.longitude)||lng< -180||lng>180))throw Object.assign(new Error('Enter valid latitude and longitude coordinates.'),{status:400});
 if(radius!==null&&(!numeric(input.radius_m)||radius<20||radius>1000))throw Object.assign(new Error('Attendance radius must be between 20 and 1,000 metres.'),{status:400});
 if(!numeric(input.max_accuracy_m)||accuracy<5||accuracy>100)throw Object.assign(new Error('Maximum GPS uncertainty must be between 5 and 100 metres.'),{status:400});
 const boundary=validateBoundary(input.boundary,accuracy);
 const extra=validateExtraAreas(input.extra_areas,accuracy);
 if(enabled&&!boundary&&(lat===null||lng===null||radius===null))throw Object.assign(new Error('Set the campus coordinates and radius before enabling its attendance area.'),{status:400});
 if(enabled&&!boundary&&accuracy>=radius)throw Object.assign(new Error('GPS uncertainty must be smaller than the attendance radius.'),{status:400});
 return {latitude:lat,longitude:lng,radius_m:radius,max_accuracy_m:accuracy,enabled:enabled?1:0,boundary:boundary?JSON.stringify(boundary):null,extra_areas:extra.length?JSON.stringify(extra):null};
}
function distanceMetres(lat1,lon1,lat2,lon2){
 const rad=value=>value*Math.PI/180;
 const dlat=rad(lat2-lat1),dlon=rad(lon2-lon1);
 const a=Math.sin(dlat/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(dlon/2)**2;
 return 6371000*2*Math.atan2(Math.sqrt(a),Math.sqrt(Math.max(0,1-a)));
}
// Reusable server rule. A phone's claim of being "inside" is never an input.
function evaluateGeofence(zone,fix,assignedBranch,now=Date.now()){
 if(assignedBranch==null||assignedBranch===''||![0,1].includes(Number(assignedBranch)))return fail('CAMPUS_UNASSIGNED','The employee has no assigned campus.');
 if(!zone||Number(zone.branch)!==Number(assignedBranch)||Number(zone.enabled)!==1)return fail('CAMPUS_NOT_ENABLED','Attendance is not enabled for the assigned campus.');
 // A drawn boundary replaces the circle. An unreadable one fails closed rather than falling back.
 let boundary,extra;
 try{boundary=parseBoundary(zone.boundary);extra=parseExtraAreas(zone.extra_areas);}catch{return fail('CAMPUS_NOT_CONFIGURED','The assigned campus area is not configured.');}
 if(!boundary&&(zone.latitude==null||zone.longitude==null||!numeric(zone.radius_m)))return fail('CAMPUS_NOT_CONFIGURED','The assigned campus area is not configured.');
 if(!fix||!numeric(fix.latitude)||!numeric(fix.longitude)||Math.abs(Number(fix.latitude))>90||Math.abs(Number(fix.longitude))>180||!numeric(fix.accuracy)||Number(fix.accuracy)<0||!numeric(fix.timestamp))return fail('INVALID_LOCATION','A valid, fresh GPS reading is required.');
 if(fix.mocked===true)return fail('MOCK_LOCATION','Mock locations are not accepted.');
 const age=now-Number(fix.timestamp);
 if(age>60000||age< -10000)return fail('STALE_LOCATION','The GPS reading is too old. Obtain a new reading.');
 if(Number(fix.accuracy)>Number(zone.max_accuracy_m))return fail('LOW_ACCURACY','GPS is not accurate enough. Move to an open area and try again.');
 // A drawn shape accepts a GPS point inside its outline (accuracy was limited above). A circle still
 // needs the whole GPS error circle inside it. A point in a gap between areas is not accepted.
 const main=areaCheck(boundary?{boundary}:zone,fix);
 const match=main.inside?main:extra.map(area=>areaCheck(area,fix)).find(result=>result.inside);
 if(!match){
  // Says how far off the reading was, so a wrong outline and a poor GPS fix can be told apart.
  const checks=[main,...extra.map(area=>areaCheck(area,fix))];
  const away=Math.min(...checks.map(({details:d})=>d.edge_m??Math.max(0,d.distance_m+d.accuracy_m-d.radius_m)));
  const metres=away>=1000?`${(away/1000).toFixed(1)} km`:`${Math.max(1,Math.round(away))} m`;
  return fail('OUTSIDE_CAMPUS',`Your phone's location is about ${metres} outside the permitted campus area (GPS accuracy ±${Math.round(Number(fix.accuracy))} m, read at ${Number(fix.latitude).toFixed(6)}, ${Number(fix.longitude).toFixed(6)}).`,main.details);
 }
 return {allowed:true,code:'INSIDE_CAMPUS',message:'This GPS reading is inside the permitted area.',...match.details};
}
function areaCheck(area,fix){
 const latitude=Number(fix.latitude),longitude=Number(fix.longitude),accuracy=Number(fix.accuracy);
 if(area.boundary){
  const {inside,edge}=boundaryPosition(area.boundary,latitude,longitude);
  return {inside,details:{edge_m:Math.round(edge*10)/10,accuracy_m:accuracy}};
 }
 const distance=distanceMetres(Number(area.latitude),Number(area.longitude),latitude,longitude);
 return {inside:distance+accuracy<=Number(area.radius_m),details:{distance_m:Math.round(distance*10)/10,accuracy_m:accuracy,radius_m:Number(area.radius_m)}};
}
module.exports={validateZone,evaluateGeofence,distanceMetres,parseBoundary};
