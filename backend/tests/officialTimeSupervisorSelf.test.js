const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const source=fs.readFileSync(require.resolve('../routes/officialtime'),'utf8');
function chunk(start,end){return source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));}
test('official-time scope includes only the active supervisor self and department employees',async()=>{
 let queries=0;const sandbox={db:{query:(sql,args,cb)=>{queries++;assert.match(sql,/department_assignment/);cb(null,[{employeeID:'STAFF'}]);}}};vm.createContext(sandbox);
 vm.runInContext(chunk('function getUnauthorizedEmployeeIDs','async function attachSupervisorDepartments'),sandbox);
 const denied=await sandbox.getUnauthorizedEmployeeIDs(['MANAGER','STAFF','OUTSIDE'],['D1'],'MANAGER');assert.deepEqual([...denied],['OUTSIDE']);
 assert.equal((await sandbox.getUnauthorizedEmployeeIDs(['MANAGER'],['D1'],'MANAGER')).length,0);
 assert.deepEqual([...(await sandbox.getUnauthorizedEmployeeIDs(['MANAGER'],['D1'],undefined))],['MANAGER']);
 assert.deepEqual([...(await sandbox.getUnauthorizedEmployeeIDs(['MANAGER','OUTSIDE'],[],'MANAGER'))],['OUTSIDE']);assert.ok(queries>=2);
 vm.runInContext(chunk('async function assertEmployeesInSupervisorScope','function assertSupervisorOwnsDepartment'),sandbox);
 const status={departmentCodes:['D1'],selfEmployeeID:'MANAGER'};let error;const res={status(n){assert.equal(n,403);return this;},json(body){error=body;}};
 assert.equal(await sandbox.assertEmployeesInSupervisorScope(res,status,['MANAGER','STAFF']),true);
 assert.equal(await sandbox.assertEmployeesInSupervisorScope(res,status,['MANAGER','OUTSIDE']),false);assert.deepEqual([...error.unauthorizedEmployeeIDs],['OUTSIDE']);
 vm.runInContext(chunk('async function filterScheduleListToSupervisorScope','// #14:'),sandbox);
 const filtered=await sandbox.filterScheduleListToSupervisorScope(status,[{employeeID:'MANAGER'},{employeeID:'STAFF'},{employeeID:'OUTSIDE'}]);assert.deepEqual(filtered.scheduleList.map(r=>r.employeeID),['MANAGER','STAFF']);
});
test('self editing still requires a current supervisor assignment; request body cannot grant it',async()=>{
 const sandbox={isOfficialTimeAdminRole:()=>false,getSupervisorAssignmentStatus:async()=>({hasAssignment:true,active:false,expired:true,departmentCode:'D1',end:'2020-01-01'}),attachSupervisorDepartments:()=>{throw Error('must not reach active scope');}};vm.createContext(sandbox);vm.runInContext(chunk('async function ensureActiveSupervisorAssignment','async function assertEmployeesInSupervisorScope'),sandbox);
 let code;const res={status(n){code=n;return this;},json(){}};const result=await sandbox.ensureActiveSupervisorAssignment({user:{employeeNumber:'MANAGER'},body:{selfEmployeeID:'OUTSIDE'}},res);assert.equal(code,403);assert.equal(result,null);
});
