const db = require("../db");

/**
 * Run `fn` while holding a MariaDB named lock (GET_LOCK), so check-then-write sequences on the
 * same key (e.g. one employee's CTO ledger) cannot interleave, across requests and processes.
 * The lock lives on its own pooled connection and is always released.
 */
const withNamedLock = async (key, fn, timeoutSeconds = 15) => {
  const conn = await db.promise().getConnection();
  const name = `hris:${String(key)}`.slice(0, 64);
  let locked = false;
  try {
    const [[row]] = await conn.query("SELECT GET_LOCK(?, ?) AS got", [name, timeoutSeconds]);
    if (Number(row?.got) !== 1) {
      throw Object.assign(new Error("Another update for this employee is in progress. Please try again."), { status: 409, code: "BUSY" });
    }
    locked = true;
    return await fn();
  } finally {
    try {
      if (locked) await conn.query("SELECT RELEASE_LOCK(?)", [name]);
    } finally {
      conn.release();
    }
  }
};

module.exports = { withNamedLock };
