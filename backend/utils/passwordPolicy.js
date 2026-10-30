const bcrypt = require('bcryptjs');
const db = require('../db');

// The rules an admin sets under Admin Security -> "Password rules and protection".
// They are stored as one JSON setting; anything not saved yet uses these defaults,
// which are the values that card shows.
const POLICY_KEY = 'confidential_password_policy';
const DEFAULT_POLICY = {
  minLength: 8,
  upperLower: true,
  requireNumber: true,
  requireSymbol: true,
  blockCommon: true,
  preventReuse: 5,
  requireCurrent: true,
};

const COMMON_PASSWORDS = [
  'password', 'payroll', 'admin', '123456', 'qwerty', 'letmein',
  'welcome', 'hris', 'iloveyou', 'abc123', '111111',
];

const HISTORY_KEEP = 20;

// Progressive lockout. The card sets the number of wrong passwords (lockAttempts) and the
// length of the FIRST lock (lockMinutes). Each time the account is locked again, the lock gets
// longer (x1, x5, x20); the 4th lock cannot be waited out: an administrator has to reset it.
const LOCK_MULTIPLIERS = [1, 5, 20];
const HARD_LOCK_LEVEL = LOCK_MULTIPLIERS.length + 1;

[
  'ALTER TABLE users ADD COLUMN lockout_level INT NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN admin_locked TINYINT(1) NOT NULL DEFAULT 0',
].forEach((sql) => {
  db.query(sql, (err) => {
    if (err && err.code !== 'ER_DUP_FIELDNAME') console.error('Lockout migration:', err.message);
  });
});

db.query(
  `CREATE TABLE IF NOT EXISTS password_history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employeeNumber VARCHAR(64) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ph_employee (employeeNumber)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  (err) => {
    if (err) console.error('Failed to ensure password_history table:', err.message);
  },
);

const q = (sql, params = []) => db.promise().query(sql, params).then(([rows]) => rows);

const getPolicy = async () => {
  try {
    const rows = await q('SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1', [POLICY_KEY]);
    const saved = rows[0] && rows[0].setting_value ? JSON.parse(rows[0].setting_value) : {};
    const merged = { ...DEFAULT_POLICY, ...saved };
    merged.minLength = Math.max(6, parseInt(merged.minLength, 10) || DEFAULT_POLICY.minLength);
    merged.preventReuse = Math.max(0, parseInt(merged.preventReuse, 10) || 0);
    merged.requireCurrent = merged.requireCurrent !== false;
    return merged;
  } catch {
    return { ...DEFAULT_POLICY };
  }
};

// Returns a message for the first rule the password breaks, or null when it is fine
const validate = (policy, password) => {
  const pw = String(password || '');
  if (pw.length < policy.minLength) return `Password must be at least ${policy.minLength} characters.`;
  if (policy.upperLower && !(/[a-z]/.test(pw) && /[A-Z]/.test(pw))) {
    return 'Password needs both upper and lower case letters.';
  }
  if (policy.requireNumber && !/\d/.test(pw)) return 'Password needs at least one number.';
  if (policy.requireSymbol && !/[^A-Za-z0-9]/.test(pw)) return 'Password needs at least one symbol.';
  if (policy.blockCommon && COMMON_PASSWORDS.some((c) => pw.toLowerCase().includes(c))) {
    return 'Password is too common. Avoid words like "password", "payroll" or "admin".';
  }
  return null;
};

// A new password may not equal the current one, nor any of the last N. Also hands back
// the current hash so the caller can file it into the history once the change succeeds.
const checkReuse = async (employeeNumber, password, policy) => {
  const current = await q('SELECT password FROM users WHERE employeeNumber = ? LIMIT 1', [employeeNumber]);
  const currentHash = current[0] ? current[0].password : null;
  if (currentHash && (await bcrypt.compare(password, currentHash))) return { reused: true, currentHash };
  if (policy.preventReuse > 0) {
    const rows = await q(
      'SELECT password_hash FROM password_history WHERE employeeNumber = ? ORDER BY id DESC LIMIT ?',
      [employeeNumber, policy.preventReuse],
    );
    for (const r of rows) {
      if (await bcrypt.compare(password, r.password_hash)) return { reused: true, currentHash };
    }
  }
  return { reused: false, currentHash };
};

const getLockoutSettings = async () => {
  try {
    const rows = await q('SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1', [POLICY_KEY]);
    const saved = rows[0] && rows[0].setting_value ? JSON.parse(rows[0].setting_value) : {};
    const attempts = parseInt(saved.lockAttempts, 10);
    const minutes = parseInt(saved.lockMinutes, 10);
    return {
      attempts: attempts >= 1 && attempts <= 20 ? attempts : 5,
      baseMinutes: minutes >= 1 && minutes <= 240 ? minutes : 15,
    };
  } catch {
    return { attempts: 5, baseMinutes: 15 };
  }
};

const reuseMessage = (policy) =>
  policy.preventReuse > 0
    ? `You cannot reuse one of your last ${policy.preventReuse} passwords.`
    : 'Your new password must be different from the current one.';

const recordHistory = async (employeeNumber, oldHash) => {
  if (!employeeNumber || !oldHash) return;
  try {
    await q('INSERT INTO password_history (employeeNumber, password_hash) VALUES (?, ?)', [employeeNumber, oldHash]);
    await q(
      `DELETE FROM password_history WHERE employeeNumber = ? AND id NOT IN (
         SELECT id FROM (SELECT id FROM password_history WHERE employeeNumber = ? ORDER BY id DESC LIMIT ?) t
       )`,
      [employeeNumber, employeeNumber, HISTORY_KEEP],
    );
  } catch (e) {
    console.error('password_history write failed:', e.message);
  }
};

module.exports = { DEFAULT_POLICY, LOCK_MULTIPLIERS, HARD_LOCK_LEVEL, getLockoutSettings, getPolicy, validate, checkReuse, reuseMessage, recordHistory };
