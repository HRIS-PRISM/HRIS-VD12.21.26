const express = require('express');
const { sanitizeRich, richToText } = require('../utils/richText');
const router = express.Router();
const db = require('../db');
const { authenticateToken, logAudit, requireSelfOrAdmin } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const { notifyContactThreadChanged, notifyMultipleUsers } =require('../socket/socketService');

// ── Audit Logs ───────────────────────────────────────────────────────────────
// Plain entries for Settings changes ("Updated FAQ", "Turned off two-factor
// authentication", …) instead of the generic request capture. Long text (HTML
// content) is shortened to plain text so the trail stays readable.
const clipText = (v, n = 200) => {
  if (v === undefined || v === null || v === '') return null;
  const t = String(v).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};
const settingsAudit = (req, action, module, recordId, details = {}, target = null) => {
  try {
    logAudit(req.user, action, module, recordId ?? null, target, details);
  } catch (e) {
    console.error('Audit log error:', e);
  }
};
/** before/after rows → audit "changes" for the fields that changed (or were set). */
const fieldChanges = (before, after, labels) =>
  Object.entries(labels)
    .filter(([key]) => after[key] !== undefined)
    .map(([key, label]) => ({ field: key, label, old: clipText(before?.[key]), new: clipText(after[key]) }))
    .filter((c) => c.old !== c.new);
const FAQ_FIELDS = { question: 'Question', answer: 'Answer', category: 'Category', display_order: 'Order', is_active: 'Active' };
const POLICY_FIELDS = { title: 'Title', content: 'Content', category: 'Category', display_order: 'Order', is_active: 'Active' };

// ============================================
// FAQs ROUTES
// ============================================

// GET all FAQs
router.get('/api/faqs', (req, res) => {
  const { category } = req.query;
  let query = 'SELECT * FROM faqs WHERE is_active = 1';
  const params = [];

  if (category) {
    query += ' AND category = ?';
    params.push(category);
  }

  query += ' ORDER BY display_order ASC, id ASC';

  db.query(query, params, (err, results) => {
    if (err) {
      console.error('Error fetching FAQs:', err);
      return res.status(500).json({ error: 'Failed to fetch FAQs' });
    }
    res.json(results);
  });
});

// GET single FAQ
router.get('/api/faqs/:id', (req, res) => {
  const { id } = req.params;
  db.query('SELECT * FROM faqs WHERE id = ?', [id], (err, results) => {
    if (err) {
      console.error('Error fetching FAQ:', err);
      return res.status(500).json({ error: 'Failed to fetch FAQ' });
    }
    if (results.length === 0) {
      return res.status(404).json({ error: 'FAQ not found' });
    }
    res.json(results[0]);
  });
});

// POST create FAQ (admin only)
router.post('/api/faqs', authenticateToken, (req, res) => {
  const userRole = req.user?.role;
  if (userRole !== 'superadmin' && userRole !== 'administrator' && userRole !== 'technical' && userRole !== 'technical') {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }

  const { question, answer, category, display_order } = req.body;

  if (!question || !answer) {
    return res.status(400).json({ error: 'Question and answer are required' });
  }

  const query = `
    INSERT INTO faqs (question, answer, category, display_order)
    VALUES (?, ?, ?, ?)
  `;

  db.query(
    query,
    [question, answer, category || 'general', display_order || 0],
    (err, result) => {
      if (err) {
        console.error('Error creating FAQ:', err);
        return res.status(500).json({ error: 'Failed to create FAQ' });
      }
      settingsAudit(req, 'Created FAQ', 'FAQs', result.insertId, {
        operation: 'create',
        item: clipText(question, 120),
        changes: fieldChanges(null, { question, answer, category: category || 'general' }, FAQ_FIELDS),
      });
      res.status(201).json({ id: result.insertId, message: 'FAQ created successfully' });
    }
  );
});

// PUT update FAQ (admin only)
router.put('/api/faqs/:id', authenticateToken, (req, res) => {
  const userRole = req.user?.role;
  if (userRole !== 'superadmin' && userRole !== 'administrator' && userRole !== 'technical') {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }

  const { id } = req.params;
  const { question, answer, category, display_order, is_active } = req.body;

  const updates = [];
  const params = [];

  if (question !== undefined) {
    updates.push('question = ?');
    params.push(question);
  }
  if (answer !== undefined) {
    updates.push('answer = ?');
    params.push(answer);
  }
  if (category !== undefined) {
    updates.push('category = ?');
    params.push(category);
  }
  if (display_order !== undefined) {
    updates.push('display_order = ?');
    params.push(display_order);
  }
  if (is_active !== undefined) {
    updates.push('is_active = ?');
    params.push(is_active);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No fields to update' });
  }

  params.push(id);

  const query = `UPDATE faqs SET ${updates.join(', ')} WHERE id = ?`;

  db.query('SELECT * FROM faqs WHERE id = ?', [id], (beforeErr, beforeRows) => {
  const before = !beforeErr && beforeRows?.[0] ? beforeRows[0] : null;
  db.query(query, params, (err) => {
    if (err) {
      console.error('Error updating FAQ:', err);
      return res.status(500).json({ error: 'Failed to update FAQ' });
    }
    settingsAudit(req, 'Updated FAQ', 'FAQs', id, {
      operation: 'update',
      item: clipText(before?.question || question, 120),
      changes: fieldChanges(before, { question, answer, category, display_order, is_active }, FAQ_FIELDS),
    });
    res.json({ message: 'FAQ updated successfully' });
  });
  });
});

// DELETE FAQ (admin only)
router.delete('/api/faqs/:id', authenticateToken, (req, res) => {
  const userRole = req.user?.role;
  if (userRole !== 'superadmin' && userRole !== 'administrator' && userRole !== 'technical') {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }

  const { id } = req.params;
  db.query('SELECT question FROM faqs WHERE id = ?', [id], (beforeErr, beforeRows) => {
  const question = !beforeErr && beforeRows?.[0] ? beforeRows[0].question : null;
  db.query('DELETE FROM faqs WHERE id = ?', [id], (err) => {
    if (err) {
      console.error('Error deleting FAQ:', err);
      return res.status(500).json({ error: 'Failed to delete FAQ' });
    }
    settingsAudit(req, 'Deleted FAQ', 'FAQs', id, {
      operation: 'delete',
      item: clipText(question, 120),
      changes: [{ field: 'question', label: 'Question', old: clipText(question), new: null }],
    });
    res.json({ message: 'FAQ deleted successfully' });
  });
  });
});

// ============================================
// USER PREFERENCES ROUTES
// ============================================

// GET user preferences — owner or admin only (login decides OTP on the server now)
router.get('/api/user-preferences/:employeeNumber', authenticateToken, requireSelfOrAdmin('employeeNumber'), (req, res) => {
  const { employeeNumber } = req.params;

  db.query(
    'SELECT * FROM user_preferences WHERE employee_number = ?',
    [employeeNumber],
    (err, results) => {
      if (err) {
        console.error('Error fetching user preferences:', err);
        return res.status(500).json({ error: 'Failed to fetch user preferences' });
      }

      if (results.length === 0) {
        // No saved choice: the default follows the global MFA switch (on if unset)
        return db.query(
          "SELECT setting_value FROM system_settings WHERE setting_key = 'global_mfa_enabled' LIMIT 1",
          (gErr, gRows) => {
            const raw = !gErr && gRows && gRows.length ? gRows[0].setting_value : null;
            const globalOn = raw === null || raw === undefined || ['true', '1'].includes(String(raw).toLowerCase());
            res.json({ employee_number: employeeNumber, enable_mfa: globalOn ? 1 : 0 });
          }
        );
      }

      res.json(results[0]);
    }
  );
});

// PUT update user preferences
// Only the account owner (or an admin) may change it — before, any signed-in
// account could switch two-factor authentication for anyone.
router.put('/api/user-preferences/:employeeNumber', authenticateToken, requireSelfOrAdmin('employeeNumber'), (req, res) => {
  const { employeeNumber } = req.params;
  const { enable_mfa } = req.body;

  // Check if preferences exist
  db.query(
    'SELECT * FROM user_preferences WHERE employee_number = ?',
    [employeeNumber],
    (err, results) => {
      if (err) {
        console.error('Error checking user preferences:', err);
        return res.status(500).json({ error: 'Database error' });
      }

      // Two-factor authentication on / off (no saved row = on by default)
      const logMfaChange = () => {
        if (enable_mfa === undefined) return;
        const was = results.length ? Boolean(Number(results[0].enable_mfa)) : true;
        const now = Boolean(enable_mfa);
        if (was === now) return;
        const own = String(req.user?.employeeNumber || '').trim() === String(employeeNumber).trim();
        settingsAudit(
          req,
          `Turned ${now ? 'on' : 'off'} two-factor authentication${own ? '' : ` for #${employeeNumber}`}`,
          'Account Settings',
          null,
          {
            audit_event: 'security',
            operation: 'update',
            changes: [{ field: 'enable_mfa', label: 'Two-factor authentication', old: was ? 'On' : 'Off', new: now ? 'On' : 'Off' }],
          },
          String(employeeNumber),
        );
      };

      if (results.length === 0) {
        // Insert new preferences
        db.query(
          'INSERT INTO user_preferences (employee_number, enable_mfa) VALUES (?, ?)',
          [employeeNumber, enable_mfa !== undefined ? (enable_mfa ? 1 : 0) : 1],
          (err, result) => {
            if (err) {
              console.error('Error creating user preferences:', err);
              return res.status(500).json({ error: 'Failed to create preferences' });
            }
            logMfaChange();
            res.json({ message: 'Preferences updated successfully' });
          }
        );
      } else {
        // Update existing preferences
        const updates = [];
        const params = [];

        if (enable_mfa !== undefined) {
          updates.push('enable_mfa = ?');
          params.push(enable_mfa ? 1 : 0);
        }

        if (updates.length === 0) {
          return res.status(400).json({ error: 'No fields to update' });
        }

        params.push(employeeNumber);

        db.query(
          `UPDATE user_preferences SET ${updates.join(', ')} WHERE employee_number = ?`,
          params,
          (err) => {
            if (err) {
              console.error('Error updating user preferences:', err);
              return res.status(500).json({ error: 'Failed to update preferences' });
            }
            logMfaChange();
            res.json({ message: 'Preferences updated successfully' });
          }
        );
      }
    }
  );
});

// ============================================
// ABOUT US ROUTES
// ============================================

/**
 * About page blocks an admin can edit: mission, pillars, feature cards, banner subtitle.
 * Returns a cleaned object, or null when nothing usable was sent.
 */
const cleanText = (v, max) => String(v ?? '').replace(/\u000d/g, '').trim().slice(0, max);
const sanitizeAboutSections = (raw) => {
  let input = raw;
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch { return null; }
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const list = (arr, max) => (Array.isArray(arr) ? arr.slice(0, max) : []);
  return {
    subtitle: cleanText(input.subtitle, 300),
    mission: {
      headline: cleanText(input.mission?.headline, 160),
      lines: list(input.mission?.lines, 6)
        .map((l) => {
          const color = /^#[0-9a-fA-F]{6}$/.test(String(l?.color || '')) ? String(l.color) : '';
          return { text: cleanText(l?.text, 80), color, highlight: !!color || l?.highlight === true };
        })
        .filter((l) => l.text),
      text: cleanText(input.mission?.text, 800),
    },
    pillars: list(input.pillars, 12)
      .map((p) => ({
        title: cleanText(p?.title, 60),
        description: cleanText(p?.description, 200),
        color: /^#[0-9a-fA-F]{6}$/.test(String(p?.color || '')) ? String(p.color) : '',
        icon: /^[a-z0-9_-]{1,30}$/.test(String(p?.icon || '')) ? String(p.icon) : '',
      }))
      .filter((p) => p.title || p.description),
    features: list(input.features, 24)
      .map((f) => ({
        title: cleanText(f?.title, 80),
        description: cleanText(f?.description, 240),
        icon: /^[a-z0-9_-]{1,30}$/.test(String(f?.icon || '')) ? String(f.icon) : '',
        tags: list(f?.tags, 8).map((t) => cleanText(t, 30)).filter(Boolean),
      }))
      .filter((f) => f.title || f.description),
  };
};
const parseAboutSections = (value) => {
  if (!value) return null;
  try { return JSON.parse(value); } catch { return null; }
};

// GET About Us content
router.get('/api/about-us', (req, res) => {
  db.query('SELECT * FROM about_us ORDER BY id DESC LIMIT 1', (err, results) => {
    if (err) {
      console.error('Error fetching About Us:', err);
      return res.status(500).json({ error: 'Failed to fetch About Us content' });
    }

    if (results.length === 0) {
      return res.json({
        title: 'About Us',
        content: '<p>Content coming soon...</p>',
        version: null,
      });
    }

    res.json({ ...results[0], sections: parseAboutSections(results[0].sections) });
  });
});

// PUT update About Us (admin only)
router.put('/api/about-us', authenticateToken, (req, res) => {
  const userRole = req.user?.role;
  if (userRole !== 'superadmin' && userRole !== 'administrator' && userRole !== 'technical') {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }

  const { title, content, version } = req.body;
  const maintainedBy = String(req.body.maintained_by || '').trim().slice(0, 255) || null;
  const dataProtection = String(req.body.data_protection || '').trim().slice(0, 255) || null;
  const cleanedSections = sanitizeAboutSections(req.body.sections);
  const sectionsJson = cleanedSections ? JSON.stringify(cleanedSections) : null;
  const employeeNumber = req.user?.employeeNumber || 'system';

  if (!title || !content) {
    return res.status(400).json({ error: 'Title and content are required' });
  }

  // Check if About Us exists
  db.query('SELECT * FROM about_us ORDER BY id DESC LIMIT 1', (err, results) => {
    if (err) {
      console.error('Error checking About Us:', err);
      return res.status(500).json({ error: 'Database error' });
    }

    if (results.length === 0) {
      // Insert new About Us
      db.query(
        'INSERT INTO about_us (title, content, version, maintained_by, data_protection, sections, last_updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [title, content, version || null, maintainedBy, dataProtection, sectionsJson, employeeNumber],
        (err, result) => {
          if (err) {
            console.error('Error creating About Us:', err);
            return res.status(500).json({ error: 'Failed to create About Us' });
          }
          settingsAudit(req, 'Updated About Us', 'About Us', result.insertId, {
            operation: 'create',
            changes: fieldChanges(null, { title, version: version || null, content, maintained_by: maintainedBy, data_protection: dataProtection }, { title: 'Title', version: 'Version', content: 'Content', maintained_by: 'Maintained by', data_protection: 'Data protection' }),
          });
          res.json({ id: result.insertId, message: 'About Us created successfully' });
        }
      );
    } else {
      // Update existing About Us
      const id = results[0].id;
      db.query(
        'UPDATE about_us SET title = ?, content = ?, version = ?, maintained_by = ?, data_protection = ?, sections = ?, last_updated_by = ? WHERE id = ?',
        [title, content, version || null, maintainedBy, dataProtection, sectionsJson, employeeNumber, id],
        (err) => {
          if (err) {
            console.error('Error updating About Us:', err);
            return res.status(500).json({ error: 'Failed to update About Us' });
          }
          settingsAudit(req, 'Updated About Us', 'About Us', id, {
            operation: 'update',
            changes: fieldChanges(results[0], { title, version: version || null, content, maintained_by: maintainedBy, data_protection: dataProtection }, { title: 'Title', version: 'Version', content: 'Content', maintained_by: 'Maintained by', data_protection: 'Data protection' }),
          });
          res.json({ message: 'About Us updated successfully' });
        }
      );
    }
  });
});

// ============================================
// CONTACT US ROUTES
// ============================================

// POST create contact message (public - anyone can submit)
router.post('/api/contact-us', authenticateToken, upload.single('attachment'), (req, res) => {
  const { subject } = req.body;
  // Formatted (HTML) messages are cleaned here; plain text is kept as typed
  const rawMessage = String(req.body.message ?? '');
  const message = /<\/?(mark|h[2-4]|b|strong|i|em|u|ol|ul|li|a|br|p|div|span|script|img|iframe)\b/i.test(rawMessage) ? sanitizeRich(rawMessage) : rawMessage;
  const attachment = req.file ? `/uploads/${req.file.filename}` : null;
  const employeeNumber = req.user?.employeeNumber || null;
  const senderRole = req.user?.role || 'staff'; // eslint-disable-line no-unused-vars

  if (!message && !attachment) {
    return res.status(400).json({ error: 'A message or attachment is required' });
  }

  // The sign-in token may carry no email (none linked to the account): fall back to the account record
  const submit = (name, email) => {

  const query = `
    INSERT INTO contact_us (name, email, subject, message, employee_number)
    VALUES (?, ?, ?, ?, ?)
  `;

  db.query(
    query,
    [name, email, subject || null, message || '', employeeNumber],
    (err, result) => {
      if (err) {
        console.error('Error creating contact message:', err);
        return res.status(500).json({ error: 'Failed to submit contact message' });
      }

      const contactId = result.insertId;
      const submitterName = name || 'A user';
      const notificationDescription = `${submitterName} submitted a new ticket${subject ? `: ${subject}` : ''}. Click to view details.`;

      notifyContactThreadChanged('created', {
        contactId,
        employeeNumber,
      });

      settingsAudit(req, 'Submitted support ticket', 'Contact Support', contactId, {
        operation: 'create',
        item: clipText(subject, 120),
        changes: fieldChanges(
          null,
          { subject, message: richToText(message), attachment: req.file ? req.file.originalname : undefined },
          { subject: 'Subject', message: 'Message', attachment: 'Attachment' },
        ),
      });

      // Send response immediately (don't wait for notifications)
      res.status(201).json({ id: contactId, message: 'Contact message submitted successfully' });

      // Create notifications for all admins, superadmins, and technical (async, non-blocking)
      db.query(
        'SELECT employeeNumber FROM users WHERE role IN (?, ?, ?)',
        ['superadmin', 'administrator', 'technical'],
        (adminErr, admins) => {
          if (adminErr) {
            console.error('Error fetching admins for notification:', adminErr);
            return; // Don't block response
          }

          // Create notifications for each admin
          if (Array.isArray(admins) && admins.length > 0) {
            const notificationPromises = admins.map((admin) => {
              return new Promise((resolve) => {
                const adminEmpNum = String(admin.employeeNumber).trim();
                if (!adminEmpNum) {
                  resolve({ success: false });
                  return;
                }

                // CHANGE 1: action_link includes ticket ID and status=new
                db.query(
                  `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link) 
                   VALUES (?, ?, 0, 'contact', ?)`,
                  [adminEmpNum, notificationDescription, `/settings/contact/${contactId}?status=new`],
                  (notifErr) => {
                    if (notifErr) {
                      // CHANGE 2: fallback also includes ticket ID and status
                      db.query(
                        `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link) 
                         VALUES (?, ?, 0, 'contact', ?)`,
                        [adminEmpNum, notificationDescription, `/settings/contact/${contactId}?status=new`],
                        (fallbackErr) => {
                          if (fallbackErr) {
                            console.error(`Error creating notification for admin ${adminEmpNum}:`, fallbackErr);
                            resolve({ success: false });
                          } else {
                            resolve({ success: true });
                          }
                        }
                      );
                    } else {
                      resolve({ success: true });
                    }
                  }
                );
              });
            });

            Promise.all(notificationPromises).then(() => {
              console.log(`Created notifications for ${admins.length} admin(s) about new ticket ${contactId}`);
            }).catch((err) => {
              console.error('Error creating notifications:', err);
            });
          }
        }
      );
    }
  );
  };

  const bodyName = String(req.body.name || '').trim();
  const bodyEmail = String(req.body.email || '').trim();
  if (bodyName && bodyEmail) return submit(bodyName, bodyEmail);
  db.query('SELECT username, email FROM users WHERE employeeNumber = ? LIMIT 1', [employeeNumber], (lookupErr, rows) => {
    const u = (!lookupErr && rows && rows[0]) || {};
    return submit(
      bodyName || u.username || String(employeeNumber || '') || 'Employee',
      bodyEmail || u.email || '',
    );
  });
});

// Need-to-know access: administrators/technical users can only open tickets that are
// unassigned or assigned to them. Superadmins see everything; employees are limited to
// their own tickets by the checks inside each route.
const requireTicketAccess = (req, res, next) => {
  const role = req.user?.role;
  if (role !== 'administrator' && role !== 'technical') return next();
  db.query('SELECT handled_by_employee_number FROM contact_us WHERE id = ?', [req.params.id], (err, rows) => {
    if (err) {
      console.error('Error checking ticket access:', err);
      return res.status(500).json({ error: 'Failed to check ticket access' });
    }
    if (!rows.length) return next(); // the route itself answers 404
    const handler = String(rows[0].handled_by_employee_number || '').trim();
    if (handler && handler !== String(req.user?.employeeNumber || '').trim()) {
      return res.status(403).json({ error: 'This ticket is being handled by another admin.' });
    }
    next();
  });
};

// GET all contact messages (admin only)
router.get('/api/contact-us', authenticateToken, (req, res) => {
  const userRole = req.user?.role;
  const isAdmin =
    userRole === 'superadmin' ||
    userRole === 'administrator' ||
    userRole === 'technical';

  if (!isAdmin && userRole !== 'staff') {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const { status, page = 1, limit = 500 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  const limitedAdmin = userRole === 'administrator' || userRole === 'technical';
  const myEmpNum = String(req.user?.employeeNumber || '');

  // last_message_at / last_sender_emp let the client surface the latest incoming message
  let query = `SELECT c.*,
      (SELECT MAX(m.created_at) FROM contact_us_messages m WHERE m.contact_id = c.id) AS last_message_at,
      (SELECT m.sender_employee_number FROM contact_us_messages m WHERE m.contact_id = c.id
        ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_sender_emp,
      h.lastName AS h_last, h.firstName AS h_first, h.middleName AS h_middle,
      f.lastName AS f_last, f.firstName AS f_first, f.middleName AS f_middle
    FROM contact_us c
    LEFT JOIN person_table h ON h.agencyEmployeeNum = c.handled_by_employee_number
    LEFT JOIN person_table f ON f.agencyEmployeeNum = c.forwarded_by_employee_number
    WHERE 1=1`;
  const params = [];

  if (!isAdmin) {
    query += ' AND c.employee_number = ?';
    params.push(req.user?.employeeNumber || '');
  }
  if (limitedAdmin) {
    query += ' AND (c.handled_by_employee_number IS NULL OR c.handled_by_employee_number = ?)';
    params.push(myEmpNum);
  }

  if (status) {
    query += ' AND c.status = ?';
    params.push(status);
  }

  query += ' ORDER BY COALESCE(last_message_at, c.created_at) DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), offset);

  db.query(query, params, (err, results) => {
    if (err) {
      console.error('Error fetching contact messages:', err);
      return res.status(500).json({ error: 'Failed to fetch contact messages' });
    }

    let countQuery = 'SELECT COUNT(*) as total FROM contact_us WHERE 1=1';
    const countParams = [];

    if (!isAdmin) {
      countQuery += ' AND employee_number = ?';
      countParams.push(req.user?.employeeNumber || '');
    }
    if (limitedAdmin) {
      countQuery += ' AND (handled_by_employee_number IS NULL OR handled_by_employee_number = ?)';
      countParams.push(myEmpNum);
    }

    if (status) {
      countQuery += ' AND status = ?';
      countParams.push(status);
    }

    db.query(countQuery, countParams, (err, countResult) => {
      if (err) {
        console.error('Error counting contact messages:', err);
        return res.status(500).json({ error: 'Failed to count contact messages' });
      }

      // Handler shown as "LASTNAME, Firstname M." (falls back to the stored name when there is no profile)
      const proper = (s) => String(s || '').trim().toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase());
      const formatName = (last, first, middle) => {
        const mid = String(middle || '').trim();
        return `${String(last || '').trim().toUpperCase()}, ${proper(first)}${mid ? ` ${mid[0].toUpperCase()}.` : ''}`;
      };
      const data = results.map(({ h_last, h_first, h_middle, f_last, f_first, f_middle, ...row }) => {
        if (row.handled_by_employee_number && (h_last || h_first)) row.handled_by_display = formatName(h_last, h_first, h_middle);
        if (row.forwarded_by_employee_number && (f_last || f_first)) row.forwarded_by_display = formatName(f_last, f_first, f_middle);
        return row;
      });

      res.json({
        data,
        total: countResult[0].total,
        page: parseInt(page),
        limit: parseInt(limit),
      });
    });
  });
});

// GET single contact message (admin only)
router.get('/api/contact-us/:id', authenticateToken, requireTicketAccess, (req, res) => {
  const userRole = req.user?.role;
  const isAdmin =
    userRole === 'superadmin' ||
    userRole === 'administrator' ||
    userRole === 'technical';

  if (!isAdmin && userRole !== 'staff') {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const { id } = req.params;
  db.query('SELECT * FROM contact_us WHERE id = ?', [id], (err, results) => {
    if (err) {
      console.error('Error fetching contact message:', err);
      return res.status(500).json({ error: 'Failed to fetch contact message' });
    }
    if (results.length === 0) {
      return res.status(404).json({ error: 'Contact message not found' });
    }

    const ticket = results[0];
    if (!isAdmin && ticket.employee_number !== req.user?.employeeNumber) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    res.json(ticket);
  });
});

// GET contact message thread (admin can view all, staff only own)
router.get('/api/contact-us/:id/messages', authenticateToken, requireTicketAccess, (req, res) => {
  const userRole = req.user?.role;
  const isAdmin =
    userRole === 'superadmin' ||
    userRole === 'administrator' ||
    userRole === 'technical';

  const { id } = req.params;

  db.query('SELECT employee_number FROM contact_us WHERE id = ?', [id], (fetchErr, rows) => {
    if (fetchErr) {
      console.error('Error fetching contact message:', fetchErr);
      return res.status(500).json({ error: 'Failed to fetch contact message' });
    }
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Contact message not found' });
    }

    const owner = rows[0].employee_number;
    if (!isAdmin && owner !== req.user?.employeeNumber) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    db.query(
      'SELECT * FROM contact_us_messages WHERE contact_id = ? ORDER BY created_at ASC, id ASC',
      [id],
      (err, results) => {
        if (err) {
          console.error('Error fetching contact message thread:', err);
          return res.status(500).json({ error: 'Failed to fetch contact messages' });
        }
        res.json({ data: results });
      },
    );
  });
});

// POST add message to thread (admin or staff on own ticket)
router.post('/api/contact-us/:id/messages', authenticateToken, requireTicketAccess, upload.single('attachment'), (req, res) => {
  const userRole = req.user?.role;
  const isAdmin =
    userRole === 'superadmin' ||
    userRole === 'administrator' ||
    userRole === 'technical';

  const { id } = req.params;
  const { message, status } = req.body;
  const attachment = req.file ? `/uploads/${req.file.filename}` : null;

  if (!message && !attachment) {
    return res.status(400).json({ error: 'Message or attachment is required' });
  }

  db.query('SELECT employee_number, name, email, status, handled_by_employee_number FROM contact_us WHERE id = ?', [id], (fetchErr, rows) => {
    if (fetchErr) {
      console.error('Error fetching contact message:', fetchErr);
      return res.status(500).json({ error: 'Failed to fetch contact message' });
    }
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Contact message not found' });
    }

    const owner = rows[0].employee_number;
    const currentStatus = rows[0].status;
    const currentHandler = String(rows[0].handled_by_employee_number || '').trim();
    if (!isAdmin && owner !== req.user?.employeeNumber) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    if (currentStatus === 'resolved') {
      return res.status(403).json({ error: 'Ticket is resolved. You can no longer reply.' });
    }

    const senderName = req.user?.username || rows[0].name || 'User';
    const senderEmail = req.user?.email || rows[0].email || null;
    const senderEmployeeNumber = req.user?.employeeNumber || owner || null;

    db.query(
      `INSERT INTO contact_us_messages
        (contact_id, sender_role, sender_employee_number, sender_name, sender_email, message, attachment)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, userRole || 'staff', senderEmployeeNumber, senderName, senderEmail, message || '', attachment],
      (msgErr, result) => {
        if (msgErr) {
          console.error('Error creating contact message thread:', msgErr);
          return res.status(500).json({ error: 'Failed to send message' });
        }

        // Update status based on sender
        // Staff reply → on_process (waiting for admin), Admin reply → replied
        const nextStatus = status || (isAdmin ? 'replied' : 'on_process');
        const handlerSql = isAdmin ? ', handled_by_name = ?, handled_by_employee_number = ?' : '';
        const handlerParams = isAdmin ? [senderName, senderEmployeeNumber] : [];
        db.query(`UPDATE contact_us SET status = ?${handlerSql} WHERE id = ?`, [nextStatus, ...handlerParams, id], (stErr) => {
          if (stErr) {
            console.error('Error updating contact status:', stErr);
          }
        });

        // Update admin_notes for compatibility when admin replies
        if (isAdmin && message) {
          db.query('UPDATE contact_us SET admin_notes = ? WHERE id = ?', [message, id], (noteErr) => {
            if (noteErr) console.error('Error updating admin notes:', noteErr);
          });
        }

        // Notify admins on staff reply
        if (!isAdmin) {
          db.query(
            'SELECT employeeNumber, role FROM users WHERE role IN (?, ?, ?)',
            ['superadmin', 'administrator', 'technical'],
            (adminErr, allAdmins) => {
              if (adminErr) {
                console.error('Error fetching admins for notification:', adminErr);
                return;
              }
              // Need-to-know: once a ticket has a handler, only the handler and superadmins hear about replies
              const admins = currentHandler
                ? allAdmins.filter((a) => a.role === 'superadmin' || String(a.employeeNumber).trim() === currentHandler)
                : allAdmins;
              if (Array.isArray(admins) && admins.length > 0) {
                const description = `New reply from ${senderName}. Click to view details.`;
                admins.forEach((admin) => {
                  const adminEmpNum = String(admin.employeeNumber).trim();
                  if (!adminEmpNum) return;
                  // CHANGE 3: action_link includes ticket ID and actual nextStatus
                  db.query(
                    `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link) 
                     VALUES (?, ?, 0, 'contact', ?)`,
                    [adminEmpNum, description, `/settings/contact/${id}?status=${nextStatus}`],
                    (notifErr) => {
                      if (notifErr) {
                        // CHANGE 4: fallback also includes ticket ID and actual nextStatus
                        db.query(
                          `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link) 
                           VALUES (?, ?, 0, 'contact', ?)`,
                          [adminEmpNum, description, `/settings/contact/${id}?status=${nextStatus}`],
                          () => {},
                        );
                      }
                    },
                  );
                });
                notifyMultipleUsers(
                  admins.map((a) => String(a.employeeNumber).trim()).filter(Boolean),
                  'notificationCreated',
                  { type: 'contact', contactId: Number(id) },
                );
              }
            },
          );
        } else if (owner) {
          const description = `Admin ${senderName} replied to your ticket. Click to view response.`;
          // CHANGE 5: action_link includes ticket ID and status=replied (admin replied to staff)
          db.query(
            `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link) 
             VALUES (?, ?, 0, 'contact', ?)`,
            [String(owner).trim(), description, `/settings/contact/${id}?status=replied`],
            (notifErr) => {
              if (notifErr) {
                // CHANGE 6: fallback also includes ticket ID and status
                db.query(
                  `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link) 
                   VALUES (?, ?, 0, 'contact', ?)`,
                  [String(owner).trim(), description, `/settings/contact/${id}?status=replied`],
                  () => {},
                );
              }
            },
          );
          notifyMultipleUsers([String(owner).trim()], 'notificationCreated', { type: 'contact', contactId: Number(id) });
        }

        notifyContactThreadChanged('message', {
          contactId: Number(id),
          employeeNumber: owner,
        });

        settingsAudit(
          req,
          isAdmin ? `Replied to support ticket #${id}` : `Sent a message on support ticket #${id}`,
          'Contact Support',
          id,
          {
            operation: 'create',
            changes: [
              ...(message ? [{ field: 'message', label: 'Message', old: null, new: clipText(message) }] : []),
              ...(req.file ? [{ field: 'attachment', label: 'Attachment', old: null, new: req.file.originalname }] : []),
              ...(nextStatus !== currentStatus ? [{ field: 'status', label: 'Status', old: currentStatus, new: nextStatus }] : []),
            ],
          },
          owner ? String(owner) : null,
        );
        res.status(201).json({ id: result.insertId, message: 'Message sent' });
      },
    );
  });
});

// ============================================
// FEEDBACK ROUTES (for resolved tickets)
// ============================================

// GET feedback thread for a ticket (admin can view all, staff only own)
router.get('/api/contact-us/:id/feedback', authenticateToken, requireTicketAccess, (req, res) => {
  const userRole = req.user?.role;
  const isAdmin =
    userRole === 'superadmin' ||
    userRole === 'administrator' ||
    userRole === 'technical';

  const { id } = req.params;

  db.query('SELECT employee_number FROM contact_us WHERE id = ?', [id], (fetchErr, rows) => {
    if (fetchErr) {
      console.error('Error fetching contact message:', fetchErr);
      return res.status(500).json({ error: 'Failed to fetch contact message' });
    }
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Contact message not found' });
    }

    const owner = rows[0].employee_number;
    if (!isAdmin && owner !== req.user?.employeeNumber) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const senderEmployeeNumber = req.user?.employeeNumber || null;
    const senderEmail = req.user?.email || null;
    const query = isAdmin
      ? 'SELECT * FROM feedbacks WHERE contact_id = ? ORDER BY created_at ASC'
      : 'SELECT * FROM feedbacks WHERE contact_id = ? AND (sender_employee_number = ? OR sender_email = ?) ORDER BY created_at ASC';
    const params = isAdmin ? [id] : [id, senderEmployeeNumber, senderEmail];

    db.query(query, params, (err, results) => {
        if (err) {
          console.error('Error fetching feedback thread:', err);
          return res.status(500).json({ error: 'Failed to fetch feedback messages' });
        }
        res.json({ data: results });
      });
  });
});

// POST feedback message (admin or staff on own ticket)
router.post('/api/contact-us/:id/feedback', authenticateToken, upload.single('attachment'), (req, res) => {
  const userRole = req.user?.role;
  const isAdmin =
    userRole === 'superadmin' ||
    userRole === 'administrator' ||
    userRole === 'technical';

  const { id } = req.params;
  const { message, rating } = req.body;
  const attachment = req.file ? `/uploads/${req.file.filename}` : null;

  if (isAdmin) {
    return res.status(403).json({ error: 'Admins can only view feedback.' });
  }

  if (!message && !attachment && !rating) {
    return res.status(400).json({ error: 'Message or attachment is required' });
  }

  db.query('SELECT employee_number, name, email, status FROM contact_us WHERE id = ?', [id], (fetchErr, rows) => {
    if (fetchErr) {
      console.error('Error fetching contact message:', fetchErr);
      return res.status(500).json({ error: 'Failed to fetch contact message' });
    }
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Contact message not found' });
    }

    const owner = rows[0].employee_number;
    if (!isAdmin && owner !== req.user?.employeeNumber) {
      return res.status(403).json({ error: 'Access denied.' });
    }

  const senderName = req.user?.username || rows[0].name || 'User';
  const senderEmail = req.user?.email || rows[0].email || null;
  const senderEmployeeNumber = req.user?.employeeNumber || owner || null;

    const identifier = senderEmployeeNumber || senderEmail;
    db.query(
      'SELECT COUNT(*) AS cnt FROM feedbacks WHERE contact_id = ? AND (sender_employee_number = ? OR sender_email = ?)',
      [id, identifier, identifier],
      (countErr, countRows) => {
        if (countErr) {
          console.error('Error checking feedback count:', countErr);
          return res.status(500).json({ error: 'Failed to validate feedback submission' });
        }

        if (countRows?.[0]?.cnt > 0) {
          return res.status(409).json({ error: 'You can only submit feedback once per ticket.' });
        }

        const safeRating = rating !== undefined && rating !== null && rating !== '' ? Number(rating) : null;
        db.query(
          `INSERT INTO feedbacks
            (contact_id, sender_role, sender_employee_number, sender_name, sender_email, message, attachment, rating)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, userRole || 'staff', senderEmployeeNumber, senderName, senderEmail, message || '', attachment, Number.isNaN(safeRating) ? null : safeRating],
          (msgErr, result) => {
            if (msgErr) {
              console.error('Error creating feedback message:', msgErr);
              return res.status(500).json({ error: 'Failed to send feedback' });
            }

            notifyContactThreadChanged('feedback', {
              contactId: Number(id),
              employeeNumber: owner,
            });

            settingsAudit(req, `Sent feedback on support ticket #${id}`, 'Contact Support', id, {
              operation: 'create',
              changes: [
                ...(safeRating != null && !Number.isNaN(safeRating) ? [{ field: 'rating', label: 'Rating', old: null, new: String(safeRating) }] : []),
                ...(message ? [{ field: 'message', label: 'Feedback', old: null, new: clipText(message) }] : []),
              ],
            });
            res.status(201).json({ id: result.insertId, message: 'Feedback sent' });
          },
        );
      },
    );
  });
});

// PUT update contact message (admin only - for status and notes)
router.put('/api/contact-us/:id', authenticateToken, requireTicketAccess, (req, res) => {
  const userRole = req.user?.role;
  if (userRole !== 'superadmin' && userRole !== 'administrator' && userRole !== 'technical') {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }

  const { id } = req.params;
  const { status, admin_notes } = req.body;

  const updates = [];
  const params = [];

  if (status !== undefined) {
    updates.push('status = ?');
    params.push(status);
  }
  if (admin_notes !== undefined) {
    updates.push('admin_notes = ?');
    params.push(admin_notes);
  }
  // The admin who processes, replies to or resolves a ticket becomes its handler
  // (merely opening it, i.e. status "read", does not claim it)
  if (admin_notes || ['on_process', 'replied', 'resolved'].includes(status)) {
    updates.push('handled_by_name = ?', 'handled_by_employee_number = ?');
    params.push(req.user?.username || 'Admin', req.user?.employeeNumber || null);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No fields to update' });
  }

  params.push(id);

  const query = `UPDATE contact_us SET ${updates.join(', ')} WHERE id = ?`;

  // First, get the contact message to find the submitter
  db.query('SELECT employee_number, name, email, status, admin_notes FROM contact_us WHERE id = ?', [id], (fetchErr, contactResults) => {
    if (fetchErr) {
      console.error('Error fetching contact message:', fetchErr);
      return res.status(500).json({ error: 'Failed to fetch contact message' });
    }

    if (contactResults.length === 0) {
      return res.status(404).json({ error: 'Contact message not found' });
    }

    const contactMessage = contactResults[0];
    const submitterEmployeeNumber = contactMessage.employee_number;

      // Update the contact message
      db.query(query, params, (err) => {
        if (err) {
          console.error('Error updating contact message:', err);
          return res.status(500).json({ error: 'Failed to update contact message' });
        }

        notifyContactThreadChanged('status', {
          contactId: Number(id),
          employeeNumber: submitterEmployeeNumber,
        });

        // Each notification keeps the status it was created with (its own
        // history entry); older ones are intentionally not rewritten here.

      // If admin_notes provided, append to thread for messenger view
      if (admin_notes) {
        const senderName = req.user?.username || 'Admin';
        const senderEmail = req.user?.email || null;
        const senderEmployeeNumber = req.user?.employeeNumber || null;
        db.query(
          `INSERT INTO contact_us_messages
            (contact_id, sender_role, sender_employee_number, sender_name, sender_email, message)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [id, req.user?.role || 'admin', senderEmployeeNumber, senderName, senderEmail, admin_notes],
          (msgErr) => {
            if (msgErr) console.error('Error appending admin note to thread:', msgErr);
          },
        );
      }

      // Create notification for the staff member who submitted the ticket
      // Only if admin_notes was added (meaning admin responded) or status changed to replied/resolved
      if (submitterEmployeeNumber && (admin_notes || (status && ['replied', 'on_process', 'resolved'].includes(status)))) {
        const adminName = req.user?.username || 'Admin';
        let notificationDescription = '';

        // A status change takes precedence over the generic "responded" text,
        // even when a message is sent along with it.
        if (status === 'resolved') {
          notificationDescription = `Your ticket has been resolved by ${adminName}.`;
        } else if (status === 'on_process') {
          notificationDescription = `Your ticket is now being processed by ${adminName}.`;
        } else if (admin_notes) {
          notificationDescription = `Admin ${adminName} has responded to your ticket. Click to view response.`;
        } else if (status === 'replied') {
          notificationDescription = `Your ticket has been marked as replied by ${adminName}.`;
        }

        if (notificationDescription) {
          const submitterEmpNum = String(submitterEmployeeNumber).trim();

          // CHANGE 7: action_link includes ticket ID and the actual new status
          const ticketStatus = status || 'on_process';
          db.query(
            `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link) 
             VALUES (?, ?, 0, 'contact', ?)`,
            [submitterEmpNum, notificationDescription, `/settings/contact/${id}?status=${ticketStatus}`],
            (notifErr) => {
              if (notifErr) {
                // CHANGE 8: fallback also includes ticket ID and status
                db.query(
                  `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link) 
                   VALUES (?, ?, 0, 'contact', ?)`,
                  [submitterEmpNum, notificationDescription, `/settings/contact/${id}?status=${ticketStatus}`],
                  (fallbackErr) => {
                    if (fallbackErr) {
                      console.error(`Error creating notification for staff ${submitterEmpNum}:`, fallbackErr);
                    } else {
                      console.log(`Created notification for staff ${submitterEmpNum} about ticket ${id} response`);
                    }
                  }
                );
              } else {
                console.log(`Created notification for staff ${submitterEmpNum} about ticket ${id} response`);
              }
            }
          );
        }
      }

      settingsAudit(req, `Updated support ticket #${id}`, 'Contact Support', id, {
        operation: 'update',
        changes: fieldChanges(contactMessage, { status, admin_notes }, { status: 'Status', admin_notes: 'Admin notes' }),
      }, submitterEmployeeNumber ? String(submitterEmployeeNumber) : null);
      res.json({ message: 'Contact message updated successfully' });
    });
  });
});

const CONTACT_ADMIN_ROLES = ['superadmin', 'administrator', 'technical'];
const CONTACT_ADMIN_NAME_SQL = `COALESCE(NULLIF(TRIM(CONCAT_WS(' ', p.firstName, p.lastName)), ''), u.username, u.employeeNumber)`;

// audit_log row → log entry. Only status and handler changes are exposed; message text never is.
const mapContactLogRow = (r, i) => {
  let changes = [];
  try {
    const d = typeof r.details_json === 'string' ? JSON.parse(r.details_json) : r.details_json;
    changes = (d?.changes || [])
      .filter((c) => ['status', 'handled_by'].includes(c.field))
      .map((c) => ({ label: c.label, old: c.old ?? null, new: c.new ?? null }));
  } catch { /* unreadable details: show the action only */ }
  // audit_log's key column is named differently across databases (id / logID), so the row index is the list key
  return { id: i, actor: r.actor_name || r.employeeNumber || 'System', action: r.action, timestamp: r.timestamp, changes };
};

// GET activity log of one ticket (admin only): who did what and when.
// Shows status and handler changes only; message text stays in the thread, not in the log.
router.get('/api/contact-us/:id/logs', authenticateToken, requireTicketAccess, (req, res) => {
  if (!CONTACT_ADMIN_ROLES.includes(req.user?.role)) {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }
  db.query(
    `SELECT a.employeeNumber, a.action, a.details_json, a.timestamp,
            ${CONTACT_ADMIN_NAME_SQL} AS actor_name
     FROM audit_log a
     LEFT JOIN users u ON u.employeeNumber = a.employeeNumber
     LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
     WHERE a.table_name = 'Contact Support' AND a.record_id = ?
     ORDER BY a.timestamp DESC
     LIMIT 200`,
    [String(req.params.id)],
    (err, rows) => {
      if (err) {
        console.error('Error loading ticket log:', err);
        return res.status(500).json({ error: 'Failed to load ticket log' });
      }
      res.json({ data: rows.map((r, i) => mapContactLogRow(r, i)) });
    },
  );
});

// GET the Contact Support activity log across tickets (admin only).
// Administrators/technical users only see entries of tickets they may open.
router.get('/api/contact-us-logs', authenticateToken, (req, res) => {
  const role = req.user?.role;
  if (!CONTACT_ADMIN_ROLES.includes(role)) {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }
  const limited = role === 'administrator' || role === 'technical';
  db.query(
    `SELECT a.record_id AS ticket_id, a.employeeNumber, a.action, a.details_json, a.timestamp,
            ${CONTACT_ADMIN_NAME_SQL} AS actor_name, c.subject
     FROM audit_log a
     LEFT JOIN users u ON u.employeeNumber = a.employeeNumber
     LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
     LEFT JOIN contact_us c ON c.id = a.record_id
     WHERE a.table_name = 'Contact Support'
     ${limited ? 'AND c.id IS NOT NULL AND (c.handled_by_employee_number IS NULL OR c.handled_by_employee_number = ?)' : ''}
     ORDER BY a.timestamp DESC
     LIMIT 500`,
    limited ? [String(req.user?.employeeNumber || '')] : [],
    (err, rows) => {
      if (err) {
        console.error('Error loading contact support log:', err);
        return res.status(500).json({ error: 'Failed to load logs' });
      }
      res.json({ data: rows.map((r, i) => ({ ...mapContactLogRow(r, i), ticket_id: Number(r.ticket_id) || null, subject: r.subject || null })) });
    },
  );
});

// GET admins a ticket can be forwarded to (admin only, excludes the caller)
router.get('/api/contact-us-admins', authenticateToken, (req, res) => {
  if (!CONTACT_ADMIN_ROLES.includes(req.user?.role)) {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }
  db.query(
    `SELECT u.employeeNumber, u.role, ${CONTACT_ADMIN_NAME_SQL} AS name
     FROM users u LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
     WHERE u.role IN (?) AND u.employeeNumber <> ?
     ORDER BY name ASC`,
    [CONTACT_ADMIN_ROLES, String(req.user?.employeeNumber || '')],
    (err, rows) => {
      if (err) {
        console.error('Error loading admins for ticket forward:', err);
        return res.status(500).json({ error: 'Failed to load admins' });
      }
      res.json({ data: rows });
    },
  );
});

// A notice written into the ticket's conversation (forwarded, returned…). Shown to everyone who can see the thread.
const addSystemThreadMessage = (req, ticketId, text, done) => {
  db.query(
    `INSERT INTO contact_us_messages (contact_id, sender_role, sender_employee_number, sender_name, sender_email, message)
     VALUES (?, 'system', ?, ?, NULL, ?)`,
    [ticketId, req.user?.employeeNumber || null, req.user?.username || 'Admin', text],
    (err) => { if (err) console.error('Error writing system message to thread:', err); if (done) done(); },
  );
};

// POST the admin a ticket was forwarded to has opened it: show the hand-over and tell the employee it was received (once).
// Opening does not change the ticket's status; it moves to Processing only when the new handler acts on it.
router.post('/api/contact-us/:id/acknowledge', authenticateToken, requireTicketAccess, (req, res) => {
  if (!CONTACT_ADMIN_ROLES.includes(req.user?.role)) {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }
  const { id } = req.params;
  const me = String(req.user?.employeeNumber || '').trim();
  // The UPDATE is the lock: only the first call that finds the flag set gets to write the message
  db.query(
    `UPDATE contact_us
     SET forward_ack_pending = 0
     WHERE id = ? AND forward_ack_pending = 1 AND handled_by_employee_number = ?`,
    [id, me],
    (err, result) => {
      if (err) return res.status(500).json({ error: 'Failed to acknowledge ticket' });
      if (!result.affectedRows) return res.json({ acknowledged: false });
      db.query('SELECT employee_number, name, subject, status, handled_by_name, forwarded_by_name FROM contact_us WHERE id = ?', [id], (e2, rows) => {
        const t = rows?.[0];
        const padded = String(id).padStart(4, '0');
        // Now that the new handler has opened it, show the hand-over in the conversation
        const hour = new Date().getHours();
        const greeting = `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}. `;
        const text = `${greeting}Your ticket #${padded}${t?.subject ? ` "${t.subject}"` : ''} has been received by **${t?.handled_by_name || 'an administrator'}**, who will review your concern. We will update you once there is progress. Thank you for your patience.`;
        // The hand-over notice is saved first so it always sits above the new handler's message
        addSystemThreadMessage(req, id, `Ticket forwarded from **${t?.forwarded_by_name || 'an administrator'}** to **${t?.handled_by_name || 'an administrator'}**.`, () => {
          db.query(
            `INSERT INTO contact_us_messages (contact_id, sender_role, sender_employee_number, sender_name, sender_email, message)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [id, req.user?.role || 'admin', me || null, req.user?.username || 'Admin', req.user?.email || null, text],
            (mErr) => {
              if (mErr) console.error('Error writing acknowledgement message:', mErr);
              notifyContactThreadChanged('message', { contactId: Number(id), employeeNumber: t?.employee_number });
            },
          );
        });
        const submitter = String(t?.employee_number || '').trim();
        if (submitter) {
          db.query(
            `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link)
             VALUES (?, ?, 0, 'contact', ?)`,
            [submitter, `Your ticket #${padded} has been received by ${t?.handled_by_name || 'an administrator'}.`, `/settings/contact/${id}?status=${t?.status || 'replied'}`],
            (nErr) => {
              if (nErr) console.error('Error creating acknowledgement notification:', nErr);
              else notifyMultipleUsers([submitter], 'notificationCreated', { type: 'contact', contactId: Number(id) });
            },
          );
        }
        notifyContactThreadChanged('message', { contactId: Number(id), employeeNumber: t?.employee_number });
        settingsAudit(req, `Acknowledged forwarded support ticket #${id}`, 'Contact Support', id, {
          operation: 'update',
          changes: [{ field: 'forward_ack', label: 'Forwarded ticket', old: 'Awaiting handler', new: 'Opened by handler' }],
        }, submitter || null);
        res.json({ acknowledged: true });
      });
    },
  );
});

// PUT forward a ticket to another admin (admin only)
router.put('/api/contact-us/:id/forward', authenticateToken, requireTicketAccess, (req, res) => {
  if (!CONTACT_ADMIN_ROLES.includes(req.user?.role)) {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }
  const { id } = req.params;
  const target = String(req.body?.to_employee_number || '').trim();
  const note = String(req.body?.note || '').trim();
  if (!target) return res.status(400).json({ error: 'Choose an admin to forward to.' });
  if (target === String(req.user?.employeeNumber || '')) {
    return res.status(400).json({ error: 'The ticket is already yours.' });
  }

  db.query('SELECT employee_number, subject, status, handled_by_name FROM contact_us WHERE id = ?', [id], (e1, rows) => {
    if (e1) return res.status(500).json({ error: 'Failed to fetch ticket' });
    if (!rows.length) return res.status(404).json({ error: 'Ticket not found' });
    const ticket = rows[0];
    if (ticket.status === 'resolved') return res.status(400).json({ error: 'Resolved tickets cannot be forwarded.' });

    db.query(
      `SELECT u.employeeNumber, ${CONTACT_ADMIN_NAME_SQL} AS name
       FROM users u LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
       WHERE u.employeeNumber = ? AND u.role IN (?)`,
      [target, CONTACT_ADMIN_ROLES],
      (e2, admins) => {
        if (e2) return res.status(500).json({ error: 'Failed to look up admin' });
        if (!admins.length) return res.status(400).json({ error: 'That user is not an admin.' });
        const to = admins[0];

        db.query(
          `UPDATE contact_us SET handled_by_name = ?, handled_by_employee_number = ?, forward_ack_pending = 1,
             forwarded_by_name = ?, forwarded_by_employee_number = ? WHERE id = ?`,
          [to.name, to.employeeNumber, req.user?.username || 'An admin', String(req.user?.employeeNumber || ''), id],
          (e3) => {
            if (e3) return res.status(500).json({ error: 'Failed to forward ticket' });

            const fromName = req.user?.username || 'An admin';
            // Formal message to the employee, written by the admin who forwarded it (the internal note is not part of it).
            // The "Ticket forwarded from … to …" notice is added once the new handler opens the ticket (see /acknowledge).
            {
              const hr = new Date().getHours();
              const hello = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
              const fwdText = `Greetings, and ${hello.toLowerCase()}. Please be informed that your ticket #${String(id).padStart(4, '0')}${ticket.subject ? ` "${ticket.subject}"` : ''} is now being forwarded to **${to.name}** for further assistance. We kindly ask for your patience while your concern is being reviewed, and we will update you once there is progress. Thank you for your understanding.`;
              db.query(
                `INSERT INTO contact_us_messages (contact_id, sender_role, sender_employee_number, sender_name, sender_email, message)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [id, req.user?.role || 'admin', String(req.user?.employeeNumber || '') || null, fromName, req.user?.email || null, fwdText],
                (mErr) => { if (mErr) console.error('Error writing forward message to employee:', mErr); },
              );
            }
            const description = `${fromName} forwarded ticket #${String(id).padStart(4, '0')}${ticket.subject ? ` "${ticket.subject}"` : ''} to you.${note ? ` Note: ${note}` : ''}`;
            db.query(
              `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link)
               VALUES (?, ?, 0, 'contact', ?)`,
              [String(to.employeeNumber).trim(), description, `/settings/contact/${id}?status=${ticket.status}`],
              (nErr) => {
                if (nErr) console.error('Error creating forward notification:', nErr);
                else notifyMultipleUsers([String(to.employeeNumber).trim()], 'notificationCreated', { type: 'contact', contactId: Number(id) });
              },
            );

            // Tell the employee who now handles their ticket (transparency about who sees their concern).
            // Deliberately omits the internal note and subject; it only names the new handler.
            const submitter = String(ticket.employee_number || '').trim();
            if (submitter) {
              db.query(
                `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link)
                 VALUES (?, ?, 0, 'contact', ?)`,
                [submitter, `Greetings. Your ticket #${String(id).padStart(4, '0')} is now being forwarded to ${to.name} for further assistance. We kindly ask for your patience and will update you once there is progress. Thank you for your understanding.`, `/settings/contact/${id}?status=${ticket.status}`],
                (sErr) => {
                  if (sErr) console.error('Error creating forward notification for submitter:', sErr);
                  else notifyMultipleUsers([submitter], 'notificationCreated', { type: 'contact', contactId: Number(id) });
                },
              );
            }

            notifyContactThreadChanged('status', { contactId: Number(id), employeeNumber: ticket.employee_number });
            settingsAudit(req, `Forwarded support ticket #${id} to ${to.name}`, 'Contact Support', id, {
              operation: 'update',
              changes: [{ field: 'handled_by', label: 'Handled by', old: ticket.handled_by_name || null, new: to.name }],
            }, ticket.employee_number ? String(ticket.employee_number) : null);
            res.json({ message: 'Ticket forwarded', handled_by_name: to.name, handled_by_employee_number: to.employeeNumber });
          },
        );
      },
    );
  });
});

// DELETE contact message (admin only)
router.delete('/api/contact-us/:id', authenticateToken, requireTicketAccess, (req, res) => {
  const userRole = req.user?.role;
  if (userRole !== 'superadmin' && userRole !== 'administrator' && userRole !== 'technical') {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }

  const { id } = req.params;
  db.query('SELECT subject, employee_number FROM contact_us WHERE id = ?', [id], (beforeErr, beforeRows) => {
  const ticket = !beforeErr && beforeRows?.[0] ? beforeRows[0] : null;
  db.query('DELETE FROM contact_us WHERE id = ?', [id], (err) => {
    if (err) {
      console.error('Error deleting contact message:', err);
      return res.status(500).json({ error: 'Failed to delete contact message' });
    }
    settingsAudit(req, `Deleted support ticket #${id}`, 'Contact Support', id, {
      operation: 'delete',
      item: clipText(ticket?.subject, 120),
    }, ticket?.employee_number ? String(ticket.employee_number) : null);
    res.json({ message: 'Contact message deleted successfully' });
  });
  });
});

// ============================================
// POLICIES ROUTES 
// ============================================

// Helper function to generate version
const generateVersion = (category, id) => {
  return new Promise((resolve, reject) => {
    const query = `
      SELECT CONCAT(COUNT(*) + 1, '.0.0') as version
      FROM policies 
      WHERE category = ? AND id <= ?
    `;
    db.query(query, [category, id], (err, results) => {
      if (err) {
        reject(err);
      } else {
        resolve(results[0].version);
      }
    });
  });
};

// GET all policies
router.get('/api/policies', (req, res) => {
  const { category } = req.query;
  let query = `
    SELECT 
      id, 
      title, 
      content, 
      category, 
      display_order, 
      is_active, 
      created_at, 
      updated_at, 
      last_updated_by,
      (SELECT COUNT(*) + 1 FROM policies p2 WHERE p2.category = policies.category AND p2.id <= policies.id) as version
    FROM policies 
    WHERE is_active = 1
  `;
  const params = [];

  if (category) {
    query += ' AND category = ?';
    params.push(category);
  }

  query += ' ORDER BY display_order ASC, id ASC';

  db.query(query, params, (err, results) => {
    if (err) {
      console.error('Error fetching policies:', err);
      return res.status(500).json({ error: 'Failed to fetch policies' });
    }
    res.json(results);
  });
});

// GET single policy
router.get('/api/policies/:id', (req, res) => {
  const { id } = req.params;
  const query = `
    SELECT 
      id, 
      title, 
      content, 
      category, 
      display_order, 
      is_active, 
      created_at, 
      updated_at, 
      last_updated_by,
      (SELECT COUNT(*) + 1 FROM policies p2 WHERE p2.category = policies.category AND p2.id <= policies.id) as version
    FROM policies 
    WHERE id = ?
  `;
  
  db.query(query, [id], (err, results) => {
    if (err) {
      console.error('Error fetching policy:', err);
      return res.status(500).json({ error: 'Failed to fetch policy' });
    }
    if (results.length === 0) {
      return res.status(404).json({ error: 'Policy not found' });
    }
    res.json(results[0]);
  });
});

// POST create policy (admin only)
router.post('/api/policies', authenticateToken, (req, res) => {
  const userRole = req.user?.role;
  if (userRole !== 'superadmin' && userRole !== 'administrator' && userRole !== 'technical') {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }

  const { title, content, category, display_order } = req.body;

  if (!title || !content) {
    return res.status(400).json({ error: 'Title and content are required' });
  }

  const query = `
    INSERT INTO policies (title, content, category, display_order, last_updated_by)
    VALUES (?, ?, ?, ?, ?)
  `;

  db.query(
    query,
    [title, content, category || 'general', display_order || 0, req.user?.employeeNumber || 'system'],
    async (err, result) => {
      if (err) {
        console.error('Error creating policy:', err);
        return res.status(500).json({ error: 'Failed to create policy' });
      }
      
      settingsAudit(req, 'Created policy', 'Policies', result.insertId, {
        operation: 'create',
        item: clipText(title, 120),
        changes: fieldChanges(null, { title, content, category: category || 'general' }, POLICY_FIELDS),
      });

      try {
        // Generate version for the new policy
        const version = await generateVersion(category || 'general', result.insertId);
        res.status(201).json({ 
          id: result.insertId, 
          version: version,
          message: 'Policy created successfully' 
        });
      } catch (versionErr) {
        console.error('Error generating version:', versionErr);
        res.status(201).json({ 
          id: result.insertId, 
          message: 'Policy created successfully' 
        });
      }
    }
  );
});

// PUT update policy (admin only)
router.put('/api/policies/:id', authenticateToken, (req, res) => {
  const userRole = req.user?.role;
  if (userRole !== 'superadmin' && userRole !== 'administrator' && userRole !== 'technical') {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }

  const { id } = req.params;
  const { title, content, category, display_order, is_active } = req.body;

  const updates = [];
  const params = [];

  if (title !== undefined) {
    updates.push('title = ?');
    params.push(title);
  }
  if (content !== undefined) {
    updates.push('content = ?');
    params.push(content);
  }
  if (category !== undefined) {
    updates.push('category = ?');
    params.push(category);
  }
  if (display_order !== undefined) {
    updates.push('display_order = ?');
    params.push(display_order);
  }
  if (is_active !== undefined) {
    updates.push('is_active = ?');
    params.push(is_active);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No fields to update' });
  }

  updates.push('last_updated_by = ?');
  params.push(req.user?.employeeNumber || 'system');
  params.push(id);

  const query = `UPDATE policies SET ${updates.join(', ')} WHERE id = ?`;

  db.query('SELECT * FROM policies WHERE id = ?', [id], (beforeErr, beforeRows) => {
  const before = !beforeErr && beforeRows?.[0] ? beforeRows[0] : null;
  db.query(query, params, async (err) => {
    if (err) {
      console.error('Error updating policy:', err);
      return res.status(500).json({ error: 'Failed to update policy' });
    }
    settingsAudit(req, 'Updated policy', 'Policies', id, {
      operation: 'update',
      item: clipText(before?.title || title, 120),
      changes: fieldChanges(before, { title, content, category, display_order, is_active }, POLICY_FIELDS),
    });
    
    try {
      // Generate new version after update
      const version = await generateVersion(category || 'general', parseInt(id));
      res.json({ 
        version: version,
        message: 'Policy updated successfully' 
      });
    } catch (versionErr) {
      console.error('Error generating version:', versionErr);
      res.json({ message: 'Policy updated successfully' });
    }
  });
  });
});

// DELETE policy (admin only)
router.delete('/api/policies/:id', authenticateToken, (req, res) => {
  const userRole = req.user?.role;
  if (userRole !== 'superadmin' && userRole !== 'administrator' && userRole !== 'technical') {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }

  const { id } = req.params;
  
  // First check if the policy exists
  const checkQuery = 'SELECT id, title FROM policies WHERE id = ?';
  db.query(checkQuery, [id], (err, results) => {
    if (err) {
      console.error('Error checking policy:', err);
      return res.status(500).json({ error: 'Failed to check policy' });
    }
    
    if (results.length === 0) {
      return res.status(404).json({ error: 'Policy not found' });
    }
    
    // Delete the policy
    const deleteQuery = 'DELETE FROM policies WHERE id = ?';
    db.query(deleteQuery, [id], (err, result) => {
      if (err) {
        console.error('Error deleting policy:', err);
        return res.status(500).json({ error: 'Failed to delete policy' });
      }
      
      settingsAudit(req, 'Deleted policy', 'Policies', id, {
        operation: 'delete',
        item: clipText(results[0].title, 120),
        changes: [{ field: 'title', label: 'Title', old: clipText(results[0].title), new: null }],
      });
      res.json({ message: 'Policy deleted successfully' });
    });
  });
});

module.exports = router;