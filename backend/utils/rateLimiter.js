/**
 * Small fixed-window rate limiter kept in memory. Per-IP limits only; the
 * per-account password lockout lives in the users table so it survives restarts.
 * Keyed on the socket address: X-Forwarded-For is set by the caller and could
 * be changed on every request to dodge the limit.
 */
const clientIp = (req) => String(req.socket?.remoteAddress || 'unknown');
const buckets = new Map(); // key -> { count, resetAt }

function hit(key, limit, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count += 1;
  return { allowed: b.count <= limit, retryAfter: Math.ceil((b.resetAt - now) / 1000) };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}, 60_000).unref();

/** Express middleware: `limit` requests per `windowMs` from one IP for this route. */
function limitByIp(name, limit, windowMs) {
  return (req, res, next) => {
    const { allowed, retryAfter } = hit(`${name}:${clientIp(req)}`, limit, windowMs);
    if (allowed) return next();
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({
      error: 'Too many requests. Please wait and try again.',
      retryAfter,
    });
  };
}

module.exports = { hit, limitByIp };
