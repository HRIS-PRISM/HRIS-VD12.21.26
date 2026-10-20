// Run: node --test backend/tests/dashboardAttendanceStats.test.js
process.env.JWT_SECRET =
  process.env.JWT_SECRET ||
  '0123456789abcdef0123456789abcdef0123456789';

const test = require('node:test');
const assert = require('node:assert/strict');

const dashboardRouter = require('../routes/dashboard');

test('currentManilaDayRange follows the Philippine calendar day', () => {
  // Still October 19 in UTC, but already October 20 in the Philippines.
  const nowMs = Date.parse('2026-10-19T16:30:00.000Z');
  const range = dashboardRouter.currentManilaDayRange(nowMs);

  assert.deepEqual(range, {
    manilaDate: '2026-10-20',
    startMs: Date.parse('2026-10-20T00:00:00+08:00'),
    endMs: Date.parse('2026-10-21T00:00:00+08:00'),
  });
});

test('Manila day bounds include morning time-ins and exclude the next day', () => {
  const range = dashboardRouter.currentManilaDayRange(
    Date.parse('2026-10-20T04:00:00.000Z'),
  );

  assert.ok(Date.parse('2026-10-19T22:30:00.000Z') >= range.startMs);
  assert.ok(Date.parse('2026-10-19T22:30:00.000Z') < range.endMs);
  assert.ok(Date.parse('2026-10-20T16:00:00.000Z') >= range.endMs);
});
