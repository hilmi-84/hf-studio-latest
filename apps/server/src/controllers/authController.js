import { ENV } from '../config/env.js';
import {
  clearSessionCookie,
  redirectWithoutFragment,
  sanitizeNextUrl,
  setSessionCookie,
} from '../middleware/auth.js';
import {
  authenticateUser,
  bootstrapFirstAdmin,
  changeOwnPassword,
  createSessionForUser,
  destroySessionById,
  hasAnyAdmin,
} from '../services/authService.js';

export function renderLandingPage(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.auth) {
    const target = req.auth.user.mustChangePassword
      ? '/files/settings?forcePasswordChange=1'
      : '/files/recent';
    redirectWithoutFragment(res, target);
    return;
  }

  const metaDescription = 'HF Studio is a creative workspace platform. HF Frame is its first available application, built for vector and interface design.';
  const structuredDataJson = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'HF Studio',
    applicationCategory: 'DesignApplication',
    operatingSystem: 'All',
    description: metaDescription,
  }).replace(/</g, '\\u003c');

  res.render('pages/landing', {
    title: 'HF Studio — Creative Workspace Platform',
    metaDescription,
    ogSiteName: 'HF Studio',
    brandImage: '/assets/hf-studio-logo.png',
    structuredDataJson,
    currentYear: new Date().getFullYear(),
    currentUser: null,
    adminExists: hasAnyAdmin(),
  });
}

export function renderSetupPage(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (hasAnyAdmin()) {
    redirectWithoutFragment(res, req.auth ? '/files/recent' : '/login');
    return;
  }
  res.render('pages/setup', {
    title: 'Initial Setup — HF Frame',
    error: null,
    requiresSecret: Boolean(ENV.BOOTSTRAP_SECRET),
    formValues: {
      username: '',
      email: '',
      displayName: '',
    },
  });
}

export async function handleSetupSubmit(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (hasAnyAdmin()) {
    res.status(403).render('pages/forbidden', {
      title: 'Setup Locked — HF Frame',
      heading: 'Setup Already Completed',
      message: 'An administrator account already exists. Public setup is permanently locked.',
      backUrl: '/login',
      backLabel: 'Go to Sign In',
    });
    return;
  }

  const {
    username = '',
    email = '',
    displayName = '',
    password = '',
    secret = '',
  } = req.body || {};

  try {
    const admin = await bootstrapFirstAdmin({
      username,
      email,
      displayName,
      password,
      providedSecret: secret,
    });

    const session = createSessionForUser(admin.id, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    setSessionCookie(res, req, session.rawToken, session.expiresAt);
    res.redirect(302, '/admin');
  } catch (err) {
    const status = typeof err.status === 'number' ? err.status : 400;
    res.status(status).render('pages/setup', {
      title: 'Initial Setup — HF Frame',
      error: err.message || 'Unable to complete initial setup.',
      requiresSecret: Boolean(ENV.BOOTSTRAP_SECRET),
      formValues: {
        username: String(username),
        email: String(email),
        displayName: String(displayName),
      },
    });
  }
}

export function renderLoginPage(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.auth) {
    const target = req.auth.user.mustChangePassword
      ? '/files/settings?forcePasswordChange=1'
      : sanitizeNextUrl(req.query.next, '/files/recent');
    redirectWithoutFragment(res, target);
    return;
  }

  const nextUrl = sanitizeNextUrl(req.query.next, '/files/recent');
  res.render('pages/login', {
    title: 'Sign in — HF Frame',
    error: null,
    identifier: '',
    nextUrl,
    adminExists: hasAnyAdmin(),
  });
}

export async function handleLoginSubmit(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const { identifier = '', password = '', next = '/files/recent' } = req.body || {};
  const nextUrl = sanitizeNextUrl(next, '/files/recent');

  try {
    const { user, session } = await authenticateUser({
      identifier,
      password,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    setSessionCookie(res, req, session.rawToken, session.expiresAt);

    if (user.mustChangePassword) {
      redirectWithoutFragment(res, '/files/settings?forcePasswordChange=1');
      return;
    }

    redirectWithoutFragment(res, nextUrl);
  } catch (err) {
    const status = typeof err.status === 'number' ? err.status : 401;
    res.status(status).render('pages/login', {
      title: 'Sign in — HF Frame',
      error: err.message || 'Invalid credentials.',
      identifier: String(identifier),
      nextUrl,
      adminExists: hasAnyAdmin(),
    });
  }
}

export function handleLogout(req, res) {
  if (req.auth?.session?.id) {
    destroySessionById(req.auth.session.id);
  }
  clearSessionCookie(res, req);
  res.redirect(302, '/login');
}

export function handleLogoutMethodNotAllowed(req, res) {
  res.setHeader('Allow', 'POST');
  res.status(405).render('pages/forbidden', {
    title: 'Method Not Allowed — HF Frame',
    heading: 'Logout Requires Form Submission',
    message: 'For your account security, signing out requires a protected POST request.',
    backUrl: req.auth ? '/files/recent' : '/',
    backLabel: req.auth ? 'Back to Workspace' : 'Back to Home',
  });
}

export async function handleSettingsPasswordChange(req, res, renderSettingsWithState) {
  const {
    currentPassword = '',
    newPassword = '',
    confirmPassword = '',
  } = req.body || {};

  if (newPassword !== confirmPassword) {
    renderSettingsWithState(req, res, {
      status: 400,
      error: 'New password and confirmation do not match.',
      success: null,
    });
    return;
  }

  try {
    const updatedUser = await changeOwnPassword({
      userId: req.auth.user.id,
      currentPassword,
      newPassword,
      currentSessionId: req.auth.session.id,
    });
    req.auth.user = updatedUser;
    res.locals.currentUser = updatedUser;
    renderSettingsWithState(req, res, {
      status: 200,
      error: null,
      success: 'Password updated cleanly. All other active sessions were signed out.',
    });
  } catch (err) {
    renderSettingsWithState(req, res, {
      status: typeof err.status === 'number' ? err.status : 400,
      error: err.message || 'Unable to update password.',
      success: null,
    });
  }
}
