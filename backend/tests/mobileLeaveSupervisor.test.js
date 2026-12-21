process.env.JWT_SECRET||='test-only-secret-at-least-thirty-two-characters';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const auth=require('../middleware/auth'),db=require('../db');
test('manager review cannot overwrite concurrent final approval or act outside assigned departments',async()=>{
 const workflow=require('../services/leaveWorkflow'),oldDecision=workflow.managerDecision; const oldAuth={...auth},oldQuery=db.query;let state=0,authority=true,affected=1,updates=0,queries=[];
 auth.authenticateToken=(req,res,next)=>{req.user={employeeNumber:'MANAGER',role:'employee'};next();};auth.requireSupervisorSelfOrAdmin=()=> (req,res,next)=>next();auth.logAudit=()=>{};
 workflow.managerDecision=async()=>{updates++;if(!affected)throw Object.assign(Error('Request changed'),{status:409});return {affectedRows:1};};
 const routerPath=require.resolve('../routes/supervisor');delete require.cache[routerPath];const router=require(routerPath);
 db.query=(sql,args,callback)=>{if(typeof args==='function'){callback=args;args=[];}queries.push(sql);
  if(sql.includes('SELECT * FROM leave_request WHERE id'))return callback(null,[{id:7,employeeNumber:'EMP',status:state,leave_code:'VL',leave_date:'2026-11-02'}]);
  if(sql.includes('SELECT sa.departmentCode'))return callback(null,authority?[{role:'Manager',departmentCode:'TEST'}]:[]);
  if(sql.includes('UPDATE leave_request SET status')){updates++;assert.match(sql,/WHERE id = \? AND status = 0/);assert.ok([1,3].includes(args[0]));return callback(null,{affectedRows:affected});}
  if(sql.trim().startsWith('SELECT'))return callback(null,[]);
  return callback(null,{affectedRows:1,insertId:1});
 };
 const app=express();app.use(express.json());app.use(router);const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}/api/supervisor-leave/action/7`;
 const send=status=>fetch(url,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({newStatus:status,supervisorEmployeeNumber:'MANAGER'})});
 try{
  assert.equal((await send(2)).status,400);assert.equal(updates,0);
  state=2;assert.equal((await send(1)).status,409);assert.equal(updates,0);
  state=0;authority=false;assert.equal((await send(1)).status,403);assert.equal(updates,0);
  authority=true;affected=0;assert.equal((await send(1)).status,409);assert.equal(updates,1);
  affected=1;const response=await send(1);assert.equal(response.status,200);assert.equal((await response.json()).status,1);assert.equal(updates,2);
  assert.equal(queries.some(sql=>/UPDATE leave_assignment|INSERT INTO leave_credit_usage/i.test(sql)),false);
 }finally{await new Promise(r=>server.close(r));workflow.managerDecision=oldDecision;db.query=oldQuery;Object.assign(auth,oldAuth);delete require.cache[routerPath];}
});
