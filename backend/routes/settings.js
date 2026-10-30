const express = require('express');
const router = express.Router();
const db = require('../db');
const path = require('path');
const fs = require('fs');
const { upload } = require('../middleware/upload');
const { authenticateToken, requireAdmin, requireTechnical, logAudit } = require('../middleware/auth');

// ── Generalized default settings ─────────────────────────────────────────────
const DEFAULT_SETTINGS = {
  primaryColor:                '#894444',
  secondaryColor:              '#6d2323',
  accentColor:                 '#FFFFFF',
  textColor:                   '#FFFFFF',
  textPrimaryColor:            '#6D2323',
  textSecondaryColor:          '#FFFFFF',
  hoverColor:                  '#512424',
  backgroundColor:             '#FFFFFF',
  sidebarGradientEnd:          '#3a0f0f',
  institutionLogo:             '',
  hrisLogo:                    '',
  institutionName:             'Institution Name',
  institutionAddress:          'Institute Address',
  systemName:                  'Human Resources Information System',
  institutionAbbreviation:     'INST ABBREV',
  footerText:                  '© 2026 - HUMAN RESOURCES INFORMATION SYSTEM.  ALL RIGHTS RESERVED.',
  copyrightSymbol:             '©',
  enableWatermark:             'true',
  actionButtonColor:           '#6d2323',
  actionButtonHoverColor:      '#a31d1d',
  destructiveButtonColor:      '#6c757d',
  destructiveButtonHoverColor: '#5a6268',
  // Modal / Dialog colors
  modalBackgroundColor:        '#FFFFFF',
  modalHeaderColor:            '#6d2323',
  modalHeaderTextColor:        '#FFFFFF',
  modalBodyTextColor:          '#333333',
  modalBorderColor:            '#894444',
  // Footer contact
  adminEmail:                  'hrinformationsystemhris@gmail.com',
  // Payslip certifier
  certifierName:               'Default Certifier',
  certifierPosition:           'Default Position',
};

// ── Helper: convert DB rows array → settings object ──────────────────────────
const rowsToSettings = (rows) => {
  const settings = {};
  rows.forEach((row) => {
    settings[row.setting_key] =
      row.setting_key === 'enableWatermark'
        ? row.setting_value === 'true'
        : row.setting_value;
  });
  return settings;
};

// ── Helper: merge fetched settings with defaults (fills any missing keys) ─────
const mergeWithDefaults = (fetched) => {
  const merged = { ...DEFAULT_SETTINGS };
  Object.keys(fetched).forEach((key) => {
    merged[key] = fetched[key];
  });
  return merged;
};

// ── Settings audit ───────────────────────────────────────────────────────────
// Each save is logged as one "Updated system setting(s)" entry whose description
// says what it did ("Made the first name required on the registration form") and
// whose changes list each value before → after.

const REGISTRATION_FIELD_LABELS = {
  firstName: 'first name',
  middleName: 'middle name',
  lastName: 'last name',
  nameExtension: 'name extension',
  email: 'email',
  employeeNumber: 'employee number',
  employmentCategory: 'employment category',
  department: 'department',
  password: 'password',
};

/** 'institutionName' / 'global_mfa_enabled' → 'institution name' / 'global mfa enabled' */
const humanizeKey = (key) =>
  String(key)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();

const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** 'a' · 'a and b' · 'a, b and c' */
const joinWords = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const parseJsonObject = (value) => {
  if (value && typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const MAX_AUDIT_VALUE = 200;
const auditValue = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^data:[^;]+;base64,/.test(s)) return '(file data)';
  return s.length > MAX_AUDIT_VALUE ? `${s.slice(0, MAX_AUDIT_VALUE)}…` : s;
};

const isTrue = (v) => v === true || String(v).toLowerCase() === 'true';

/**
 * What one setting change did → { phrases: [...], changes: [...] }.
 * phrases are sentence fragments joined into the entry's description.
 */
const describeSettingChange = (key, oldRaw, newRaw) => {
  if (key === 'registration_field_requirements') {
    const before = parseJsonObject(oldRaw) || {};
    const after = parseJsonObject(newRaw) || {};
    const required = [];
    const optional = [];
    const changes = [];
    Object.keys(after).forEach((field) => {
      const was = field in before ? isTrue(before[field]) : null;
      const now = isTrue(after[field]);
      if (was === now) return;
      const label = REGISTRATION_FIELD_LABELS[field] || humanizeKey(field);
      (now ? required : optional).push(`the ${label}`);
      changes.push({
        field,
        label: capitalize(label),
        old: was === null ? null : was ? 'Required' : 'Optional',
        new: now ? 'Required' : 'Optional',
      });
    });
    const parts = [];
    if (required.length) parts.push(`${joinWords(required)} required`);
    if (optional.length) parts.push(`${joinWords(optional)} optional`);
    return {
      phrases: parts.length ? [`made ${parts.join(' and ')} on the registration form`] : [],
      changes,
    };
  }

  if (key === 'global_mfa_enabled') {
    const was = oldRaw === undefined || oldRaw === null ? null : isTrue(oldRaw);
    const now = isTrue(newRaw);
    if (was === now) return { phrases: [], changes: [] };
    return {
      phrases: [`${now ? 'enabled' : 'disabled'} two-factor authentication for all users`],
      changes: [{
        field: key,
        label: 'Two-factor authentication',
        old: was === null ? null : was ? 'Enabled' : 'Disabled',
        new: now ? 'Enabled' : 'Disabled',
      }],
    };
  }

  if (key === 'enableWatermark') {
    const was = oldRaw === undefined || oldRaw === null ? null : isTrue(oldRaw);
    const now = isTrue(newRaw);
    if (was === now) return { phrases: [], changes: [] };
    return {
      phrases: [`${now ? 'enabled' : 'disabled'} the watermark`],
      changes: [{
        field: key,
        label: 'Watermark',
        old: was === null ? null : was ? 'Enabled' : 'Disabled',
        new: now ? 'Enabled' : 'Disabled',
      }],
    };
  }

  const oldVal = auditValue(oldRaw);
  const newVal = auditValue(typeof newRaw === 'boolean' ? String(newRaw) : newRaw);
  if (oldVal === newVal) return { phrases: [], changes: [] };
  const label = humanizeKey(key);
  return {
    phrases: [describeValueEdit(label, oldVal, newVal)],
    changes: [{ field: key, label: capitalize(label), old: oldVal, new: newVal }],
  };
};

/** Short, single-line values are quoted in the sentence; long ones (footer text, logos) are not. */
const SENTENCE_VALUE_MAX = 40;
const quotable = (v) =>
  v != null && v.length <= SENTENCE_VALUE_MAX && !/[\r\n]/.test(v) && v !== '(file data)';

/**
 *   changed the copyright symbol from "©" to "℗"
 *   set the certifier name to "Juan Dela Cruz"     (was empty)
 *   cleared the admin email                        (now empty)
 *   updated the footer text                        (values too long to quote)
 */
const describeValueEdit = (label, oldVal, newVal) => {
  if (oldVal == null) return quotable(newVal) ? `set the ${label} to "${newVal}"` : `set the ${label}`;
  if (newVal == null) return `cleared the ${label}`;
  if (quotable(oldVal) && quotable(newVal)) return `changed the ${label} from "${oldVal}" to "${newVal}"`;
  return `updated the ${label}`;
};

/**
 * setting_key → the value in effect before the save. A key with no saved row
 * falls back to its default — that is what the page showed, so saving the
 * default unchanged is not a change.
 */
const readSettingValues = (keys, callback) => {
  if (!keys.length) return callback(null, {});
  db.query(
    'SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN (?)',
    [keys],
    (err, rows) => {
      if (err) return callback(err);
      const values = {};
      keys.forEach((k) => {
        if (DEFAULT_SETTINGS[k] !== undefined) values[k] = DEFAULT_SETTINGS[k];
      });
      (rows || []).forEach((r) => { values[r.setting_key] = r.setting_value; });
      callback(null, values);
    },
  );
};

/**
 * Log one save of one or more settings. Every change is named in the description:
 *   'Changed the copyright symbol from "©" to "℗" and updated the footer text'
 */
const logSettingsAudit = (req, oldValues, newValues) => {
  const clauses = [];
  const changes = [];
  Object.keys(newValues).forEach((key) => {
    const { phrases, changes: c } = describeSettingChange(key, oldValues[key], newValues[key]);
    changes.push(...c);
    clauses.push(...phrases);
  });

  const description = clauses.length
    ? capitalize(joinWords(clauses))
    : 'Saved system settings (no change)';

  const keys = Object.keys(newValues);
  // The global two-factor switch gets its own wording, like an employee's own switch
  // ("Turned off two-factor authentication") — it applies to every account at sign-in
  const globalMfaChange = changes.find((c) => c.field === 'global_mfa_enabled');
  const action = keys.length === 1 && globalMfaChange
    ? `Turned ${globalMfaChange.new === 'Enabled' ? 'on' : 'off'} two-factor authentication for all employees`
    : keys.length === 1 ? 'Updated system setting' : 'Updated system settings';
  logAudit(
    req.user,
    action,
    'system_settings',
    null,
    null,
    {
      operation: 'update',
      description,
      setting_keys: keys.slice(0, 40),
      changes,
    },
  );
};

// ============================================
// SYSTEM SETTINGS ROUTES
// ============================================

// GET all system settings
router.get('/api/system-settings', (req, res) => {
  console.log('GET /api/system-settings called');

  db.query("SHOW TABLES LIKE 'system_settings'", (err, tables) => {
    if (err) {
      console.error('Error checking table:', err);
      return res.status(500).json({ error: 'Database error', details: err.message });
      return res.status(500).json({ error: 'Database error', details: err.message });
    }

    if (tables.length === 0) {
      console.warn('system_settings table does not exist — returning defaults');
      return res.json(DEFAULT_SETTINGS);
      console.warn('system_settings table does not exist — returning defaults');
      return res.json(DEFAULT_SETTINGS);
    }

    db.query('SELECT * FROM system_settings', (err, rows) => {
      if (err) {
        console.error('Error fetching system settings:', err);
        return res.status(500).json({ error: 'Failed to fetch system settings', details: err.message });
        return res.status(500).json({ error: 'Failed to fetch system settings', details: err.message });
      }

      if (rows.length === 0) {
        console.log('No settings rows found — returning defaults');
        return res.json(DEFAULT_SETTINGS);
        console.log('No settings rows found — returning defaults');
        return res.json(DEFAULT_SETTINGS);
      }

      const settings = mergeWithDefaults(rowsToSettings(rows));
      console.log('Returning settings');
      res.json(settings);
    });
  });
});

// GET single setting by key
router.get('/api/system-settings/:key', (req, res) => {
  const { key } = req.params;

  db.query(
    'SELECT * FROM system_settings WHERE setting_key = ?',
    [key],
    (err, rows) => {
      if (err) {
        console.error('Error fetching setting:', err);
        return res.status(500).json({ error: 'Failed to fetch setting', details: err.message });
      }

      if (rows.length === 0) {
        return res.status(404).json({ error: 'Setting not found' });
      }

      res.json(rows[0]);
    }
  );
});

// UPDATE system settings (bulk upsert)
router.put('/api/system-settings', authenticateToken, requireTechnical, (req, res) => {
  console.log('PUT /api/system-settings called');

  const settings = req.body;

  if (!settings || Object.keys(settings).length === 0) {
    return res.status(400).json({ error: 'No settings provided' });
  }

  // Read the current values first so the audit entry shows before → after
  readSettingValues(Object.keys(settings), (readErr, oldValues) => {
  if (readErr) {
    console.error('Error reading settings:', readErr);
    return res.status(500).json({ error: 'Failed to update settings', details: readErr.message });
  }

  db.getConnection((err, connection) => {
    if (err) {
      console.error('Error getting connection:', err);
      return res.status(500).json({ error: 'Database connection error', details: err.message });
    }

    connection.beginTransaction((err) => {
      if (err) {
        connection.release();
        console.error('Error starting transaction:', err);
        return res.status(500).json({ error: 'Transaction error', details: err.message });
      }

      // Skip values that did not change — re-sending an unchanged logo (data URL, often
      // several MB) can exceed MySQL's max_allowed_packet and fail the whole save
      const entries = Object.entries(settings).filter(([key, value]) => {
        const next = typeof value === 'boolean' ? value.toString() : value;
        return oldValues[key] === undefined || String(oldValues[key] ?? '') !== String(next ?? '');
      });
      if (entries.length === 0) {
        return connection.rollback(() => {
          connection.release();
          res.json({ success: true, message: 'No changes to save' });
        });
      }
      let completed = 0;
      let hasError = false;

      entries.forEach(([key, value]) => {
        if (hasError) return;

        const settingValue = typeof value === 'boolean' ? value.toString() : value;

        connection.query(
          `INSERT INTO system_settings (setting_key, setting_value)
           VALUES (?, ?)
           ON DUPLICATE KEY UPDATE setting_value = ?`,
          [key, settingValue, settingValue],
          (err) => {
            if (err && !hasError) {
              hasError = true;
              console.error('Error upserting setting:', key, err);
              return connection.rollback(() => {
                connection.release();
                res.status(500).json({ error: 'Failed to update settings', details: err.message });
              });
            }

            completed++;

            if (completed === entries.length && !hasError) {
              connection.commit((err) => {
                if (err) {
                  return connection.rollback(() => {
                    connection.release();
                    console.error('Error committing transaction:', err);
                    res.status(500).json({ error: 'Failed to commit changes', details: err.message });
                  });
                }

                connection.release();
                console.log('Settings updated successfully');
                logSettingsAudit(req, oldValues, Object.fromEntries(entries));
                res.json({ success: true, message: 'Settings updated successfully' });
              });
            }
          }
        );
      });
    });
  });
  });
});

// Who may save which setting. Everything not listed here stays technical-only (e.g. the password rules).
const SETTING_WRITERS = {
  global_mfa_enabled: ['technical', 'superadmin'],
  confidential_password_actions: ['technical', 'superadmin'],
  registration_field_requirements: ['technical', 'superadmin', 'administrator'],
};
const requireSettingWriter = (req, res, next) => {
  const role = String(req.user?.role || '').toLowerCase();
  const allowed = SETTING_WRITERS[req.params.key] || ['technical'];
  if (allowed.includes(role)) return next();
  return res.status(403).json({ error: 'You do not have permission to change this setting.' });
};

// UPDATE single setting by key (technical only — includes the global two-factor switch)
router.put('/api/system-settings/:key', authenticateToken, requireSettingWriter, (req, res) => {
  const { key } = req.params;
  const { value } = req.body;

  const settingValue = typeof value === 'boolean' ? value.toString() : value;

  // Read the current value first so the audit entry shows before → after
  readSettingValues([key], (readErr, oldValues) => {
    if (readErr) {
      console.error('Error reading setting:', readErr);
      return res.status(500).json({ error: 'Failed to update setting', details: readErr.message });
    }

    db.query(
      `INSERT INTO system_settings (setting_key, setting_value)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE setting_value = ?`,
      [key, settingValue, settingValue],
      (err) => {
        if (err) {
          console.error('Error updating setting:', err);
          return res.status(500).json({ error: 'Failed to update setting', details: err.message });
        }

        logSettingsAudit(req, oldValues, { [key]: settingValue });
        res.json({ success: true, message: 'Setting updated successfully' });
      }
    );
  });
});

// DELETE single setting by key
router.delete('/api/system-settings/:key', authenticateToken, requireTechnical, (req, res) => {
  const { key } = req.params;

  db.query(
    'DELETE FROM system_settings WHERE setting_key = ?',
    [key],
    (err) => {
      if (err) {
        console.error('Error deleting setting:', err);
        return res.status(500).json({ error: 'Failed to delete setting', details: err.message });
      }

      res.json({ success: true, message: 'Setting deleted successfully' });
    }
  );
});

// RESET all settings to defaults
router.post('/api/system-settings/reset', authenticateToken, requireTechnical, (req, res) => {
  console.log('POST /api/system-settings/reset called');

  db.getConnection((err, connection) => {
    if (err) {
      console.error('Error getting connection:', err);
      return res.status(500).json({ error: 'Database connection error', details: err.message });
    }

    connection.beginTransaction((err) => {
      if (err) {
        connection.release();
        return res.status(500).json({ error: 'Transaction error', details: err.message });
      }

      // Delete all existing settings
      connection.query('DELETE FROM system_settings', (err) => {
        if (err) {
          return connection.rollback(() => {
            connection.release();
            console.error('Error deleting settings:', err);
            res.status(500).json({ error: 'Failed to delete settings', details: err.message });
          });
        }

        console.log('Deleted all existing settings');

        // Insert default values
        const defaultSettings = [
          ['primaryColor', '#894444'],
          ['secondaryColor', '#6d2323'],
          ['accentColor', '#FEF9E1'],
          ['textColor', '#FFFFFF'],
          ['textPrimaryColor', '#6D2323'], // Added textPrimaryColor
          ['textSecondaryColor', '#FEF9E1'], // Added textSecondaryColor
          ['hoverColor', '#6D2323'],
          ['backgroundColor', '#FFFFFF'],
          ['institutionLogo', ''],
          ['hrisLogo', ''],
          [
            'institutionName',
            'Eulogio "Amang" Rodriguez Institute of Science and Technology',
          ],
          ['systemName', 'Human Resources Information System'],
          ['institutionAbbreviation', 'EARIST'],
          [
            'footerText',
            '© 2025 EARIST Manila - Human Resources Information System. All rights Reserved.',
          ],
          ['copyrightSymbol', '©'], // Added copyrightSymbol
          ['enableWatermark', 'true'],
        ];

        let completed = 0;
        let hasError = false;

        defaultEntries.forEach(([key, value]) => {
          if (hasError) return;

          connection.query(
            'INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)',
            [key, value.toString()],
            (err) => {
              if (err && !hasError) {
                hasError = true;
                return connection.rollback(() => {
                  connection.release();
                  console.error('Error inserting default setting:', key, err);
                  res.status(500).json({ error: 'Failed to insert default settings', details: err.message });
                });
              }

              completed++;

              if (completed === defaultEntries.length && !hasError) {
                connection.commit((err) => {
                  if (err) {
                    return connection.rollback(() => {
                      connection.release();
                      console.error('Error committing reset transaction:', err);
                      res.status(500).json({ error: 'Failed to commit changes', details: err.message });
                    });
                  }

                  connection.release();
                  console.log('Settings reset to defaults successfully');
                  logAudit(req.user, 'Updated system settings', 'system_settings', null, null, {
                    operation: 'update',
                    description: 'Reset all system settings to their defaults',
                  });
                  res.json({ success: true, message: 'Settings reset to default successfully' });
                });
              }
            }
          );
        });
      });
    });
  });
});

// ============================================
// LEGACY SETTINGS ROUTES (settings table)
// ============================================

// GET settings
router.get('/api/settings', (req, res) => {
  db.query('SELECT * FROM settings WHERE id = 1', (err, result) => {
    if (err) throw err;
    res.send(result[0]);
  });
});

// Helper function to delete old logo
const deleteOldLogo = (logoUrl) => {
  if (!logoUrl) return;
  const logoPath = path.join(__dirname, logoUrl);
  fs.unlink(logoPath, (err) => {
    if (err) {
      console.error(`Error deleting old logo at ${logoPath}:`, err);
    } else {
      console.log(`Old logo deleted: ${logoPath}`);
    }
  });
};

// Update settings
router.post('/api/settings', authenticateToken, requireAdmin, upload.single('logo'), (req, res) => {
  const companyName  = req.body.company_name  || '';
  const headerColor  = req.body.header_color  || '#ffffff';
  const footerText   = req.body.footer_text   || '';
  const footerColor  = req.body.footer_color  || '#ffffff';
  const logoUrl      = req.file ? `/uploads/${req.file.filename}` : null;

  db.query('SELECT * FROM settings WHERE id = 1', (err, result) => {
    if (err) throw err;

    if (result.length > 0) {
      const oldLogoUrl = result[0].logo_url;

      const query =
        'UPDATE settings SET company_name = ?, header_color = ?, footer_text = ?, footer_color = ?' +
        (logoUrl ? ', logo_url = ?' : '') +
        ' WHERE id = 1';
      const params = [companyName, headerColor, footerText, footerColor];
      if (logoUrl) params.push(logoUrl);

      db.query(query, params, (err) => {
        if (err) throw err;
        if (logoUrl && oldLogoUrl) deleteOldLogo(oldLogoUrl);
        res.send({ success: true });
      });
    } else {
      const query =
        'INSERT INTO settings (company_name, header_color, footer_text, footer_color, logo_url) VALUES (?, ?, ?, ?, ?)';
      db.query(query, [companyName, headerColor, footerText, footerColor, logoUrl], (err) => {
        if (err) throw err;
        res.send({ success: true });
      });
    }
  });
});


module.exports = router;