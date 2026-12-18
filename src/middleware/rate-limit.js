const MAX_TRACKED_IPS = 10_000;

function createRateLimiter({ windowMs, max, onLimit }) {
  const hits = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of hits) {
      if (now >= entry.resetAt) hits.delete(ip);
    }
  }, Math.min(windowMs, 5 * 60_000));
  cleanup.unref();

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    const key = req.ip || 'unknown';
    let entry = hits.get(key);

    if (!entry || now >= entry.resetAt) {
      if (!entry && hits.size >= MAX_TRACKED_IPS) {
        hits.delete(hits.keys().next().value);
      }
      entry = { count: 1, resetAt: now + windowMs };
      hits.set(key, entry);
      return next();
    }

    entry.count += 1;
    if (entry.count <= max) return next();

    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));

    if (onLimit) return onLimit(req, res);
    return res.status(429).send('Zu viele Anfragen. Bitte warte kurz.');
  };
}

module.exports = { createRateLimiter };
