const test=require('node:test');const assert=require('node:assert/strict');
const {validateZone,evaluateGeofence,distanceMetres}=require('../services/attendanceGeofence');
const now=Date.now();
const zone={branch:0,latitude:14.6,longitude:120.99,radius_m:100,max_accuracy_m:25,enabled:1};
const fix={latitude:14.6,longitude:120.99,accuracy:10,timestamp:now};
test('Campus restrictions require assigned, enabled campus and a fresh valid fix',()=>{
 assert.equal(evaluateGeofence(zone,fix,null,now).code,'CAMPUS_UNASSIGNED');
 assert.equal(evaluateGeofence(zone,fix,1,now).code,'CAMPUS_NOT_ENABLED');
 assert.equal(evaluateGeofence({...zone,enabled:0},fix,0,now).allowed,false);
 assert.equal(evaluateGeofence(zone,{...fix,timestamp:now-61000},0,now).code,'STALE_LOCATION');
 assert.equal(evaluateGeofence(zone,{...fix,timestamp:now+11000},0,now).code,'STALE_LOCATION');
 assert.equal(evaluateGeofence(zone,{...fix,accuracy:40},0,now).code,'LOW_ACCURACY');
 assert.equal(evaluateGeofence(zone,{...fix,mocked:true},0,now).code,'MOCK_LOCATION');
 for(const bad of [null,{}, {...fix,latitude:null},{...fix,longitude:181},{...fix,accuracy:-1},{...fix,accuracy:[]},{...fix,latitude:true}])assert.equal(evaluateGeofence(zone,bad,0,now).allowed,false);
});
test('GPS uncertainty must fit entirely within the area, not merely its center',()=>{
 assert.equal(evaluateGeofence(zone,fix,0,now).allowed,true);
 // Approximately 90 m from the center; a 15 m uncertainty crosses the border.
 const boundary={...fix,latitude:14.60081,accuracy:15};
 assert.equal(evaluateGeofence(zone,boundary,0,now).allowed,false);
 assert.equal(evaluateGeofence(zone,{...boundary,accuracy:5},0,now).allowed,true);
 assert.equal(evaluateGeofence(zone,{...fix,latitude:14.61},0,now).allowed,false);
 assert.ok(Math.abs(distanceMetres(0,0,0,1)-111195)<5);
});
test('Disabled zones can be unconfigured; enabling requires a valid surveyed area',()=>{
 const disabled=validateZone({latitude:'',longitude:'',radius_m:'',max_accuracy_m:25,enabled:false});
 assert.equal(disabled.latitude,null);assert.equal(disabled.enabled,0);
 for(const bad of [
  {...disabled,enabled:true}, {...disabled,latitude:14.6},
  {latitude:91,longitude:120,radius_m:100,max_accuracy_m:25,enabled:true},
  {latitude:14.6,longitude:120,radius_m:10,max_accuracy_m:25,enabled:true},
  {latitude:14.6,longitude:120,radius_m:20,max_accuracy_m:25,enabled:true},
  {latitude:[],longitude:[],radius_m:100,max_accuracy_m:25,enabled:true},
 ])assert.throws(()=>validateZone(bad));
 assert.equal(validateZone({...zone}).enabled,1);
});

// Drawn campus boundary: an L-shaped outline of roughly 220 m, with the notch to the north-east.
{
 const test=require('node:test'),assert=require('node:assert/strict');
 const {validateZone,evaluateGeofence}=require('../services/attendanceGeofence');
 const outline=[[14.600,121.000],[14.600,121.002],[14.601,121.002],[14.601,121.001],[14.602,121.001],[14.602,121.000]];
 const zone={branch:0,enabled:1,max_accuracy_m:25,boundary:JSON.stringify(outline),latitude:null,longitude:null,radius_m:null};
 const check=(latitude,longitude,accuracy=10)=>evaluateGeofence(zone,{latitude,longitude,accuracy,timestamp:Date.now()},0).code;
 test('a drawn boundary accepts points inside, including near the edge, and rejects outside and notch',()=>{
  assert.equal(check(14.6005,121.0005),'INSIDE_CAMPUS');
  assert.equal(check(14.6015,121.0015),'OUTSIDE_CAMPUS');
  assert.equal(check(14.599,121.0005),'OUTSIDE_CAMPUS');
  assert.equal(check(14.60002,121.0005,20),'INSIDE_CAMPUS');
  assert.equal(check(14.60002,121.0005,30),'LOW_ACCURACY');
 });
 test('boundary can be enabled without a circle and rejects bad shapes',()=>{
  const input={enabled:true,max_accuracy_m:25,boundary:outline};
  assert.equal(validateZone(input).boundary,JSON.stringify(outline));
  assert.throws(()=>validateZone({...input,boundary:outline.slice(0,2)}),/between 3 and 50/);
  assert.throws(()=>validateZone({...input,boundary:[[14.6,121],[14.601,121.001],[14.6,121.001],[14.601,121]]}),/must not cross/);
  assert.throws(()=>validateZone({...input,boundary:[[14.6,121],[14.7,121],[14.6,121.1]]}),/2,000 metres/);
 });
 test('an unreadable stored boundary does not fall back to the circle',()=>{
  const broken={...zone,boundary:'oops',latitude:14.6005,longitude:121.0005,radius_m:500};
  assert.equal(evaluateGeofence(broken,{latitude:14.6005,longitude:121.0005,accuracy:10,timestamp:Date.now()},0).code,'CAMPUS_NOT_CONFIGURED');
 });
}

// Two campus areas separated by a road about 22 m wide.
{
 const test=require('node:test'),assert=require('node:assert');
 const {validateZone,evaluateGeofence}=require('../services/attendanceGeofence');
 const box=(west,east)=>[[14.6,west],[14.601,west],[14.601,east],[14.6,east]];
 const extra=[{boundary:box(121.0012,121.0022)}];
 const zone={branch:0,enabled:1,max_accuracy_m:25,boundary:JSON.stringify(box(121,121.001)),extra_areas:JSON.stringify(extra),latitude:null,longitude:null,radius_m:null};
 const check=(longitude,z=zone)=>evaluateGeofence(z,{latitude:14.6005,longitude,accuracy:8,timestamp:Date.now()},0).code;
 test('either campus area is accepted but the road between them is not',()=>{
  assert.equal(check(121.0005),'INSIDE_CAMPUS');
  assert.equal(check(121.0017),'INSIDE_CAMPUS');
  assert.equal(check(121.0011),'OUTSIDE_CAMPUS');
  assert.equal(check(121.0017,{...zone,extra_areas:null}),'OUTSIDE_CAMPUS');
  assert.equal(check(121.0005,{...zone,extra_areas:'oops'}),'CAMPUS_NOT_CONFIGURED');
 });
 test('additional areas are validated before saving',()=>{
  const input={enabled:true,max_accuracy_m:25,boundary:box(121,121.001)};
  assert.equal(validateZone({...input,extra_areas:extra}).extra_areas,JSON.stringify(extra));
  assert.equal(validateZone({...input,extra_areas:[]}).extra_areas,null);
  assert.throws(()=>validateZone({...input,extra_areas:[{boundary:[]}]}),/Finish each/);
  assert.throws(()=>validateZone({...input,extra_areas:[{latitude:14.6,longitude:121,radius_m:20}]}),/Area 2: GPS/);
  assert.throws(()=>validateZone({...input,extra_areas:Array(6).fill(extra[0])}),/up to 5/);
 });
}
