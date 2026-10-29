const fail=(code,message,extra={})=>({allowed:false,code,message,...extra});
function numeric(value){return ['number','string'].includes(typeof value)&&String(value).trim()!==''&&Number.isFinite(Number(value));}
function validateZone(input){
 const lat=input.latitude==null||input.latitude===''?null:Number(input.latitude);
 const lng=input.longitude==null||input.longitude===''?null:Number(input.longitude);
 const radius=input.radius_m==null||input.radius_m===''?null:Number(input.radius_m);
 const accuracy=Number(input.max_accuracy_m);
 const enabled=input.enabled===true||input.enabled===1;
 if((lat===null)!==(lng===null)||lat!==null&&(!numeric(input.latitude)||lat< -90||lat>90||!numeric(input.longitude)||lng< -180||lng>180))throw Object.assign(new Error('Enter valid latitude and longitude coordinates.'),{status:400});
 if(radius!==null&&(!numeric(input.radius_m)||radius<20||radius>1000))throw Object.assign(new Error('Attendance radius must be between 20 and 1,000 metres.'),{status:400});
 if(!numeric(input.max_accuracy_m)||accuracy<5||accuracy>100)throw Object.assign(new Error('Maximum GPS uncertainty must be between 5 and 100 metres.'),{status:400});
 if(enabled&&(lat===null||lng===null||radius===null))throw Object.assign(new Error('Set the campus coordinates and radius before enabling its attendance area.'),{status:400});
 if(enabled&&accuracy>=radius)throw Object.assign(new Error('GPS uncertainty must be smaller than the attendance radius.'),{status:400});
 return {latitude:lat,longitude:lng,radius_m:radius,max_accuracy_m:accuracy,enabled:enabled?1:0};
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
 if(zone.latitude==null||zone.longitude==null||!numeric(zone.radius_m))return fail('CAMPUS_NOT_CONFIGURED','The assigned campus area is not configured.');
 if(!fix||!numeric(fix.latitude)||!numeric(fix.longitude)||Math.abs(Number(fix.latitude))>90||Math.abs(Number(fix.longitude))>180||!numeric(fix.accuracy)||Number(fix.accuracy)<0||!numeric(fix.timestamp))return fail('INVALID_LOCATION','A valid, fresh GPS reading is required.');
 if(fix.mocked===true)return fail('MOCK_LOCATION','Mock locations are not accepted.');
 const age=now-Number(fix.timestamp);
 if(age>60000||age< -10000)return fail('STALE_LOCATION','The GPS reading is too old. Obtain a new reading.');
 if(Number(fix.accuracy)>Number(zone.max_accuracy_m))return fail('LOW_ACCURACY','GPS is not accurate enough. Move to an open area and try again.');
 const distance=distanceMetres(Number(zone.latitude),Number(zone.longitude),Number(fix.latitude),Number(fix.longitude));
 const info={distance_m:Math.round(distance*10)/10,accuracy_m:Number(fix.accuracy),radius_m:Number(zone.radius_m)};
 if(distance+Number(fix.accuracy)>Number(zone.radius_m))return fail('OUTSIDE_CAMPUS','The GPS reading is outside, or too close to the edge of, the permitted campus area.',info);
 return {allowed:true,code:'INSIDE_CAMPUS',message:'This GPS reading is inside the permitted area.',...info};
}
module.exports={validateZone,evaluateGeofence,distanceMetres};
