import {
  createManagedUser,
  deleteManagedUser,
  getAdminDashboardStats,
  getManagedUserDetail,
  listManagedUsers,
  resetManagedUserPassword,
  updateManagedUser,
} from '../services/adminService.js';

const ADMIN_BRAND_LOCALS = {
  ogSiteName: 'HF Studio',
  brandImage: '/assets/hf-studio-logo.png',
  metaDescription: 'HF Studio Admin Console — manage user accounts, workspace totals, and security audit events.',
};

export function renderAdminDashboard(req, res) {
  const stats = getAdminDashboardStats();
  const recentUsers = listManagedUsers().slice(0, 6);
  res.render('pages/admin-dashboard', {
    ...ADMIN_BRAND_LOCALS,
    title: 'Admin Console — HF Studio',
    stats,
    recentUsers,
    activeNav: 'overview',
  });
}

export function renderAdminUsersList(req, res) {
  const search = typeof req.query.q === 'string' ? req.query.q : '';
  const role = req.query.role === 'admin' || req.query.role === 'user' ? req.query.role : 'all';
  const status = req.query.status === 'active' || req.query.status === 'disabled' ? req.query.status : 'all';
  const usersList = listManagedUsers({ search, role, status });

  res.render('pages/admin-users', {
    ...ADMIN_BRAND_LOCALS,
    title: 'Users — Admin Console — HF Studio',
    usersList,
    filters: { search, role, status },
    notice: typeof req.query.notice === 'string' ? req.query.notice : null,
    activeNav: 'users',
  });
}

export function renderAdminCreateUser(req, res) {
  res.render('pages/admin-user-create', {
    ...ADMIN_BRAND_LOCALS,
    title: 'Create User — Admin Console — HF Studio',
    error: null,
    createdResult: null,
    formValues: {
      username: '',
      email: '',
      displayName: '',
      role: 'user',
    },
    activeNav: 'create',
  });
}

export async function handleAdminCreateUser(req, res) {
  const {
    username = '',
    email = '',
    displayName = '',
    role = 'user',
    temporaryPassword = '',
  } = req.body || {};

  try {
    const result = await createManagedUser({
      actorUserId: req.auth.user.id,
      username,
      email,
      displayName,
      role,
      temporaryPassword,
    });

    res.status(201).render('pages/admin-user-create', {
      ...ADMIN_BRAND_LOCALS,
      title: 'User Created — Admin Console — HF Studio',
      error: null,
      createdResult: result,
      formValues: {
        username: '',
        email: '',
        displayName: '',
        role: 'user',
      },
      activeNav: 'create',
    });
  } catch (err) {
    res.status(typeof err.status === 'number' ? err.status : 400).render('pages/admin-user-create', {
      ...ADMIN_BRAND_LOCALS,
      title: 'Create User — Admin Console — HF Studio',
      error: err.message || 'Could not create user.',
      createdResult: null,
      formValues: {
        username: String(username),
        email: String(email),
        displayName: String(displayName),
        role: role === 'admin' ? 'admin' : 'user',
      },
      activeNav: 'create',
    });
  }
}

export function renderAdminUserDetail(req, res, {
  status = 200,
  error = null,
  success = null,
  resetTempPasswordOnce = null,
} = {}) {
  const detail = getManagedUserDetail(req.params.id);
  if (!detail) {
    res.status(404).render('pages/not-found', {
      ...ADMIN_BRAND_LOCALS,
      title: 'User Not Found — HF Studio',
      platformName: 'HF Studio',
      path: req.originalUrl,
    });
    return;
  }

  const reassignCandidates = listManagedUsers({ status: 'active' }).filter((u) => u.id !== detail.id);

  res.status(status).render('pages/admin-user-detail', {
    ...ADMIN_BRAND_LOCALS,
    title: `${detail.displayName} — User Detail — HF Studio`,
    targetUser: detail,
    reassignCandidates,
    isSelf: detail.id === req.auth.user.id,
    error,
    success,
    resetTempPasswordOnce,
    activeNav: 'users',
  });
}

export function handleAdminUpdateUser(req, res) {
  const {
    username,
    email,
    displayName,
    role,
    status,
  } = req.body || {};

  try {
    updateManagedUser({
      actorUserId: req.auth.user.id,
      targetUserId: req.params.id,
      username,
      email,
      displayName,
      role,
      status,
    });
    renderAdminUserDetail(req, res, {
      status: 200,
      success: 'User account updated.',
    });
  } catch (err) {
    renderAdminUserDetail(req, res, {
      status: typeof err.status === 'number' ? err.status : 400,
      error: err.message || 'Unable to update user.',
    });
  }
}

export async function handleAdminResetPassword(req, res) {
  try {
    const result = await resetManagedUserPassword({
      actorUserId: req.auth.user.id,
      targetUserId: req.params.id,
      newTemporaryPassword: req.body?.temporaryPassword || '',
    });
    renderAdminUserDetail(req, res, {
      status: 200,
      success: 'Password reset. Active sessions were revoked and the user must set a new password on next sign in.',
      resetTempPasswordOnce: result.temporaryPasswordOnce,
    });
  } catch (err) {
    renderAdminUserDetail(req, res, {
      status: typeof err.status === 'number' ? err.status : 400,
      error: err.message || 'Unable to reset password.',
    });
  }
}

export function handleAdminDeleteUser(req, res) {
  const {
    projectPolicy = 'reject',
    reassignToUserId = '',
  } = req.body || {};

  try {
    deleteManagedUser({
      actorUserId: req.auth.user.id,
      targetUserId: req.params.id,
      projectPolicy,
      reassignToUserId: reassignToUserId || null,
    });
    res.redirect(302, '/admin/users?notice=user-deleted');
  } catch (err) {
    renderAdminUserDetail(req, res, {
      status: typeof err.status === 'number' ? err.status : 400,
      error: err.message || 'Unable to delete user.',
    });
  }
}
