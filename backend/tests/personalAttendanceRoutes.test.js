// Run: node --test backend/tests/personalAttendanceRoutes.test.js
// Synthetic identities and in-process db.query mocks only; no database is contacted.
process.env.JWT_SECRET =
  process.env.JWT_SECRET ||
  "0123456789abcdef0123456789abcdef0123456789";

const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const db = require("../db");

let sessionActive = true;
const sessionsPath = require.resolve("../utils/sessions");
const sessions = require(sessionsPath);
require.cache[sessionsPath].exports = {
  ...sessions,
  isSessionActive: async () => sessionActive,
};

const socketPath = require.resolve("../socket/socketService");
const socketService = require(socketPath);
require.cache[socketPath].exports = {
  ...socketService,
  broadcastNewAuditLog: () => {},
  broadcastNewAdminActionTrail: () => {},
};

const router = require("../dashboardRoutes/Attendance");

function routeStack(path) {
  const layer = router.stack.find(
    (candidate) => candidate.route?.path === path && candidate.route.methods?.post,
  );
  assert.ok(layer, `POST ${path} should be registered`);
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

function invoke(handler, req) {
  return new Promise((resolve, reject) => {
    try {
      handler(req, response(resolve), reject);
    } catch (error) {
      reject(error);
    }
  });
}

async function withQueryMock(mock, work) {
  const originalQuery = db.query;
  db.query = mock;
  try {
    return await work();
  } finally {
    db.query = originalQuery;
  }
}

function auditAwareQuery({ rows = [], total = rows.length, failData = null } = {}) {
  const calls = [];
  const audits = [];
  const query = (sql, params, callback) => {
    calls.push({ sql, params });
    if (/INSERT INTO audit_log/i.test(sql)) {
      audits.push({ params, details: params[5] ? JSON.parse(params[5]) : null });
      callback?.(null, { insertId: audits.length });
      return;
    }
    if (/SELECT timestamp FROM audit_log/i.test(sql)) {
      callback?.(null, [{ timestamp: "2026-10-19 12:00:00" }]);
      return;
    }
    if (/SELECT COUNT\(\*\) AS total FROM AttendanceRecordInfo/i.test(sql)) {
      callback?.(null, [{ total }]);
      return;
    }
    if (/SELECT PersonID, AttendanceDateTime, AttendanceState, DeviceName\s+FROM AttendanceRecordInfo/i.test(sql)) {
      callback?.(failData, failData ? undefined : rows);
      return;
    }
    throw new Error(`Unexpected query in personal attendance test: ${String(sql).slice(0, 120)}`);
  };
  return { query, calls, audits };
}

function personalRequest(role, body, employeeNumber = "SELF-001") {
  return {
    body,
    headers: {},
    method: "POST",
    originalUrl: "/attendance/api/me/attendance",
    user: { employeeNumber, role },
  };
}

const personalHandlers = routeStack("/api/me/attendance");
const personalHandler = personalHandlers[personalHandlers.length - 1];

test("personal attendance route has authentication only and existing route keeps its middleware", () => {
  assert.equal(personalHandlers.length, 2);
  assert.equal(personalHandlers[0].name, "authenticateToken");

  const existing = routeStack("/api/attendance");
  assert.equal(existing.length, 3);
  assert.equal(existing[0].name, "authenticateToken");
});

test("all authenticated roles read only the employee identity from req.user", async () => {
  for (const role of ["staff", "administrator", "superadmin", "technical"]) {
    const fixture = auditAwareQuery();
    const result = await withQueryMock(fixture.query, () =>
      invoke(personalHandler, personalRequest(role, {
        startDate: "2026-10-01",
        endDate: "2026-10-31",
        page: 1,
        pageSize: 25,
        sort: "desc",
      }, `SELF-${role}`)),
    );

    assert.equal(result.statusCode, 200, role);
    const dataQuery = fixture.calls.find((call) => /SELECT PersonID, AttendanceDateTime/i.test(call.sql));
    const countQuery = fixture.calls.find((call) => /SELECT COUNT\(\*\)/i.test(call.sql));
    assert.equal(dataQuery.params[0], `SELF-${role}`, role);
    assert.equal(countQuery.params[0], `SELF-${role}`, role);
  }
});

test("missing, invalid, revoked, and inactive authentication preserve middleware behavior", async () => {
  const authenticate = personalHandlers[0];

  const missing = await invoke(authenticate, { headers: {} });
  assert.equal(missing.statusCode, 401);
  assert.deepEqual(missing.body, { error: "No token provided" });

  const invalid = await invoke(authenticate, { headers: { authorization: "Bearer not-a-jwt" } });
  assert.equal(invalid.statusCode, 403);
  assert.deepEqual(invalid.body, { error: "Invalid token" });

  const validToken = jwt.sign({ employeeNumber: "SELF-001", role: "staff" }, process.env.JWT_SECRET, {
    algorithm: "HS256",
  });
  sessionActive = false;
  const revoked = await invoke(authenticate, { headers: { authorization: `Bearer ${validToken}` } });
  assert.equal(revoked.statusCode, 401);
  assert.equal(revoked.body.code, "SESSION_INVALID");

  const inactiveToken = jwt.sign({ role: "staff", status: "inactive" }, process.env.JWT_SECRET, {
    algorithm: "HS256",
  });
  sessionActive = true;
  const inactive = await invoke(authenticate, { headers: { authorization: `Bearer ${inactiveToken}` } });
  assert.equal(inactive.statusCode, 401);
  assert.equal(inactive.body.code, "SESSION_INVALID");
});

test("every client-supplied employee identifier is denied, audited safely, and never queried", async () => {
  const fields = ["personID", "personId", "employeeNumber", "employee_number", "employeeID"];
  for (const field of fields) {
    const fixture = auditAwareQuery();
    const secret = `FORGED-${field}-Bearer-secret`;
    const result = await withQueryMock(fixture.query, () =>
      invoke(personalHandler, {
        ...personalRequest("staff", {
          startDate: "2026-10-01",
          endDate: "2026-10-31",
          [field]: secret,
        }),
        headers: { authorization: `Bearer ${secret}` },
      }),
    );

    assert.equal(result.statusCode, 403, field);
    assert.equal(fixture.calls.some((call) => /AttendanceRecordInfo/i.test(call.sql)), false, field);
    assert.equal(fixture.audits.length, 1, field);
    assert.equal(fixture.audits[0].params[0], "SELF-001", field);
    assert.equal(fixture.audits[0].params[4], "SELF-001", field);
    assert.equal(fixture.audits[0].details.outcome, "denied", field);
    assert.deepEqual(fixture.audits[0].details.supplied_identifier_fields, [field], field);
    assert.equal(JSON.stringify(fixture.audits[0]).includes(secret), false, field);
  }
});

test("personal endpoint fails closed for missing identity and validates only its own dates", async () => {
  const missingIdentity = await invoke(
    personalHandler,
    personalRequest("staff", { startDate: "2026-10-01", endDate: "2026-10-31" }, ""),
  );
  assert.equal(missingIdentity.statusCode, 403);

  for (const body of [
    {},
    { startDate: "2026-02-30", endDate: "2026-03-01" },
    { startDate: "2026-10-31", endDate: "2026-10-01" },
  ]) {
    const result = await invoke(personalHandler, personalRequest("staff", body));
    assert.equal(result.statusCode, 400);
  }
});

test("paged response preserves Manila bounds, sorting, limits, fields, and success audit", async () => {
  const rows = [
    {
      PersonID: "SELF-001",
      AttendanceDateTime: Date.parse("2026-10-18T16:30:00.000Z"),
      AttendanceState: 1,
      DeviceName: "ETIVAC Gate",
    },
    {
      PersonID: "SELF-001",
      AttendanceDateTime: Date.parse("2026-10-19T00:15:00.000Z"),
      AttendanceState: 0,
      DeviceName: null,
    },
  ];
  const fixture = auditAwareQuery({ rows, total: 205 });
  const rawToken = "Bearer synthetic-success-token";
  const result = await withQueryMock(fixture.query, () =>
    invoke(personalHandler, {
      ...personalRequest("technical", {
        startDate: "2026-10-19",
        endDate: "2026-10-20",
        page: 2,
        pageSize: 999,
        sort: "asc",
      }),
      headers: { authorization: rawToken },
    }),
  );

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.total, 205);
  assert.equal(result.body.page, 2);
  assert.equal(result.body.pageSize, 200);
  assert.deepEqual(Object.keys(result.body.data[0]), [
    "PersonID", "Date", "Time", "AttendanceState", "AttendanceDateTime", "DeviceName", "Branch",
  ]);
  assert.equal(result.body.data[0].Date, "10/19/2026");
  assert.equal(result.body.data[0].Branch, 1);
  assert.equal(result.body.data[1].DeviceName, null);
  assert.equal(result.body.data[1].Branch, null);

  const dataQuery = fixture.calls.find((call) => /SELECT PersonID, AttendanceDateTime/i.test(call.sql));
  assert.match(dataQuery.sql, /ORDER BY AttendanceDateTime ASC LIMIT \? OFFSET \?/);
  assert.deepEqual(dataQuery.params, [
    "SELF-001",
    Date.parse("2026-10-19T00:00:00+08:00"),
    Date.parse("2026-10-20T23:59:59.999+08:00"),
    200,
    200,
  ]);

  assert.equal(fixture.audits.length, 1);
  assert.equal(fixture.audits[0].details.outcome, "success");
  assert.equal(fixture.audits[0].details.paged, true);
  assert.equal(fixture.audits[0].details.page, 2);
  assert.equal(fixture.audits[0].details.page_size, 200);
  assert.equal(fixture.audits[0].details.records_count, 2);
  assert.equal(fixture.audits[0].details.total, 205);
  assert.ok(fixture.audits[0].details.when);
  assert.equal(JSON.stringify(fixture.audits[0]).includes(rawToken), false);
});

test("unpaged response stays a plain array with legacy timestamps and branch mapping", async () => {
  const rows = [{
    PersonID: "SELF-001",
    AttendanceDateTime: Date.parse("2026-10-19T01:00:00.000Z"),
    AttendanceState: 0,
    DeviceName: "Main Gate",
  }];
  const fixture = auditAwareQuery({ rows });
  const result = await withQueryMock(fixture.query, () =>
    invoke(personalHandler, personalRequest("staff", {
      startDate: "2026-10-01",
      endDate: "2026-11-01",
    })),
  );

  assert.equal(result.statusCode, 200);
  assert.ok(Array.isArray(result.body));
  assert.equal(result.body[0].Branch, 0);
  const dataQuery = fixture.calls.find((call) => /SELECT PersonID, AttendanceDateTime/i.test(call.sql));
  assert.doesNotMatch(dataQuery.sql, /ORDER BY|LIMIT|OFFSET/);
  assert.deepEqual(dataQuery.params, [
    "SELF-001",
    new Date("2026-10-01").getTime(),
    new Date("2026-11-01").getTime(),
  ]);
  assert.equal(fixture.calls.some((call) => /SELECT COUNT\(\*\)/i.test(call.sql)), false);
  assert.equal(fixture.audits[0].details.paged, false);
  assert.equal(fixture.audits[0].details.records_count, 1);
});

test("empty results and established database error response are preserved", async () => {
  const emptyFixture = auditAwareQuery({ rows: [], total: 0 });
  const empty = await withQueryMock(emptyFixture.query, () =>
    invoke(personalHandler, personalRequest("staff", {
      startDate: "2026-10-01",
      endDate: "2026-10-31",
      page: 1,
    })),
  );
  assert.deepEqual(empty.body, { data: [], total: 0, page: 1, pageSize: 25 });

  const failure = new Error("synthetic attendance failure");
  const errorFixture = auditAwareQuery({ failData: failure });
  const failed = await withQueryMock(errorFixture.query, () =>
    invoke(personalHandler, personalRequest("staff", {
      startDate: "2026-10-01",
      endDate: "2026-10-31",
    })),
  );
  assert.equal(failed.statusCode, 500);
  assert.deepEqual(failed.body, { error: failure.message });
  assert.equal(errorFixture.audits.length, 0);
});

test("existing administrative raw attendance endpoint remains client-selected and response-compatible", async () => {
  const existingHandlers = routeStack("/api/attendance");
  const existingHandler = existingHandlers[existingHandlers.length - 1];
  const rows = [{
    PersonID: "OTHER-009",
    AttendanceDateTime: Date.parse("2026-10-19T00:00:00.000Z"),
    AttendanceState: 1,
    DeviceName: "HR Device",
  }];
  const fixture = auditAwareQuery({ rows, total: 1 });
  const result = await withQueryMock(fixture.query, () =>
    invoke(existingHandler, {
      body: {
        personID: "OTHER-009",
        startDate: "2026-10-01",
        endDate: "2026-10-31",
        page: 1,
        pageSize: 25,
        sort: "desc",
      },
      user: { employeeNumber: "ADMIN-001", role: "administrator" },
    }),
  );

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.data[0].PersonID, "OTHER-009");
  const dataQuery = fixture.calls.find((call) => /SELECT PersonID, AttendanceDateTime/i.test(call.sql));
  assert.equal(dataQuery.params[0], "OTHER-009");
  assert.match(dataQuery.sql, /ORDER BY AttendanceDateTime DESC/);
  assert.equal(fixture.audits.length, 0);
});

