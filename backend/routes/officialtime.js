"use strict";

let express,
  router,
  db,
  authenticateToken,
  logAudit,
  ADMIN_ROLES,
  requireEmployeeAccess,
  upload,
  xlsx,
  fs,
  fillExemptAttendance,
  notifyAttendanceChanged,
  diffRows;
try {
  express = require("express");
  router = express.Router();
  db = require("../db");
  ({ authenticateToken, logAudit, ADMIN_ROLES } = require("../middleware/auth"));
  ({ upload } = require("../middleware/upload"));
  ({ requireEmployeeAccess } = require("../utils/employeeAccess"));
  ({ fillExemptAttendance } = require("../services/autoAttendanceService"));
  ({ notifyAttendanceChanged } = require("../socket/socketService"));
  xlsx = require("xlsx");
  fs = require("fs");
  ({ diffRows } = require("../utils/auditChanges"));
} catch (depErr) {
  console.error(
    "[officialtime] FATAL: Failed to load dependency —",
    depErr.message,
  );
  // Export a dummy router that always returns 503 so the server stays alive
  const fallback = require("express").Router();
  fallback.use((req, res) =>
    res.status(503).json({
      error: "Official Time module failed to load. Check server logs.",
    }),
  );
  module.exports = fallback;
  return;
}

// ── Audit: per-day before → after of a schedule ──────────────────────────────
const OT_AUDIT_LABELS = {
  officialTimeIN: "Time IN",
  officialBreaktimeIN: "Break IN",
  officialBreaktimeOUT: "Break OUT",
  officialTimeOUT: "Time OUT",
  officialHonorariumTimeIN: "Honorarium IN",
  officialHonorariumTimeOUT: "Honorarium OUT",
  officialServiceCreditTimeIN: "Service Credit IN",
  officialServiceCreditTimeOUT: "Service Credit OUT",
  officialOverTimeIN: "Overtime IN",
  officialOverTimeOUT: "Overtime OUT",
  breaktime: "Breaktime",
};
const OT_AUDIT_FIELDS = Object.keys(OT_AUDIT_LABELS);

/** Rows of one schedule (any shape with .day + time fields) → { Monday: {…}, … } */
const scheduleByDay = (rows) => {
  const out = {};
  (rows || []).forEach((r) => {
    if (!r || !r.day) return;
    out[r.day] = Object.fromEntries(OT_AUDIT_FIELDS.map((f) => [f, r[f] ?? null]));
  });
  return out;
};

/** "Monday · Time IN: 8:00 AM → 7:30 AM" style changes between two schedules. */
const scheduleAuditChanges = (beforeRows, afterRows, period = {}) => {
  const before = scheduleByDay(beforeRows);
  const after = scheduleByDay(afterRows);
  const days = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort(
    (a, b) => DAYS_ORDER.indexOf(a) - DAYS_ORDER.indexOf(b),
  );
  const changes = [];
  if (period.before || period.after) {
    changes.push(
      ...diffRows(period.before ? "update" : "create", period.before || null, period.after || {}, {
        labels: { startDate: "Start date", endDate: "End date" },
      }),
    );
  }
  days.forEach((day) => {
    const op = !before[day] ? "create" : !after[day] ? "delete" : "update";
    diffRows(op, before[day] || null, after[day] || null, { labels: OT_AUDIT_LABELS }).forEach(
      (c) => changes.push({ ...c, label: `${day} · ${c.label}` }),
    );
  });
  return changes;
};

/** Active schedule rows for an employee (or one period), for the "before" snapshot. */
const fetchScheduleRows = (employeeID, where = "status = 'active'", params = []) =>
  new Promise((resolve) => {
    db.query(
      `SELECT * FROM officialtime WHERE employeeID = ? AND ${where}`,
      [employeeID, ...params],
      (err, rows) => resolve(err ? [] : rows || []),
    );
  });

// ── Constants ─────────────────────────────────────────────────────────────────
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // #15: 10 MB hard cap
const DAYS_ORDER = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const VALID_TIME_RE = /^\d{1,2}:\d{2}:\d{2}\s*(AM|PM)$/i; // #10: strict time format
const OFFICIAL_TIME_ADMIN_ROLES = Array.isArray(ADMIN_ROLES)
  ? ADMIN_ROLES
  : ["admin", "administrator", "superadmin", "technical"];

// ─────────────────────────────────────────────────────────────────────────────
// PURE UTILITIES
// ─────────────────────────────────────────────────────────────────────────────

function lastDayOfMonth(year, month) {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function toDateOnlyString(val) {
  if (val == null || val === "") return val;
  if (typeof val === "string" && /^\d{4}-\d{2}-\d{2}/.test(val))
    return val.split("T")[0];
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Parses any DB/JS date value into a real Date object (or null).
// Used for ACTUAL comparisons — never truncates time.
function toDateTime(val) {
  if (val == null || val === "") return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getActiveSupervisorAssignmentId(user) {
  const employeeNumber = user?.employeeNumber || user?.employeeID || user?.id;
  if (!employeeNumber) return Promise.resolve(null);
  return new Promise((resolve) => {
    db.query(
      `SELECT id
       FROM supervisor_assignment
       WHERE TRIM(CAST(supervisorEmployeeNumber AS CHAR)) = TRIM(CAST(? AS CHAR))
         AND status = 0
       ORDER BY COALESCE(updatedAt, createdAt) DESC, id DESC
       LIMIT 1`,
      [employeeNumber],
      (err, rows) => {
        if (err) {
          console.error("supervisor assignment lookup error:", err.message);
          return resolve(null);
        }
        resolve(rows?.[0]?.id ?? null);
      },
    );
  });
}

async function saveSupervisorOfficialTimeSnapshot({ user, employeeID, startDate, endDate }) {
  const supervisorAssignmentId = await getActiveSupervisorAssignmentId(user);
  if (supervisorAssignmentId == null) {
    return {
      saved: false,
      reason: "No supervisor assignment covers the current Manila time.",
    };
  }

  const rows = await queryAsync(
    db,
    `SELECT *
     FROM officialtime
     WHERE employeeID = ? AND startDate = ? AND endDate = ?
     ORDER BY id ASC`,
    [employeeID, startDate, endDate],
  );
  if (!rows?.length) {
    return {
      saved: false,
      supervisorAssignmentId,
      reason: `No official-time rows matched ${employeeID} for ${startDate} to ${endDate}.`,
    };
  }

  await queryAsync(
    db,
    `INSERT INTO officialtime_history
       (employeeID, supervisor_assignment_id, startDate, endDate, snapshot_data)
     VALUES (?, ?, ?, ?, ?)`,
    [
      employeeID,
      supervisorAssignmentId,
      startDate,
      endDate,
      JSON.stringify(rows),
    ],
  );

  return {
    saved: true,
    supervisorAssignmentId,
    rowCount: rows.length,
  };
}

// Formats a Date/DB value as "YYYY-MM-DD hh:mm AM/PM" (e.g. "2026-09-30 05:00 PM").
// This is the display format used in supervisor-assignment messages and API output.
function formatDateTime12h(val) {
  const d = toDateTime(val);
  if (!d) return null;

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");

  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const hoursStr = String(hours).padStart(2, "0");

  return `${year}-${month}-${day} ${hoursStr}:${minutes} ${ampm}`;
}

// #28: Resolve the CURRENT supervisor_assignment row for the logged-in user
// (as a supervisor). "Current" = the row whose start/end actually covers
// right now (full datetime precision, not just the calendar date). If none
// covers now, we still return the most recent row so the caller can explain
// *why* (expired vs. not started yet vs. never assigned).
function getSupervisorAssignmentStatus(supervisorEmployeeNumber) {
  return new Promise((resolve, reject) => {
    if (!supervisorEmployeeNumber)
      return resolve({ hasAssignment: false, active: false, reason: 'no_employee' });

    db.query(
      `SELECT id, departmentCode, role, start, end
       FROM supervisor_assignment
       WHERE supervisorEmployeeNumber = ?
       ORDER BY end DESC`,
      [supervisorEmployeeNumber],
      (err, rows) => {
        if (err) return reject(err);
        if (!rows || !rows.length)
          return resolve({ hasAssignment: false, active: false, reason: 'no_assignment' });

        const now = new Date();

        const current = rows.find((r) => {
          const s = toDateTime(r.start);
          const e = toDateTime(r.end);
          return (!s || s <= now) && (!e || e >= now);
        });

        if (current) {
          return resolve({
            hasAssignment: true,
            active: true,
            assignmentId: current.id,
            departmentCode: current.departmentCode,
            role: current.role,
            start: formatDateTime12h(current.start),
            end: formatDateTime12h(current.end),
            startAt: current.start ? new Date(current.start).toISOString() : null,
            endAt: current.end ? new Date(current.end).toISOString() : null,
          });
        }

        const mostRecent = rows[0]; // rows sorted by end DESC
        const mostRecentStart = toDateTime(mostRecent.start);
        const mostRecentEnd = toDateTime(mostRecent.end);
        resolve({
          hasAssignment: true,
          active: false,
          expired: !!mostRecentEnd && mostRecentEnd < now,
          notStarted: !!mostRecentStart && mostRecentStart > now,
          assignmentId: mostRecent.id,
          departmentCode: mostRecent.departmentCode,
          role: mostRecent.role,
          start: formatDateTime12h(mostRecent.start),
          end: formatDateTime12h(mostRecent.end),
          startAt: mostRecent.start ? new Date(mostRecent.start).toISOString() : null,
          endAt: mostRecent.end ? new Date(mostRecent.end).toISOString() : null,
        });
      },
    );
  });
}

function isOfficialTimeAdminRole(user) {
  const role = String(user?.role || "").toLowerCase();
  return OFFICIAL_TIME_ADMIN_ROLES.includes(role);
}

function adminOfficialTimeBypassStatus(user) {
  return {
    hasAssignment: true,
    active: true,
    bypassed: true,
    role: user?.role || null,
    departmentCodes: [],
    departments: [],
  };
}

// Currently covering supervisor_assignment rows (start/end window includes now).
// Title/role on the assignment is display-only and is not used as a filter.
function getCoveringSupervisorDepartments(supervisorEmployeeNumber) {
  return new Promise((resolve, reject) => {
    if (!supervisorEmployeeNumber) return resolve([]);
    db.query(
      `SELECT sa.departmentCode, sa.role, sa.start, sa.end,
              dt.description AS departmentDescription
       FROM supervisor_assignment sa
       LEFT JOIN department_table dt ON dt.code = sa.departmentCode
       WHERE TRIM(CAST(sa.supervisorEmployeeNumber AS CHAR)) = TRIM(CAST(? AS CHAR))`,
      [supervisorEmployeeNumber],
      (err, rows) => {
        if (err) return reject(err);
        const now = new Date();
        resolve(
          (rows || [])
            .filter((r) => {
              const s = toDateTime(r.start);
              const e = toDateTime(r.end);
              return (!s || s <= now) && (!e || e >= now);
            })
            .map((r) => ({
              code: r.departmentCode,
              description: r.departmentDescription || r.departmentCode,
              role: r.role,
            }))
            .filter((r) => r.code),
        );
      },
    );
  });
}

function getUnauthorizedEmployeeIDs(employeeIDs, departmentCodes, selfEmployeeID) {
  return new Promise((resolve, reject) => {
    const ids = [
      ...new Set(
        (employeeIDs || []).map((v) => String(v).trim()).filter(v => v && v !== String(selfEmployeeID || "").trim()),
      ),
    ];
    const codes = [
      ...new Set(
        (departmentCodes || []).map((v) => String(v).trim()).filter(Boolean),
      ),
    ];
    if (!ids.length) return resolve([]);
    if (!codes.length) return resolve(ids);
    db.query(
      `SELECT DISTINCT da.employeeNumber AS employeeID
       FROM department_assignment da
       WHERE da.employeeNumber IN (${ids.map(() => "?").join(",")})
         AND (da.code IN (${codes.map(() => "?").join(",")})
           OR da.designatedOfficeCode IN (${codes.map(() => "?").join(",")}))`,
      [...ids, ...codes, ...codes],
      (err, rows) => {
        if (err) return reject(err);
        const allowed = new Set((rows || []).map((r) => String(r.employeeID)));
        resolve(ids.filter((id) => !allowed.has(id)));
      },
    );
  });
}

async function attachSupervisorDepartments(status, supervisorEmployeeNumber) {
  if (!status?.active || status.bypassed) return status;
  const departments = await getCoveringSupervisorDepartments(
    supervisorEmployeeNumber,
  );
  return {
    ...status,
    departments,
    departmentCodes: departments.map((d) => d.code),
    selfEmployeeID: String(supervisorEmployeeNumber).trim(),
  };
}

// #28: Shared guard for every Excel-upload route AND (now) the manual
// create/edit routes. Sends the 403 itself when blocked, so a route handler
// just does: `if (!status) return;`
//
// Admin roles (technical / superadmin / administrator) bypass
// supervisor_assignment entirely — that table is only for Staff tagged in
// Supervisor Assignment. Staff still need a window that covers now, and
// later helpers also restrict writes to those department(s).
async function ensureActiveSupervisorAssignment(req, res) {
  if (isOfficialTimeAdminRole(req.user)) {
    return adminOfficialTimeBypassStatus(req.user);
  }

  const supervisorEmployeeNumber =
    req.user?.employeeNumber || req.user?.employeeID || req.user?.id;
  try {
    const status = await getSupervisorAssignmentStatus(supervisorEmployeeNumber);
    if (!status.active) {
      const message = !status.hasAssignment
        ? 'You do not have a supervisor assignment on record. Uploading Excel schedules is not permitted.'
        : status.expired
        ? `Your supervisor assignment for department "${status.departmentCode}" expired on ${status.end}. Please contact an administrator to renew it before uploading.`
        : status.notStarted
        ? `Your supervisor assignment for department "${status.departmentCode}" has not started yet (starts ${status.start}). You are not yet authorized to upload.`
        : 'You are not currently authorized to upload Excel schedules.';
      res.status(403).json({ message, supervisorAssignment: status });
      return null;
    }
    return attachSupervisorDepartments(status, supervisorEmployeeNumber);
  } catch (err) {
    res.status(500).json({ message: 'Error checking supervisor assignment.', detail: err.message });
    return null;
  }
}

async function assertEmployeesInSupervisorScope(res, supervisorStatus, employeeIDs) {
  if (!supervisorStatus || supervisorStatus.bypassed) return true;
  const unauthorized = await getUnauthorizedEmployeeIDs(
    employeeIDs,
    supervisorStatus.departmentCodes,
    supervisorStatus.selfEmployeeID,
  );
  if (!unauthorized.length) return true;
  res.status(403).json({
    message:
      unauthorized.length === 1
        ? `You do not have supervisor authority over employee ${unauthorized[0]}.`
        : `You do not have supervisor authority over employee(s): ${unauthorized.join(", ")}.`,
    unauthorizedEmployeeIDs: unauthorized,
  });
  return false;
}

function assertSupervisorOwnsDepartment(res, supervisorStatus, department) {
  if (!supervisorStatus || supervisorStatus.bypassed) return true;
  const target = String(department || "").trim().toLowerCase();
  const owned = (supervisorStatus.departments || []).some((d) => {
    return (
      String(d.code || "").trim().toLowerCase() === target ||
      String(d.description || "").trim().toLowerCase() === target
    );
  });
  if (owned) return true;
  res.status(403).json({
    message: `You are not assigned as supervisor for department "${department}".`,
  });
  return false;
}

async function filterScheduleListToSupervisorScope(supervisorStatus, scheduleList) {
  if (!supervisorStatus || supervisorStatus.bypassed) {
    return { scheduleList, skipped: [] };
  }
  const ids = (scheduleList || []).map((s) => String(s.employeeID));
  const unauthorized = await getUnauthorizedEmployeeIDs(
    ids,
    supervisorStatus.departmentCodes,
    supervisorStatus.selfEmployeeID,
  );
  if (!unauthorized.length) return { scheduleList, skipped: [] };
  const blocked = new Set(unauthorized);
  return {
    scheduleList: scheduleList.filter((s) => !blocked.has(String(s.employeeID))),
    skipped: unauthorized,
  };
}

// #14: Auto-format academic year server-side.
function autoFormatAcademicYear(raw) {
  if (!raw) return raw;
  const trimmed = String(raw).trim();
  if (/^\d{4}\s*-\s*\d{4}$/.test(trimmed)) {
    const [startYear, endYear] = trimmed.split("-").map((part) => part.trim());
    return `${startYear}-${endYear}`;
  }
  if (/^\d{4}$/.test(trimmed)) {
    const y = parseInt(trimmed, 10);
    return `${y}-${y + 1}`;
  }
  return raw;
}

// ─────────────────────────────────────────────────────────────────────────────
// #9 & #17: Locale-safe, Lotus-bug-safe date normalisation
// ─────────────────────────────────────────────────────────────────────────────
function normDate(val) {
  if (val == null || val === "") return null;

  // JS Date object — arrives when cellDates:true is used
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return `${val.getUTCFullYear()}-${String(val.getUTCMonth() + 1).padStart(2, "0")}-${String(val.getUTCDate()).padStart(2, "0")}`;
  }

  const s = String(val).trim();

  // Already YYYY-MM-DD (fast path — most common after cellDates:true + dateNF)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // ISO with time component
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.split("T")[0];

  // Excel serial number — use xlsx.SSF.parse_date_code which correctly handles
  // the Lotus 1900 leap-year bug (phantom Feb 29 1900, serial 60)
  if (/^\d{4,6}$/.test(s)) {
    const serial = parseInt(s, 10);
    try {
      const parsed = xlsx.SSF.parse_date_code(serial);
      if (parsed && parsed.y && parsed.m && parsed.d) {
        return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
      }
    } catch (_) {
      // SSF not available — fall through to manual calculation
    }

    const corrected = serial > 59 ? serial - 1 : serial;
    const excelEpoch = new Date(Date.UTC(1899, 11, 31));
    const ms = excelEpoch.getTime() + corrected * 86400000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    }
  }

  // MM/DD/YYYY (US format emitted by xlsx raw:false for date cells)
  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const [, a, b, y] = slashMatch;
    const month = parseInt(a, 10);
    const day = parseInt(b, 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // Fallback: parse via Date (UTC-safe)
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

// #10: Strict time format validation — returns normalised "HH:MM:SS AM/PM" or null + reason
function validateAndNormaliseTime(val, fieldName) {
  if (val == null || val === "") return { value: "00:00:00 AM", valid: true };
  const s = String(val).trim();

  if (VALID_TIME_RE.test(s)) {
    const parts = s.match(/^(\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM)$/i);
    const hh = String(parts[1]).padStart(2, "0");
    return {
      value: `${hh}:${parts[2]}:${parts[3]} ${parts[4].toUpperCase()}`,
      valid: true,
    };
  }

  const noSec = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (noSec) {
    const hh = String(noSec[1]).padStart(2, "0");
    return {
      value: `${hh}:${noSec[2]}:00 ${noSec[3].toUpperCase()}`,
      valid: true,
    };
  }

  const h24 = s.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (h24) {
    let hh = parseInt(h24[1], 10);
    const mm = h24[2],
      ss = h24[3];
    const ap = hh >= 12 ? "PM" : "AM";
    if (hh === 0) hh = 12;
    else if (hh > 12) hh -= 12;
    return {
      value: `${String(hh).padStart(2, "0")}:${mm}:${ss} ${ap}`,
      valid: true,
    };
  }

  return {
    value: null,
    valid: false,
    reason: `Invalid time format for "${fieldName}": "${s}". Expected HH:MM:SS AM/PM (e.g. 08:00:00 AM).`,
  };
}

// #6: Validate breaktime — must be empty, null, or a non-negative integer string
function validateBreaktime(val) {
  if (val == null || val === "") return { value: null, valid: true };
  const s = String(val).trim();
  if (s === "") return { value: null, valid: true };
  if (!/^\d+$/.test(s))
    return {
      value: null,
      valid: false,
      reason: `breaktime must be a whole number of minutes (e.g. 60). Got: "${s}".`,
    };
  return { value: s, valid: true };
}

function parseTimeToMinutes(val) {
  if (val == null) return null;
  const s = String(val).trim();
  if (!s || s === "—") return null;
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const ap = (m[4] || "").toUpperCase();
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  if (hh < 0 || hh > 12 || mm < 0 || mm > 59) return null;
  if (ap) {
    if (hh === 12) hh = 0;
    if (ap === "PM") hh += 12;
  } else {
    if (hh > 23) return null;
  }
  const minutes = hh * 60 + mm;
  if (minutes === 0) return null;
  return minutes;
}

function getSegmentsForDayRow(row) {
  const segments = [];
  const add = (label, start, end) => {
    if (start != null && end != null && start < end)
      segments.push({ label, start, end });
  };
  const ti = parseTimeToMinutes(row.officialTimeIN);
  const to = parseTimeToMinutes(row.officialTimeOUT);
  const bi = parseTimeToMinutes(row.officialBreaktimeIN);
  const bo = parseTimeToMinutes(row.officialBreaktimeOUT);
  if (ti != null && to != null) {
    if (bi != null && bo != null) {
      add("Work time (Time In → Break In)", ti, bi);
      add("Work time (Break Out → Time Out)", bo, to);
    } else {
      add("Work time (Time In → Time Out)", ti, to);
    }
  }
  add(
    "Honorarium time",
    parseTimeToMinutes(row.officialHonorariumTimeIN),
    parseTimeToMinutes(row.officialHonorariumTimeOUT),
  );
  add(
    "Service Credits time",
    parseTimeToMinutes(row.officialServiceCreditTimeIN),
    parseTimeToMinutes(row.officialServiceCreditTimeOUT),
  );
  add(
    "Overtime time",
    parseTimeToMinutes(row.officialOverTimeIN),
    parseTimeToMinutes(row.officialOverTimeOUT),
  );
  return segments;
}

function findOverlapInSegments(segments) {
  for (let i = 0; i < segments.length; i++)
    for (let j = i + 1; j < segments.length; j++) {
      const a = segments[i],
        b = segments[j];
      if (a.start < b.end && b.start < a.end) return { a, b };
    }
  return null;
}

function formatMinutesToTime(mins) {
  const m = Math.max(0, Math.min(1439, Number(mins)));
  const hh24 = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, "0");
  const ap = hh24 >= 12 ? "PM" : "AM";
  let hh12 = hh24 % 12;
  if (hh12 === 0) hh12 = 12;
  return `${hh12}:${mm} ${ap}`;
}

function formatTimeOverlapMessage({ day, employeeID, segA, segB }) {
  const os = Math.max(segA.start, segB.start),
    oe = Math.min(segA.end, segB.end);
  return (
    `Schedule conflict on ${day || "Unknown day"} for Employee ${employeeID}:\n` +
    `${segA.label} overlaps with ${segB.label} between ${formatMinutesToTime(os)} and ${formatMinutesToTime(oe)}.\n` +
    `Overlapping period: ${formatMinutesToTime(os)} – ${formatMinutesToTime(oe)}.\n` +
    `Please revise the schedule to remove the conflict.`
  );
}

function buildTimeOverlapPayload({ day, employeeID, segA, segB }) {
  const os = Math.max(segA.start, segB.start),
    oe = Math.min(segA.end, segB.end);
  return {
    day: day || "Unknown day",
    employeeID: String(employeeID),
    segmentA: { label: segA.label, start: segA.start, end: segA.end },
    segmentB: { label: segB.label, start: segB.start, end: segB.end },
    overlap: {
      start: os,
      end: oe,
      startText: formatMinutesToTime(os),
      endText: formatMinutesToTime(oe),
      periodText: `${formatMinutesToTime(os)} – ${formatMinutesToTime(oe)}`,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// AUDIT HELPERS
// ─────────────────────────────────────────────────────────────────────────────

const OFFICIAL_TIME_AUDIT_ROW_FIELDS = [
  "day",
  "officialTimeIN",
  "officialBreaktimeIN",
  "officialBreaktimeOUT",
  "officialTimeOUT",
  "officialHonorariumTimeIN",
  "officialHonorariumTimeOUT",
  "officialServiceCreditTimeIN",
  "officialServiceCreditTimeOUT",
  "officialOverTimeIN",
  "officialOverTimeOUT",
  "breaktime",
  "status",
  "startDate",
  "endDate",
  "academicYear",
];

function normalizeAuditValue(val) {
  if (val == null) return null;
  const s = String(val).trim();
  return s === "" ? null : s;
}

// #11: Truncation is returned so callers can surface it in API response
function sanitizeOfficialTimeRows(rows, maxRows = 200) {
  const list = Array.isArray(rows) ? rows : [];
  const truncated = list.length > maxRows;
  const records = list.slice(0, maxRows).map((row) => {
    const src = row || {},
      out = {};
    OFFICIAL_TIME_AUDIT_ROW_FIELDS.forEach((key) => {
      out[key] = normalizeAuditValue(src[key]);
    });
    return out;
  });
  return { records, totalRows: list.length, truncated };
}

function buildOfficialTimeAuditDetails(payload = {}) {
  const base = payload || {};
  const { records, totalRows, truncated } = sanitizeOfficialTimeRows(
    base.records,
    200,
  );
  return {
    module: "officialtime",
    source: base.source || "unknown",
    employeeID:
      base.employeeID == null ? null : String(base.employeeID).trim() || null,
    academicYear: normalizeAuditValue(base.academicYear),
    startDate: normalizeAuditValue(base.startDate),
    endDate: normalizeAuditValue(base.endDate),
    lookupEndDate: normalizeAuditValue(base.lookupEndDate),
    notes: normalizeAuditValue(base.notes),
    records,
    totalRows,
    truncated,
    recordedAt: new Date().toISOString(),
  };
}

function normalizeEmployeeList(list) {
  const arr = Array.isArray(list) ? list : [];
  return [
    ...new Set(
      arr.map((v) => String(v == null ? "" : v).trim()).filter((v) => v !== ""),
    ),
  ];
}

function buildOfficialTimeActionAuditDetails(payload = {}) {
  const base = payload || {};
  const affectedEmployeeNumbers = normalizeEmployeeList(
    base.affectedEmployeeNumbers,
  );
  return {
    module: "officialtime",
    source: base.source || "unknown",
    status: base.status || "success",
    employeeID:
      base.employeeID == null ? null : String(base.employeeID).trim() || null,
    affectedEmployeeNumbers,
    affectedCount: affectedEmployeeNumbers.length,
    academicYear: normalizeAuditValue(base.academicYear),
    startDate: normalizeAuditValue(base.startDate),
    endDate: normalizeAuditValue(base.endDate),
    lookupEndDate: normalizeAuditValue(base.lookupEndDate),
    blockCount: Number.isFinite(base.blockCount) ? base.blockCount : null,
    rowCount: Number.isFinite(base.rowCount) ? base.rowCount : null,
    insertedCount: Number.isFinite(base.insertedCount)
      ? base.insertedCount
      : null,
    updatedCount: Number.isFinite(base.updatedCount) ? base.updatedCount : null,
    skippedCount: Number.isFinite(base.skippedCount) ? base.skippedCount : null,
    failedCount: Number.isFinite(base.failedCount) ? base.failedCount : null,
    notes: normalizeAuditValue(base.notes),
    recordedAt: new Date().toISOString(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DATABASE HELPERS
// ─────────────────────────────────────────────────────────────────────────────

// #2 & #8: Filter by status = 'active' only — inactive schedules no longer block uploads
function hasOverlappingRange(conn, employeeID, newStart, newEnd) {
  return new Promise((resolve, reject) => {
    conn.query(
      `SELECT DISTINCT startDate, endDate FROM officialtime
       WHERE employeeID = ? AND status = 'active'
         AND startDate IS NOT NULL AND endDate IS NOT NULL`,
      [employeeID],
      (err, rows) => {
        if (err) return reject(err);
        const newS = new Date(newStart).getTime();
        const newE = new Date(newEnd).getTime();
        for (const row of Array.isArray(rows) ? rows : []) {
          const s = new Date(row.startDate).getTime();
          const e = new Date(row.endDate).getTime();
          if (newS < e && s < newE) return resolve(true);
        }
        resolve(false);
      },
    );
  });
}

// #20: Resolve each employeeID's actual department, so a department-scoped
// upload can detect and name any "foreign" department(s) present in the file.
function getEmployeeDepartmentMap(employeeIDs) {
  return new Promise((resolve, reject) => {
    const ids = [...new Set((employeeIDs || []).map((v) => String(v)))];
    if (!ids.length) return resolve(new Map());
    db.query(
      `SELECT da.employeeNumber AS employeeID, dt.description AS department
       FROM department_assignment da
       INNER JOIN department_table dt ON da.code = dt.code
       WHERE da.employeeNumber IN (${ids.map(() => "?").join(",")})`,
      ids,
      (err, rows) => {
        if (err) return reject(err);
        const map = new Map();
        (rows || []).forEach((r) =>
          map.set(String(r.employeeID), r.department),
        );
        resolve(map);
      },
    );
  });
}

// #25: Resolve each employeeID's actual employment category label
// ("ParentGroup | TypeName"), so a category-scoped upload can detect and
// name any "foreign" employment category(ies) present in the file — mirrors
// getEmployeeDepartmentMap() but against employment_category /
// employment_type_config instead of department_assignment / department_table.
function getEmployeeCategoryMap(employeeIDs) {
  return new Promise((resolve, reject) => {
    const ids = [...new Set((employeeIDs || []).map((v) => String(v)))];
    if (!ids.length) return resolve(new Map());
    db.query(
      `SELECT ec.employeeNumber AS employeeID, etc.id AS categoryId,
              CONCAT(etc.parentGroup, ' | ', etc.typeName) AS categoryLabel
       FROM employment_category ec
       INNER JOIN employment_type_config etc ON etc.id = ec.employmentCategory
       WHERE ec.employeeNumber IN (${ids.map(() => "?").join(",")})`,
      ids,
      (err, rows) => {
        if (err) return reject(err);
        const map = new Map();
        (rows || []).forEach((r) =>
          map.set(String(r.employeeID), {
            categoryId: r.categoryId,
            categoryLabel: r.categoryLabel,
          }),
        );
        resolve(map);
      },
    );
  });
}

// #25: Set of employeeNumbers assigned to a given employment_type_config.id
function getCategoryEmployeeIDs(employmentCategoryId) {
  return new Promise((resolve, reject) => {
    if (!employmentCategoryId) return resolve(null); // null = no restriction
    db.query(
      `SELECT employeeNumber AS employeeID FROM employment_category WHERE employmentCategory = ?`,
      [employmentCategoryId],
      (err, rows) => {
        if (err) return reject(err);
        resolve(new Set((rows || []).map((r) => String(r.employeeID))));
      },
    );
  });
}

// #25: Resolve a single employment_type_config.id to its display label,
// used in upload validation messages ("employment category 'X' not found", etc.)
function getEmploymentCategoryLabel(employmentCategoryId) {
  return new Promise((resolve, reject) => {
    if (!employmentCategoryId) return resolve(null);
    db.query(
      `SELECT id, parentGroup, typeName FROM employment_type_config WHERE id = ? LIMIT 1`,
      [employmentCategoryId],
      (err, rows) => {
        if (err) return reject(err);
        if (!rows || !rows.length) return resolve(null);
        resolve(`${rows[0].parentGroup} | ${rows[0].typeName}`);
      },
    );
  });
}

// #21: Find any currently-active schedule(s) for a set of employees, so
// uploads can warn "this will deactivate an existing schedule" up front.
function getActiveSchedulesForEmployees(employeeIDs) {
  return new Promise((resolve, reject) => {
    const ids = [...new Set((employeeIDs || []).map((v) => String(v)))];
    if (!ids.length) return resolve(new Map());
    db.query(
      `SELECT DISTINCT employeeID, startDate, endDate FROM officialtime
       WHERE status = 'active' AND employeeID IN (${ids.map(() => "?").join(",")})`,
      ids,
      (err, rows) => {
        if (err) return reject(err);
        const map = new Map();
        (rows || []).forEach((r) => {
          const key = String(r.employeeID);
          if (!map.has(key)) map.set(key, []);
          map.get(key).push({
            startDate: toDateOnlyString(r.startDate),
            endDate: toDateOnlyString(r.endDate),
          });
        });
        resolve(map);
      },
    );
  });
}

// ── Upload name check ────────────────────────────────────────────────────────
// The Excel "Name" column is display-only (rows match by employeeID), so a wrong
// ID would silently load a schedule onto someone else. Validate compares it with
// the system record and returns the mismatches for the user to double-check.
const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);
const nameTokens = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !NAME_SUFFIXES.has(t));

/** Order / middle name / initials / punctuation tolerant: last name + first given name must appear. */
function fileNameMatchesPerson(fileName, person) {
  const file = nameTokens(fileName);
  const fileSet = new Set(file);
  const fileJoined = file.join("");
  const has = (tokens) =>
    tokens.every((t) => fileSet.has(t)) || fileJoined.includes(tokens.join(""));
  const last = nameTokens(person.lastName);
  const first = nameTokens(person.firstName);
  const lastOk = !last.length || has(last);
  const firstOk = !first.length || fileSet.has(first[0]) || fileJoined.includes(first.join(""));
  return lastOk && firstOk;
}

const personDisplayName = (p) =>
  [p.firstName, p.middleName, p.lastName, p.nameExtension]
    .map((v) => String(v || "").trim())
    .filter(Boolean)
    .join(" ");

/**
 * [{ employeeID, fileName, systemName, kind }] where kind is
 *  - "name_mismatch": the file's Name is not the name on record for that ID
 *  - "not_found":     no employee record for that ID
 *  - "no_name":       the employee has no name on record, so the file cannot be confirmed
 * Never throws — a failed lookup returns [] so validation itself is unaffected.
 */
async function findUploadNameDiscrepancies(scheduleList) {
  const fileNameById = new Map();
  (scheduleList || []).forEach((s) => {
    const id = String(s.employeeID || "").trim();
    if (id && !fileNameById.has(id)) fileNameById.set(id, s.employeeName || null);
    else if (id && !fileNameById.get(id) && s.employeeName) fileNameById.set(id, s.employeeName);
  });
  const ids = [...fileNameById.keys()];
  if (!ids.length) return [];
  const ph = ids.map(() => "?").join(",");
  try {
    const [[people], [users]] = await Promise.all([
      db.promise().query(
        `SELECT agencyEmployeeNum AS id, firstName, middleName, lastName, nameExtension
         FROM person_table WHERE agencyEmployeeNum IN (${ph})`,
        ids,
      ),
      db.promise().query(`SELECT employeeNumber AS id FROM users WHERE employeeNumber IN (${ph})`, ids),
    ]);
    const personById = new Map((people || []).map((p) => [String(p.id), p]));
    const userIds = new Set((users || []).map((u) => String(u.id)));

    const out = [];
    ids.forEach((id) => {
      const fileName = fileNameById.get(id);
      const person = personById.get(id);
      if (!person && !userIds.has(id)) {
        out.push({ employeeID: id, fileName, systemName: null, kind: "not_found" });
        return;
      }
      const hasName = person && (String(person.firstName || "").trim() || String(person.lastName || "").trim());
      if (!hasName) {
        out.push({ employeeID: id, fileName, systemName: null, kind: "no_name" });
        return;
      }
      if (fileName && !fileNameMatchesPerson(fileName, person)) {
        out.push({ employeeID: id, fileName, systemName: personDisplayName(person), kind: "name_mismatch" });
      }
    });
    return out;
  } catch (e) {
    console.error("Upload name check failed:", e.message);
    return [];
  }
}

// #1 & #3: Transaction helpers
function beginTransaction(conn) {
  return new Promise((resolve, reject) =>
    conn.beginTransaction((err) => (err ? reject(err) : resolve())),
  );
}
function commitTransaction(conn) {
  return new Promise((resolve, reject) =>
    conn.commit((err) => (err ? reject(err) : resolve())),
  );
}
function rollbackTransaction(conn) {
  return new Promise((resolve) => {
    if (!conn || typeof conn.rollback !== "function") {
      console.error("[officialtime] Invalid connection for rollback");
      return resolve();
    }
    conn.rollback(() => resolve());
  });
}
function queryAsync(conn, sql, params) {
  return new Promise((resolve, reject) =>
    conn.query(sql, params, (err, result) =>
      err ? reject(err) : resolve(result),
    ),
  );
}
function getConnectionAsync(pool) {
  return new Promise((resolve, reject) => {
    pool.getConnection((err, connection) => {
      if (err) return reject(err);
      resolve(connection);
    });
  });
}
function releaseConnection(conn) {
  if (conn && typeof conn.release === "function") conn.release();
}

// ─────────────────────────────────────────────────────────────────────────────
// EXCEL FIELD RESOLVER
// ─────────────────────────────────────────────────────────────────────────────

function getField(r, dbField, aliases = []) {
  const dbLower = dbField.toLowerCase();
  if (r[dbLower] != null) return r[dbLower];
  for (const alias of aliases) {
    if (r[alias] != null) return r[alias];
  }
  return null;
}

function normaliseRow(row) {
  const out = {};
  for (const key in row) {
    const cleanKey = String(key)
      .replace(/\u00A0/g, "")
      .trim()
      .toLowerCase();
    out[cleanKey] = row[key];
  }
  return out;
}

// #7: Duplicate day detection helper
function hasDuplicateDay(rows) {
  const seen = new Set();
  for (const r of rows) {
    const d = (r.day || "").trim().toLowerCase();
    if (seen.has(d)) return r.day;
    seen.add(d);
  }
  return null;
}

// TIME_FIELDS for validation
const TIME_FIELDS = [
  "officialTimeIN",
  "officialBreaktimeIN",
  "officialBreaktimeOUT",
  "officialTimeOUT",
  "officialHonorariumTimeIN",
  "officialHonorariumTimeOUT",
  "officialServiceCreditTimeIN",
  "officialServiceCreditTimeOUT",
  "officialOverTimeIN",
  "officialOverTimeOUT",
];

// ─────────────────────────────────────────────────────────────────────────────
// #17: Safe workbook reader — always uses cellDates:true to let xlsx handle
//      the Lotus 1900 leap-year bug internally, eliminating the off-by-one.
// ─────────────────────────────────────────────────────────────────────────────
function readWorkbookSheet(filePath) {
  const workbook = xlsx.readFile(filePath, {
    cellDates: true, // parse date serials → JS Date objects (Lotus-bug-safe)
    dateNF: "yyyy-mm-dd", // format Date cells as YYYY-MM-DD strings in output
  });
  return xlsx.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], {
    defval: null,
    raw: false, // use formatted strings; Date cells become "YYYY-MM-DD" via dateNF
  });
}

/**
 * Parse all rows from the cleaned sheet into schedule groups.
 * Returns { groups, skippedRows, timeErrors }
 *
 * IMPORTANT: Matching/grouping is done ENTIRELY by employeeID (employeeNumber).
 * The optional "Name" column (see nameFromFile below) is carried through
 * purely for display in the validate-preview UI and is never used to look
 * up, match, or validate anything against the system.
 */
function parseSheetIntoGroups(cleanedSheet) {
  const groupKey = (empId, from, to) => `${String(empId)}|${from}|${to}`;
  const groups = new Map();
  const skippedRows = []; // #13
  const timeErrors = []; // #10

  cleanedSheet.forEach((r, rowIndex) => {
    const excelRow = rowIndex + 2; // 1-based + header row

    // Matching key: employeeID / employeeNumber. This is the ONLY field used
    // to identify the employee anywhere in this pipeline (grouping, DB
    // overlap checks, Department/Employment Category resolution, etc).
    const employeeID = getField(r, "employeeID", [
      "employeenumber",
      "employee number",
      "employee_id",
    ]);
    const day = getField(r, "day", ["weekday"]);

    // [NEW] Optional "Name" column — display-only. Never validated or
    // matched against system records; the system always resolves the real
    // employee name/department/employment category by employeeID. This is
    // included purely so uploaders/reviewers can eyeball whose row is whose
    // in the validate-preview table instead of only seeing employeeID.
    const nameFromFile = getField(r, "name", [
      "employee name",
      "employeename",
      "full name",
      "fullname",
    ]);

    // #13: Collect skipped rows with specific reasons
    if (!employeeID) {
      skippedRows.push({ row: excelRow, reason: "Missing employeeID" });
      return;
    }
    if (!day) {
      skippedRows.push({ row: excelRow, employeeID, reason: "Missing day" });
      return;
    }

    const effectiveFrom = normDate(
      getField(r, "startDate", [
        "effective_from",
        "effective from",
        "start date",
      ]),
    );
    const effectiveUntil = normDate(
      getField(r, "endDate", [
        "effective_until",
        "effective until",
        "end date",
      ]),
    );

    if (!effectiveFrom) {
      skippedRows.push({
        row: excelRow,
        employeeID,
        day,
        reason: "Missing or invalid startDate",
      });
      return;
    }
    if (!effectiveUntil) {
      skippedRows.push({
        row: excelRow,
        employeeID,
        day,
        reason: "Missing or invalid endDate",
      });
      return;
    }
    if (effectiveFrom > effectiveUntil) {
      skippedRows.push({
        row: excelRow,
        employeeID,
        day,
        reason: `startDate (${effectiveFrom}) is after endDate (${effectiveUntil})`,
      });
      return;
    }

    // #10: Validate all time fields
    const resolvedTimes = {};
    let rowHasTimeError = false;
    for (const field of TIME_FIELDS) {
      const rawVal = getField(r, field, []);
      const result = validateAndNormaliseTime(rawVal, field);
      if (!result.valid) {
        timeErrors.push({
          row: excelRow,
          employeeID,
          day,
          field,
          reason: result.reason,
        });
        rowHasTimeError = true;
      } else {
        resolvedTimes[field] = result.value;
      }
    }
    if (rowHasTimeError) return; // skip row if any time field is invalid

    // #6: Validate breaktime
    const rawBreaktime = getField(r, "breaktime", ["break time"]);
    const breaktimeResult = validateBreaktime(rawBreaktime);
    if (!breaktimeResult.valid) {
      timeErrors.push({
        row: excelRow,
        employeeID,
        day,
        field: "breaktime",
        reason: breaktimeResult.reason,
      });
      return;
    }

    // Status from file (stored for audit reference only — always inserted as 'active')
    const statusFromFile = getField(r, "status", []) || null;

    const key = groupKey(employeeID, effectiveFrom, effectiveUntil);
    if (!groups.has(key)) {
      // #14: Auto-format academicYear server-side
      const academicYearVal = (() => {
        const ayRaw = getField(r, "academicYear", ["academic year"]);
        const semRaw = getField(r, "semester", []);
        const yrRaw = getField(r, "year", []);
        const ay =
          ayRaw != null && String(ayRaw).trim() !== ""
            ? autoFormatAcademicYear(String(ayRaw).trim())
            : null;
        const sem =
          semRaw != null && String(semRaw).trim() !== ""
            ? String(semRaw).trim()
            : "";
        if (ay && sem) return `${ay} ${sem}`.trim();
        if (ay) return ay;
        if (yrRaw != null && String(yrRaw).trim() !== "") {
          const y = Number(String(yrRaw).trim());
          if (Number.isFinite(y))
            return sem ? `${y}-${y + 1} ${sem}`.trim() : `${y}-${y + 1}`;
        }
        return sem || null;
      })();

      groups.set(key, {
        employeeID,
        startDate: effectiveFrom,
        endDate: effectiveUntil,
        academicYear: academicYearVal,
        // [NEW] Display-only name pulled from the Excel "Name" column (if
        // present). Never used for validation/matching — only for showing
        // a readable label next to employeeID in the validate-preview UI.
        // The employee's actual name/department/employment category always
        // comes from the system, resolved by employeeID.
        employeeName:
          nameFromFile != null && String(nameFromFile).trim() !== ""
            ? String(nameFromFile).trim()
            : null,
        rows: [],
      });
    }

    groups.get(key).rows.push({
      day,
      ...resolvedTimes,
      breaktime: breaktimeResult.value,
      _statusFromFile: statusFromFile,
    });
  });

  return { groups, skippedRows, timeErrors };
}

// ─────────────────────────────────────────────────────────────────────────────
// SHARED VALIDATION LOGIC (used by every upload route — single, department, category)
// ─────────────────────────────────────────────────────────────────────────────

async function getEmployeeName(employeeID) {
  const rows = await queryAsync(
    db,
    "SELECT firstName, middleName, lastName, nameExtension FROM person_table WHERE agencyEmployeeNum = ? LIMIT 1",
    [employeeID],
  );
  if (!rows || !rows.length) return null;
  const r = rows[0];
  return (
    `${r.firstName || ""} ${r.middleName || ""} ${r.lastName || ""} ${r.nameExtension || ""}`
      .replace(/\s+/g, " ")
      .trim() || null
  );
}

async function validateScheduleList(scheduleList) {
  const errors = [];

  // Time segment overlaps
  for (const s of scheduleList) {
    // #7: Duplicate day check
    const dupDay = hasDuplicateDay(s.rows);
    if (dupDay) {
      const name = await getEmployeeName(s.employeeID);
      errors.push({
        type: "duplicate_day",
        employeeID: s.employeeID,
        day: dupDay,
        message: `Duplicate day "${dupDay}" found for employee ${s.employeeID}${name ? ` (${name})` : ""} in range ${s.startDate} to ${s.endDate}.`,
      });
      continue;
    }

    for (const row of s.rows) {
      const segments = getSegmentsForDayRow(row);
      const overlap = findOverlapInSegments(segments);
      if (overlap) {
        errors.push({
          type: "time_overlap",
          employeeID: s.employeeID,
          day: row.day,
          message: formatTimeOverlapMessage({
            day: row.day,
            employeeID: s.employeeID,
            segA: overlap.a,
            segB: overlap.b,
          }),
          overlap: buildTimeOverlapPayload({
            day: row.day,
            employeeID: s.employeeID,
            segA: overlap.a,
            segB: overlap.b,
          }),
        });
      }
    }
  }

  // Within-file date range overlap
  const rangesOverlap = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;
  const uniqueEmpIds = [
    ...new Set(scheduleList.map((s) => String(s.employeeID))),
  ];
  for (const empId of uniqueEmpIds) {
    const list = scheduleList.filter((s) => String(s.employeeID) === empId);
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        if (
          rangesOverlap(
            list[i].startDate,
            list[i].endDate,
            list[j].startDate,
            list[j].endDate,
          )
        )
          errors.push({
            type: "date_overlap_in_file",
            employeeID: empId,
            message: `Overlapping schedule in file for employee ${empId}: ${list[i].startDate}–${list[i].endDate} overlaps ${list[j].startDate}–${list[j].endDate}.`,
          });
  }

  // #2 & #8: DB date range overlap — active schedules only
  for (const s of scheduleList) {
    const overlaps = await hasOverlappingRange(
      db,
      s.employeeID,
      s.startDate,
      s.endDate,
    );
    if (overlaps)
      errors.push({
        type: "date_overlap_db",
        employeeID: s.employeeID,
        message: `Upload would overlap an existing active schedule for employee ${s.employeeID} (${s.startDate}–${s.endDate}). Please use a different date range or deactivate the existing schedule first.`,
      });
  }

  return errors;
}

// ─────────────────────────────────────────────────────────────────────────────
// FILE CLEANUP HELPER — #12: always deletes temp file
// ─────────────────────────────────────────────────────────────────────────────

function safeUnlink(filePath) {
  if (!filePath) return;
  fs.unlink(filePath, (err) => {
    if (err && err.code !== "ENOENT")
      console.error("[officialtime] Failed to delete temp file:", err.message);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// SCHOOL YEAR ACTIVATOR (stubs)
// ─────────────────────────────────────────────────────────────────────────────

router.get("/officialtime/school-year/:empId", authenticateToken, (req, res) =>
  res.status(200).json(null),
);
router.post("/officialtime/school-year", authenticateToken, (req, res) =>
  res.status(200).json({ message: "OK" }),
);

// ─────────────────────────────────────────────────────────────────────────────
// POST batch official time lookup (DTR batch print — avoids N+1 per employee)
// ─────────────────────────────────────────────────────────────────────────────

const OFFICIAL_TIME_BATCH_CHUNK = 250;

router.post("/officialtimetable/batch", authenticateToken, requireEmployeeAccess((req) => req.body?.employeeNumbers), (req, res) => {
  const { employeeNumbers, startDate, endDate } = req.body || {};
  const ids = Array.isArray(employeeNumbers)
    ? [...new Set(employeeNumbers.map((n) => String(n).trim()).filter(Boolean))]
    : [];

  if (!ids.length) {
    return res.json({ byEmployee: {} });
  }

  const periodStart = startDate ? String(startDate).slice(0, 10) : null;
  const periodEnd = endDate ? String(endDate).slice(0, 10) : null;

  const byEmployee = {};
  ids.forEach((id) => {
    byEmployee[id] = [];
  });

  const chunks = [];
  for (let i = 0; i < ids.length; i += OFFICIAL_TIME_BATCH_CHUNK) {
    chunks.push(ids.slice(i, i + OFFICIAL_TIME_BATCH_CHUNK));
  }

  const runChunk = (chunk) =>
    new Promise((resolve, reject) => {
      const placeholders = chunk.map(() => "?").join(",");
      let sql = `SELECT * FROM officialtime WHERE employeeID IN (${placeholders})`;
      const params = [...chunk];
      if (periodStart && periodEnd) {
        sql += " AND startDate <= ? AND endDate >= ?";
        params.push(periodEnd, periodStart);
      }
      sql += " ORDER BY employeeID, startDate, endDate, id";

      db.query(sql, params, (err, results) => {
        if (err) return reject(err);
        (results || []).forEach((row) => {
          const emp = String(row.employeeID).trim();
          if (!byEmployee[emp]) byEmployee[emp] = [];
          byEmployee[emp].push({
            ...row,
            startDate: toDateOnlyString(row.startDate),
            endDate: toDateOnlyString(row.endDate),
          });
        });
        resolve();
      });
    });

  Promise.all(chunks.map(runChunk))
    .then(() => {
      const skipAudit =
        req.body?.skipAudit === true ||
        req.body?.skipAudit === "1" ||
        req.body?.skipAudit === "true";
      if (!skipAudit) {
        try {
          logAudit(
            req.user,
            "View",
            "Official Time",
            null,
            `batch:${ids.length}`,
            buildOfficialTimeActionAuditDetails({
              source: "view-db-batch",
              employeeID: ids[0],
              affectedEmployeeNumbers: ids.slice(0, 50),
              startDate: periodStart,
              endDate: periodEnd,
              rowCount: Object.values(byEmployee).reduce(
                (n, rows) => n + rows.length,
                0,
              ),
            }),
          );
        } catch (e) {
          console.error("Audit log error:", e);
        }
      }
      res.json({ byEmployee });
    })
    .catch((err) => res.status(500).json({ error: err.message }));
});

// ─────────────────────────────────────────────────────────────────────────────
// GET official time table by employeeID
// [READ-ONLY — no supervisor-active guard. Left intentionally accessible so
// that a supervisor whose assignment has expired can still VIEW schedules
// for employees in their former department, per product requirement.]
// ─────────────────────────────────────────────────────────────────────────────

router.get("/officialtimetable/:employeeID", authenticateToken, requireEmployeeAccess((req) => req.params.employeeID), (req, res) => {
  const { employeeID } = req.params;
  const { date, startDate, endDate } = req.query;

  let sql = "SELECT * FROM officialtime WHERE employeeID = ?";
  const params = [employeeID];
  if (date) {
    sql += " AND ? BETWEEN startDate AND endDate";
    params.push(date);
  } else if (startDate && endDate) {
    sql += " AND startDate = ? AND endDate = ?";
    params.push(startDate, endDate);
  }
  sql += " ORDER BY startDate, endDate, id";

  db.query(sql, params, (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    const out = (results || []).map((row) => ({
      ...row,
      startDate: toDateOnlyString(row.startDate),
      endDate: toDateOnlyString(row.endDate),
    }));
    const skipAudit =
      req.query.skipAudit === "1" ||
      req.query.skipAudit === "true" ||
      req.query.audit === "0";
    if (!skipAudit) {
      try {
        logAudit(
          req.user,
          "View",
          "Official Time",
          null,
          employeeID,
          buildOfficialTimeActionAuditDetails({
            source: "view-db",
            employeeID,
            affectedEmployeeNumbers: [employeeID],
            startDate: startDate || date || null,
            endDate: endDate || date || null,
            rowCount: out.length,
          }),
        );
      } catch (e) {
        console.error("Audit log error:", e);
      }
    }
    res.json(out);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST official time table (insert new schedule version)
// #1: Wrapped in DB transaction
// #28 [NEW]: Now requires an ACTIVE supervisor assignment. Previously this
// route had no assignment-status check at all, so a supervisor whose window
// had expired could still create schedules by calling the API directly even
// though the frontend hides the "Create Schedule" button once expired. This
// brings write-time enforcement in line with the Excel-upload routes.
// ─────────────────────────────────────────────────────────────────────────────

router.post("/officialtimetable", authenticateToken, async (req, res) => {
  // [NEW #28] Block if the caller's supervisor_assignment window isn't
  // currently active. ensureActiveSupervisorAssignment() sends the 403
  // response itself (with a clear expired/not-started/no-assignment
  // message) when blocked.
  const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
  if (!supervisorStatus) return;

  const { employeeID, academicYear, startDate, endDate, status, records, saveSupervisorHistory } =
    req.body || {};

  if (!employeeID)
    return res.status(400).json({ message: "employeeID is required." });
  if (
    !(await assertEmployeesInSupervisorScope(res, supervisorStatus, [
      employeeID,
    ]))
  )
    return;
  if (!startDate || !endDate)
    return res
      .status(400)
      .json({ message: "startDate and endDate are required." });
  if (new Date(startDate) > new Date(endDate))
    return res
      .status(400)
      .json({ message: "startDate must be on or before endDate." });
  if (!records || !Array.isArray(records) || !records.length)
    return res.status(400).json({ message: "No records to insert." });

  // #2: Active-only overlap check
  try {
    const overlaps = await hasOverlappingRange(
      db,
      employeeID,
      startDate,
      endDate,
    );
    if (overlaps)
      return res.status(409).json({
        message: `This date range (${startDate}–${endDate}) overlaps an existing active schedule for employee ${employeeID}. Choose different dates.`,
      });
  } catch (err) {
    return res
      .status(500)
      .json({ error: "Overlap check failed: " + err.message });
  }

  // #14: Auto-format academicYear
  const academicYearVal = academicYear
    ? autoFormatAcademicYear(String(academicYear).trim())
    : null;

  const values = records.map((r) => [
    employeeID,
    academicYearVal,
    startDate,
    endDate,
    r.day ?? null,
    r.officialTimeIN ?? null,
    r.officialBreaktimeIN ?? null,
    r.officialBreaktimeOUT ?? null,
    r.officialTimeOUT ?? null,
    r.officialHonorariumTimeIN ?? null,
    r.officialHonorariumTimeOUT ?? null,
    r.officialServiceCreditTimeIN ?? null,
    r.officialServiceCreditTimeOUT ?? null,
    r.officialOverTimeIN ?? null,
    r.officialOverTimeOUT ?? null,
    "active",
    r.breaktime ?? null,
  ]);

  // Audit "before": the schedule this save replaces (it is set inactive below)
  const previousSchedule = await fetchScheduleRows(employeeID);

  let conn;
  // #1: Transaction
  try {
    conn = await getConnectionAsync(db);
    await beginTransaction(conn);
    await queryAsync(
      conn,
      "UPDATE officialtime SET status = 'inactive' WHERE employeeID = ?",
      [employeeID],
    );
    const result = await queryAsync(
      conn,
      `
      INSERT INTO officialtime (
        employeeID, academicYear, startDate, endDate, day,
        officialTimeIN, officialBreaktimeIN, officialBreaktimeOUT, officialTimeOUT,
        officialHonorariumTimeIN, officialHonorariumTimeOUT,
        officialServiceCreditTimeIN, officialServiceCreditTimeOUT,
        officialOverTimeIN, officialOverTimeOUT, status, breaktime
      ) VALUES ?`,
      [values],
    );
    await commitTransaction(conn);

    try {
      const prev = previousSchedule[0];
      logAudit(req.user, "Saved official time schedule", "Official Time", null, employeeID, {
        operation: previousSchedule.length ? "update" : "create",
        period_start: normDate(startDate),
        period_end: normDate(endDate),
        academic_year: academicYearVal,
        changes: scheduleAuditChanges(previousSchedule, records, {
          before: prev ? { startDate: normDate(prev.startDate), endDate: normDate(prev.endDate) } : null,
          after: { startDate: normDate(startDate), endDate: normDate(endDate) },
        }),
      });
    } catch (e) {
      console.error("Audit log error:", e);
    }

    if (saveSupervisorHistory === true) {
      try {
        await saveSupervisorOfficialTimeSnapshot({
          user: req.user,
          employeeID,
          startDate: normDate(startDate),
          endDate: normDate(endDate),
        });
      } catch (historyErr) {
        console.error("Error saving supervisor official-time snapshot:", historyErr);
      }
    }

    let autoAttendance = { inserted: 0, skipped: 0, errors: [] };
    try {
      autoAttendance = await fillExemptAttendance({
        startDate: normDate(startDate),
        endDate: normDate(endDate),
        employeeIDs: [employeeID],
      });
    } catch (autoErr) {
      autoAttendance.errors = [
        `Auto-attendance trigger failed: ${autoErr.message}`,
      ];
    }

    res.json({
      message: "Official time records saved successfully",
      inserted: result.affectedRows,
      autoAttendance: {
        inserted: autoAttendance.inserted,
        skipped: autoAttendance.skipped,
      },
      warnings: autoAttendance.errors.length
        ? autoAttendance.errors
        : undefined,
    });
    notifyAttendanceChanged("official-time-updated", {
      scope: "officialtime",
      personID: employeeID,
      startDate: normDate(startDate),
      endDate: normDate(endDate),
    });
  } catch (err) {
    await rollbackTransaction(conn);
    console.error("Error creating schedule version:", err);
    if (
      err.code === "ER_DUP_ENTRY" ||
      (err.message && err.message.includes("Duplicate"))
    )
      return res.status(409).json({
        message: "A schedule already exists for this employee and day.",
      });
    res.status(500).json({ error: err.message || "Database error" });
  } finally {
    releaseConnection(conn);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// EXCEL UPLOAD — VALIDATE FIRST (single-employee / unrestricted upload)
// ─────────────────────────────────────────────────────────────────────────────

router.post(
  "/upload-excel-faculty-official-time/validate",
  authenticateToken,
  upload.single("file"),
  async (req, res) => {
    if (!req.file)
      return res.status(400).json({ message: "No file uploaded." });
    const filePath = req.file.path;

    const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
if (!supervisorStatus) { safeUnlink(filePath); return; }

    try {
      if (req.file.size > MAX_UPLOAD_BYTES)
        return res.status(400).json({
          message: `File too large. Maximum allowed size is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
        });

      const sheet = readWorkbookSheet(filePath);

      if (!sheet.length)
        return res.status(400).json({ message: "Excel file is empty." });

      const cleanedSheet = sheet.map(normaliseRow);
      const { groups, skippedRows, timeErrors } =
        parseSheetIntoGroups(cleanedSheet);

      if (timeErrors.length > 0)
        return res.status(400).json({
          message: `Invalid time format(s) found in Excel.`,
          timeErrors,
        });

      const scheduleList = Array.from(groups.values()).filter(
        (g) => g.rows.length > 0,
      );

      if (scheduleList.length === 0)
        return res.status(400).json({
          message:
            "No valid schedule blocks found. Ensure each row has employeeID, day, startDate, and endDate.",
          skippedRows,
        });

      if (
        !(await assertEmployeesInSupervisorScope(
          res,
          supervisorStatus,
          scheduleList.map((s) => s.employeeID),
        ))
      )
        return;

      const validationErrors = await validateScheduleList(scheduleList);
      if (validationErrors.length > 0) {
        const first = validationErrors[0];
        return res.status(400).json({
          message: first.message,
          overlap: first.overlap || null,
          allErrors: validationErrors,
        });
      }

      const statusWarnings = scheduleList.flatMap((s) =>
        s.rows
          .filter(
            (r) =>
              r._statusFromFile &&
              String(r._statusFromFile).toLowerCase() !== "active",
          )
          .map(
            (r) =>
              `Row for employee ${s.employeeID} day ${r.day} had status="${r._statusFromFile}" in Excel — will be inserted as "active".`,
          ),
      );

      const existingScheduleMap = await getActiveSchedulesForEmployees(
        scheduleList.map((s) => s.employeeID),
      );
      const existingScheduleWarnings = [];
      for (const s of scheduleList) {
        const existing = existingScheduleMap.get(String(s.employeeID)) || [];
        for (const ex of existing) {
          existingScheduleWarnings.push(
            `Employee ${s.employeeID} already has an active schedule (${ex.startDate} – ${ex.endDate}) that will be set to Inactive once this upload is confirmed.`,
          );
        }
      }

      return res.json({
        message: "Validation passed. No overlaps detected.",
        schedules: scheduleList.map((s) => ({
          employeeID: s.employeeID,
          // [NEW] Display-only, from the Excel "Name" column if present.
          name: s.employeeName || null,
          academicYear: s.academicYear,
          startDate: s.startDate,
          endDate: s.endDate,
          rows: s.rows.length,
        })),
        // Excel Name vs. the record for that employee ID (see findUploadNameDiscrepancies)
        discrepancies: await findUploadNameDiscrepancies(scheduleList),
        warnings: [
          ...skippedRows.map((r) => `Row ${r.row} skipped: ${r.reason}`),
          ...existingScheduleWarnings,
          ...statusWarnings,
        ],
      });
    } catch (error) {
      console.error("Error validating Excel file:", error);
      return res.status(500).json({
        message: "Error validating Excel file.",
        detail: error.message,
      });
    } finally {
      safeUnlink(filePath); // #12
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// EXCEL UPLOAD — ACTUAL INSERT (single-employee / unrestricted upload)
// ─────────────────────────────────────────────────────────────────────────────

router.post(
  "/upload-excel-faculty-official-time",
  authenticateToken,
  upload.single("file"),
  async (req, res) => {
    if (!req.file)
      return res.status(400).json({ message: "No file uploaded." });
    const filePath = req.file.path;
  const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
if (!supervisorStatus) { safeUnlink(filePath); return; }
    try {
      if (req.file.size > MAX_UPLOAD_BYTES)
        return res.status(400).json({
          message: `File too large. Maximum allowed size is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
        });

      const sheet = readWorkbookSheet(filePath);

      if (!sheet.length)
        return res.status(400).json({ message: "Excel file is empty." });

      const cleanedSheet = sheet.map(normaliseRow);
      const { groups, skippedRows, timeErrors } =
        parseSheetIntoGroups(cleanedSheet);

      if (timeErrors.length > 0)
        return res.status(400).json({
          message: "Invalid time format(s) found in Excel.",
          timeErrors,
        });

      const scheduleList = Array.from(groups.values()).filter(
        (g) => g.rows.length > 0,
      );
      if (scheduleList.length === 0)
        return res
          .status(400)
          .json({ message: "No valid schedule blocks found.", skippedRows });

      if (
        !(await assertEmployeesInSupervisorScope(
          res,
          supervisorStatus,
          scheduleList.map((s) => s.employeeID),
        ))
      )
        return;

      const validationErrors = await validateScheduleList(scheduleList);
      if (validationErrors.length > 0) {
        const first = validationErrors[0];
        return res.status(400).json({
          message: first.message,
          overlap: first.overlap || null,
          allErrors: validationErrors,
        });
      }

      const existingScheduleMap = await getActiveSchedulesForEmployees(
        scheduleList.map((s) => s.employeeID),
      );
      const existingScheduleWarnings = [];
      for (const s of scheduleList) {
        const existing = existingScheduleMap.get(String(s.employeeID)) || [];
        for (const ex of existing) {
          existingScheduleWarnings.push(
            `Employee ${s.employeeID}: existing active schedule (${ex.startDate} – ${ex.endDate}) was set to Inactive by this upload.`,
          );
        }
      }

      let insertedCount = 0;
      let autoAttendanceInserted = 0;
      let autoAttendanceSkipped = 0;
      const processedRecords = [];
      const insertWarnings = [...existingScheduleWarnings];

      for (const s of scheduleList) {
        let conn;
        try {
          conn = await getConnectionAsync(db);
          await beginTransaction(conn);

          await queryAsync(
            conn,
            "UPDATE officialtime SET status = 'inactive' WHERE employeeID = ?",
            [s.employeeID],
          );

          const values = s.rows.map((row) => [
            s.employeeID,
            s.academicYear,
            s.startDate,
            s.endDate,
            row.day ?? null,
            row.officialTimeIN ?? null,
            row.officialBreaktimeIN ?? null,
            row.officialBreaktimeOUT ?? null,
            row.officialTimeOUT ?? null,
            row.officialHonorariumTimeIN ?? null,
            row.officialHonorariumTimeOUT ?? null,
            row.officialServiceCreditTimeIN ?? null,
            row.officialServiceCreditTimeOUT ?? null,
            row.officialOverTimeIN ?? null,
            row.officialOverTimeOUT ?? null,
            "active",
            row.breaktime ?? null,
          ]);

          const result = await queryAsync(
            conn,
            `
          INSERT INTO officialtime (
            employeeID, academicYear, startDate, endDate, day,
            officialTimeIN, officialBreaktimeIN, officialBreaktimeOUT, officialTimeOUT,
            officialHonorariumTimeIN, officialHonorariumTimeOUT,
            officialServiceCreditTimeIN, officialServiceCreditTimeOUT,
            officialOverTimeIN, officialOverTimeOUT, status, breaktime
          ) VALUES ?`,
            [values],
          );

          await commitTransaction(conn);

          insertedCount += result.affectedRows || 0;

          // [NEW] Save a supervisor officialtime_history snapshot for this
          // block, so Excel-uploaded schedules show up in "Past Periods" /
          // "Employees Changed" the same way manual create/edit does.
          try {
            await saveSupervisorOfficialTimeSnapshot({
              user: req.user,
              employeeID: s.employeeID,
              startDate: s.startDate,
              endDate: s.endDate,
            });
          } catch (histErr) {
            console.error(
              `[officialtime] History snapshot failed for ${s.employeeID}:`,
              histErr.message,
            );
            insertWarnings.push(
              `Employee ${s.employeeID}: history snapshot not saved (${histErr.message}).`,
            );
          }

          try {
            const autoResult = await fillExemptAttendance({
              startDate: normDate(s.startDate),
              endDate: normDate(s.endDate),
              employeeIDs: [s.employeeID],
            });
            autoAttendanceInserted += autoResult.inserted;
            autoAttendanceSkipped += autoResult.skipped;
            if (autoResult.errors.length > 0)
              insertWarnings.push(...autoResult.errors);
          } catch (autoErr) {
            insertWarnings.push(
              `Employee ${s.employeeID}: Auto-attendance trigger failed. Reason: ${autoErr.message}`,
            );
          }

          for (const row of s.rows) {
            if (
              row._statusFromFile &&
              String(row._statusFromFile).toLowerCase() !== "active"
            )
              insertWarnings.push(
                `Employee ${s.employeeID} day ${row.day}: Excel status "${row._statusFromFile}" ignored — inserted as "active".`,
              );

            processedRecords.push({
              employeeID: s.employeeID,
              academicYear: s.academicYear,
              startDate: s.startDate,
              endDate: s.endDate,
              day: row.day,
              status: "active",
              officialTimeIN: row.officialTimeIN,
              officialBreaktimeIN: row.officialBreaktimeIN,
              officialBreaktimeOUT: row.officialBreaktimeOUT,
              officialTimeOUT: row.officialTimeOUT,
              officialHonorariumTimeIN: row.officialHonorariumTimeIN,
              officialHonorariumTimeOUT: row.officialHonorariumTimeOUT,
              officialServiceCreditTimeIN: row.officialServiceCreditTimeIN,
              officialServiceCreditTimeOUT: row.officialServiceCreditTimeOUT,
              officialOverTimeIN: row.officialOverTimeIN,
              officialOverTimeOUT: row.officialOverTimeOUT,
              breaktime: row.breaktime,
            });
          }
        } catch (empErr) {
          await rollbackTransaction(conn);
          console.error(
            `[officialtime] Upload failed for employee ${s.employeeID}:`,
            empErr.message,
          );
          insertWarnings.push(
            `Employee ${s.employeeID}: Insert failed and was rolled back — existing schedule remains active. Reason: ${empErr.message}`,
          );
        } finally {
          releaseConnection(conn);
        }
      }

      if (!insertedCount)
        return res.status(400).json({
          message: "Upload parsed successfully but no records were inserted.",
          warnings: insertWarnings,
          skippedRows,
        });

      const affectedEmployees = normalizeEmployeeList(
        scheduleList.map((s) => s.employeeID),
      );
      const failedCount = scheduleList.filter((s) =>
        insertWarnings.some((w) =>
          w.includes(`Employee ${s.employeeID}: Insert failed`),
        ),
      ).length;
      try {
        logAudit(
          req.user,
          `Upload official time via Excel (${insertedCount} rows)`,
          "Official Time",
          null,
          affectedEmployees.length === 1 ? affectedEmployees[0] : null,
          buildOfficialTimeActionAuditDetails({
            source: "excel-upload",
            status: failedCount > 0 ? "partial" : "success",
            affectedEmployeeNumbers: affectedEmployees,
            blockCount: scheduleList.length,
            rowCount: scheduleList.reduce(
              (sum, s) => sum + (s.rows?.length || 0),
              0,
            ),
            insertedCount,
            skippedCount: skippedRows.length,
            failedCount,
            notes:
              insertWarnings.length > 0
                ? `${insertWarnings.length} warning(s) during upload.`
                : null,
          }),
        );
      } catch (e) {
        console.error("Audit log error:", e);
      }

      const allWarnings = [
        ...skippedRows.map((r) => `Row ${r.row} skipped: ${r.reason}`),
        ...insertWarnings,
      ];

      res.json({
        message:
          "Upload complete. Uploaded schedules are set to Active. Previous active schedules have been set to Inactive.",
        inserted: insertedCount,
        updated: 0,
        autoAttendance: {
          inserted: autoAttendanceInserted,
          skipped: autoAttendanceSkipped,
        },
        records: processedRecords,
        warnings: allWarnings.length > 0 ? allWarnings : undefined,
      });
      if (affectedEmployees.length > 0) {
        notifyAttendanceChanged("official-time-updated", {
          scope: "officialtime",
          personIDs: affectedEmployees,
        });
      }
    } catch (error) {
      console.error("Error processing Excel file:", error);
      res.status(500).json({
        message: "Error processing Excel file.",
        detail: error.message,
      });
    } finally {
      safeUnlink(filePath); // #12: always clean up temp file
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// DEPARTMENT-SCOPED EXCEL UPLOAD
// ─────────────────────────────────────────────────────────────────────────────

function getDepartmentEmployeeIDs(department) {
  return new Promise((resolve, reject) => {
    if (!department) return resolve(null); // null = no restriction
    db.query(
      `SELECT da.employeeNumber AS employeeID
       FROM department_assignment da
       INNER JOIN department_table dt ON da.code = dt.code
       WHERE dt.description = ?`,
      [department],
      (err, rows) => {
        if (err) return reject(err);
        resolve(new Set((rows || []).map((r) => String(r.employeeID))));
      },
    );
  });
}

// Only a currently assigned supervisor receives the self-selection entry.
router.get('/officialtime/supervisor-self', authenticateToken, async(req,res)=>{
 const status=await ensureActiveSupervisorAssignment(req,res);if(!status)return;
 const own=String(req.user?.employeeNumber||req.user?.employeeID||req.user?.id||'').trim();
 db.query("SELECT u.employeeNumber personID,p.firstName,p.middleName,p.lastName FROM users u LEFT JOIN person_table p ON TRIM(CAST(p.agencyEmployeeNum AS CHAR))=TRIM(CAST(u.employeeNumber AS CHAR)) WHERE u.employeeNumber=? LIMIT 1",[own],(err,rows)=>{
  if(err)return res.status(503).json({message:'Your employee details could not be loaded.'});
  res.set('Cache-Control','no-store');res.json((rows||[]).map(r=>({...r,isSelf:true})));
 });
});

router.get("/officialtime/departments", authenticateToken, async (req, res) => {
  try {
    if (!isOfficialTimeAdminRole(req.user)) {
      const supervisorEmployeeNumber =
        req.user?.employeeNumber || req.user?.employeeID || req.user?.id;
      const departments = await getCoveringSupervisorDepartments(
        supervisorEmployeeNumber,
      );
      const labels = [
        ...new Set(
          departments
            .map((d) => d.description || d.code)
            .filter((v) => v != null && String(v).trim() !== ""),
        ),
      ];
      return res.json(labels);
    }

    db.query(
      `SELECT DISTINCT dt.description AS department
       FROM department_table dt
       INNER JOIN department_assignment da ON da.code = dt.code
       WHERE dt.description IS NOT NULL AND dt.description <> ''
       ORDER BY dt.description`,
      (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json((rows || []).map((r) => r.department));
      },
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get(
  "/officialtime/supervisor-assignment-status",
  authenticateToken,
  async (req, res) => {
    try {
      if (isOfficialTimeAdminRole(req.user)) {
        return res.json(adminOfficialTimeBypassStatus(req.user));
      }
      const supervisorEmployeeNumber =
        req.user?.employeeNumber || req.user?.employeeID || req.user?.id;
      const status = await getSupervisorAssignmentStatus(
        supervisorEmployeeNumber,
      );
      res.json(await attachSupervisorDepartments(status, supervisorEmployeeNumber));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// #23: Employment Category dropdown source — mirrors /officialtime/departments
// but reads employment_type_config directly (isActive=1). This is the source of
// truth the frontend uses to populate both the All Users filter and the
// category-scoped upload's target dropdown.
router.get(
  "/officialtime/employment-categories",
  authenticateToken,
  (req, res) => {
    db.query(
      `SELECT id, parentGroup, typeName
     FROM employment_type_config
     WHERE isActive = 1
     ORDER BY parentGroup ASC, typeName ASC`,
      (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(
          (rows || []).map((r) => ({
            id: r.id,
            label: `${r.parentGroup} | ${r.typeName}`,
            parentGroup: r.parentGroup,
            typeName: r.typeName,
          })),
        );
      },
    );
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// NOTE on Department/Employment-Category-scoped uploads below:
// The Excel files for these routes do NOT contain Department or Employment
// Category columns (per spec) — parseSheetIntoGroups() never looks for them.
// Instead, each employeeID parsed from the file is matched against the
// SYSTEM's Department/Employment Category (via getEmployeeDepartmentMap() /
// getEmployeeCategoryMap(), both keyed by employeeID/employeeNumber) to
// decide whether that row belongs to the selected target scope. The Excel
// file is only ever used as a source of (employeeID, day, times, ...) rows;
// scope membership is always determined from the system of record.
// ─────────────────────────────────────────────────────────────────────────────

router.post(
  "/upload-excel-faculty-official-time-by-department/validate",
  authenticateToken,
  upload.single("file"),
  async (req, res) => {
    if (!req.file)
      return res.status(400).json({ message: "No file uploaded." });
    const filePath = req.file.path;

    const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
    if (!supervisorStatus) {
      safeUnlink(filePath);
      return;
    }

    const { department } = req.body || {};

    if (!department)
      return res
        .status(400)
        .json({ message: "department is required for this upload route." });

    if (!assertSupervisorOwnsDepartment(res, supervisorStatus, department))
      return;

    try {
      if (req.file.size > MAX_UPLOAD_BYTES)
        return res.status(400).json({
          message: `File too large. Maximum allowed size is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
        });

      const deptEmployeeIDs = await getDepartmentEmployeeIDs(department);

      const sheet = readWorkbookSheet(filePath);
      if (!sheet.length)
        return res.status(400).json({ message: "Excel file is empty." });

      const cleanedSheet = sheet.map(normaliseRow);
      const { groups, skippedRows, timeErrors } =
        parseSheetIntoGroups(cleanedSheet);

      if (timeErrors.length > 0)
        return res
          .status(400)
          .json({
            message: "Invalid time format(s) found in Excel.",
            timeErrors,
          });

      let scheduleList = Array.from(groups.values()).filter(
        (g) => g.rows.length > 0,
      );

      const allEmployeeIDsInFile = [
        ...new Set(scheduleList.map((s) => String(s.employeeID))),
      ];
      const employeeDeptMap =
        await getEmployeeDepartmentMap(allEmployeeIDsInFile);
      const distinctDeptsInFile = [
        ...new Set(
          allEmployeeIDsInFile
            .map((id) => employeeDeptMap.get(id) || null)
            .filter(Boolean),
        ),
      ];
      const multiDeptWarnings = [];
      if (distinctDeptsInFile.length > 1) {
        const otherDepts = distinctDeptsInFile.filter((d) => d !== department);
        multiDeptWarnings.push(
          `This file contains employees from multiple departments (${distinctDeptsInFile.join(", ")}). Only rows for employees in "${department}" will be processed — rows for ${otherDepts.length ? otherDepts.join(", ") : "other departments"} will be skipped.`,
        );
      }

      const outOfDeptWarnings = [];
      if (deptEmployeeIDs) {
        const before = scheduleList.length;
        scheduleList = scheduleList.filter((s) => {
          const inDept = deptEmployeeIDs.has(String(s.employeeID));
          if (!inDept) {
            const actualDept = employeeDeptMap.get(String(s.employeeID));
            outOfDeptWarnings.push(
              `Employee ${s.employeeID}${actualDept ? ` (belongs to "${actualDept}")` : ""} is not assigned to department "${department}" — skipped. Use the regular upload if you intended to include them.`,
            );
          }
          return inDept;
        });
        if (before > 0 && scheduleList.length === 0)
          return res.status(400).json({
            message: `None of the employees in this file belong to department "${department}".`,
            warnings: [...multiDeptWarnings, ...outOfDeptWarnings],
          });
      }

      if (scheduleList.length === 0)
        return res.status(400).json({
          message: "No valid schedule blocks found for this department.",
          skippedRows,
        });

      if (
        !(await assertEmployeesInSupervisorScope(
          res,
          supervisorStatus,
          scheduleList.map((s) => s.employeeID),
        ))
      )
        return;

      const validationErrors = await validateScheduleList(scheduleList);
      if (validationErrors.length > 0) {
        const first = validationErrors[0];
        return res.status(400).json({
          message: first.message,
          overlap: first.overlap || null,
          allErrors: validationErrors,
        });
      }

      const statusWarnings = scheduleList.flatMap((s) =>
        s.rows
          .filter(
            (r) =>
              r._statusFromFile &&
              String(r._statusFromFile).toLowerCase() !== "active",
          )
          .map(
            (r) =>
              `Row for employee ${s.employeeID} day ${r.day} had status="${r._statusFromFile}" in Excel — will be inserted as "active".`,
          ),
      );

      const existingScheduleMap = await getActiveSchedulesForEmployees(
        scheduleList.map((s) => s.employeeID),
      );
      const existingScheduleWarnings = [];
      for (const s of scheduleList) {
        const existing = existingScheduleMap.get(String(s.employeeID)) || [];
        for (const ex of existing) {
          existingScheduleWarnings.push(
            `Employee ${s.employeeID} already has an active schedule (${ex.startDate} – ${ex.endDate}) that will be set to Inactive once this upload is confirmed.`,
          );
        }
      }

      return res.json({
        message: `Validation passed for department "${department}". No overlaps detected.`,
        department,
        schedules: scheduleList.map((s) => ({
          employeeID: s.employeeID,
          // [NEW] Display-only, from the Excel "Name" column if present.
          name: s.employeeName || null,
          academicYear: s.academicYear,
          startDate: s.startDate,
          endDate: s.endDate,
          rows: s.rows.length,
        })),
        // Excel Name vs. the record for that employee ID (see findUploadNameDiscrepancies)
        discrepancies: await findUploadNameDiscrepancies(scheduleList),
        warnings: [
          ...skippedRows.map((r) => `Row ${r.row} skipped: ${r.reason}`),
          ...multiDeptWarnings,
          ...outOfDeptWarnings,
          ...existingScheduleWarnings,
          ...statusWarnings,
        ],
      });
    } catch (error) {
      console.error("Error validating department Excel file:", error);
      return res
        .status(500)
        .json({
          message: "Error validating Excel file.",
          detail: error.message,
        });
    } finally {
      safeUnlink(filePath);
    }
  },
);

router.post(
  "/upload-excel-faculty-official-time-by-department",
  authenticateToken,
  upload.single("file"),
  async (req, res) => {
    if (!req.file)
      return res.status(400).json({ message: "No file uploaded." });
    const filePath = req.file.path;
    const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
if (!supervisorStatus) { safeUnlink(filePath); return; }
    const { department } = req.body || {};

    if (!department)
      return res
        .status(400)
        .json({ message: "department is required for this upload route." });

    if (!assertSupervisorOwnsDepartment(res, supervisorStatus, department))
      return;

    try {
      if (req.file.size > MAX_UPLOAD_BYTES)
        return res.status(400).json({
          message: `File too large. Maximum allowed size is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
        });

      const deptEmployeeIDs = await getDepartmentEmployeeIDs(department);

      const sheet = readWorkbookSheet(filePath);
      if (!sheet.length)
        return res.status(400).json({ message: "Excel file is empty." });

      const cleanedSheet = sheet.map(normaliseRow);
      const { groups, skippedRows, timeErrors } =
        parseSheetIntoGroups(cleanedSheet);

      if (timeErrors.length > 0)
        return res
          .status(400)
          .json({
            message: "Invalid time format(s) found in Excel.",
            timeErrors,
          });

      let scheduleList = Array.from(groups.values()).filter(
        (g) => g.rows.length > 0,
      );

      const allEmployeeIDsInFile = [
        ...new Set(scheduleList.map((s) => String(s.employeeID))),
      ];
      const employeeDeptMap =
        await getEmployeeDepartmentMap(allEmployeeIDsInFile);
      const distinctDeptsInFile = [
        ...new Set(
          allEmployeeIDsInFile
            .map((id) => employeeDeptMap.get(id) || null)
            .filter(Boolean),
        ),
      ];
      const multiDeptWarnings = [];
      if (distinctDeptsInFile.length > 1) {
        const otherDepts = distinctDeptsInFile.filter((d) => d !== department);
        multiDeptWarnings.push(
          `This file contained employees from multiple departments (${distinctDeptsInFile.join(", ")}). Only rows for "${department}" were processed — rows for ${otherDepts.length ? otherDepts.join(", ") : "other departments"} were skipped.`,
        );
      }

      const outOfDeptWarnings = [];
      if (deptEmployeeIDs) {
        scheduleList = scheduleList.filter((s) => {
          const inDept = deptEmployeeIDs.has(String(s.employeeID));
          if (!inDept) {
            const actualDept = employeeDeptMap.get(String(s.employeeID));
            outOfDeptWarnings.push(
              `Employee ${s.employeeID}${actualDept ? ` (belongs to "${actualDept}")` : ""} is not assigned to department "${department}" — skipped.`,
            );
          }
          return inDept;
        });
      }

      if (scheduleList.length === 0)
        return res.status(400).json({
          message: `No valid schedule blocks found for department "${department}".`,
          skippedRows,
        });

      if (
        !(await assertEmployeesInSupervisorScope(
          res,
          supervisorStatus,
          scheduleList.map((s) => s.employeeID),
        ))
      )
        return;

      const validationErrors = await validateScheduleList(scheduleList);
      if (validationErrors.length > 0) {
        const first = validationErrors[0];
        return res.status(400).json({
          message: first.message,
          overlap: first.overlap || null,
          allErrors: validationErrors,
        });
      }

      const existingScheduleMap = await getActiveSchedulesForEmployees(
        scheduleList.map((s) => s.employeeID),
      );
      const existingScheduleWarnings = [];
      for (const s of scheduleList) {
        const existing = existingScheduleMap.get(String(s.employeeID)) || [];
        for (const ex of existing) {
          existingScheduleWarnings.push(
            `Employee ${s.employeeID}: existing active schedule (${ex.startDate} – ${ex.endDate}) was set to Inactive by this upload.`,
          );
        }
      }

      let insertedCount = 0;
      let autoAttendanceInserted = 0;
      let autoAttendanceSkipped = 0;
      const processedRecords = [];
      const insertWarnings = [
        ...multiDeptWarnings,
        ...outOfDeptWarnings,
        ...existingScheduleWarnings,
      ];

      for (const s of scheduleList) {
        let conn;
        try {
          conn = await getConnectionAsync(db);
          await beginTransaction(conn);

          await queryAsync(
            conn,
            "UPDATE officialtime SET status = 'inactive' WHERE employeeID = ?",
            [s.employeeID],
          );

          const values = s.rows.map((row) => [
            s.employeeID,
            s.academicYear,
            s.startDate,
            s.endDate,
            row.day ?? null,
            row.officialTimeIN ?? null,
            row.officialBreaktimeIN ?? null,
            row.officialBreaktimeOUT ?? null,
            row.officialTimeOUT ?? null,
            row.officialHonorariumTimeIN ?? null,
            row.officialHonorariumTimeOUT ?? null,
            row.officialServiceCreditTimeIN ?? null,
            row.officialServiceCreditTimeOUT ?? null,
            row.officialOverTimeIN ?? null,
            row.officialOverTimeOUT ?? null,
            "active",
            row.breaktime ?? null,
          ]);

          const result = await queryAsync(
            conn,
            `
          INSERT INTO officialtime (
            employeeID, academicYear, startDate, endDate, day,
            officialTimeIN, officialBreaktimeIN, officialBreaktimeOUT, officialTimeOUT,
            officialHonorariumTimeIN, officialHonorariumTimeOUT,
            officialServiceCreditTimeIN, officialServiceCreditTimeOUT,
            officialOverTimeIN, officialOverTimeOUT, status, breaktime
          ) VALUES ?`,
            [values],
          );

          await commitTransaction(conn);
          insertedCount += result.affectedRows || 0;

          // [NEW] Save a supervisor officialtime_history snapshot for this
          // block, so department-scoped Excel uploads show up in "Past
          // Periods" / "Employees Changed" the same way manual edit does.
          try {
            await saveSupervisorOfficialTimeSnapshot({
              user: req.user,
              employeeID: s.employeeID,
              startDate: s.startDate,
              endDate: s.endDate,
            });
          } catch (histErr) {
            console.error(
              `[officialtime] History snapshot failed for ${s.employeeID}:`,
              histErr.message,
            );
            insertWarnings.push(
              `Employee ${s.employeeID}: history snapshot not saved (${histErr.message}).`,
            );
          }

          try {
            const autoResult = await fillExemptAttendance({
              startDate: normDate(s.startDate),
              endDate: normDate(s.endDate),
              employeeIDs: [s.employeeID],
            });
            autoAttendanceInserted += autoResult.inserted;
            autoAttendanceSkipped += autoResult.skipped;
            if (autoResult.errors.length > 0)
              insertWarnings.push(...autoResult.errors);
          } catch (autoErr) {
            insertWarnings.push(
              `Employee ${s.employeeID}: Auto-attendance trigger failed. Reason: ${autoErr.message}`,
            );
          }

          for (const row of s.rows) {
            if (
              row._statusFromFile &&
              String(row._statusFromFile).toLowerCase() !== "active"
            )
              insertWarnings.push(
                `Employee ${s.employeeID} day ${row.day}: Excel status "${row._statusFromFile}" ignored — inserted as "active".`,
              );

            processedRecords.push({
              employeeID: s.employeeID,
              academicYear: s.academicYear,
              startDate: s.startDate,
              endDate: s.endDate,
              day: row.day,
              status: "active",
              officialTimeIN: row.officialTimeIN,
              officialBreaktimeIN: row.officialBreaktimeIN,
              officialBreaktimeOUT: row.officialBreaktimeOUT,
              officialTimeOUT: row.officialTimeOUT,
              officialHonorariumTimeIN: row.officialHonorariumTimeIN,
              officialHonorariumTimeOUT: row.officialHonorariumTimeOUT,
              officialServiceCreditTimeIN: row.officialServiceCreditTimeIN,
              officialServiceCreditTimeOUT: row.officialServiceCreditTimeOUT,
              officialOverTimeIN: row.officialOverTimeIN,
              officialOverTimeOUT: row.officialOverTimeOUT,
              breaktime: row.breaktime,
            });
          }
        } catch (empErr) {
          await rollbackTransaction(conn);
          insertWarnings.push(
            `Employee ${s.employeeID}: Insert failed and was rolled back — existing schedule remains active. Reason: ${empErr.message}`,
          );
        } finally {
          releaseConnection(conn);
        }
      }

      if (!insertedCount)
        return res.status(400).json({
          message: "Upload parsed successfully but no records were inserted.",
          warnings: insertWarnings,
          skippedRows,
        });

      const affectedEmployees = normalizeEmployeeList(
        scheduleList.map((s) => s.employeeID),
      );
      try {
        logAudit(
          req.user,
          `Upload official time via Excel for department "${department}" (${insertedCount} rows)`,
          "Official Time",
          null,
          null,
          buildOfficialTimeActionAuditDetails({
            source: "excel-upload-by-department",
            affectedEmployeeNumbers: affectedEmployees,
            blockCount: scheduleList.length,
            rowCount: scheduleList.reduce(
              (sum, s) => sum + (s.rows?.length || 0),
              0,
            ),
            insertedCount,
            skippedCount: skippedRows.length,
            notes: `department=${department}`,
          }),
        );
      } catch (e) {
        console.error("Audit log error:", e);
      }

      res.json({
        message: `Upload complete for department "${department}". Uploaded schedules are Active; previous active schedules for affected employees set to Inactive.`,
        inserted: insertedCount,
        autoAttendance: {
          inserted: autoAttendanceInserted,
          skipped: autoAttendanceSkipped,
        },
        records: processedRecords,
        warnings: [
          ...skippedRows.map((r) => `Row ${r.row} skipped: ${r.reason}`),
          ...insertWarnings,
        ],
      });
      if (affectedEmployees.length > 0) {
        notifyAttendanceChanged("official-time-updated", {
          scope: "officialtime",
          personIDs: affectedEmployees,
        });
      }
    } catch (error) {
      console.error("Error processing department Excel file:", error);
      res
        .status(500)
        .json({
          message: "Error processing Excel file.",
          detail: error.message,
        });
    } finally {
      safeUnlink(filePath);
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// #26 EMPLOYMENT-CATEGORY-SCOPED EXCEL UPLOAD
//
// Identical pipeline to the Department-scoped upload above, but restricts
// processing to employees whose employment_category.employmentCategory
// matches the selected employment_type_config.id (e.g. "Non-Teaching |
// General Administration"). Department and Employment Category are
// independent axes — an admin might want to bulk-upload "College of
// Engineering" (department) OR "Non-Teaching | General Administration"
// (employment category), so this route mirrors the department one 1:1.
// Just like the department route, membership is resolved from the SYSTEM
// via employeeID — the Excel file never carries a category column.
// ─────────────────────────────────────────────────────────────────────────────

router.post(
  "/upload-excel-faculty-official-time-by-category/validate",
  authenticateToken,
  upload.single("file"),
  async (req, res) => {
    if (!req.file)
      return res.status(400).json({ message: "No file uploaded." });
    const filePath = req.file.path;
    const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
if (!supervisorStatus) { safeUnlink(filePath); return; }
    const { employmentCategory } = req.body || {};
    const categoryId = employmentCategory
      ? parseInt(employmentCategory, 10)
      : null;

    if (!categoryId)
      return res
        .status(400)
        .json({
          message: "employmentCategory is required for this upload route.",
        });

    try {
      if (req.file.size > MAX_UPLOAD_BYTES)
        return res.status(400).json({
          message: `File too large. Maximum allowed size is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
        });

      const categoryLabel = await getEmploymentCategoryLabel(categoryId);
      if (!categoryLabel)
        return res
          .status(404)
          .json({ message: "Employment category not found." });

      const categoryEmployeeIDs = await getCategoryEmployeeIDs(categoryId);

      const sheet = readWorkbookSheet(filePath);
      if (!sheet.length)
        return res.status(400).json({ message: "Excel file is empty." });

      const cleanedSheet = sheet.map(normaliseRow);
      const { groups, skippedRows, timeErrors } =
        parseSheetIntoGroups(cleanedSheet);

      if (timeErrors.length > 0)
        return res
          .status(400)
          .json({
            message: "Invalid time format(s) found in Excel.",
            timeErrors,
          });

      let scheduleList = Array.from(groups.values()).filter(
        (g) => g.rows.length > 0,
      );

      // Cross-category detection — evaluated against the FULL, unfiltered
      // list so every category actually present in the file can be named
      // before any rows get filtered out below.
      const allEmployeeIDsInFile = [
        ...new Set(scheduleList.map((s) => String(s.employeeID))),
      ];
      const employeeCatMap = await getEmployeeCategoryMap(allEmployeeIDsInFile);
      const distinctCategoriesInFile = [
        ...new Set(
          allEmployeeIDsInFile
            .map((id) => employeeCatMap.get(id)?.categoryLabel || null)
            .filter(Boolean),
        ),
      ];
      const multiCategoryWarnings = [];
      if (distinctCategoriesInFile.length > 1) {
        const otherCats = distinctCategoriesInFile.filter(
          (c) => c !== categoryLabel,
        );
        multiCategoryWarnings.push(
          `This file contains employees from multiple employment categories (${distinctCategoriesInFile.join(", ")}). Only rows for employees in "${categoryLabel}" will be processed — rows for ${otherCats.length ? otherCats.join(", ") : "other categories"} will be skipped.`,
        );
      }

      // Filter out employees not in the selected employment category
      const outOfCategoryWarnings = [];
      if (categoryEmployeeIDs) {
        const before = scheduleList.length;
        scheduleList = scheduleList.filter((s) => {
          const inCategory = categoryEmployeeIDs.has(String(s.employeeID));
          if (!inCategory) {
            const actualCat = employeeCatMap.get(
              String(s.employeeID),
            )?.categoryLabel;
            outOfCategoryWarnings.push(
              `Employee ${s.employeeID}${actualCat ? ` (belongs to "${actualCat}")` : " (no employment category assigned)"} is not assigned to employment category "${categoryLabel}" — skipped. Use the regular upload if you intended to include them.`,
            );
          }
          return inCategory;
        });
        if (before > 0 && scheduleList.length === 0)
          return res.status(400).json({
            message: `None of the employees in this file belong to employment category "${categoryLabel}".`,
            warnings: [...multiCategoryWarnings, ...outOfCategoryWarnings],
          });
      }

      {
        const scoped = await filterScheduleListToSupervisorScope(
          supervisorStatus,
          scheduleList,
        );
        const outOfScopeWarnings = scoped.skipped.map(
          (id) =>
            `Employee ${id} is outside your assigned department(s) — skipped.`,
        );
        scheduleList = scoped.scheduleList;
        outOfCategoryWarnings.push(...outOfScopeWarnings);
        if (scheduleList.length === 0 && scoped.skipped.length)
          return res.status(400).json({
            message:
              "None of the employees in this file belong to your assigned department(s).",
            warnings: [...multiCategoryWarnings, ...outOfCategoryWarnings],
          });
      }

      if (scheduleList.length === 0)
        return res.status(400).json({
          message:
            "No valid schedule blocks found for this employment category.",
          skippedRows,
        });

      const validationErrors = await validateScheduleList(scheduleList);
      if (validationErrors.length > 0) {
        const first = validationErrors[0];
        return res.status(400).json({
          message: first.message,
          overlap: first.overlap || null,
          allErrors: validationErrors,
        });
      }

      const statusWarnings = scheduleList.flatMap((s) =>
        s.rows
          .filter(
            (r) =>
              r._statusFromFile &&
              String(r._statusFromFile).toLowerCase() !== "active",
          )
          .map(
            (r) =>
              `Row for employee ${s.employeeID} day ${r.day} had status="${r._statusFromFile}" in Excel — will be inserted as "active".`,
          ),
      );

      const existingScheduleMap = await getActiveSchedulesForEmployees(
        scheduleList.map((s) => s.employeeID),
      );
      const existingScheduleWarnings = [];
      for (const s of scheduleList) {
        const existing = existingScheduleMap.get(String(s.employeeID)) || [];
        for (const ex of existing) {
          existingScheduleWarnings.push(
            `Employee ${s.employeeID} already has an active schedule (${ex.startDate} – ${ex.endDate}) that will be set to Inactive once this upload is confirmed.`,
          );
        }
      }

      return res.json({
        message: `Validation passed for employment category "${categoryLabel}". No overlaps detected.`,
        employmentCategory: categoryId,
        employmentCategoryLabel: categoryLabel,
        schedules: scheduleList.map((s) => ({
          employeeID: s.employeeID,
          // [NEW] Display-only, from the Excel "Name" column if present.
          name: s.employeeName || null,
          academicYear: s.academicYear,
          startDate: s.startDate,
          endDate: s.endDate,
          rows: s.rows.length,
        })),
        // Excel Name vs. the record for that employee ID (see findUploadNameDiscrepancies)
        discrepancies: await findUploadNameDiscrepancies(scheduleList),
        warnings: [
          ...skippedRows.map((r) => `Row ${r.row} skipped: ${r.reason}`),
          ...multiCategoryWarnings,
          ...outOfCategoryWarnings,
          ...existingScheduleWarnings,
          ...statusWarnings,
        ],
      });
    } catch (error) {
      console.error("Error validating employment category Excel file:", error);
      return res
        .status(500)
        .json({
          message: "Error validating Excel file.",
          detail: error.message,
        });
    } finally {
      safeUnlink(filePath);
    }
  },
);

router.post(
  "/upload-excel-faculty-official-time-by-category",
  authenticateToken,
  upload.single("file"),
  async (req, res) => {
    if (!req.file)
      return res.status(400).json({ message: "No file uploaded." });
    const filePath = req.file.path;
    const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
if (!supervisorStatus) { safeUnlink(filePath); return; }
    const { employmentCategory } = req.body || {};
    const categoryId = employmentCategory
      ? parseInt(employmentCategory, 10)
      : null;

    if (!categoryId)
      return res
        .status(400)
        .json({
          message: "employmentCategory is required for this upload route.",
        });

    try {
      if (req.file.size > MAX_UPLOAD_BYTES)
        return res.status(400).json({
          message: `File too large. Maximum allowed size is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`,
        });

      const categoryLabel = await getEmploymentCategoryLabel(categoryId);
      if (!categoryLabel)
        return res
          .status(404)
          .json({ message: "Employment category not found." });

      const categoryEmployeeIDs = await getCategoryEmployeeIDs(categoryId);

      const sheet = readWorkbookSheet(filePath);
      if (!sheet.length)
        return res.status(400).json({ message: "Excel file is empty." });

      const cleanedSheet = sheet.map(normaliseRow);
      const { groups, skippedRows, timeErrors } =
        parseSheetIntoGroups(cleanedSheet);

      if (timeErrors.length > 0)
        return res
          .status(400)
          .json({
            message: "Invalid time format(s) found in Excel.",
            timeErrors,
          });

      let scheduleList = Array.from(groups.values()).filter(
        (g) => g.rows.length > 0,
      );

      const allEmployeeIDsInFile = [
        ...new Set(scheduleList.map((s) => String(s.employeeID))),
      ];
      const employeeCatMap = await getEmployeeCategoryMap(allEmployeeIDsInFile);
      const distinctCategoriesInFile = [
        ...new Set(
          allEmployeeIDsInFile
            .map((id) => employeeCatMap.get(id)?.categoryLabel || null)
            .filter(Boolean),
        ),
      ];
      const multiCategoryWarnings = [];
      if (distinctCategoriesInFile.length > 1) {
        const otherCats = distinctCategoriesInFile.filter(
          (c) => c !== categoryLabel,
        );
        multiCategoryWarnings.push(
          `This file contained employees from multiple employment categories (${distinctCategoriesInFile.join(", ")}). Only rows for "${categoryLabel}" were processed — rows for ${otherCats.length ? otherCats.join(", ") : "other categories"} were skipped.`,
        );
      }

      const outOfCategoryWarnings = [];
      if (categoryEmployeeIDs) {
        scheduleList = scheduleList.filter((s) => {
          const inCategory = categoryEmployeeIDs.has(String(s.employeeID));
          if (!inCategory) {
            const actualCat = employeeCatMap.get(
              String(s.employeeID),
            )?.categoryLabel;
            outOfCategoryWarnings.push(
              `Employee ${s.employeeID}${actualCat ? ` (belongs to "${actualCat}")` : " (no employment category assigned)"} is not assigned to employment category "${categoryLabel}" — skipped.`,
            );
          }
          return inCategory;
        });
      }

      {
        const scoped = await filterScheduleListToSupervisorScope(
          supervisorStatus,
          scheduleList,
        );
        const outOfScopeWarnings = scoped.skipped.map(
          (id) =>
            `Employee ${id} is outside your assigned department(s) — skipped.`,
        );
        scheduleList = scoped.scheduleList;
        outOfCategoryWarnings.push(...outOfScopeWarnings);
      }

      if (scheduleList.length === 0)
        return res.status(400).json({
          message: `No valid schedule blocks found for employment category "${categoryLabel}".`,
          skippedRows,
        });

      const validationErrors = await validateScheduleList(scheduleList);
      if (validationErrors.length > 0) {
        const first = validationErrors[0];
        return res.status(400).json({
          message: first.message,
          overlap: first.overlap || null,
          allErrors: validationErrors,
        });
      }

      const existingScheduleMap = await getActiveSchedulesForEmployees(
        scheduleList.map((s) => s.employeeID),
      );
      const existingScheduleWarnings = [];
      for (const s of scheduleList) {
        const existing = existingScheduleMap.get(String(s.employeeID)) || [];
        for (const ex of existing) {
          existingScheduleWarnings.push(
            `Employee ${s.employeeID}: existing active schedule (${ex.startDate} – ${ex.endDate}) was set to Inactive by this upload.`,
          );
        }
      }

      let insertedCount = 0;
      let autoAttendanceInserted = 0;
      let autoAttendanceSkipped = 0;
      const processedRecords = [];
      const insertWarnings = [
        ...multiCategoryWarnings,
        ...outOfCategoryWarnings,
        ...existingScheduleWarnings,
      ];

      for (const s of scheduleList) {
        let conn;
        try {
          conn = await getConnectionAsync(db);
          await beginTransaction(conn);

          await queryAsync(
            conn,
            "UPDATE officialtime SET status = 'inactive' WHERE employeeID = ?",
            [s.employeeID],
          );

          const values = s.rows.map((row) => [
            s.employeeID,
            s.academicYear,
            s.startDate,
            s.endDate,
            row.day ?? null,
            row.officialTimeIN ?? null,
            row.officialBreaktimeIN ?? null,
            row.officialBreaktimeOUT ?? null,
            row.officialTimeOUT ?? null,
            row.officialHonorariumTimeIN ?? null,
            row.officialHonorariumTimeOUT ?? null,
            row.officialServiceCreditTimeIN ?? null,
            row.officialServiceCreditTimeOUT ?? null,
            row.officialOverTimeIN ?? null,
            row.officialOverTimeOUT ?? null,
            "active",
            row.breaktime ?? null,
          ]);

          const result = await queryAsync(
            conn,
            `
          INSERT INTO officialtime (
            employeeID, academicYear, startDate, endDate, day,
            officialTimeIN, officialBreaktimeIN, officialBreaktimeOUT, officialTimeOUT,
            officialHonorariumTimeIN, officialHonorariumTimeOUT,
            officialServiceCreditTimeIN, officialServiceCreditTimeOUT,
            officialOverTimeIN, officialOverTimeOUT, status, breaktime
          ) VALUES ?`,
            [values],
          );

          await commitTransaction(conn);
          insertedCount += result.affectedRows || 0;

          // [NEW] Save a supervisor officialtime_history snapshot for this
          // block, so category-scoped Excel uploads show up in "Past
          // Periods" / "Employees Changed" the same way manual edit does.
          try {
            await saveSupervisorOfficialTimeSnapshot({
              user: req.user,
              employeeID: s.employeeID,
              startDate: s.startDate,
              endDate: s.endDate,
            });
          } catch (histErr) {
            console.error(
              `[officialtime] History snapshot failed for ${s.employeeID}:`,
              histErr.message,
            );
            insertWarnings.push(
              `Employee ${s.employeeID}: history snapshot not saved (${histErr.message}).`,
            );
          }

          try {
            const autoResult = await fillExemptAttendance({
              startDate: normDate(s.startDate),
              endDate: normDate(s.endDate),
              employeeIDs: [s.employeeID],
            });
            autoAttendanceInserted += autoResult.inserted;
            autoAttendanceSkipped += autoResult.skipped;
            if (autoResult.errors.length > 0)
              insertWarnings.push(...autoResult.errors);
          } catch (autoErr) {
            insertWarnings.push(
              `Employee ${s.employeeID}: Auto-attendance trigger failed. Reason: ${autoErr.message}`,
            );
          }

          for (const row of s.rows) {
            if (
              row._statusFromFile &&
              String(row._statusFromFile).toLowerCase() !== "active"
            )
              insertWarnings.push(
                `Employee ${s.employeeID} day ${row.day}: Excel status "${row._statusFromFile}" ignored — inserted as "active".`,
              );

            processedRecords.push({
              employeeID: s.employeeID,
              academicYear: s.academicYear,
              startDate: s.startDate,
              endDate: s.endDate,
              day: row.day,
              status: "active",
              officialTimeIN: row.officialTimeIN,
              officialBreaktimeIN: row.officialBreaktimeIN,
              officialBreaktimeOUT: row.officialBreaktimeOUT,
              officialTimeOUT: row.officialTimeOUT,
              officialHonorariumTimeIN: row.officialHonorariumTimeIN,
              officialHonorariumTimeOUT: row.officialHonorariumTimeOUT,
              officialServiceCreditTimeIN: row.officialServiceCreditTimeIN,
              officialServiceCreditTimeOUT: row.officialServiceCreditTimeOUT,
              officialOverTimeIN: row.officialOverTimeIN,
              officialOverTimeOUT: row.officialOverTimeOUT,
              breaktime: row.breaktime,
            });
          }
        } catch (empErr) {
          await rollbackTransaction(conn);
          insertWarnings.push(
            `Employee ${s.employeeID}: Insert failed and was rolled back — existing schedule remains active. Reason: ${empErr.message}`,
          );
        } finally {
          releaseConnection(conn);
        }
      }

      if (!insertedCount)
        return res.status(400).json({
          message: "Upload parsed successfully but no records were inserted.",
          warnings: insertWarnings,
          skippedRows,
        });

      const affectedEmployees = normalizeEmployeeList(
        scheduleList.map((s) => s.employeeID),
      );
      try {
        logAudit(
          req.user,
          `Upload official time via Excel for employment category "${categoryLabel}" (${insertedCount} rows)`,
          "Official Time",
          null,
          null,
          buildOfficialTimeActionAuditDetails({
            source: "excel-upload-by-category",
            affectedEmployeeNumbers: affectedEmployees,
            blockCount: scheduleList.length,
            rowCount: scheduleList.reduce(
              (sum, s) => sum + (s.rows?.length || 0),
              0,
            ),
            insertedCount,
            skippedCount: skippedRows.length,
            notes: `employmentCategory=${categoryLabel}`,
          }),
        );
      } catch (e) {
        console.error("Audit log error:", e);
      }

      res.json({
        message: `Upload complete for employment category "${categoryLabel}". Uploaded schedules are Active; previous active schedules for affected employees set to Inactive.`,
        inserted: insertedCount,
        autoAttendance: {
          inserted: autoAttendanceInserted,
          skipped: autoAttendanceSkipped,
        },
        records: processedRecords,
        warnings: [
          ...skippedRows.map((r) => `Row ${r.row} skipped: ${r.reason}`),
          ...insertWarnings,
        ],
      });
      if (affectedEmployees.length > 0) {
        notifyAttendanceChanged("official-time-updated", {
          scope: "officialtime",
          personIDs: affectedEmployees,
        });
      }
    } catch (error) {
      console.error("Error processing employment category Excel file:", error);
      res
        .status(500)
        .json({
          message: "Error processing Excel file.",
          detail: error.message,
        });
    } finally {
      safeUnlink(filePath);
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// GET all users with their official time status
// #24: now also returns employmentCategoryId / employmentCategoryLabel
// (joined via employment_category → employment_type_config) alongside the
// existing department info, so the frontend can filter/display both.
// ─────────────────────────────────────────────────────────────────────────────

router.get("/officialtime/users-status", authenticateToken, (req, res) => {
  const loggedInEmployeeNumber = req.user.employeeNumber;

  const sql = `
    SELECT
      u.employeeNumber,
      u.email,
      u.role,
      p.firstName,
      p.middleName,
      p.lastName,
      p.nameExtension,

      dt.description AS department,

      etc2.id AS employmentCategoryId,
      etc2.parentGroup AS employmentCategoryGroup,
      etc2.typeName AS employmentCategoryType,

      latest_ot.academicYear,
      latest_ot.startDate,
      latest_ot.endDate,

      CASE
        WHEN COALESCE(active_days.dayCount, 0) >= 7
        THEN 1
        ELSE 0
      END AS hasDefaultOfficialTime,

      COALESCE(active_days.dayCount, 0) AS officialTimeDaysCount

    FROM users u

    LEFT JOIN person_table p
      ON u.employeeNumber = p.agencyEmployeeNum

    LEFT JOIN department_assignment da
      ON u.employeeNumber = da.employeeNumber

    LEFT JOIN department_table dt
      ON da.code = dt.code

    LEFT JOIN employment_category ec2
      ON u.employeeNumber = ec2.employeeNumber

    LEFT JOIN employment_type_config etc2
      ON ec2.employmentCategory = etc2.id

    LEFT JOIN (
      SELECT
        employeeID,
        COUNT(DISTINCT day) AS dayCount
      FROM officialtime
      WHERE status = 'active'
         OR status IS NULL
      GROUP BY employeeID
    ) active_days
      ON u.employeeNumber = active_days.employeeID

    LEFT JOIN (
      SELECT
        o.employeeID,
        o.academicYear,
        o.startDate,
        o.endDate
      FROM officialtime o

      INNER JOIN (
        SELECT
          employeeID,
          MAX(startDate) AS maxStart
        FROM officialtime
        WHERE status = 'active'
        GROUP BY employeeID
      ) m
        ON o.employeeID = m.employeeID
       AND o.startDate = m.maxStart

      WHERE o.status = 'active'

      GROUP BY
        o.employeeID,
        o.academicYear,
        o.startDate,
        o.endDate
    ) latest_ot
      ON u.employeeNumber = latest_ot.employeeID

    WHERE
      (
        /* ==========================================
           SUPERADMIN / TECHNICAL / ADMINISTRATOR
           Can see ALL employees
           ========================================== */
        EXISTS (
          SELECT 1
          FROM users currentUser
          WHERE currentUser.employeeNumber = ?
            AND LOWER(currentUser.role) IN (
              'superadmin',
              'technical',
              'administrator',
              'admin'
            )
        )

        OR

        /* ==========================================
           SUPERVISOR
           Can VIEW employees in assigned department(s),
           including after the assignment window expired.
           Writes are still blocked separately by
           ensureActiveSupervisorAssignment().
           Assignment title is display-only.
           ========================================== */
        EXISTS (
          SELECT 1
          FROM supervisor_assignment sa
          WHERE sa.supervisorEmployeeNumber = ?
            AND (sa.departmentCode = da.code
              OR sa.departmentCode = da.designatedOfficeCode)
        )
      )

    GROUP BY
      u.employeeNumber,
      u.email,
      u.role,
      p.firstName,
      p.middleName,
      p.lastName,
      p.nameExtension,
      dt.description,
      etc2.id,
      etc2.parentGroup,
      etc2.typeName,
      latest_ot.academicYear,
      latest_ot.startDate,
      latest_ot.endDate,
      active_days.dayCount

    ORDER BY
      p.lastName,
      p.firstName
  `;

  db.query(
    sql,
    [
      loggedInEmployeeNumber,
      loggedInEmployeeNumber,
    ],
    (err, results) => {
      if (err) {
        console.error("Error fetching users:", err);

        return res.status(500).json({
          error: err.message,
        });
      }

      try {
        logAudit(
          req.user,
          "View",
          "Official Time Users Status",
          null,
          null,
          buildOfficialTimeActionAuditDetails({
            source: "view-users-status",
            rowCount: (results || []).length,
          }),
        );
      } catch (e) {
        console.error("Audit log error:", e);
      }

      res.json(
        (results || []).map((row) => ({
          employeeNumber: row.employeeNumber,
          email: row.email,
          role: row.role,

          firstName: row.firstName || "",
          middleName: row.middleName || "",
          lastName: row.lastName || "",
          nameExtension: row.nameExtension || "",

          fullName:
            `${row.firstName || ""} ${
              row.middleName ? row.middleName + " " : ""
            }${row.lastName || ""}${
              row.nameExtension ? " " + row.nameExtension : ""
            }`.trim(),

          department: row.department || "",

          employmentCategoryId:
            row.employmentCategoryId || null,

          employmentCategoryLabel:
            row.employmentCategoryGroup &&
            row.employmentCategoryType
              ? `${row.employmentCategoryGroup} | ${row.employmentCategoryType}`
              : null,

          academicYear: row.academicYear || null,

          startDate: row.startDate
            ? toDateOnlyString(row.startDate)
            : null,

          endDate: row.endDate
            ? toDateOnlyString(row.endDate)
            : null,

          hasDefaultOfficialTime:
            row.hasDefaultOfficialTime === 1,

          officialTimeDaysCount:
            row.officialTimeDaysCount || 0,
        })),
      );
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// GET employees with a checked / not-yet status for one calendar month.
// "Covered" means an active official-time schedule overlaps that month, so
// payroll users can see who was already set up without opening each person.
// Visibility matches /officialtime/users-status.
// ─────────────────────────────────────────────────────────────────────────────
router.get("/officialtime/month-coverage", authenticateToken, (req, res) => {
  const loggedInEmployeeNumber = req.user.employeeNumber;
  const year = parseInt(req.query.year, 10);
  const month = parseInt(req.query.month, 10);

  if (
    !Number.isInteger(year) ||
    year < 2000 ||
    year > 2100 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    return res.status(400).json({ error: "A valid year and month are required." });
  }

  const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
  const monthEnd = `${year}-${String(month).padStart(2, "0")}-${String(lastDayOfMonth(year, month)).padStart(2, "0")}`;

  const sql = `
    SELECT
      u.employeeNumber,
      p.firstName,
      p.middleName,
      p.lastName,
      p.nameExtension,
      MAX(u.status) AS status,
      MAX(dt.description) AS department,
      MAX(overlap.academicYear) AS academicYear,
      MAX(overlap.startDate) AS startDate,
      MAX(overlap.endDate) AS endDate,
      CASE
        WHEN MAX(overlap.employeeID) IS NOT NULL THEN 1
        ELSE 0
      END AS covered
    FROM users u
    LEFT JOIN person_table p
      ON u.employeeNumber = p.agencyEmployeeNum
    LEFT JOIN department_assignment da
      ON u.employeeNumber = da.employeeNumber
    LEFT JOIN department_table dt
      ON da.code = dt.code
    LEFT JOIN (
      SELECT
        employeeID,
        MAX(academicYear) AS academicYear,
        MAX(startDate) AS startDate,
        MAX(endDate) AS endDate
      FROM officialtime
      WHERE (status = 'active' OR status IS NULL)
        AND startDate <= ?
        AND (endDate IS NULL OR endDate = '' OR endDate >= ?)
      GROUP BY employeeID
    ) overlap
      ON u.employeeNumber = overlap.employeeID
    WHERE
      (
        EXISTS (
          SELECT 1
          FROM users currentUser
          WHERE currentUser.employeeNumber = ?
            AND LOWER(currentUser.role) IN (
              'superadmin',
              'technical',
              'administrator',
              'admin'
            )
        )
        OR
        EXISTS (
          SELECT 1
          FROM supervisor_assignment sa
          WHERE sa.supervisorEmployeeNumber = ?
            AND (sa.departmentCode = da.code
              OR sa.departmentCode = da.designatedOfficeCode)
        )
      )
    GROUP BY
      u.employeeNumber,
      p.firstName,
      p.middleName,
      p.lastName,
      p.nameExtension
    ORDER BY
      p.lastName,
      p.firstName
  `;

  db.query(
    sql,
    [`${monthEnd} 23:59:59`, monthStart, loggedInEmployeeNumber, loggedInEmployeeNumber],
    (err, results) => {
      if (err) {
        console.error("Error fetching official time month coverage:", err);
        return res.status(500).json({ error: err.message });
      }

      res.json({
        year,
        month,
        monthStart,
        monthEnd,
        employees: (results || []).map((row) => ({
          employeeNumber: row.employeeNumber,
          firstName: row.firstName || "",
          middleName: row.middleName || "",
          lastName: row.lastName || "",
          nameExtension: row.nameExtension || "",
          fullName:
            `${row.firstName || ""} ${
              row.middleName ? row.middleName + " " : ""
            }${row.lastName || ""}${
              row.nameExtension ? " " + row.nameExtension : ""
            }`.trim(),
          department: row.department || "",
          status: row.status || "Default",
          academicYear: row.academicYear || null,
          startDate: row.startDate ? toDateOnlyString(row.startDate) : null,
          endDate: row.endDate ? toDateOnlyString(row.endDate) : null,
          covered: row.covered === 1,
        })),
      });
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// POST set default official time for selected users
// ─────────────────────────────────────────────────────────────────────────────

router.post(
  "/officialtime/set-default-for-users",
  authenticateToken,
  async (req, res) => {
    const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
    if (!supervisorStatus) return;

    const { employeeNumbers } = req.body;
    if (!supervisorStatus.bypassed) {
      if (
        !employeeNumbers ||
        !Array.isArray(employeeNumbers) ||
        employeeNumbers.length === 0
      ) {
        return res.status(403).json({
          message:
            "You can only set default official time for employees in your assigned department(s).",
        });
      }
      if (
        !(await assertEmployeesInSupervisorScope(
          res,
          supervisorStatus,
          employeeNumbers,
        ))
      )
        return;
    }
    const defaultTimes = {
      officialTimeIN: "08:00:00 AM",
      officialBreaktimeIN: "00:00:00 AM",
      officialBreaktimeOUT: "00:00:00 AM",
      officialTimeOUT: "05:00:00 PM",
      officialHonorariumTimeIN: "00:00:00 AM",
      officialHonorariumTimeOUT: "00:00:00 AM",
      officialServiceCreditTimeIN: "00:00:00 AM",
      officialServiceCreditTimeOUT: "00:00:00 AM",
      officialOverTimeIN: "00:00:00 AM",
      officialOverTimeOUT: "00:00:00 AM",
      breaktime: "",
    };
    const days = DAYS_ORDER;

    let userQuery = "SELECT employeeNumber FROM users";
    let queryParams = [];
    if (
      employeeNumbers &&
      Array.isArray(employeeNumbers) &&
      employeeNumbers.length > 0
    ) {
      userQuery += ` WHERE employeeNumber IN (${employeeNumbers.map(() => "?").join(",")})`;
      queryParams = employeeNumbers;
    }

    db.query(userQuery, queryParams, (err, users) => {
      if (err) {
        console.error("Error fetching users:", err);
        return res.status(500).json({ error: err.message });
      }

      let processedCount = 0,
        insertedCount = 0,
        skippedCount = 0;
      const errors = [];

      const processUser = (user, callback) => {
        const employeeID = user.employeeNumber;
        db.query(
          "SELECT COUNT(*) as count FROM officialtime WHERE employeeID = ?",
          [employeeID],
          (checkErr, checkResult) => {
            if (checkErr) {
              errors.push(`Error checking ${employeeID}: ${checkErr.message}`);
              return callback();
            }
            if ((checkResult[0]?.count || 0) > 0) {
              skippedCount++;
              processedCount++;
              return callback();
            }

            const values = days.map((day) => [
              employeeID,
              null,
              "1970-01-01",
              "2099-12-31",
              day,
              defaultTimes.officialTimeIN,
              defaultTimes.officialBreaktimeIN,
              defaultTimes.officialBreaktimeOUT,
              defaultTimes.officialTimeOUT,
              defaultTimes.officialHonorariumTimeIN,
              defaultTimes.officialHonorariumTimeOUT,
              defaultTimes.officialServiceCreditTimeIN,
              defaultTimes.officialServiceCreditTimeOUT,
              defaultTimes.officialOverTimeIN,
              defaultTimes.officialOverTimeOUT,
              "active",
              defaultTimes.breaktime,
            ]);

            db.query(
              `INSERT INTO officialtime (employeeID, academicYear, startDate, endDate, day, officialTimeIN, officialBreaktimeIN, officialBreaktimeOUT, officialTimeOUT, officialHonorariumTimeIN, officialHonorariumTimeOUT, officialServiceCreditTimeIN, officialServiceCreditTimeOUT, officialOverTimeIN, officialOverTimeOUT, status, breaktime) VALUES ?`,
              [values],
              (insertErr, insertResult) => {
                if (insertErr)
                  errors.push(
                    `Error setting default for ${employeeID}: ${insertErr.message}`,
                  );
                else insertedCount += insertResult.affectedRows || 0;
                processedCount++;
                callback();
              },
            );
          },
        );
      };

      let currentIndex = 0;
      const processNext = () => {
        if (currentIndex >= users.length) {
          try {
            const affectedEmployees = normalizeEmployeeList(
              Array.isArray(employeeNumbers) && employeeNumbers.length > 0
                ? employeeNumbers
                : users.map((u) => u.employeeNumber),
            );
            logAudit(
              req.user,
              `Set default official time for ${processedCount} users`,
              "Official Time",
              null,
              affectedEmployees.length === 1 ? affectedEmployees[0] : null,
              buildOfficialTimeActionAuditDetails({
                source: "set-default-for-users",
                status: errors.length > 0 ? "partial" : "success",
                affectedEmployeeNumbers: affectedEmployees,
                insertedCount,
                skippedCount,
                failedCount: errors.length,
                notes:
                  errors.length > 0
                    ? `${errors.length} error(s) occurred while setting defaults.`
                    : null,
              }),
            );
          } catch (e) {
            console.error("Audit log error:", e);
          }
          return res.json({
            message: "Default official time set successfully",
            processed: processedCount,
            inserted: insertedCount,
            insertedUsers: Math.floor((insertedCount || 0) / 7),
            skipped: skippedCount,
            errors: errors.length > 0 ? errors : undefined,
          });
        }
        processUser(users[currentIndex], () => {
          currentIndex++;
          processNext();
        });
      };

      if (users.length === 0)
        return res.json({
          message: "No users found",
          processed: 0,
          inserted: 0,
        });
      processNext();
    });
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// POST bulk create schedules for multiple employees
// #3: Per-employee transaction for atomicity
// ─────────────────────────────────────────────────────────────────────────────

router.post(
  "/officialtime/bulk-schedules",
  authenticateToken,
  async (req, res) => {
    const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
    if (!supervisorStatus) return;

    const { employeeIDs, blocks, records } = req.body || {};

    if (!employeeIDs || !Array.isArray(employeeIDs) || !employeeIDs.length)
      return res.status(400).json({
        message: "employeeIDs is required and must be a non-empty array.",
      });
    if (
      !(await assertEmployeesInSupervisorScope(
        res,
        supervisorStatus,
        employeeIDs,
      ))
    )
      return;
    if (!blocks || !Array.isArray(blocks) || !blocks.length)
      return res.status(400).json({
        message:
          "blocks is required and must contain at least one schedule block.",
      });
    if (!records || !Array.isArray(records) || !records.length)
      return res.status(400).json({
        message: "records is required and must contain at least one day row.",
      });

    // Validate time overlaps in the template rows
    for (const row of records) {
      const segments = getSegmentsForDayRow(row);
      const overlap = findOverlapInSegments(segments);
      if (overlap)
        return res.status(400).json({
          message: formatTimeOverlapMessage({
            day: row.day,
            employeeID: "multiple",
            segA: overlap.a,
            segB: overlap.b,
          }),
          overlap: buildTimeOverlapPayload({
            day: row.day,
            employeeID: "multiple",
            segA: overlap.a,
            segB: overlap.b,
          }),
        });
    }

    // #7: Duplicate day in template
    const dupDay = hasDuplicateDay(records);
    if (dupDay)
      return res.status(400).json({
        message: `Duplicate day "${dupDay}" found in records. Each day must appear only once.`,
      });

    for (const b of blocks) {
      if (!b || !b.startDate || !b.endDate)
        return res
          .status(400)
          .json({ message: "Each block must have startDate and endDate." });
      if (new Date(b.startDate) > new Date(b.endDate))
        return res.status(400).json({
          message: `Block startDate must be on or before endDate (${b.startDate} > ${b.endDate}).`,
        });
    }

    const results = [];

    for (const empIdRaw of employeeIDs) {
      const employeeID = String(empIdRaw || "").trim();
      if (!employeeID) continue;

      const empResult = { employeeID, inserted: 0, errors: [] };

      // Pre-check all blocks for this employee (#2: active-only)
      const blockOverlaps = [];
      for (const b of blocks) {
        const overlaps = await hasOverlappingRange(
          db,
          employeeID,
          b.startDate,
          b.endDate,
        );
        if (overlaps)
          blockOverlaps.push(
            `Overlap for ${employeeID} on ${b.startDate}–${b.endDate}`,
          );
      }
      if (blockOverlaps.length === blocks.length) {
        empResult.errors = blockOverlaps;
        results.push(empResult);
        continue;
      }

      // #3: Per-employee transaction
      let conn;
      try {
        conn = await getConnectionAsync(db);
        await beginTransaction(conn);
        await queryAsync(
          conn,
          "UPDATE officialtime SET status = 'inactive' WHERE employeeID = ?",
          [employeeID],
        );

        for (const b of blocks) {
          const overlaps = await hasOverlappingRange(
            conn,
            employeeID,
            b.startDate,
            b.endDate,
          );
          if (overlaps) {
            empResult.errors.push(
              `Overlap for ${employeeID} on ${b.startDate}–${b.endDate}`,
            );
            continue;
          }

          const academicYearVal = (() => {
            const ay = b.academicYear
              ? autoFormatAcademicYear(String(b.academicYear).trim())
              : ""; // #14
            const sem = b.semester ? String(b.semester).trim() : "";
            if (ay && sem) return `${ay} ${sem}`.trim();
            return ay || sem || null;
          })();

          const values = records.map((r) => [
            employeeID,
            academicYearVal,
            b.startDate,
            b.endDate,
            r.day ?? null,
            r.officialTimeIN ?? null,
            r.officialBreaktimeIN ?? null,
            r.officialBreaktimeOUT ?? null,
            r.officialTimeOUT ?? null,
            r.officialHonorariumTimeIN ?? null,
            r.officialHonorariumTimeOUT ?? null,
            r.officialServiceCreditTimeIN ?? null,
            r.officialServiceCreditTimeOUT ?? null,
            r.officialOverTimeIN ?? null,
            r.officialOverTimeOUT ?? null,
            "active",
            r.breaktime ?? null,
          ]);

          const insertResult = await queryAsync(
            conn,
            `
          INSERT INTO officialtime (
            employeeID, academicYear, startDate, endDate, day,
            officialTimeIN, officialBreaktimeIN, officialBreaktimeOUT, officialTimeOUT,
            officialHonorariumTimeIN, officialHonorariumTimeOUT,
            officialServiceCreditTimeIN, officialServiceCreditTimeOUT,
            officialOverTimeIN, officialOverTimeOUT, status, breaktime
          ) VALUES ?`,
            [values],
          );

          empResult.inserted += insertResult.affectedRows || 0;
        }

        await commitTransaction(conn);
      } catch (e) {
        await rollbackTransaction(conn); // #3: full rollback — employee's old schedules restored
        empResult.errors.push(
          `Transaction failed and was rolled back: ${e.message}`,
        );
        empResult.inserted = 0;
      } finally {
        releaseConnection(conn);
      }

      results.push(empResult);
    }

    const totalInserted = results.reduce(
      (sum, r) => sum + (r.inserted || 0),
      0,
    );

    try {
      const affectedEmployees = normalizeEmployeeList(employeeIDs);
      const failedCount = results.filter(
        (r) => Array.isArray(r.errors) && r.errors.length > 0,
      ).length;
      logAudit(
        req.user,
        `Bulk create official time (${employeeIDs.length} employees)`,
        "Official Time",
        null,
        affectedEmployees.length === 1 ? affectedEmployees[0] : null,
        buildOfficialTimeActionAuditDetails({
          source: "bulk-create",
          status: failedCount > 0 ? "partial" : "success",
          affectedEmployeeNumbers: affectedEmployees,
          blockCount: Array.isArray(blocks) ? blocks.length : null,
          rowCount:
            (Array.isArray(records) ? records.length : 0) *
            (Array.isArray(blocks) ? blocks.length : 0),
          insertedCount: totalInserted,
          failedCount,
          notes:
            failedCount > 0
              ? `${failedCount} employee(s) had errors during bulk create.`
              : null,
        }),
      );
    } catch (e) {
      console.error("Audit log error:", e);
    }

    res.json({ message: "Bulk schedules processed.", totalInserted, results });
    const notified = normalizeEmployeeList(employeeIDs);
    if (notified.length > 0) {
      notifyAttendanceChanged("official-time-updated", {
        scope: "officialtime",
        personIDs: notified,
      });
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// DELETE — remove an inactive official-time period only.
// Active schedules are refused. Matches the period by employee + start/end.
// ─────────────────────────────────────────────────────────────────────────────
router.delete(
  "/officialtimetable/:employeeID",
  authenticateToken,
  async (req, res) => {
    const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
    if (!supervisorStatus) return;

    const { employeeID } = req.params;
    if (
      !(await assertEmployeesInSupervisorScope(res, supervisorStatus, [
        employeeID,
      ]))
    )
      return;

    const startDate = normDate(req.query.startDate || req.body?.startDate);
    const endDate = normDate(req.query.endDate || req.body?.endDate);
    if (!startDate || !endDate) {
      return res.status(400).json({
        message: "startDate and endDate are required.",
      });
    }

    try {
      const rows = await new Promise((resolve, reject) => {
        db.query(
          `SELECT status, COUNT(*) AS cnt
           FROM officialtime
           WHERE employeeID = ?
             AND DATE(startDate) = ?
             AND DATE(endDate) = ?
           GROUP BY status`,
          [employeeID, startDate, endDate],
          (err, result) => (err ? reject(err) : resolve(result || [])),
        );
      });

      if (!rows.length) {
        return res.status(404).json({
          message: "No official time schedule found for that period.",
        });
      }

      // Admin roles (supervisorStatus.bypassed) may delete a period
      // regardless of status, matching the Delete button the UI shows them.
      const isAdminBypass = Boolean(supervisorStatus.bypassed);
      const activeCount = rows
        .filter((r) => String(r.status || "").toLowerCase() === "active")
        .reduce((sum, r) => sum + Number(r.cnt || 0), 0);
      if (activeCount > 0 && !isAdminBypass) {
        return res.status(409).json({
          message:
            "Only inactive official time can be deleted. Set this schedule inactive first, or delete a different period.",
        });
      }

      const deletedSchedule = await fetchScheduleRows(
        employeeID,
        `DATE(startDate) = ? AND DATE(endDate) = ?${isAdminBypass ? "" : " AND LOWER(status) = 'inactive'"}`,
        [startDate, endDate],
      );

      const result = await new Promise((resolve, reject) => {
        db.query(
          `DELETE FROM officialtime
           WHERE employeeID = ?
             AND DATE(startDate) = ?
             AND DATE(endDate) = ?
             ${isAdminBypass ? "" : "AND LOWER(status) = 'inactive'"}`,
          [employeeID, startDate, endDate],
          (err, deleteResult) => (err ? reject(err) : resolve(deleteResult)),
        );
      });

      const deletedCount = Number(result?.affectedRows || 0);
      if (!deletedCount) {
        return res.status(404).json({
          message: "No official time was deleted for that period.",
        });
      }

      try {
        logAudit(
          req.user,
          "Delete",
          "Official Time",
          employeeID,
          employeeID,
          {
            ...buildOfficialTimeActionAuditDetails({
              source: "delete-inactive-schedule",
              employeeID,
              affectedEmployeeNumbers: [employeeID],
              startDate,
              endDate,
              rowCount: deletedCount,
              notes: activeCount > 0
                ? "Deleted ACTIVE official time period (admin)"
                : "Deleted inactive official time period",
            }),
            operation: "delete",
            changes: scheduleAuditChanges(deletedSchedule, [], {
              before: { startDate, endDate },
              after: { startDate: null, endDate: null },
            }),
          },
        );
      } catch (e) {
        console.error("Audit log error:", e);
      }

      notifyAttendanceChanged("official-time-updated", {
        scope: "officialtime",
        personID: employeeID,
        startDate,
        endDate,
      });

      return res.json({
        message: activeCount > 0 ? "Active official time deleted." : "Inactive official time deleted.",
        deletedCount,
        startDate,
        endDate,
      });
    } catch (err) {
      console.error("Error deleting inactive official time:", err);
      return res.status(500).json({ error: err.message || "Database error" });
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// PUT — edit an existing active schedule
// [FIX] No longer silently falls back to "whatever is currently active" when
// origEndDate is missing or doesn't match. origEndDate is now required, and
// the update only proceeds if that exact (startDate, endDate) pair is still
// the active schedule in the DB — otherwise it returns a clear error instead
// of quietly redirecting the edit onto a different period.
//
// #28 [NEW]: Also now requires an ACTIVE supervisor assignment, exactly like
// the POST route above and the Excel-upload routes. Previously this route
// had no assignment-status check, so an expired supervisor could still edit
// schedules by calling the API directly even with the "Edit Schedule"
// button hidden client-side.
// ─────────────────────────────────────────────────────────────────────────────

router.put(
  "/officialtimetable/:employeeID",
  authenticateToken,
  async (req, res) => {
    // [NEW #28] Block if the caller's supervisor_assignment window isn't
    // currently active. ensureActiveSupervisorAssignment() sends the 403
    // response itself when blocked.
    const supervisorStatus = await ensureActiveSupervisorAssignment(req, res);
    if (!supervisorStatus) return;

    const { employeeID } = req.params;
    if (
      !(await assertEmployeesInSupervisorScope(res, supervisorStatus, [
        employeeID,
      ]))
    )
      return;
    const { startDate, endDate, origStartDate, origEndDate, records, saveSupervisorHistory } = req.body || {};

    if (!startDate)
      return res.status(400).json({ message: "startDate is required." });
    if (!endDate)
      return res.status(400).json({ message: "endDate is required." });
    if (new Date(startDate) > new Date(endDate))
      return res
        .status(400)
        .json({ message: "endDate cannot be before startDate." });
    if (!records || !Array.isArray(records) || !records.length)
      return res.status(400).json({ message: "No records provided." });

    const normalizedStartDate = normDate(startDate);
    const normalizedEndDate = normDate(endDate);
    const normalizedOrigEndDate = origEndDate ? normDate(origEndDate) : null;
    // origStartDate identifies the period when the start date itself is being
    // changed; older clients omit it, meaning the start date is unchanged.
    const normalizedOrigStartDate = origStartDate ? normDate(origStartDate) : normalizedStartDate;

    if (!normalizedStartDate)
      return res.status(400).json({ message: "Invalid startDate format." });
    if (!normalizedEndDate)
      return res.status(400).json({ message: "Invalid endDate format." });
    if (origEndDate && normalizedOrigEndDate === null)
      return res.status(400).json({ message: "Invalid origEndDate format." });
    if (origStartDate && !normalizedOrigStartDate)
      return res.status(400).json({ message: "Invalid origStartDate format." });

    // [FIX] origEndDate is now mandatory — it's the only reliable way to
    // identify exactly which schedule block the client meant to edit.
    // Falling back to "whatever endDate happens to be active for this
    // startDate" is what let edits land on the wrong period.
    if (!normalizedOrigEndDate) {
      return res.status(400).json({
        message:
          "origEndDate is required to identify which schedule period to update.",
      });
    }

    for (const row of records) {
      const segments = getSegmentsForDayRow(row);
      const overlap = findOverlapInSegments(segments);
      if (overlap)
        return res.status(422).json({
          message: formatTimeOverlapMessage({
            day: row.day,
            employeeID,
            segA: overlap.a,
            segB: overlap.b,
          }),
          overlap: buildTimeOverlapPayload({
            day: row.day,
            employeeID,
            segA: overlap.a,
            segB: overlap.b,
          }),
        });
    }

    const lookupStartDate = normalizedOrigStartDate;
    const lookupEndDate = normalizedOrigEndDate;
    // Admin roles may edit a period regardless of status; everyone else is
    // limited to the currently active schedule.
    const statusClause = supervisorStatus.bypassed ? "" : " AND status = 'active'";

    try {
      // [FIX] Strict existence check: the (startDate, lookupEndDate) pair
      // must currently be the ACTIVE schedule for this employee. If it
      // isn't — e.g. it was superseded by a newer schedule, or the client
      // opened a stale/non-active block — fail loudly instead of silently
      // updating a different period.
      const matchCheck = await new Promise((resolve, reject) => {
        db.query(
          `SELECT COUNT(*) AS cnt,
                  SUM(LOWER(status) = 'active') AS activeCnt
           FROM officialtime
           WHERE employeeID = ? AND startDate = ? AND endDate = ?${statusClause}`,
          [employeeID, lookupStartDate, lookupEndDate],
          (err, rows) => (err ? reject(err) : resolve(rows || [])),
        );
      });

      if (!matchCheck.length || Number(matchCheck[0].cnt) === 0) {
        return res.status(404).json({
          message: `This schedule (startDate ${lookupStartDate}, endDate ${lookupEndDate}) is not currently the active period for employee ${employeeID}, so it can't be edited. It may already have been superseded by a newer schedule — refresh and try again.`,
        });
      }

      // When the dates move, an active period must not overlap any other
      // active period (same rule as creating a schedule), excluding itself.
      const datesChanged =
        normalizedStartDate !== lookupStartDate || normalizedEndDate !== lookupEndDate;
      if (datesChanged && Number(matchCheck[0].activeCnt || 0) > 0) {
        const others = await new Promise((resolve, reject) => {
          db.query(
            `SELECT DISTINCT startDate, endDate FROM officialtime
             WHERE employeeID = ? AND status = 'active'
               AND startDate IS NOT NULL AND endDate IS NOT NULL
               AND NOT (DATE(startDate) = ? AND DATE(endDate) = ?)`,
            [employeeID, lookupStartDate, lookupEndDate],
            (err, rows) => (err ? reject(err) : resolve(rows || [])),
          );
        });
        const newS = new Date(normalizedStartDate).getTime();
        const newE = new Date(normalizedEndDate).getTime();
        const clash = others.find((row) => {
          const s = new Date(row.startDate).getTime();
          const e = new Date(row.endDate).getTime();
          return newS < e && s < newE;
        });
        if (clash) {
          return res.status(409).json({
            message: `The new date range (${normalizedStartDate}–${normalizedEndDate}) overlaps another active schedule (${normDate(clash.startDate)}–${normDate(clash.endDate)}) for employee ${employeeID}. Choose different dates.`,
          });
        }
      }

      const scheduleBefore = await fetchScheduleRows(
        employeeID,
        `startDate = ? AND endDate = ?${statusClause}`,
        [lookupStartDate, lookupEndDate],
      );

      let updatedCount = 0;
      for (const r of records) {
        const result = await new Promise((resolve, reject) => {
          db.query(
            `UPDATE officialtime SET startDate=?, endDate=?, officialTimeIN=?, officialBreaktimeIN=?, officialBreaktimeOUT=?, officialTimeOUT=?, officialHonorariumTimeIN=?, officialHonorariumTimeOUT=?, officialServiceCreditTimeIN=?, officialServiceCreditTimeOUT=?, officialOverTimeIN=?, officialOverTimeOUT=?, breaktime=?
           WHERE employeeID=? AND startDate=? AND endDate=? AND day=?${statusClause}`,
            [
              normalizedStartDate,
              normalizedEndDate,
              r.officialTimeIN ?? null,
              r.officialBreaktimeIN ?? null,
              r.officialBreaktimeOUT ?? null,
              r.officialTimeOUT ?? null,
              r.officialHonorariumTimeIN ?? null,
              r.officialHonorariumTimeOUT ?? null,
              r.officialServiceCreditTimeIN ?? null,
              r.officialServiceCreditTimeOUT ?? null,
              r.officialOverTimeIN ?? null,
              r.officialOverTimeOUT ?? null,
              r.breaktime ?? null,
              employeeID,
              lookupStartDate,
              lookupEndDate,
              r.day ?? null,
            ],
            (err, result) => (err ? reject(err) : resolve(result)),
          );
        });
        updatedCount += result.affectedRows || 0;
      }

      if (!updatedCount) {
        return res.status(404).json({
          message: `No active rows were updated for employee ${employeeID}. Ensure the selected schedule still exists and is active.`,
        });
      }

      try {
        logAudit(req.user, "Edited official time schedule", "Official Time", null, employeeID, {
          operation: "update",
          period_start: normalizedStartDate,
          period_end: normalizedEndDate,
          changes: scheduleAuditChanges(
            scheduleBefore,
            // Days not in this edit keep their old times
            [
              ...scheduleBefore.filter((b) => !records.some((r) => r.day === b.day)),
              ...records,
            ],
            {
              before: { startDate: lookupStartDate, endDate: lookupEndDate },
              after: { startDate: normalizedStartDate, endDate: normalizedEndDate },
            },
          ),
        });
      } catch (e) {
        console.error("Audit log error:", e);
      }

      if (saveSupervisorHistory === true) {
        try {
          await saveSupervisorOfficialTimeSnapshot({
            user: req.user,
            employeeID,
            startDate: normalizedStartDate,
            endDate: normalizedEndDate,
          });
        } catch (historyErr) {
          console.error("Error saving supervisor official-time snapshot:", historyErr);
        }
      }

      let autoAttendance = { inserted: 0, skipped: 0, errors: [] };
      try {
        autoAttendance = await fillExemptAttendance({
          startDate: normalizedStartDate,
          endDate: normalizedEndDate,
          employeeIDs: [employeeID],
        });
      } catch (autoErr) {
        autoAttendance.errors = [
          `Auto-attendance trigger failed: ${autoErr.message}`,
        ];
      }

      res.json({
        message: "Official time updated successfully.",
        updated: updatedCount,
        autoAttendance: {
          inserted: autoAttendance.inserted,
          skipped: autoAttendance.skipped,
        },
        warnings: autoAttendance.errors.length
          ? autoAttendance.errors
          : undefined,
      });
      notifyAttendanceChanged("official-time-updated", {
        scope: "officialtime",
        personID: employeeID,
        startDate: normalizedStartDate,
        endDate: normalizedEndDate,
      });
    } catch (err) {
      console.error("Error updating official time:", err);
      res.status(500).json({ error: err.message || "Database error" });
    }
  },
);

router.get("/officialtime/past-periods", authenticateToken, (req, res) => {
  const supervisorEmployeeNumber =
    req.user?.employeeNumber || req.user?.employeeID || req.user?.id;

  db.query(
    `SELECT sa.id, sa.departmentCode, dt.description AS department, sa.start, sa.end, sa.status, sa.createdAt, sa.updatedAt
     FROM supervisor_assignment sa
     LEFT JOIN department_table dt ON dt.code = sa.departmentCode
     WHERE sa.supervisorEmployeeNumber = ?
     ORDER BY COALESCE(sa.updatedAt, sa.createdAt) DESC,
              sa.createdAt DESC,
              sa.id DESC`,
    [supervisorEmployeeNumber],
    (err, rows) => {
      if (err) return res.status(500).json({ error: err.message });

      const now = new Date();
      res.json(
        (rows || []).map((r) => {
          const s = toDateTime(r.start);
          const e = toDateTime(r.end);
          const isCurrentlyActive =
            Number(r.status) === 0 && (!s || s <= now) && (!e || e >= now);
          return {
            id: r.id,
            department: r.department || r.departmentCode,
            startDate: r.start,
            endDate: r.end,
            // fallback period for assignments saved without start/end dates
            assignedAt: r.createdAt,
            endedAt: Number(r.status) === 0 ? null : r.updatedAt,
            active: isCurrentlyActive,
          };
        }),
      );
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// PAST PERIODS — supervisor_assignment history + audit_log cross-reference
// ─────────────────────────────────────────────────────────────────────────────

// GET /officialtime/past-periods/:id/changed-employees
// :id = supervisor_assignment.id. Resolves that assignment's department,
// then finds distinct employees whose Official Time audit entry contains
// this supervisor_assignment ID.
router.get(
  "/officialtime/past-periods/:id/changed-employees",
  authenticateToken,
  (req, res) => {
    const { id } = req.params;

    db.query(
      `SELECT sa.departmentCode, sa.start, sa.end
       FROM supervisor_assignment sa
       WHERE sa.id = ? LIMIT 1`,
      [id],
      (err, saRows) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!saRows.length)
          return res.status(404).json({ error: "Period not found." });

        const { departmentCode } = saRows[0];

        db.query(
          `SELECT h.employeeID AS employeeNumber,
                  COUNT(*) AS changeCount,
                  CONCAT_WS(' ', p.firstName, p.middleName, p.lastName, p.nameExtension) AS name
           FROM officialtime_history h
           LEFT JOIN person_table p
             ON p.agencyEmployeeNum = h.employeeID
           WHERE h.supervisor_assignment_id = ?
             AND h.employeeID IS NOT NULL
             AND h.employeeID <> ''
             AND EXISTS (
               SELECT 1
               FROM department_assignment da
               WHERE TRIM(CAST(da.employeeNumber AS CHAR)) = TRIM(CAST(h.employeeID AS CHAR))
                 AND (da.code = ? OR da.designatedOfficeCode = ?)
             )
           GROUP BY h.employeeID, name
           ORDER BY name IS NULL, name ASC`,
          [Number(id), departmentCode, departmentCode],
          (err2, rows) => {
            if (err2) return res.status(500).json({ error: err2.message });
            res.json(
              (rows || []).map((row) => ({
                employeeNumber: row.employeeNumber,
                name: row.name && row.name.trim() ? row.name.trim() : `Employee ${row.employeeNumber}`,
                changeCount: Number(row.changeCount) || 0,
              })),
            );
          },
        );
      },
    );
  },
);

// GET /officialtime/past-periods/:id/employees/:employeeNumber/changes
// Returns that employee's current officialtime day-rows (best-effort — see
// note below) plus a changedFields list parsed from audit_log.details_json
// when possible.
router.get(
  "/officialtime/past-periods/:id/employees/:employeeNumber/changes",
  authenticateToken,
  (req, res) => {
    const { id, employeeNumber } = req.params;

    db.query(
      `SELECT sa.departmentCode, sa.start, sa.end
       FROM supervisor_assignment sa
       WHERE sa.id = ? LIMIT 1`,
      [id],
      (err, saRows) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!saRows.length)
          return res.status(404).json({ error: "Period not found." });

        const { start, end } = saRows[0];
        const periodStart = toDateTime(start);
        const periodEnd = toDateTime(end);

        // Pull every audit_log row for this employee, most recent first, and
        // retain only entries belonging to this supervisor assignment.
        db.query(
          `SELECT logID, action, timestamp, record_id, details_json
           FROM audit_log
           WHERE table_name = 'Official Time'
             AND targetEmployeeNumber = ?
           ORDER BY timestamp DESC`,
          [employeeNumber],
          (err2, auditRows) => {
            if (err2) return res.status(500).json({ error: err2.message });

            const filteredAuditRows = (auditRows || []).filter((row) => {
              const timestamp = toDateTime(row.timestamp);
              return (
                timestamp &&
                periodStart &&
                periodEnd &&
                timestamp >= periodStart &&
                timestamp <= periodEnd
              );
            });

            // Best-effort field-level diff extraction. details_json's exact
            // schema isn't confirmed yet — this tries a couple of likely
            // shapes and silently skips anything it can't parse. Tighten
            // this once the real details_json structure is confirmed.
            const changedFields = [];
            for (const row of filteredAuditRows) {
              let parsed;
              try {
                parsed = JSON.parse(row.details_json || "{}");
              } catch {
                continue;
              }
              // Shape A: { records: [{ day, officialTimeIN, ... }] }
              if (Array.isArray(parsed.records)) {
                for (const rec of parsed.records) {
                  if (!rec.day) continue;
                  Object.keys(rec).forEach((k) => {
                    if (k !== "day") changedFields.push({ day: rec.day, field: k });
                  });
                }
              }
              // Shape B: { changedFields: [{ day, field }] }
              if (Array.isArray(parsed.changedFields)) {
                changedFields.push(...parsed.changedFields);
              }
              // Shape C: { day, field } flat (single-field edit)
              if (parsed.day && parsed.field) {
                changedFields.push({ day: parsed.day, field: parsed.field });
              }
            }

            // Use the newest schedule snapshot captured while this
            // supervisor assignment was active. Do not read live officialtime
            // rows here because later edits would overwrite this period's view.
            db.query(
              `SELECT snapshot_data
               FROM officialtime_history
               WHERE employeeID = ? AND supervisor_assignment_id = ?
               ORDER BY id DESC
               LIMIT 1`,
              [employeeNumber, Number(id)],
              (err3, snapshotRows) => {
                if (err3) return res.status(500).json({ error: err3.message });

                let records = [];
                if (snapshotRows?.[0]?.snapshot_data) {
                  try {
                    records = JSON.parse(snapshotRows[0].snapshot_data) || [];
                  } catch {
                    records = [];
                  }
                }

                res.json({
                  records,
                  changedFields,
                  auditEntries: filteredAuditRows.map((r) => ({
                    logID: r.logID,
                    action: r.action,
                    timestamp: r.timestamp,
                  })),
                });
              },
            );
          },
        );
      },
    );
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// DAY-PATTERN PRESETS ("Patterns") — shared by all admins
// ─────────────────────────────────────────────────────────────────────────────
// Saved weekly shortcuts (e.g. "Mon–Thu 7–6") used to pre-fill the Create
// Schedule modal. Previously kept only in the browser's localStorage, so they
// vanished on another computer/browser; now stored here and shared.

const PATTERN_COLOR_RE = /^#[0-9a-f]{3,8}$/i;
const PATTERN_NAME_MAX = 80;

const patternQuery = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows))),
  );

let patternTableReady = null;
function ensurePatternTable() {
  if (!patternTableReady) {
    patternTableReady = patternQuery(
      `CREATE TABLE IF NOT EXISTS official_time_patterns (
        id INT(11) NOT NULL AUTO_INCREMENT,
        name VARCHAR(${PATTERN_NAME_MAX}) NOT NULL,
        days VARCHAR(200) NOT NULL COMMENT 'JSON array of day names',
        time_in VARCHAR(16) NOT NULL,
        time_out VARCHAR(16) NOT NULL,
        color VARCHAR(16) NULL DEFAULT NULL,
        created_by VARCHAR(64) NULL DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_official_time_pattern_name (name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Shared Official Time day-pattern presets'`,
    ).catch((err) => {
      patternTableReady = null; // retry on the next request
      throw err;
    });
  }
  return patternTableReady;
}

function rowToPattern(r) {
  let days = [];
  try {
    days = JSON.parse(r.days);
  } catch {
    days = [];
  }
  return {
    id: String(r.id),
    name: r.name,
    days: Array.isArray(days) ? days : [],
    timeIn: r.time_in,
    timeOut: r.time_out,
    color: r.color || null,
    createdBy: r.created_by || null,
  };
}

/** Validates and normalizes a pattern from the request body; returns { error } or { value }. */
function normalizePatternInput(body) {
  const name = String(body?.name || "").trim();
  if (!name) return { error: "Pattern name is required." };
  if (name.length > PATTERN_NAME_MAX)
    return { error: `Pattern name must be ${PATTERN_NAME_MAX} characters or fewer.` };
  const days = Array.isArray(body?.days)
    ? DAYS_ORDER.filter((d) => body.days.includes(d))
    : [];
  if (!days.length) return { error: "Choose at least one working day." };
  const timeIn = String(body?.timeIn || "").trim();
  const timeOut = String(body?.timeOut || "").trim();
  if (!VALID_TIME_RE.test(timeIn) || !VALID_TIME_RE.test(timeOut))
    return { error: "Time In and Time Out must look like 08:00:00 AM." };
  const color = body?.color && PATTERN_COLOR_RE.test(String(body.color)) ? String(body.color) : null;
  return { value: { name, days, timeIn, timeOut, color } };
}

router.get("/officialtime/patterns", authenticateToken, async (req, res) => {
  try {
    await ensurePatternTable();
    const rows = await patternQuery(
      "SELECT * FROM official_time_patterns ORDER BY created_at, id",
    );
    res.json(rows.map(rowToPattern));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/officialtime/patterns", authenticateToken, async (req, res) => {
  if (!isOfficialTimeAdminRole(req.user))
    return res.status(403).json({ error: "Only administrators can save patterns." });
  const { error, value } = normalizePatternInput(req.body);
  if (error) return res.status(400).json({ error });
  try {
    await ensurePatternTable();
    const result = await patternQuery(
      `INSERT INTO official_time_patterns (name, days, time_in, time_out, color, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        value.name,
        JSON.stringify(value.days),
        value.timeIn,
        value.timeOut,
        value.color,
        req.user?.employeeNumber || null,
      ],
    );
    const [row] = await patternQuery(
      "SELECT * FROM official_time_patterns WHERE id = ?",
      [result.insertId],
    );
    try {
      logAudit(req.user, "Create", "official_time_patterns", result.insertId, null, {
        name: value.name,
        operation: "create",
        changes: diffRows("create", null, {
          name: value.name,
          days: value.days.join(", "),
          time_in: value.timeIn,
          time_out: value.timeOut,
        }),
      });
    } catch {
      /* audit is best-effort */
    }
    res.status(201).json(rowToPattern(row));
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY")
      return res.status(409).json({ error: `A pattern named "${value.name}" already exists.` });
    res.status(500).json({ error: err.message });
  }
});

// One-time move of patterns a browser saved in localStorage before patterns
// were stored here. Names that already exist are skipped, so re-sending is safe.
router.post("/officialtime/patterns/import", authenticateToken, async (req, res) => {
  if (!isOfficialTimeAdminRole(req.user))
    return res.status(403).json({ error: "Only administrators can save patterns." });
  const incoming = Array.isArray(req.body?.patterns) ? req.body.patterns.slice(0, 100) : [];
  try {
    await ensurePatternTable();
    let imported = 0;
    for (const p of incoming) {
      const { value } = normalizePatternInput(p);
      if (!value) continue;
      const result = await patternQuery(
        `INSERT IGNORE INTO official_time_patterns (name, days, time_in, time_out, color, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          value.name,
          JSON.stringify(value.days),
          value.timeIn,
          value.timeOut,
          value.color,
          req.user?.employeeNumber || null,
        ],
      );
      imported += result.affectedRows || 0;
    }
    const rows = await patternQuery(
      "SELECT * FROM official_time_patterns ORDER BY created_at, id",
    );
    res.json({ imported, patterns: rows.map(rowToPattern) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/officialtime/patterns/:id", authenticateToken, async (req, res) => {
  if (!isOfficialTimeAdminRole(req.user))
    return res.status(403).json({ error: "Only administrators can delete patterns." });
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid pattern id." });
  try {
    await ensurePatternTable();
    const [row] = await patternQuery("SELECT * FROM official_time_patterns WHERE id = ?", [id]);
    if (!row) return res.status(404).json({ error: "Pattern not found." });
    await patternQuery("DELETE FROM official_time_patterns WHERE id = ?", [id]);
    try {
      logAudit(req.user, "Delete", "official_time_patterns", id, null, {
        name: row.name,
        operation: "delete",
        changes: diffRows("delete", {
          name: row.name,
          days: (() => {
            try {
              const d = JSON.parse(row.days);
              return Array.isArray(d) ? d.join(", ") : row.days;
            } catch {
              return row.days;
            }
          })(),
          time_in: row.time_in,
          time_out: row.time_out,
        }, null),
      });
    } catch {
      /* audit is best-effort */
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;