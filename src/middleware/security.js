const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' https://cdn.jsdelivr.net",
  "img-src 'self' https://image.tmdb.org data:",
  "connect-src 'self'",
  "font-src 'self' https://cdn.jsdelivr.net",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Content-Security-Policy', CSP_DIRECTIVES);

  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function verifySameOrigin(req, res, next) {
  if (!MUTATING_METHODS.has(req.method)) return next();

  const reject = () => {
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ error: 'Ungültige Anfragequelle.' });
    }
    return res.status(403).send('Ungültige Anfragequelle.');
  };

  if (req.get('sec-fetch-site') === 'cross-site') return reject();

  const source = req.get('origin') || req.get('referer');
  if (!source) {
    if (req.path.startsWith('/api/')) return reject();
    return next();
  }

  const expectedHost = String(req.get('host') || '').toLowerCase();
  try {
    const parsedHost = new URL(source).host.toLowerCase();
    if (expectedHost && parsedHost === expectedHost) return next();
  } catch {
    // Reject malformed Origin/Referer headers below.
  }

  return reject();
}

function noStore(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  next();
}

function requireJson(req, res, next) {
  if (!req.is('application/json')) {
    return res.status(415).json({ error: 'Content-Type muss application/json sein.' });
  }
  next();
}

module.exports = { securityHeaders, verifySameOrigin, noStore, requireJson };
