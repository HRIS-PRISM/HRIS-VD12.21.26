const test=require('node:test'),assert=require('node:assert/strict');
const {isCurrentManagerAssignment}=require('../services/organizationUnits');
const now=Date.parse('2026-10-28T10:00:00+08:00');
test('SO manager recognition accepts the minute precision saved by Supervisor Assignment',()=>{
 assert.equal(isCurrentManagerAssignment({start:'2026-10-27 08:00 AM',end:'2026-11-14 05:00 PM'},now),true);
 assert.equal(isCurrentManagerAssignment({start:'2026-10-27 08:00:00 AM',end:'2026-11-14 05:00:00 PM'},now),true);
 assert.equal(isCurrentManagerAssignment({start:'2026-10-27 08:00',end:'2026-11-14 17:00'},now),true);
 assert.equal(isCurrentManagerAssignment({start:'2026-10-27',end:'2026-10-28'},now),true);
});
test('SO manager recognition still refuses future, expired and invalid assignment dates',()=>{
 assert.equal(isCurrentManagerAssignment({start:'2026-10-29 08:00 AM',end:'2026-11-14 05:00 PM'},now),false);
 assert.equal(isCurrentManagerAssignment({start:'2026-10-01 08:00 AM',end:'2026-10-27 05:00 PM'},now),false);
 assert.equal(isCurrentManagerAssignment({start:'invalid',end:'2026-11-14'},now),false);
});
