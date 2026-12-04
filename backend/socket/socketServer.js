const socketIO = require('socket.io');
const jwt = require('jsonwebtoken');
const { JWT_SECRET, VERIFY_OPTIONS } = require('../config/jwt');
const { isSessionActive, hashToken } = require('../utils/sessions');

const presence = require('../utils/presence');

let io;

// Tells admins' open Online Users pages to refresh (coalesced: at most one per second)
let presenceTimer = null;
function notifyPresenceChanged() {
  if (presenceTimer || !io) return;
  presenceTimer = setTimeout(() => {
    presenceTimer = null;
    ['superadmin', 'technical'].forEach((r) =>
      io.to(`role:${r}`).emit('presence:changed'),
    );
  }, 1000);
}

/**
 * Initialize Socket.IO server with authentication
 * @param {http.Server} server - HTTP server instance
 * @returns {SocketIO.Server} Socket.IO server instance
 */
function initializeSocket(server) {
  const allowedOrigins = [
    'http://localhost:5137',
    'http://192.168.50.36:5137',
    'http://192.168.50.45:5137',
    'http://136.239.248.42:5137',
    'http://192.168.50.63:5137',
  ];

  function isOriginAllowed(origin) {
    if (!origin) return true;
    if (allowedOrigins.indexOf(origin) !== -1) return true;
    try {
      const u = new URL(origin);
      if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
      if (u.hostname.startsWith('192.168.')) return true;
    } catch (_) {}
    return false;
  }

  io = socketIO(server, {
    cors: {
      origin: function (origin, callback) {
        if (isOriginAllowed(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
  });

  // Authentication middleware
  io.use((socket, next) => {
    const token = socket.handshake.auth.token;

    if (!token) {
      console.error('Socket authentication failed: No token provided');
      return next(new Error('Authentication error: No token provided'));
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET, VERIFY_OPTIONS);
    } catch (err) {
      console.error('Socket authentication failed:', err.message);
      return next(new Error('Invalid token'));
    }
    // Same rule as the API: the token's session must still be open
    isSessionActive(token)
      .then((active) => {
        if (!active) return next(new Error('Session expired'));
        socket.tokenHash = hashToken(token);
        socket.userId = decoded.employeeNumber;
        socket.userRole = decoded.role;
        socket.username = decoded.username;
        console.log(`Socket authenticated: ${socket.userId} (${socket.userRole})`);
        next();
      })
      .catch(() => next(new Error('Invalid token')));
  });

  // Connection handler
  io.on('connection', (socket) => {
    console.log(`✓ User connected: ${socket.userId} [${socket.id}]`);

    // Join user-specific room based on employeeNumber (raw + normalized)
    socket.join(String(socket.userId || ''));
    const { normalizeEmployeeNumber } = require('../middleware/auth');
    const normalizedId = normalizeEmployeeNumber(socket.userId);
    if (normalizedId && normalizedId !== String(socket.userId || '')) {
      socket.join(normalizedId);
    }
    console.log(`  → User ${socket.userId} joined room: ${socket.userId}`);

    // Optional: Join role-based room
    if (socket.userRole) {
      socket.join(`role:${socket.userRole}`);
      console.log(
        `  → User ${socket.userId} joined role room: ${socket.userRole}`,
      );
    }

    // Live presence (feeds System Administration > Online Users)
    presence.addConnection(socket);
    notifyPresenceChanged();
    socket.on('presence:activity', () => {
      presence.markActive(socket.id);
    });
    socket.on('presence:page', (data) => {
      if (presence.setPage(socket.id, data?.path)) notifyPresenceChanged();
    });

    // Handle client ping for testing
    socket.on('ping', () => {
      presence.touch(socket.id);
      socket.emit('pong', { timestamp: new Date(), userId: socket.userId });
    });

    // Typing indicators (live only, never stored)
    const STAFF_ROLES = ['administrator', 'superadmin', 'technical'];
    socket.on('ticketTyping', (data) => {
      try {
        const contactId = data?.contactId;
        const owner = String(data?.ownerEmployeeNumber || '');
        if (!contactId) return;
        const isStaff = STAFF_ROLES.includes(socket.userRole);
        const isOwner =
          owner &&
          normalizeEmployeeNumber(owner) === normalizeEmployeeNumber(socket.userId);
        if (!isStaff && !isOwner) return; // not a participant
        const payload = {
          contactId,
          from: socket.userId,
          name: String(socket.username || '').slice(0, 80),
          typing: !!data?.typing,
        };
        if (isStaff && !isOwner) {
          if (owner) socket.to(owner).emit('ticketTyping', payload);
          STAFF_ROLES.forEach((r) => socket.to(`role:${r}`).emit('ticketTyping', payload));
        } else {
          STAFF_ROLES.forEach((r) => socket.to(`role:${r}`).emit('ticketTyping', payload));
        }
      } catch (_) {}
    });

    socket.on('directTyping', (data) => {
      try {
        const to = String(data?.to || '');
        if (!to) return;
        socket.to(to).emit('directTyping', {
          from: socket.userId,
          typing: !!data?.typing,
        });
      } catch (_) {}
    });

    // Disconnect handler
    socket.on('disconnect', (reason) => {
      if (presence.removeConnection(socket.id)) notifyPresenceChanged();
      console.log(
        `✗ User disconnected: ${socket.userId} [${socket.id}] - Reason: ${reason}`,
      );
    });

    // Error handler
    socket.on('error', (error) => {
      console.error(`Socket error for user ${socket.userId}:`, error);
    });
  });

  console.log('Socket.IO server initialized successfully');
  return io;
}

/**
 * Get the Socket.IO server instance
 * @returns {SocketIO.Server} Socket.IO server instance
 */
function getIO() {
  if (!io) {
    throw new Error(
      'Socket.IO has not been initialized. Call initializeSocket() first.',
    );
  }
  return io;
}

module.exports = { initializeSocket, getIO };
