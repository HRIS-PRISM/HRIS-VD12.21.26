const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { hasAccess, featureFor, DEFAULTS } = require('../services/mobileAccess');
const { createMobileAccessGate } = require('../middleware/mobileAccessGate');

test('access needs the master switch, a pilot office, and an office or personal switch', () => {
  const on = { ...DEFAULTS, master: true, 'office:MIS': true };
  assert.equal(hasAccess(DEFAULTS, ['MIS'], true), false);
  assert.equal(hasAccess(on, ['MIS'], null), true);
  assert.equal(hasAccess(on, ['HRMS'], null), false);
  assert.equal(hasAccess(on, ['HRMS'], true), true);
  assert.equal(hasAccess(on, ['MIS'], false), false);
  assert.equal(hasAccess(on, ['REG'], true), false);
});

test('records are their own feature although they sit under the clock path', () => {
  assert.equal(featureFor('/api/me/clock/punch'), 'attendance');
  assert.equal(featureFor('/api/me/clock/records'), 'records');
  assert.equal(featureFor('/leaveRoute/leave_table'), 'leave');
  assert.equal(featureFor('/logout'), null);
});

test('the gate refuses blocked mobile requests and leaves web requests alone', async (t) => {
  const seen = [];
  const access = {
    refusal: async (employee, path) => {
      seen.push([employee, path]);
      return employee === 'BLOCKED' ? { code: 'MOBILE_DISABLED', message: 'off' } : null;
    },
  };
  const app = express();
  app.use(express.json());
  app.use(createMobileAccessGate({ access, verifyToken: (token) => ({ employeeNumber: token }), enrich: async (u) => u }));
  app.post('/login', (req, res) => res.json({ token: 'secret', employeeNumber: req.body.employeeNumber }));
  app.use((req, res) => res.json({ passed: true }));
  const server = app.listen(0);
  t.after(() => server.close());
  const call = (path, { token, mobile, body } = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...(mobile && { 'X-HRIS-Client': 'mobile' }) },
    body: body && JSON.stringify(body),
  });

  assert.equal((await call('/leaveRoute/leave_table', { token: 'BLOCKED' })).status, 200);
  assert.equal((await call('/leaveRoute/leave_table', { token: 'BLOCKED', mobile: true })).status, 403);
  assert.equal(seen.at(-1)[1], '/leaveRoute/leave_table');
  // Mobile-only paths are checked even from an app that sends no header.
  assert.equal((await call('/API/me/clock/today/', { token: 'BLOCKED' })).status, 403);
  assert.equal((await call('/logout', { token: 'BLOCKED', mobile: true })).status, 200);
  const refused = await call('/login', { mobile: true, body: { employeeNumber: 'BLOCKED' } });
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).token, undefined);
  assert.equal((await (await call('/login', { mobile: true, body: { employeeNumber: 'OK' } })).json()).token, 'secret');
});
