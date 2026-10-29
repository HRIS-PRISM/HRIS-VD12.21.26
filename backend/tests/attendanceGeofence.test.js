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
