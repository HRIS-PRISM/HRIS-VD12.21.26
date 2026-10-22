const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const { notifyDirectMessage, notifyMultipleUsers } =require('../socket/socketService');

// ============================================
// DIRECT MESSAGES (user-to-user chat, non-staff roles only)
// ============================================

db.query(
  `CREATE TABLE IF NOT EXISTS direct_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    sender_employee_number VARCHAR(64) NOT NULL,
    recipient_employee_number VARCHAR(64) NOT NULL,
    message TEXT NOT NULL,
    attachment VARCHAR(512) NULL,
    read_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_sender (sender_employee_number),
    INDEX idx_recipient (recipient_employee_number, read_at),
    INDEX idx_created_at (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='User-to-user chat messages'`,
  (err) => {
    if (err) console.error('Failed to ensure direct_messages table exists:', err.message);
  },
);

const NAME_SQL = `COALESCE(NULLIF(TRIM(CONCAT_WS(' ', p.firstName, p.lastName)), ''), u.username, u.employeeNumber)`;

const DEPT_SQL = `(SELECT COALESCE(dt.description, da.code) FROM department_assignment da LEFT JOIN department_table dt ON dt.code = da.code WHERE da.employeeNumber = u.employeeNumber ORDER BY da.id DESC LIMIT 1)`;

// Chat is closed to the staff role for both sides of a conversation.
const requireChatAccess = (req, res, next) => {
  if (!req.user?.employeeNumber || req.user.role === 'staff') {
    return res.status(403).json({ error: 'Chat is not available for your role.' });
  }
  next();
};

// People the current user can chat with
router.get('/api/chat/users', authenticateToken, requireChatAccess, (req, res) => {
  const me = String(req.user.employeeNumber);
  const q = String(req.query.q || '').trim();
  const params = [me];
  let search = '';
  if (q) {
    search = `AND (${NAME_SQL} LIKE ? OR u.employeeNumber LIKE ?)`;
    params.push(`%${q}%`, `%${q}%`);
  }
  db.query(
    `SELECT u.employeeNumber, u.role, ${NAME_SQL} AS name, ${DEPT_SQL} AS department
     FROM users u
     LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
     WHERE u.role <> 'staff' AND u.employeeNumber <> ? ${search}
     ORDER BY name ASC
     LIMIT 500`,
    params,
    (err, rows) => {
      if (err) {
        console.error('Chat users error:', err);
        return res.status(500).json({ error: 'Failed to load users' });
      }
      res.json({ data: rows });
    },
  );
});

// Conversations: last message + unread count per peer
router.get('/api/chat/conversations', authenticateToken, requireChatAccess, (req, res) => {
  const me = String(req.user.employeeNumber);
  db.query(
    `SELECT m.*,
            IF(m.sender_employee_number = ?, m.recipient_employee_number, m.sender_employee_number) AS peer
     FROM direct_messages m
     WHERE m.id IN (
       SELECT MAX(id) FROM direct_messages
       WHERE sender_employee_number = ? OR recipient_employee_number = ?
       GROUP BY IF(sender_employee_number = ?, recipient_employee_number, sender_employee_number)
     )
     ORDER BY m.created_at DESC`,
    [me, me, me, me],
    (err, last) => {
      if (err) {
        console.error('Chat conversations error:', err);
        return res.status(500).json({ error: 'Failed to load conversations' });
      }
      if (!last.length) return res.json({ data: [] });
      const peers = last.map((r) => r.peer);
      db.query(
        `SELECT u.employeeNumber, u.role, ${NAME_SQL} AS name, ${DEPT_SQL} AS department
         FROM users u LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
         WHERE u.employeeNumber IN (?)`,
        [peers],
        (e2, people) => {
          if (e2) return res.status(500).json({ error: 'Failed to load conversations' });
          db.query(
            `SELECT sender_employee_number AS peer, COUNT(*) AS unread
             FROM direct_messages
             WHERE recipient_employee_number = ? AND read_at IS NULL
             GROUP BY sender_employee_number`,
            [me],
            (e3, unreadRows) => {
              if (e3) return res.status(500).json({ error: 'Failed to load conversations' });
              const unread = Object.fromEntries(unreadRows.map((r) => [r.peer, r.unread]));
              const info = Object.fromEntries(people.map((p) => [p.employeeNumber, p]));
              res.json({
                data: last.map((r) => ({
                  peer: r.peer,
                  name: info[r.peer]?.name || r.peer,
                  role: info[r.peer]?.role || null,
                  department: info[r.peer]?.department || null,
                  lastMessage: r.message || (r.attachment ? 'Attachment' : ''),
                  lastAt: r.created_at,
                  lastFromMe: r.sender_employee_number === me,
                  unread: unread[r.peer] || 0,
                })),
              });
            },
          );
        },
      );
    },
  );
});

// Thread with one peer (marks incoming messages as read)
router.get('/api/chat/messages/:peer', authenticateToken, requireChatAccess, (req, res) => {
  const me = String(req.user.employeeNumber);
  const peer = String(req.params.peer);
  db.query(
    `SELECT id, sender_employee_number, recipient_employee_number, message, attachment, read_at, created_at
     FROM direct_messages
     WHERE (sender_employee_number = ? AND recipient_employee_number = ?)
        OR (sender_employee_number = ? AND recipient_employee_number = ?)
     ORDER BY created_at ASC, id ASC`,
    [me, peer, peer, me],
    (err, rows) => {
      if (err) {
        console.error('Chat messages error:', err);
        return res.status(500).json({ error: 'Failed to load messages' });
      }
      db.query(
        'UPDATE direct_messages SET read_at = NOW() WHERE sender_employee_number = ? AND recipient_employee_number = ? AND read_at IS NULL',
        [peer, me],
        () => res.json({ data: rows }),
      );
    },
  );
});

// Send a message
router.post('/api/chat/messages/:peer', authenticateToken, requireChatAccess, upload.single('attachment'), (req, res) => {
  const me = String(req.user.employeeNumber);
  const peer = String(req.params.peer);
  const message = String(req.body.message || '').trim();
  const attachment = req.file ? `/uploads/${req.file.filename}` : null;

  if (!message && !attachment) {
    return res.status(400).json({ error: 'Message or attachment is required' });
  }
  if (peer === me) {
    return res.status(400).json({ error: 'You cannot message yourself.' });
  }

  db.query('SELECT role FROM users WHERE employeeNumber = ?', [peer], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to send message' });
    if (!rows.length) return res.status(404).json({ error: 'Recipient not found' });
    if (rows[0].role === 'staff') {
      return res.status(403).json({ error: 'This user cannot receive chat messages.' });
    }

    db.query(
      'INSERT INTO direct_messages (sender_employee_number, recipient_employee_number, message, attachment) VALUES (?, ?, ?, ?)',
      [me, peer, message, attachment],
      (insErr, result) => {
        if (insErr) {
          console.error('Chat send error:', insErr);
          return res.status(500).json({ error: 'Failed to send message' });
        }
        notifyDirectMessage({ id: result.insertId, from: me, to: peer });
        res.status(201).json({ id: result.insertId });

        // Surface the message in the recipient's notification bell
        db.query(
          `SELECT ${NAME_SQL} AS name FROM users u LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum WHERE u.employeeNumber = ?`,
          [me],
          (nameErr, nameRows) => {
            const senderName = (!nameErr && nameRows[0]?.name) || me;
            db.query(
              `INSERT INTO notifications (employeeNumber, description, read_status, notification_type, action_link)
               VALUES (?, ?, 0, 'chat', ?)`,
              [peer, `New message from ${senderName}. Click to view.`, `/settings/messages/${me}`],
              (notifErr) => {
                if (notifErr) return console.error('Chat notification error:', notifErr.message);
                notifyMultipleUsers([peer], 'notificationCreated', { type: 'chat', from: me });
              },
            );
          },
        );
      },
    );
  });
});

module.exports = router;
