/**
 * Live presence: one entry per open, authenticated browser tab (socket).
 * Kept in memory only. A server restart empties it, and clients reconnect
 * and re-register on their own, so nothing needs to be stored.
 */
const connections = new Map(); // socket.id -> entry

const clean = (v, max) => String(v == null ? '' : v).slice(0, max);

const clientIpFromSocket = (socket) => {
  const fwd = socket.handshake?.headers?.['x-forwarded-for'];
  let ip = fwd || socket.handshake?.address || 'unknown';
  if (String(ip).includes(',')) ip = String(ip).split(',')[0].trim();
  return clean(String(ip).replace(/^::ffff:/, ''), 45);
};

function addConnection(socket) {
  const now = Date.now();
  connections.set(socket.id, {
    socketId: socket.id,
    employeeNumber: clean(socket.userId, 64),
    username: clean(socket.username, 120),
    role: clean(socket.userRole, 40),
    ip: clientIpFromSocket(socket),
    userAgent: clean(socket.handshake?.headers?.['user-agent'], 300),
    page: '',
    connectedAt: now,
    lastSeen: now,
  });
}

function setPage(socketId, page) {
  const entry = connections.get(socketId);
  if (!entry) return false;
  // Path only: strip query string / hash so tokens or ids in URLs are never shown
  entry.page = clean(page, 200).split(/[?#]/)[0];
  entry.lastSeen = Date.now();
  return true;
}

function touch(socketId) {
  const entry = connections.get(socketId);
  if (entry) entry.lastSeen = Date.now();
}

function removeConnection(socketId) {
  return connections.delete(socketId);
}

/** Connections grouped by user: [{ employeeNumber, username, role, sessions: [...] }] */
function listOnline() {
  const byUser = new Map();
  for (const c of connections.values()) {
    const key = c.employeeNumber;
    if (!byUser.has(key)) {
      byUser.set(key, {
        employeeNumber: c.employeeNumber,
        username: c.username,
        role: c.role,
        sessions: [],
      });
    }
    byUser.get(key).sessions.push({
      socketId: c.socketId,
      ip: c.ip,
      userAgent: c.userAgent,
      page: c.page,
      connectedAt: c.connectedAt,
      lastSeen: c.lastSeen,
    });
  }
  return [...byUser.values()];
}

module.exports = { addConnection, setPage, touch, removeConnection, listOnline };
