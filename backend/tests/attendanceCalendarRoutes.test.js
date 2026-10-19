// Run: node --test backend/tests/attendanceCalendarRoutes.test.js
// Uses synthetic rows and replaces db.query in-process; no database is contacted.
process.env.JWT_SECRET =
  process.env.JWT_SECRET ||
  "0123456789abcdef0123456789abcdef0123456789";

const test = require("node:test");
const assert = require("node:assert/strict");
const db = require("../db");
const router = require("../dashboardRoutes/Attendance");

function routeStack(path) {
  const layer = router.stack.find(
    (candidate) => candidate.route?.path === path && candidate.route.methods?.get,
  );
  assert.ok(layer, `GET ${path} should be registered`);
  return layer.route.stack.map((entry) => entry.handle);
}

function response(resolve) {
  return {
    statusCode: 200,
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.headersSent = true;
      resolve({ statusCode: this.statusCode, body });
      return this;
    },
  };
}

async function invokeCalendarRoute(path, rows) {
  const handlers = routeStack(path);
  const routeHandler = handlers[handlers.length - 1];
  const originalQuery = db.query;
  let executedSql = "";

  try {
    db.query = (sql, params, callback) => {
      executedSql = sql;
      assert.deepEqual(params, ["2026-10-20", "2026-10-22", "2026-10-22", "2026-10-20"]);
      callback(null, rows);
    };

    const result = await new Promise((resolve, reject) => {
      const req = {
        query: { startDate: "2026-10-20", endDate: "2026-10-22" },
        user: { employeeNumber: "TEST-001", role: "staff" },
      };
      try {
        routeHandler(req, response(resolve));
      } catch (error) {
        reject(error);
      }
    });
    return { ...result, executedSql };
  } finally {
    db.query = originalQuery;
  }
}

async function invokeWithoutToken(path) {
  const authenticate = routeStack(path)[0];
  let nextCalled = false;
  const result = await new Promise((resolve, reject) => {
    try {
      authenticate(
        { headers: {} },
        response(resolve),
        () => {
          nextCalled = true;
          resolve({ statusCode: 200, body: null });
        },
      );
    } catch (error) {
      reject(error);
    }
  });
  return { ...result, nextCalled };
}

test("holiday calendar includes image metadata and preserves existing behavior", async () => {
  const rows = [
    {
      id: 1,
      title: "Single holiday",
      about: "Single-day reason",
      description: "Legacy description",
      date: "2026-10-20",
      date_start: null,
      date_end: null,
      image: "/uploads/holiday.png",
      status: "Active",
      branch: 1,
      cws_scope: "FACULTY_30HRS",
      holiday_type: "partial_day",
      effective_time: "13:00:00",
    },
    {
      id: 2,
      title: "Multi-day holiday",
      about: null,
      description: "Range reason",
      date: null,
      date_start: "2026-10-21",
      date_end: "2026-10-22",
      image: null,
      status: "Active",
      branch: null,
      cws_scope: null,
      holiday_type: "whole_day",
      effective_time: null,
    },
    {
      id: 3,
      title: "Same-date holiday",
      about: "Second event",
      description: "Second event",
      date: "2026-10-20",
      date_start: null,
      date_end: null,
      image: null,
      status: "Active",
      branch: 0,
      cws_scope: "NON_TEACHING",
      holiday_type: "whole_day",
      effective_time: null,
    },
  ];

  const { statusCode, body, executedSql } = await invokeCalendarRoute(
    "/api/holiday",
    rows,
  );

  assert.equal(statusCode, 200);
  assert.equal(body.success, true);
  assert.equal(body.count, 3);
  assert.ok(Array.isArray(body.byDate["2026-10-20"]));
  assert.equal(body.byDate["2026-10-20"].length, 2);
  assert.deepEqual(body.byDate["2026-10-20"][0], {
    label: "HOLIDAY",
    title: "Single holiday",
    reason: "Single-day reason",
    id: 1,
    image: "/uploads/holiday.png",
    branch: 1,
    cws_scope: "FACULTY_30HRS",
    holiday_type: "partial_day",
    effective_time: "13:00:00",
  });
  assert.equal(body.byDate["2026-10-20"][1].image, null);
  assert.equal(body.byDate["2026-10-21"].image, null);
  assert.equal(body.byDate["2026-10-21"], body.byDate["2026-10-22"]);
  assert.match(executedSql, /status IS NULL OR status = 'Active'/);
});

test("suspension calendar includes image metadata and preserves existing behavior", async () => {
  const rows = [
    {
      id: 10,
      title: "Work suspension",
      reason: "Weather",
      date: "2026-10-20",
      date_start: null,
      date_end: null,
      image: "/uploads/suspension.png",
      personnel_scope: "academic",
      suspension_type: "partial_day",
      effective_time: "14:00:00",
      branch: 0,
      cws_scope: "FACULTY_30HRS",
    },
    {
      id: 11,
      title: "Multi-day suspension",
      reason: "Maintenance",
      date: null,
      date_start: "2026-10-21",
      date_end: "2026-10-22",
      image: null,
      personnel_scope: "non_teaching",
      suspension_type: "whole_day",
      effective_time: null,
      branch: 1,
      cws_scope: "NON_TEACHING",
    },
    {
      id: 12,
      title: "Second suspension",
      reason: "Work suspended",
      date: "2026-10-20",
      date_start: null,
      date_end: null,
      image: null,
      personnel_scope: "all",
      suspension_type: "whole_day",
      effective_time: null,
      branch: null,
      cws_scope: null,
    },
  ];

  const { statusCode, body } = await invokeCalendarRoute(
    "/api/suspensions",
    rows,
  );

  assert.equal(statusCode, 200);
  assert.equal(body.success, true);
  assert.equal(body.count, 3);
  assert.ok(Array.isArray(body.byDate["2026-10-20"]));
  assert.equal(body.byDate["2026-10-20"].length, 2);
  assert.deepEqual(body.byDate["2026-10-20"][0], {
    label: "WORK SUSPENDED",
    title: "Work suspension",
    reason: "Weather",
    id: 10,
    image: "/uploads/suspension.png",
    personnel_scope: "academic",
    suspension_type: "partial_day",
    effective_time: "14:00:00",
    branch: 0,
    cws_scope: "FACULTY_30HRS",
  });
  assert.equal(body.byDate["2026-10-20"][1].image, null);
  assert.equal(body.byDate["2026-10-21"].image, null);
  assert.equal(body.byDate["2026-10-21"], body.byDate["2026-10-22"]);
});

test("holiday and suspension calendar routes still require authentication", async () => {
  for (const path of ["/api/holiday", "/api/suspensions"]) {
    const result = await invokeWithoutToken(path);
    assert.equal(result.statusCode, 401, path);
    assert.deepEqual(result.body, { error: "No token provided" }, path);
    assert.equal(result.nextCalled, false, path);
  }
});
