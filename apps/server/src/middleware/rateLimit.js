const windows = new Map();

export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxRequests = 12,
  keyFn = (req) => req.ip || 'unknown',
} = {}) {
  return function rateLimitMiddleware(req, res, next) {
    const key = String(keyFn(req) || 'unknown');
    const now = Date.now();
    let entry = windows.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      windows.set(key, entry);
    }

    entry.count += 1;
    if (entry.count > maxRequests) {
      const retrySeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.set('Retry-After', String(retrySeconds));
      if (req.originalUrl.startsWith('/api/') || req.accepts(['html', 'json']) === 'json') {
        res.status(429).json({
          error: 'Too many attempts. Please wait a moment and try again.',
          code: 'RATE_LIMITED',
          retryAfterSeconds: retrySeconds,
        });
        return;
      }
      res.status(429).render('pages/login', {
        title: 'Sign in — HF Frame',
        error: 'Too many sign-in attempts. Please wait a moment and try again.',
        identifier: typeof req.body?.identifier === 'string' ? req.body.identifier : '',
        adminExists: true,
        nextUrl: typeof req.body?.next === 'string' ? req.body.next : '/files',
        csrfToken: req.csrfToken || '',
      });
      return;
    }

    // Periodic prune if map grows large
    if (windows.size > 5000) {
      for (const [k, v] of windows.entries()) {
        if (v.resetAt <= now) windows.delete(k);
      }
    }

    next();
  };
}

export function resetRateLimiters() {
  windows.clear();
}
