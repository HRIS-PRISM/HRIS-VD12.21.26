// db.js
const mysql = require('mysql2');
require('dotenv').config();

const getDbHost = () => {
  if (process.env.NODE_ENV === 'production') {
    return process.env.DB_HOST_PUBLIC;
  } else if (process.env.NODE_ENV === 'local') {
    return process.env.DB_HOST_LOCAL;
  } else {
    return 'localhost'; // fallback
  }
};

/** Pool sized for concurrent HRIS use (attendance + auth + sockets). */
const connectionLimit = Math.max(
  10,
  parseInt(process.env.DB_CONNECTION_LIMIT || '40', 10) || 40,
);
const queueLimit = Math.max(
  0,
  parseInt(process.env.DB_QUEUE_LIMIT || '200', 10) || 200,
);

const pool = mysql.createPool({
  host: getDbHost(),
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit,
  queueLimit,
  connectTimeout: 15000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  dateStrings: ['DATE', 'DATETIME', 'TIMESTAMP'], // To avoide timezone issues
});

// ── Keep request context across query callbacks ──────────────────────────────
// mysql2 runs callbacks from the socket's own async context, so request-scoped state
// (AsyncLocalStorage — used by the audit trail to know which request wrote an entry)
// would be lost or, worse, belong to another request. Binding each callback to the
// caller's context fixes that without changing query behaviour. Promise-based calls
// already keep their context through await.
const { AsyncResource } = require('async_hooks');
const { Connection } = mysql; // public export; PoolConnection extends it

const bindLastCallback = (args) => {
  const last = args.length - 1;
  if (last >= 0 && typeof args[last] === 'function') {
    args[last] = AsyncResource.bind(args[last]);
  }
  return args;
};

if (!Connection.prototype.__auditContextBound) {
  ['query', 'execute'].forEach((method) => {
    const original = Connection.prototype[method];
    Connection.prototype[method] = function boundQuery(...args) {
      return original.apply(this, bindLastCallback(args));
    };
  });
  Connection.prototype.__auditContextBound = true;
}

['query', 'execute', 'getConnection'].forEach((method) => {
  const original = pool[method].bind(pool);
  pool[method] = (...args) => original(...bindLastCallback(args));
});

module.exports = pool;
