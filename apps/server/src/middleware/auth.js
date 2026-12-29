import { ENV } from '../config/env.js';
import {
  generateCsrfToken,
  timingSafeEqualStrings,
} from '../security/crypto.js';
import {
  hasAnyAdmin,
  validateSessionToken,
} from '../services/authService.js';

export const SESSION_COOKIE_NAME = 'hf_studio_sid';
export const PRE_AUTH_CSRF_COOKIE = 'hf_studio_csrf';

export function parseCookies(cookieHeader) {
  const out = {};
  if (typeof cookieHeader !== 'string' || cookieHeader.trim() === '') return out;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function isRequestHttps(req) {
  if (ENV.COOKIE_SECURE === true) return true;
  if (ENV.COOKIE_SECURE === false) return false;
  if (req.secure) return true;
  const proto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function buildCookieString(name, value, { maxAgeSeconds, httpOnly = true, isHttps = false } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/'];
  if (typeof maxAgeSeconds === 'number') {
    parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`);
  }
  if (httpOnly) {
    parts.push('HttpOnly');
  }
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function appendSetCookie(res, cookieStr) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

export function setSessionCookie(res, req, rawToken, expiresAt) {
  const maxAgeSeconds = Math.max(60, Math.floor((expiresAt - Date.now()) / 1000));
  appendSetCookie(
    res,
    buildCookieString(SESSION_COOKIE_NAME, rawToken, {
      maxAgeSeconds,
      httpOnly: true,
      isHttps: isRequestHttps(req),
    }),
  );
}

export function clearSessionCookie(res, req) {
  appendSetCookie(
    res,
    buildCookieString(SESSION_COOKIE_NAME, '', {
      maxAgeSeconds: 0,
      httpOnly: true,
      isHttps: isRequestHttps(req),
    }),
  );
}

export const WORKSPACE_LAYOUT_COOKIE = 'hf_studio_ws_layout';

export function normalizeWorkspaceLayout(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().toLowerCase();
  if (trimmed === 'list') return 'list';
  if (trimmed === 'grid') return 'grid';
  return '';
}

export function setWorkspaceLayoutCookie(res, req, layout) {
  const normalized = normalizeWorkspaceLayout(layout);
  if (!normalized) return;
  appendSetCookie(
    res,
    buildCookieString(WORKSPACE_LAYOUT_COOKIE, normalized, {
      maxAgeSeconds: 60 * 60 * 24 * 30,
      httpOnly: true,
      isHttps: isRequestHttps(req),
    }),
  );
}

export function securityHeadersMiddleware(req, res, next) {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

export function attachAuthContext(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  const auth = rawToken ? validateSessionToken(rawToken) : null;

  if (rawToken && !auth) {
    clearSessionCookie(res, req);
  }

  req.auth = auth;
  req.cookies = cookies;
  res.locals.currentUser = auth?.user ?? null;
  res.locals.adminExists = auth?.user?.role === 'admin'
    ? true
    : (req.path && req.path.startsWith('/api/') ? true : hasAnyAdmin());

  if (auth) {
    req.csrfToken = auth.session.csrfToken;
  } else {
    let preAuthCsrf = cookies[PRE_AUTH_CSRF_COOKIE];
    if (typeof preAuthCsrf !== 'string' || preAuthCsrf.length < 32) {
      preAuthCsrf = generateCsrfToken();
      appendSetCookie(
        res,
        buildCookieString(PRE_AUTH_CSRF_COOKIE, preAuthCsrf, {
          maxAgeSeconds: 3600,
          httpOnly: true,
          isHttps: isRequestHttps(req),
        }),
      );
    }
    req.csrfToken = preAuthCsrf;
  }

  res.locals.csrfToken = req.csrfToken;
  next();
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function verifySameOriginHeaders(req) {
  const expectedHost = String(req.get('x-forwarded-host') || req.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!expectedHost) return true;

  const origin = req.get('origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.host.toLowerCase() !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  } else {
    const referer = req.get('referer');
    if (referer) {
      try {
        const parsed = new URL(referer);
        if (parsed.host.toLowerCase() !== expectedHost) {
          return false;
        }
      } catch {
        return false;
      }
    }
  }
  return true;
}

export function csrfProtection(req, res, next) {
  if (!MUTATION_METHODS.has(req.method)) {
    next();
    return;
  }

  if (!verifySameOriginHeaders(req)) {
    if (req.originalUrl.startsWith('/api/')) {
      res.status(403).json({ error: 'Cross-origin request rejected.', code: 'CSRF_ORIGIN_MISMATCH' });
    } else {
      res.status(403).send('Forbidden: origin verification failed.');
    }
    return;
  }

  const submittedToken = String(
    req.get('x-csrf-token')
      || req.body?._csrf
      || '',
  );
  const expectedToken = req.auth
    ? req.auth.session.csrfToken
    : req.cookies?.[PRE_AUTH_CSRF_COOKIE] || '';

  if (!timingSafeEqualStrings(submittedToken, expectedToken)) {
    if (req.originalUrl.startsWith('/api/')) {
      res.status(403).json({ error: 'Invalid or missing CSRF token.', code: 'CSRF_INVALID' });
    } else {
      res.status(403).send('Forbidden: invalid or missing CSRF token. Please refresh and try again.');
    }
    return;
  }

  next();
}

const DISALLOWED_NEXT_PREFIXES = ['/login', '/logout', '/setup', '/api'];

function hasDisallowedPrefix(pathname) {
  const lower = pathname.toLowerCase();
  if (lower === '/') return true;
  return DISALLOWED_NEXT_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`));
}

export function sanitizeNextUrl(rawNext, fallback = '/files/recent') {
  if (typeof rawNext !== 'string') return fallback;
  const trimmed = rawNext.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return fallback;
  }
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  // Reject encoded leading slashes or backslashes (e.g. /%2f/evil.com, /%5cevil.com)
  if (/^\/%(?:2f|5c)/i.test(trimmed)) {
    return fallback;
  }

  let parsed;
  try {
    parsed = new URL(trimmed, 'http://hf-studio.internal');
  } catch {
    return fallback;
  }

  if (parsed.origin !== 'http://hf-studio.internal') {
    return fallback;
  }
  if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) {
    return fallback;
  }
  if (hasDisallowedPrefix(parsed.pathname)) {
    return fallback;
  }

  return `${parsed.pathname}${parsed.search}`;
}

export function withEmptyFragment(targetUrl) {
  const raw = String(targetUrl || '').trim();
  const withoutFragment = raw.split('#')[0] || '/files/recent';
  return `${withoutFragment}#`;
}

export function redirectWithoutFragment(res, targetUrl, status = 302) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Location', withEmptyFragment(targetUrl));
  res.status(status).end();
}

export function sanitizeWorkspaceReturnUrl(rawFrom, fallback = '/files') {
  const sanitized = sanitizeNextUrl(rawFrom, '');
  if (!sanitized) return fallback;

  let parsed;
  try {
    parsed = new URL(sanitized, 'http://hf-studio.internal');
  } catch {
    return fallback;
  }

  const p = parsed.pathname;
  const isAllowed = p === '/files'
    || p === '/files/'
    || p === '/files/frame'
    || p === '/files/frame/'
    || p === '/files/cut'
    || p === '/files/cut/'
    || p === '/files/deck'
    || p === '/files/deck/'
    || p === '/files/sketch'
    || p === '/files/sketch/'
    || p === '/files/doc'
    || p === '/files/doc/'
    || p === '/files/recent'
    || p === '/files/trash'
    || /^\/files\/trash\/f\/fld_[a-zA-Z0-9_-]{3,80}$/.test(p)
    || /^\/files\/trash\/folder\/[a-z0-9_-]+$/i.test(p)
    || /^\/files\/f\/fld_[a-zA-Z0-9_-]{3,80}$/.test(p)
    || /^\/files\/folder\/[a-z0-9_-]+$/i.test(p);

  return isAllowed ? `${p}${parsed.search}` : fallback;
}

export function requireAuth(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  if (!req.auth) {
    if (req.originalUrl.startsWith('/api/')) {
      res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
      return;
    }
    const safeReturn = sanitizeNextUrl(req.originalUrl || '/files/recent', '/files/recent');
    const nextUrl = encodeURIComponent(safeReturn);
    redirectWithoutFragment(res, `/login?next=${nextUrl}`);
    return;
  }
  next();
}

export function requirePasswordChanged(req, res, next) {
  if (!req.auth) {
    requireAuth(req, res, next);
    return;
  }
  if (req.auth.user.mustChangePassword) {
    if (req.originalUrl.startsWith('/api/')) {
      res.status(403).json({
        error: 'Password update required before continuing.',
        code: 'PASSWORD_CHANGE_REQUIRED',
      });
      return;
    }
    redirectWithoutFragment(res, '/files/settings?forcePasswordChange=1');
    return;
  }
  next();
}

export function requireAdmin(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  if (!req.auth) {
    if (req.originalUrl.startsWith('/api/')) {
      res.status(401).json({ error: 'Authentication required.', code: 'UNAUTHENTICATED' });
      return;
    }
    const safeReturn = sanitizeNextUrl(req.originalUrl || '/admin', '/admin');
    redirectWithoutFragment(res, `/login?next=${encodeURIComponent(safeReturn)}`);
    return;
  }
  if (req.auth.user.mustChangePassword) {
    if (req.originalUrl.startsWith('/api/')) {
      res.status(403).json({ error: 'Password update required.', code: 'PASSWORD_CHANGE_REQUIRED' });
      return;
    }
    redirectWithoutFragment(res, '/files/settings?forcePasswordChange=1');
    return;
  }
  if (req.auth.user.role !== 'admin') {
    if (req.originalUrl.startsWith('/api/')) {
      res.status(403).json({ error: 'Administrator access required.', code: 'FORBIDDEN_ADMIN_ONLY' });
      return;
    }
    res.status(403).render('pages/forbidden', {
      title: 'Access Denied — HF Studio',
      kicker: 'HF STUDIO · ACCESS CONTROL',
      ogSiteName: 'HF Studio',
      brandImage: '/assets/hf-studio-logo.png',
      metaDescription: 'HF Studio — Administrator access required.',
      message: 'This section requires administrator privileges.',
      backUrl: '/files/recent',
      backLabel: 'Back to Workspace',
    });
    return;
  }
  next();
}
