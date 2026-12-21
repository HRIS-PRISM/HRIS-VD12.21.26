// One check in front of every request from the mobile app. Web requests pass through.
// The app sends X-HRIS-Client; the clock and DTR paths are mobile-only, so they are
// checked even without it (older installed copies of the app do not send it).
const jwt = require('jsonwebtoken');

const SIGN_IN = ['/login', '/verify-2fa-code', '/send-2fa-code'];
const MOBILE_ONLY = ['/api/me/clock', '/api/me/dtr'];

function createMobileAccessGate({ access, verifyToken, enrich }) {
  const read = verifyToken || ((token) => {
    const { JWT_SECRET, VERIFY_OPTIONS } = require('../config/jwt');
    return jwt.verify(token, JWT_SECRET, VERIFY_OPTIONS);
  });
  const lookup = enrich || ((user) => require('./auth').enrichUserFromDb(user));

  return async function mobileAccessGate(req, res, next) {
    // Express routes ignore case and a trailing slash, so the check must too.
    const lower = req.path.toLowerCase().replace(/\/+$/, '') || '/';
    const matches = (list) => list.find((p) => lower === p.toLowerCase() || lower.startsWith(`${p.toLowerCase()}/`));
    const mobile = req.get('x-hris-client') === 'mobile' || !!matches(MOBILE_ONLY);
    if (!mobile || req.method === 'OPTIONS' || lower === '/logout') return next();

    const refuse = (reason) => res.status(403).json({ code: reason.code, error: reason.message, message: reason.message });
    const unavailable = () => res.status(503).json({ error: 'Mobile access could not be checked. Try again later.' });
    try {
      if (SIGN_IN.includes(lower)) {
        const closed = await access.refusal('', lower);
        if (closed) return refuse(closed);
        // Who is signing in is only certain from a successful reply, so check it on the way out.
        const send = res.json.bind(res);
        res.json = (body) => {
          const employee = body?.token ? body.employeeNumber : body?.mfaRequired ? req.body?.employeeNumber : null;
          if (res.statusCode >= 300 || !employee) return send(body);
          access.refusal(String(employee).trim(), lower).then(
            (reason) => (reason ? (res.status(403), send({ code: reason.code, error: reason.message, message: reason.message })) : send(body)),
            () => { res.status(503); send({ error: 'Mobile access could not be checked. Try again later.' }); },
          );
          return res;
        };
        return next();
      }

      const token = req.get('authorization')?.split(' ')[1];
      let user = null;
      try { user = token ? read(token) : null; } catch (_) { /* the route's own sign-in check rejects it */ }
      if (!user) return next();
      const employee = String((await lookup(user))?.employeeNumber || '').trim();
      // A signed-in request with no employee number is never allowed through.
      if (!employee) return refuse({ code: 'MOBILE_DISABLED', message: 'Mobile access is not available for your account.' });
      const reason = await access.refusal(employee, normalizePath(lower));
      return reason ? refuse(reason) : next();
    } catch (error) {
      console.error('mobile-access:', error.code || error.message);
      return unavailable();
    }
  };
}

/** Restores the casing of the one mixed-case prefix used by the feature list. */
const normalizePath = (lower) => lower.replace(/^\/leaveroute(?=\/|$)/, '/leaveRoute');

module.exports = { createMobileAccessGate };
