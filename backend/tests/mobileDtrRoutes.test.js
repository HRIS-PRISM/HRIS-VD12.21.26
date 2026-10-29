const test=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {createMobileDtrRouter,dtrPeriod}=require('../routes/mobileDtr');
const renderer=require('../generated/mobileDtrRenderer.cjs');

test('DTR period handles leap years and half-month boundaries',()=>{
  assert.equal(dtrPeriod({year:'2024',month:'2'}).endDate,'2024-02-29');
  assert.equal(dtrPeriod({year:'2026',month:'2',period:'second'}).startDate,'2026-02-16');
  assert.equal(dtrPeriod({year:'2026',month:'2',period:'second'}).endDate,'2026-02-28');
  assert.equal(dtrPeriod({year:'2026',month:'8',period:'first'}).endDate,'2026-08-15');
  for(const query of [{year:'2026',month:'13'},{year:'2026 OR 1',month:'1'},{year:'2026',month:'1',period:'all'}])assert.throws(()=>dtrPeriod(query));
});

test('DTR endpoint uses session identity, rejects overrides and protects PDF caching',async()=>{
  const calls=[],audits=[];
  const app=express();
  app.use(createMobileDtrRouter({
    authenticateToken:(req,res,next)=>{
      if(req.headers.authorization!=='Bearer test-session')return res.status(401).json({error:'Session invalid'});
      req.user={employeeNumber:'00123',role:'staff'};next();
    },
    loadData:async(employee,period)=>{calls.push({employee,period});return {};},
    renderPdf:async()=>Buffer.from('%PDF-test'),logAudit:(...args)=>audits.push(args),
  }));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const url=`http://127.0.0.1:${server.address().port}/api/me/dtr/pdf`;
  const headers={Authorization:'Bearer test-session'};
  try{
    assert.equal((await fetch(url+'?year=2026&month=9')).status,401);
    assert.equal((await fetch(url+'?year=2026&month=9&employeeNumber=99999',{headers})).status,400);
    assert.equal((await fetch(url+'?year=2026&month=99',{headers})).status,400);
    assert.equal(calls.length,0);
    const response=await fetch(url+'?year=2026&month=9&period=second',{headers});
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),/application\/pdf/);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(await response.text(),'%PDF-test');
    assert.deepEqual(calls,[{employee:'00123',period:dtrPeriod({year:'2026',month:'9',period:'second'})}]);
    assert.equal(audits[0][4],'00123');
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Missing saved DTR produces an actionable error without rendering',async()=>{
  const app=express();
  app.use(createMobileDtrRouter({authenticateToken:(req,res,next)=>{req.user={employeeNumber:'00123'};next();},
    loadData:async()=>{throw Object.assign(new Error('No saved DTR records for this period.'),{status:404});},
    renderPdf:async()=>{throw Error('Must not render');}}));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  try{const response=await fetch(`http://127.0.0.1:${server.address().port}/api/me/dtr/pdf?year=2026&month=9`);
    assert.equal(response.status,404);assert.match((await response.json()).error,/No saved DTR/);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Shared template retains both copies, 31 rows, review overrides and safe employee text',()=>{
  const period=dtrPeriod({year:'2026',month:'8'});
  const data={employee:{lastName:'<script>alert(1)</script>',firstName:'Sample',middleName:'Test',branch:0},
    records:[{date:'2026-08-24',timeIN:'08:15:00 AM',timeOUT:'05:00:00 PM'}],schedules:[],holidays:[],suspensions:[],leaves:[],
    summaries:[{startDate:'2026-08-01',endDate:'2026-08-31',daily_late_undertime:'[{"date":"2026-08-24","lateTotal":"00:15:00","undertimeTotal":"00:00:00"}]'}],employment:null};
  const props=renderer.buildMobileDtrProps(data,period);
  assert.equal(props.computedLateByDate['2026-08-24'].lateTotal,'00:15:00');
  assert.equal(props.formatTime('08:15:00 AM'),'08:15 AM');
  const html=renderer.renderMobileDtr(data,period);
  assert.equal((html.match(/class="dtr-sheet"/g)||[]).length,2);
  assert.equal((html.match(/DAILY TIME RECORD/g)||[]).length,2);
  assert.match(html,/Civil Service Form No\. 48/);
  assert.match(html,/&lt;SCRIPT&gt;/);
  assert.doesNotMatch(html,/<script>/i);
  assert.match(html,/31/);
  data.summaries[0].half_day_review=JSON.stringify([{date:'2026-08-24',status:'approved',renderedTotal:'04:00:00'}]);
  assert.equal(renderer.buildMobileDtrProps(data,period).computedLateByDate['2026-08-24'].lateTotal,'00:00:00');
});
