import { Router } from 'express';
import {
  handleAdminCreateUser,
  handleAdminDeleteUser,
  handleAdminResetPassword,
  handleAdminUpdateUser,
  renderAdminCreateUser,
  renderAdminDashboard,
  renderAdminUserDetail,
  renderAdminUsersList,
} from '../../server/src/controllers/adminController.js';
import {
  handleLoginSubmit,
  handleLogout,
  handleLogoutMethodNotAllowed,
  handleSettingsPasswordChange,
  handleSetupSubmit,
  renderLandingPage,
  renderLoginPage,
  renderSetupPage,
} from '../../server/src/controllers/authController.js';
import {
  renderShareEditRoute,
  renderShareViewRoute,
  renderSharedFrameRoute,
  renderSharedProtoRoute,
} from '../../server/src/controllers/shareController.js';
import {
  buildPublicSharePayload,
  buildShareToken,
  formatSlugSegment,
} from '../../server/src/services/shareService.js';
import {
  WORKSPACE_LAYOUT_COOKIE,
  normalizeWorkspaceLayout,
  redirectWithoutFragment,
  requireAdmin,
  requireAuth,
  requirePasswordChanged,
  sanitizeNextUrl,
  sanitizeWorkspaceReturnUrl,
} from '../../server/src/middleware/auth.js';
import { createRateLimiter } from '../../server/src/middleware/rateLimit.js';
import {
  DEFAULT_WORKSPACE_SORT,
  WORKSPACE_SORT_OPTIONS,
  buildHierarchicalFolders,
  createFolder,
  createProject,
  duplicateFolder,
  duplicateProject,
  emptyUserTrash,
  formatFolderUrl,
  formatTrashFolderUrl,
  formatProjectUrl,
  formatProjectUrlId,
  formatRelativeActivity,
  formatRelativeTime,
  computeProductCountsFromProjects,
  computeUserProductCounts as queryUserProductCounts,
  getFolderBreadcrumbs,
  getFolderById,
  getFolderByIdentifier,
  getFolderByUuid,
  getProjectByCanonicalUuid,
  getProjectByIdentifier,
  getProjectForEditor,
  getTrashCounts,
  getWorkspaceSortMeta,
  isValidFolderIdentifier,
  isValidUuid,
  listTrashOverview,
  listUserFolders,
  listUserProjects,
  moveFolder,
  moveProject,
  searchWorkspace,
  normalizeWorkspaceSort,
  permanentlyDeleteFolder,
  permanentlyDeleteProject,
  renameFolder,
  renameProject,
  resolveProjectActiveIn,
  restoreFolder,
  restoreProject,
  sortFoldersForWorkspace,
  trashFolder,
  trashProject,
} from '../../server/src/services/projectService.js';
import { getSystemHealth } from '../../server/src/services/workspaceService.js';
import {
  NODE_TYPES,
  createDocumentEngine,
  createInitialDocument,
} from '../../../packages/document-engine/src/index.js';
import {
  DEFAULT_PRODUCT_ID,
  EDITOR_TOOL_GROUPS,
  EDITOR_TOOLS,
  HF_STUDIO_BRAND,
  STUDIO_PRODUCTS,
  TOOLBAR_GROUPS,
  getProductById,
  parseExplicitProductId,
} from '../../../packages/shared/src/index.js';

const NODE_ICON_MAP = {
  [NODE_TYPES.FRAME]: 'ico-frame',
  [NODE_TYPES.SECTION]: 'ico-section',
  [NODE_TYPES.GROUP]: 'ico-group',
  [NODE_TYPES.COMPONENT]: 'ico-component',
  [NODE_TYPES.INSTANCE]: 'ico-instance',
  [NODE_TYPES.RECTANGLE]: 'ico-rect',
  [NODE_TYPES.ELLIPSE]: 'ico-ellipse',
  [NODE_TYPES.LINE]: 'ico-line',
  [NODE_TYPES.TEXT]: 'ico-text',
  [NODE_TYPES.VECTOR]: 'ico-pen',
};

export function getNodeIconId(type) {
  return NODE_ICON_MAP[type] || 'ico-rect';
}

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyFn: (req) => `login:${req.ip || 'unknown'}`,
});

const setupRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyFn: (req) => `setup:${req.ip || 'unknown'}`,
});

function buildProductCountsMap(rawCounts = {}, total = null) {
  const counts = { all: 0 };
  for (const prod of STUDIO_PRODUCTS) {
    counts[prod.id] = 0;
  }
  let sum = 0;
  for (const [pid, n] of Object.entries(rawCounts)) {
    const val = Number(n || 0);
    counts[pid] = val;
    sum += val;
  }
  counts.all = typeof total === 'number' ? total : sum;
  return counts;
}

function computeUserProductCounts(userId) {
  return buildProductCountsMap(queryUserProductCounts(userId));
}

function buildFilesViewModel(req, {
  view = 'all',
  activeFolder = null,
  breadcrumbs = [],
  notice = null,
  error = null,
  product = null,
  isProductRoute = false,
} = {}) {
  const userId = req.auth.user.id;
  const search = typeof req.query.q === 'string' ? req.query.q : '';
  const rawSort = typeof req.query.sort === 'string' ? req.query.sort.trim() : '';
  const rawOrder = typeof req.query.order === 'string' ? req.query.order.trim() : '';
  const activeProductId = product ? parseExplicitProductId(product) : null;
  const activeProductMeta = activeProductId ? getProductById(activeProductId) : null;
  const isComingSoonProduct = Boolean(activeProductMeta && !activeProductMeta.isAvailable);
  const isComingSoonRoute = Boolean(isProductRoute && isComingSoonProduct);
  const sort = view === 'recent'
    ? 'recent'
    : view === 'trash'
      ? 'trashed'
      : normalizeWorkspaceSort(rawSort || DEFAULT_WORKSPACE_SORT, rawOrder);
  const activeSortMeta = (view === 'all' || view === 'folder') && !isComingSoonRoute
    ? getWorkspaceSortMeta(sort)
    : null;
  const order = view === 'recent' || view === 'trash' ? 'desc' : '';
  const explicitLayout = normalizeWorkspaceLayout(req.query.layout);
  const savedDisplayMode = normalizeWorkspaceLayout(req.cookies?.[WORKSPACE_LAYOUT_COOKIE]);
  const displayMode = explicitLayout || savedDisplayMode || 'grid';

  const allFoldersWithTrash = listUserFolders(userId, { includeTrashed: true });
  const folders = allFoldersWithTrash.filter((f) => !f.isTrashed);
  const hierarchyFolders = buildHierarchicalFolders(folders);
  const now = Date.now();
  const formatProject = (p) => ({
    ...p,
    createdLabel: formatRelativeTime(p.createdAt, now),
    updatedLabel: formatRelativeTime(p.updatedAt, now),
    openedLabel: formatRelativeTime(p.lastOpenedAt || p.updatedAt, now),
    trashedLabel: formatRelativeTime(p.trashedAt || p.updatedAt, now),
    activityLabel: formatRelativeActivity({
      updatedAt: p.updatedAt,
      lastOpenedAt: p.lastOpenedAt,
    }, now),
    activeInLabel: resolveProjectActiveIn({
      activePageName: p.activePageName,
    }),
  });

  let trashFolders = [];
  let explorerFolders = [];
  let projects;
  let productCounts;
  let trashedCount;
  let totalTrashedProjectsCount;

  if (view === 'trash') {
    const overview = listTrashOverview(userId, {
      folderId: activeFolder?.id || null,
      allFolders: allFoldersWithTrash,
    });
    const q = search.trim();
    if (q) {
      const scoped = searchWorkspace({
        userId,
        view: 'trash',
        folderId: activeFolder?.id || null,
        search: q,
      });
      trashFolders = scoped.folders.map((f) => ({
        ...f,
        createdLabel: formatRelativeTime(f.createdAt || f.updatedAt, now),
        updatedLabel: formatRelativeTime(f.updatedAt || f.trashedAt || f.createdAt, now),
        trashedLabel: formatRelativeTime(f.trashedAt || f.updatedAt, now),
      }));
      explorerFolders = trashFolders;
      projects = scoped.projects.map(formatProject);
    } else {
      trashFolders = overview.folders.map((f) => ({
        ...f,
        createdLabel: formatRelativeTime(f.createdAt || f.updatedAt, now),
        updatedLabel: formatRelativeTime(f.updatedAt || f.trashedAt || f.createdAt, now),
        trashedLabel: formatRelativeTime(f.trashedAt || f.updatedAt, now),
      }));
      explorerFolders = trashFolders;
      projects = overview.projects.map(formatProject);
    }
    productCounts = computeUserProductCounts(userId);
    trashedCount = overview.trashedCount;
    totalTrashedProjectsCount = overview.totalTrashedProjectsCount;
  } else if (isComingSoonRoute) {
    explorerFolders = [];
    projects = [];
    productCounts = computeUserProductCounts(userId);
    const trashCounts = getTrashCounts(userId, { allFolders: allFoldersWithTrash });
    trashedCount = trashCounts.trashedCount;
    totalTrashedProjectsCount = trashCounts.totalTrashedProjectsCount;
  } else {
    const q = search.trim();
    if (q && view === 'folder' && activeFolder?.id) {
      const scoped = searchWorkspace({
        userId,
        view: 'folder',
        folderId: activeFolder.id,
        search: q,
        product: activeProductId,
        sort,
        order,
      });
      explorerFolders = sortFoldersForWorkspace(scoped.folders, sort, order).map((f) => ({
        ...f,
        createdLabel: formatRelativeTime(f.createdAt || f.updatedAt, now),
        updatedLabel: formatRelativeTime(f.updatedAt || f.createdAt, now),
      }));
      projects = scoped.projects.map(formatProject);
    } else {
      if ((view === 'all' || view === 'folder') && !isComingSoonProduct) {
        const parentId = activeFolder?.id || null;
        const scopedFolders = q
          ? folders
          : folders.filter((f) => (f.parentId || null) === parentId);
        const qLower = q.toLowerCase();
        const filteredFolders = q
          ? scopedFolders.filter((f) => f.name.toLowerCase().includes(qLower))
          : scopedFolders;
        explorerFolders = sortFoldersForWorkspace(filteredFolders, sort, order).map((f) => ({
          ...f,
          createdLabel: formatRelativeTime(f.createdAt || f.updatedAt, now),
          updatedLabel: formatRelativeTime(f.updatedAt || f.createdAt, now),
        }));
      }
      projects = listUserProjects({
        userId,
        view,
        folderId: activeFolder?.id || null,
        search,
        product: activeProductId,
        sort,
        order,
      }).map(formatProject);
    }
    // Reuse already-fetched project list when viewing unfiltered active workspace
    const isUnfilteredAll = view === 'all' && !activeFolder && !q && !activeProductId;
    productCounts = isUnfilteredAll
      ? buildProductCountsMap(computeProductCountsFromProjects(projects), projects.length)
      : computeUserProductCounts(userId);
    const trashCounts = getTrashCounts(userId, { allFolders: allFoldersWithTrash });
    trashedCount = trashCounts.trashedCount;
    totalTrashedProjectsCount = trashCounts.totalTrashedProjectsCount;
  }

  return {
    view,
    activeFolder,
    breadcrumbs,
    folders,
    hierarchyFolders,
    trashFolders,
    explorerFolders,
    projects,
    trashedCount,
    totalTrashedProjectsCount,
    sortOptions: WORKSPACE_SORT_OPTIONS,
    activeSortMeta,
    filters: { search, sort, order, displayMode, savedDisplayMode, product: activeProductId || '' },
    studioBrand: HF_STUDIO_BRAND,
    studioProducts: STUDIO_PRODUCTS,
    productCounts,
    activeProductId: activeProductId || '',
    activeProductMeta,
    isProductRoute: Boolean(isProductRoute),
    isComingSoonProduct,
    isComingSoonRoute,
    notice: notice || (typeof req.query.notice === 'string' ? req.query.notice : null),
    error,
  };
}

const INTERNAL_ERROR_LEAK_RE = /(sqlite|sqlstate|constraint failed|syntax error|enoent|eacces|eperm|ebusy|eexist|stack\b|at\s+\S+\s*\(|(?:\/[a-z0-9._-]+){2,}|[a-z]:\\)/i;

function resolveSafeHttpStatus(err, fallbackStatus = 500) {
  const raw = Number(err?.status ?? err?.statusCode);
  if (Number.isInteger(raw) && raw >= 400 && raw <= 599) {
    return raw;
  }
  return fallbackStatus;
}

function toSafeWorkspaceError(err, fallbackMessage = 'Unable to complete this workspace action. Please try again.') {
  const status = resolveSafeHttpStatus(err, 500);
  if (status >= 500) {
    console.error('[HF Studio SSR Workspace Error]', err?.code || err?.name || 'Error', status);
    return { status, message: fallbackMessage };
  }
  const rawMessage = typeof err?.message === 'string' ? err.message.trim() : '';
  if (!rawMessage || rawMessage.length > 220 || INTERNAL_ERROR_LEAK_RE.test(rawMessage)) {
    return { status, message: fallbackMessage };
  }
  return { status, message: rawMessage };
}

function buildUrlWithParams(rawUrl, { notice = '', stripParams = [] } = {}) {
  const safe = sanitizeNextUrl(rawUrl, '/files');
  let parsed;
  try {
    parsed = new URL(safe, 'http://hf-studio.internal');
  } catch {
    return '/files';
  }
  for (const key of stripParams) {
    parsed.searchParams.delete(key);
  }
  if (notice) {
    parsed.searchParams.set('notice', notice);
  }
  return `${parsed.pathname}${parsed.search}`;
}

function extractFolderContextFromUrl(userId, rawUrl, fallbackView = 'all') {
  const safeUrl = sanitizeWorkspaceReturnUrl(rawUrl, fallbackView === 'trash' ? '/files/trash' : '/files');
  let parsed;
  try {
    parsed = new URL(safeUrl, 'http://hf-studio.internal');
  } catch {
    return { view: fallbackView, activeFolder: null, breadcrumbs: [], retryUrl: fallbackView === 'trash' ? '/files/trash' : '/files', query: {} };
  }

  const pathname = parsed.pathname;
  const query = {
    q: parsed.searchParams.get('q') || '',
    sort: parsed.searchParams.get('sort') || '',
    order: parsed.searchParams.get('order') || '',
    layout: parsed.searchParams.get('layout') || '',
    product: parseExplicitProductId(parsed.searchParams.get('product') || '') || '',
  };

  if (pathname === '/files/frame' || pathname === '/files/frame/') {
    return { view: 'all', activeFolder: null, breadcrumbs: [], retryUrl: `${pathname}${parsed.search}`, query: { ...query, product: 'frame' }, isProductRoute: true };
  }

  const comingSoonMatch = /^\/files\/(cut|deck|sketch|doc)\/?$/.exec(pathname);
  if (comingSoonMatch) {
    return { view: 'all', activeFolder: null, breadcrumbs: [], retryUrl: `${pathname}${parsed.search}`, query: { ...query, product: comingSoonMatch[1] }, isProductRoute: true };
  }

  if (pathname === '/files/recent') {
    return { view: 'recent', activeFolder: null, breadcrumbs: [], retryUrl: `${pathname}${parsed.search}`, query };
  }

  if (pathname === '/files/trash') {
    return { view: 'trash', activeFolder: null, breadcrumbs: [], retryUrl: `${pathname}${parsed.search}`, query };
  }

  const trashFolderUuidMatch = /^\/files\/trash\/folder\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(pathname);
  if (trashFolderUuidMatch) {
    const folder = getFolderByUuid(userId, trashFolderUuidMatch[1]);
    if (folder && folder.isTrashed) {
      return {
        view: 'trash',
        activeFolder: folder,
        breadcrumbs: getFolderBreadcrumbs(userId, folder.id, { includeTrashed: true }),
        retryUrl: `${formatTrashFolderUrl(folder.id)}${parsed.search}`,
        query,
      };
    }
    return { view: 'trash', activeFolder: null, breadcrumbs: [], retryUrl: '/files/trash', query };
  }

  const trashFolderMatch = /^\/files\/trash\/f\/(fld_[a-zA-Z0-9_-]{3,80})$/.exec(pathname);
  if (trashFolderMatch) {
    const folder = getFolderById(userId, trashFolderMatch[1]);
    if (folder && folder.isTrashed) {
      return {
        view: 'trash',
        activeFolder: folder,
        breadcrumbs: getFolderBreadcrumbs(userId, folder.id, { includeTrashed: true }),
        retryUrl: `${formatTrashFolderUrl(folder.id)}${parsed.search}`,
        query,
      };
    }
    return { view: 'trash', activeFolder: null, breadcrumbs: [], retryUrl: '/files/trash', query };
  }

  const activeFolderMatch = /^\/files\/folder\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(pathname);
  if (activeFolderMatch) {
    const folder = getFolderByUuid(userId, activeFolderMatch[1]);
    if (folder && !folder.isTrashed) {
      return {
        view: 'folder',
        activeFolder: folder,
        breadcrumbs: getFolderBreadcrumbs(userId, folder.id),
        retryUrl: `${formatFolderUrl(folder.id)}${parsed.search}`,
        query,
      };
    }
  }

  const legacyFolderMatch = /^\/files\/f\/(fld_[a-zA-Z0-9_-]{3,80})$/.exec(pathname);
  if (legacyFolderMatch) {
    const folder = getFolderById(userId, legacyFolderMatch[1]);
    if (folder && !folder.isTrashed) {
      return {
        view: 'folder',
        activeFolder: folder,
        breadcrumbs: getFolderBreadcrumbs(userId, folder.id),
        retryUrl: `${formatFolderUrl(folder.id)}${parsed.search}`,
        query,
      };
    }
  }

  return { view: fallbackView === 'trash' ? 'trash' : 'all', activeFolder: null, breadcrumbs: [], retryUrl: fallbackView === 'trash' ? '/files/trash' : '/files', query };
}

function getWorkspacePageMeta(view, activeFolder, activeProductMeta = null) {
  if (activeProductMeta && !activeProductMeta.isAvailable) {
    return {
      title: `${activeProductMeta.name} — Coming Soon — HF Studio`,
      heading: activeProductMeta.name,
      subtitle: `${activeProductMeta.category} — Coming soon to HF Studio.`,
    };
  }
  if (activeProductMeta && activeProductMeta.id === 'frame') {
    return {
      title: 'HF Frame — HF Studio',
      heading: 'HF Frame',
      subtitle: 'Design editor projects and canvas files.',
    };
  }
  if (view === 'recent') {
    return {
      title: 'Recent — HF Studio',
      heading: 'Recent',
      subtitle: 'Projects you opened most recently across HF Studio.',
    };
  }
  if (view === 'trash' && activeFolder) {
    return {
      title: `${activeFolder.name} (Trash) — HF Studio`,
      heading: activeFolder.name,
      subtitle: 'Trashed folder contents — restore or delete permanently.',
    };
  }
  if (view === 'trash') {
    return {
      title: 'Trash — HF Studio',
      heading: 'Trash',
      subtitle: 'Restore deleted folders and projects or remove them permanently.',
    };
  }
  if (view === 'folder' && activeFolder) {
    return {
      title: `${activeFolder.name} — HF Studio`,
      heading: activeFolder.name,
      subtitle: 'Folder workspace',
    };
  }
  return {
    title: 'All Projects — HF Studio',
    heading: 'All Projects',
    subtitle: 'Your self-hosted HF Studio workspace across products and folders.',
  };
}

function renderWorkspaceError(req, res, err, {
  fallbackView = 'all',
  fallbackMessage = 'Unable to complete this workspace action. Please try again.',
  returnTo = '',
  forcedView = null,
  forcedActiveFolder = null,
  forcedBreadcrumbs = null,
  forcedProduct = null,
  forcedIsProductRoute = null,
} = {}) {
  const { status, message } = toSafeWorkspaceError(err, fallbackMessage);
  const userId = req.auth?.user?.id;
  const targetUrl = returnTo || req.body?.returnTo || req.originalUrl || (fallbackView === 'trash' ? '/files/trash' : '/files');

  let view = forcedView || fallbackView;
  let activeFolder = forcedActiveFolder;
  let breadcrumbs = Array.isArray(forcedBreadcrumbs) ? forcedBreadcrumbs : [];
  let retryUrl = sanitizeWorkspaceReturnUrl(targetUrl, fallbackView === 'trash' ? '/files/trash' : '/files');
  let queryOverrides = {};
  let detectedIsProductRoute = false;

  if (!forcedView && userId) {
    try {
      const ctx = extractFolderContextFromUrl(userId, targetUrl, fallbackView);
      view = ctx.view;
      activeFolder = ctx.activeFolder;
      breadcrumbs = ctx.breadcrumbs;
      retryUrl = ctx.retryUrl;
      queryOverrides = ctx.query || {};
      detectedIsProductRoute = Boolean(ctx.isProductRoute);
    } catch {
      view = fallbackView === 'trash' ? 'trash' : 'all';
      activeFolder = null;
      breadcrumbs = [];
      detectedIsProductRoute = false;
    }
  }

  const activeProductId = parseExplicitProductId(forcedProduct || queryOverrides.product || req.query?.product || '') || '';
  const activeProductMeta = activeProductId ? getProductById(activeProductId) : null;
  const isProductRoute = forcedIsProductRoute === null ? detectedIsProductRoute : Boolean(forcedIsProductRoute);
  const effectiveReq = {
    auth: req.auth,
    cookies: req.cookies,
    query: {
      ...req.query,
      ...(queryOverrides.q && !req.query?.q ? { q: queryOverrides.q } : {}),
      ...(queryOverrides.sort && !req.query?.sort ? { sort: queryOverrides.sort } : {}),
      ...(queryOverrides.order && !req.query?.order ? { order: queryOverrides.order } : {}),
      ...(queryOverrides.layout && !req.query?.layout ? { layout: queryOverrides.layout } : {}),
      ...(activeProductId ? { product: activeProductId } : {}),
    },
  };

  let model;
  try {
    model = buildFilesViewModel(effectiveReq, {
      view,
      activeFolder,
      breadcrumbs,
      product: activeProductId || null,
      isProductRoute,
      error: message,
    });
  } catch (renderErr) {
    console.error('[HF Studio SSR Workspace Fallback]', renderErr?.code || renderErr?.name || 'Error');
    const safeLayout = normalizeWorkspaceLayout(effectiveReq.query?.layout)
      || normalizeWorkspaceLayout(req.cookies?.[WORKSPACE_LAYOUT_COOKIE])
      || 'grid';
    const emptyCounts = { all: 0 };
    for (const prod of STUDIO_PRODUCTS) {
      emptyCounts[prod.id] = 0;
    }
    model = {
      view: fallbackView === 'trash' ? 'trash' : 'all',
      activeFolder: null,
      breadcrumbs: [],
      folders: [],
      hierarchyFolders: [],
      trashFolders: [],
      explorerFolders: [],
      projects: [],
      trashedCount: 0,
      totalTrashedProjectsCount: 0,
      sortOptions: WORKSPACE_SORT_OPTIONS,
      activeSortMeta: null,
      filters: {
        search: '',
        sort: DEFAULT_WORKSPACE_SORT,
        order: '',
        displayMode: safeLayout,
        savedDisplayMode: safeLayout,
        product: activeProductId,
      },
      studioBrand: HF_STUDIO_BRAND,
      studioProducts: STUDIO_PRODUCTS,
      productCounts: emptyCounts,
      activeProductId,
      activeProductMeta,
      isProductRoute,
      isComingSoonProduct: Boolean(activeProductMeta && !activeProductMeta.isAvailable),
      isComingSoonRoute: Boolean(isProductRoute && activeProductMeta && !activeProductMeta.isAvailable),
      notice: null,
      error: message,
    };
  }

  const meta = getWorkspacePageMeta(model.view, model.activeFolder, model.activeProductMeta);
  const viewTemplate = model.isProductRoute && model.activeProductId === 'frame'
    ? 'pages/products/frame'
    : 'pages/files';
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).render(viewTemplate, {
    ...meta,
    ...model,
    errorRetryUrl: retryUrl,
  });
}

function isFolderOrDescendantInReturnUrl(userId, targetFolderId, returnToUrl) {
  const safeUrl = sanitizeWorkspaceReturnUrl(returnToUrl, '');
  if (!safeUrl || !targetFolderId) return false;
  let parsed;
  try {
    parsed = new URL(safeUrl, 'http://hf-studio.internal');
  } catch {
    return false;
  }

  const activeMatch = /^\/files\/folder\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(parsed.pathname);
  const legacyMatch = /^\/files\/f\/(fld_[a-zA-Z0-9_-]{3,80})$/.exec(parsed.pathname);
  const trashFolderMatch = /^\/files\/trash\/folder\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(parsed.pathname);
  const trashMatch = /^\/files\/trash\/f\/(fld_[a-zA-Z0-9_-]{3,80})$/.exec(parsed.pathname);

  let viewingFolderId = '';
  if (activeMatch) {
    viewingFolderId = `fld_${activeMatch[1].toLowerCase()}`;
  } else if (legacyMatch) {
    viewingFolderId = legacyMatch[1];
  } else if (trashFolderMatch) {
    viewingFolderId = `fld_${trashFolderMatch[1].toLowerCase()}`;
  } else if (trashMatch) {
    viewingFolderId = trashMatch[1];
  }

  if (!viewingFolderId) return false;
  if (viewingFolderId === targetFolderId) return true;

  const includeTrashed = Boolean(trashFolderMatch || trashMatch);
  const chain = getFolderBreadcrumbs(userId, viewingFolderId, { includeTrashed });
  return chain.some((crumb) => crumb.id === targetFolderId);
}

function sanitizePreservedSearch(rawOriginalUrl) {
  const qIndex = String(rawOriginalUrl || '').indexOf('?');
  if (qIndex < 0) return '';
  try {
    const incoming = new URLSearchParams(rawOriginalUrl.slice(qIndex + 1));
    const safe = new URLSearchParams();
    const allowedSimpleKeys = new Set(['q', 'sort', 'order', 'layout', 'product']);
    for (const [key, val] of incoming.entries()) {
      if (allowedSimpleKeys.has(key)) {
        if (typeof val === 'string' && val.trim() !== '') {
          safe.set(key, val);
        }
      } else if (key === 'm' && typeof val === 'string') {
        const normalizedMode = val.trim().toLowerCase();
        if (normalizedMode === 'dev' || normalizedMode === 'design') {
          safe.set('m', normalizedMode);
        }
      } else if (key === 'from' && val) {
        const validFrom = sanitizeWorkspaceReturnUrl(val, '');
        if (validFrom) safe.set('from', validFrom);
      }
    }
    const qs = safe.toString();
    return qs ? `?${qs}` : '';
  } catch {
    return '';
  }
}

function renderSettingsPage(req, res, { status = 200, error = null, success = null } = {}) {
  const userId = req.auth.user.id;
  const allFoldersWithTrash = listUserFolders(userId, { includeTrashed: true });
  const folders = allFoldersWithTrash.filter((f) => !f.isTrashed);
  const allProjects = listUserProjects({ userId, view: 'all' });
  const trashCounts = getTrashCounts(userId, { allFolders: allFoldersWithTrash });
  const productCounts = buildProductCountsMap(computeProductCountsFromProjects(allProjects), allProjects.length);

  res.status(status).render('pages/settings', {
    title: 'Account Settings — HF Studio',
    folders,
    studioBrand: HF_STUDIO_BRAND,
    studioProducts: STUDIO_PRODUCTS,
    productCounts,
    stats: {
      projects: allProjects.length,
      trashed: trashCounts.totalTrashedProjectsCount,
      folders: folders.length,
    },
    forcePasswordChange: Boolean(req.auth.user.mustChangePassword || req.query.forcePasswordChange === '1'),
    error,
    success,
  });
}

const webRouter = Router();

// Public Routes
webRouter.get('/', renderLandingPage);
webRouter.get('/demo/frame', (req, res, next) => {
  try {
    const health = getSystemHealth('STAGE-10.5');
    const engine = createDocumentEngine();
    const doc = createInitialDocument(engine);
    engine.renameDocument(doc.id, 'HF Frame Demo');

    const activePageId = doc.activePageId;
    const pages = (doc.pageIds || [])
      .map((pid) => engine.getPage(pid))
      .filter(Boolean);

    const SSR_INITIAL_LAYERS_LIMIT = 80;
    const flattenedLayers = activePageId
      ? (engine.getReadonlyFlatNodeTree ? engine.getReadonlyFlatNodeTree(activePageId) : engine.flattenNodeTree(activePageId))
      : [];
    const initialLayersTotal = flattenedLayers.length;
    const initialLayersTruncated = initialLayersTotal > SSR_INITIAL_LAYERS_LIMIT;
    const initialLayers = (initialLayersTruncated
      ? flattenedLayers.slice(0, SSR_INITIAL_LAYERS_LIMIT)
      : flattenedLayers).map((entry) => ({
        id: entry.node.id,
        type: entry.node.type,
        name: entry.node.name,
        icon: getNodeIconId(entry.node.type),
        depth: entry.depth,
        hasChildren: entry.hasChildren,
        ancestors: entry.ancestors,
        visible: entry.node.visible !== false,
        locked: Boolean(entry.node.locked),
      }));

    const serializedDocumentJson = engine.serializeDocument(doc.id).replace(/</g, '\\u003c');
    const projectMetaJson = JSON.stringify({
      id: doc.id,
      urlId: '',
      slug: doc.id,
      editorUrl: '/demo/frame',
      backToFilesUrl: '/',
      appVersion: health.appVersion,
      title: 'HF Frame Demo',
      status: 'draft',
      revision: 1,
      activePageId: activePageId || '',
      thumbnailUrl: null,
      thumbnailRevision: null,
      product: DEFAULT_PRODUCT_ID,
      isDemo: true,
      storageMode: 'demo',
      isOwner: true,
      canEdit: true,
      isReadOnly: false,
      isSharedEditor: false,
      ownerName: 'Demo Visitor',
      ownerUsername: 'demo',
      saveEndpoint: '',
      assetBaseUrl: '',
      exportEndpoint: '',
      handoffEndpoint: '',
      share: null,
    }).replace(/</g, '\\u003c');

    res.setHeader('Cache-Control', 'no-store');
    res.render('pages/index', {
      title: 'HF Frame Demo — HF Studio',
      health,
      project: null,
      isOwner: true,
      isDemo: true,
      isReadOnly: false,
      canEdit: true,
      backToFilesUrl: '/',
      docTitle: 'HF Frame Demo',
      docFolder: 'Demo Workspace',
      pages,
      activePageId,
      initialLayers,
      initialLayersTotal,
      initialLayersTruncated,
      serializedDocumentJson,
      projectMetaJson,
      toolGroups: EDITOR_TOOL_GROUPS,
      toolbarGroups: TOOLBAR_GROUPS,
      editorTools: EDITOR_TOOLS,
    });
  } catch (err) {
    next(err);
  }
});
webRouter.get('/setup', renderSetupPage);
webRouter.post('/setup', setupRateLimiter, handleSetupSubmit);
webRouter.get('/login', renderLoginPage);
webRouter.post('/login', loginRateLimiter, handleLoginSubmit);
webRouter.get('/logout', handleLogoutMethodNotAllowed);
webRouter.post('/logout', requireAuth, handleLogout);

// Canonical Stage 15 Document Sharing Routes (guest-accessible according to document share settings)
webRouter.get('/share/frame/:documentId', renderSharedFrameRoute);
webRouter.get('/share/proto/:documentId', renderSharedProtoRoute);
webRouter.get('/share/view/frame/:documentId', renderShareViewRoute);
webRouter.get('/share/edit/frame/:documentId', renderShareEditRoute);

// Authenticated Application Routes — Unified HF Studio /files Hub
webRouter.get('/files', requireAuth, requirePasswordChanged, (req, res) => {
  try {
    const requestedProduct = typeof req.query.product === 'string'
      ? parseExplicitProductId(req.query.product)
      : null;
    const productMeta = requestedProduct ? getProductById(requestedProduct) : null;
    const model = buildFilesViewModel(req, {
      view: 'all',
      product: requestedProduct,
      isProductRoute: false,
    });
    const meta = getWorkspacePageMeta('all', null, productMeta);
    res.render('pages/files', {
      title: meta.title,
      heading: meta.heading,
      subtitle: meta.subtitle,
      ...model,
    });
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      forcedView: 'all',
      fallbackMessage: 'Unable to load your projects right now. Please try again.',
    });
  }
});

// Product-Specific Workspace Routes (MUST be registered before /files/frame/:uuid!)
webRouter.get('/files/frame', requireAuth, requirePasswordChanged, (req, res) => {
  try {
    const productMeta = getProductById('frame');
    const model = buildFilesViewModel(req, {
      view: 'all',
      product: 'frame',
      isProductRoute: true,
    });
    const meta = getWorkspacePageMeta('all', null, productMeta);
    res.render('pages/products/frame', {
      title: meta.title,
      heading: meta.heading,
      subtitle: meta.subtitle,
      ...model,
    });
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      forcedView: 'all',
      forcedProduct: 'frame',
      forcedIsProductRoute: true,
      fallbackMessage: 'Unable to load HF Frame projects right now. Please try again.',
    });
  }
});

for (const product of STUDIO_PRODUCTS) {
  if (product.isAvailable) continue;
  webRouter.get(`/files/${product.id}`, requireAuth, requirePasswordChanged, (req, res) => {
    try {
      const model = buildFilesViewModel(req, {
        view: 'all',
        product: product.id,
        isProductRoute: true,
      });
      const meta = getWorkspacePageMeta('all', null, product);
      res.render('pages/files', {
        title: meta.title,
        heading: meta.heading,
        subtitle: meta.subtitle,
        ...model,
      });
    } catch (err) {
      renderWorkspaceError(req, res, err, {
        fallbackView: 'all',
        forcedView: 'all',
        fallbackMessage: `Unable to load ${product.name} workspace right now. Please try again.`,
      });
    }
  });
}

webRouter.get('/files/recent', requireAuth, requirePasswordChanged, (req, res) => {
  try {
    const model = buildFilesViewModel(req, { view: 'recent' });
    const meta = getWorkspacePageMeta('recent', null, null);
    res.render('pages/files', {
      title: meta.title,
      heading: meta.heading,
      subtitle: meta.subtitle,
      ...model,
    });
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'recent',
      forcedView: 'recent',
      fallbackMessage: 'Unable to load recent projects right now. Please try again.',
    });
  }
});

webRouter.get('/files/trash', requireAuth, requirePasswordChanged, (req, res) => {
  try {
    const model = buildFilesViewModel(req, { view: 'trash' });
    res.render('pages/files', {
      title: 'Trash — HF Frame',
      heading: 'Trash',
      subtitle: 'Restore deleted folders and projects or remove them permanently.',
      ...model,
    });
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'trash',
      forcedView: 'trash',
      fallbackMessage: 'Unable to load Trash right now. Please try again.',
    });
  }
});

// Legacy trashed fld_ URL route -> 302 canonical /files/trash/folder/:uuid
webRouter.get('/files/trash/f/:folderId', requireAuth, requirePasswordChanged, (req, res) => {
  try {
    const userId = req.auth.user.id;
    const folderId = String(req.params.folderId || '').trim();
    if (!isValidFolderIdentifier(folderId)) {
      res.status(404).render('pages/not-found', {
        title: 'Folder Not Found — HF Frame',
        path: req.originalUrl,
      });
      return;
    }

    const folder = getFolderById(userId, folderId);
    if (!folder || !folder.isTrashed) {
      res.status(404).render('pages/not-found', {
        title: 'Folder Not Found — HF Frame',
        path: req.originalUrl,
      });
      return;
    }

    const safeSearch = sanitizePreservedSearch(req.originalUrl);
    redirectWithoutFragment(res, `${formatTrashFolderUrl(folder.id)}${safeSearch}`, 302);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'trash',
      forcedView: 'trash',
      fallbackMessage: 'Unable to load this trashed folder right now. Please try again.',
    });
  }
});

// Canonical trashed folder route: /files/trash/folder/:uuid (legacy fld_ IDs & slugs 302-redirect)
webRouter.get('/files/trash/folder/:folderParam', requireAuth, requirePasswordChanged, (req, res) => {
  try {
    const userId = req.auth.user.id;
    const param = String(req.params.folderParam || '').trim();

    if (isValidUuid(param)) {
      const folder = getFolderByUuid(userId, param);
      if (!folder || !folder.isTrashed) {
        res.status(404).render('pages/not-found', {
          title: 'Folder Not Found — HF Frame',
          path: req.originalUrl,
        });
        return;
      }

      const canonicalUrl = formatTrashFolderUrl(folder.id);
      if (`/files/trash/folder/${param}` !== canonicalUrl) {
        const safeSearch = sanitizePreservedSearch(req.originalUrl);
        redirectWithoutFragment(res, `${canonicalUrl}${safeSearch}`, 302);
        return;
      }

      const breadcrumbs = getFolderBreadcrumbs(userId, folder.id, { includeTrashed: true });
      const model = buildFilesViewModel(req, {
        view: 'trash',
        activeFolder: folder,
        breadcrumbs,
      });

      res.render('pages/files', {
        title: `${folder.name} (Trash) — HF Frame`,
        heading: folder.name,
        subtitle: 'Trashed folder contents — restore or delete permanently.',
        ...model,
      });
      return;
    }

    const legacyFolder = getFolderByIdentifier(userId, param);
    if (!legacyFolder || !legacyFolder.isTrashed) {
      res.status(404).render('pages/not-found', {
        title: 'Folder Not Found — HF Frame',
        path: req.originalUrl,
      });
      return;
    }

    const safeSearch = sanitizePreservedSearch(req.originalUrl);
    redirectWithoutFragment(res, `${formatTrashFolderUrl(legacyFolder.id)}${safeSearch}`, 302);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'trash',
      forcedView: 'trash',
      fallbackMessage: 'Unable to load this trashed folder right now. Please try again.',
    });
  }
});

webRouter.post('/files/new', requireAuth, requirePasswordChanged, (req, res) => {
  try {
    const project = createProject({
      userId: req.auth.user.id,
      title: req.body?.title || 'Untitled',
      folderId: req.body?.folderId || null,
      template: req.body?.template === 'showcase' ? 'showcase' : 'blank',
      product: req.body?.product,
      idempotencyKey: req.body?.idempotencyKey || '',
    });
    res.redirect(302, formatProjectUrl(project.id));
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      fallbackMessage: err?.message || 'Unable to create project.',
    });
  }
});

// Legacy permanent fld_ URL route -> 302 canonical /files/folder/:uuid
webRouter.get('/files/f/:folderId', requireAuth, requirePasswordChanged, (req, res) => {
  try {
    const userId = req.auth.user.id;
    const folderId = String(req.params.folderId || '').trim();
    if (!isValidFolderIdentifier(folderId)) {
      res.status(404).render('pages/not-found', {
        title: 'Folder Not Found — HF Frame',
        path: req.originalUrl,
      });
      return;
    }

    const folder = getFolderById(userId, folderId);
    if (!folder) {
      res.status(404).render('pages/not-found', {
        title: 'Folder Not Found — HF Frame',
        path: req.originalUrl,
      });
      return;
    }
    if (folder.isTrashed) {
      res.status(409).render('pages/forbidden', {
        title: 'Folder In Trash — HF Frame',
        heading: 'Folder Is in Trash',
        message: 'Restore this folder from Trash before opening it in your workspace.',
        backUrl: '/files/trash',
        backLabel: 'Open Trash',
      });
      return;
    }

    const safeSearch = sanitizePreservedSearch(req.originalUrl);
    redirectWithoutFragment(res, `${formatFolderUrl(folder.id)}${safeSearch}`, 302);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      forcedView: 'all',
      fallbackMessage: 'Unable to open this folder right now. Please try again.',
    });
  }
});

// Canonical folder route: /files/folder/:uuid (legacy slugs & fld_ IDs 302-redirect to canonical UUID)
webRouter.get('/files/folder/:folderParam', requireAuth, requirePasswordChanged, (req, res) => {
  try {
    const userId = req.auth.user.id;
    const param = String(req.params.folderParam || '').trim();

    if (isValidUuid(param)) {
      const folder = getFolderByUuid(userId, param);
      if (!folder) {
        res.status(404).render('pages/not-found', {
          title: 'Folder Not Found — HF Frame',
          path: req.originalUrl,
        });
        return;
      }
      if (folder.isTrashed) {
        res.status(409).render('pages/forbidden', {
          title: 'Folder In Trash — HF Frame',
          heading: 'Folder Is in Trash',
          message: 'Restore this folder from Trash before opening it in your workspace.',
          backUrl: '/files/trash',
          backLabel: 'Open Trash',
        });
        return;
      }

      // Normalize uppercase UUID segments to canonical lowercase UUID URL once (no loop)
      const canonicalUrl = formatFolderUrl(folder.id);
      if (`/files/folder/${param}` !== canonicalUrl) {
        const safeSearch = sanitizePreservedSearch(req.originalUrl);
        redirectWithoutFragment(res, `${canonicalUrl}${safeSearch}`, 302);
        return;
      }

      const breadcrumbs = getFolderBreadcrumbs(userId, folder.id);
      const model = buildFilesViewModel(req, {
        view: 'folder',
        activeFolder: folder,
        breadcrumbs,
      });

      res.render('pages/files', {
        title: `${folder.name} — HF Frame`,
        heading: folder.name,
        subtitle: 'Folder workspace',
        ...model,
      });
      return;
    }

    // Legacy folder slug or fld_<uuid> passed under /files/folder/ -> 302 canonical UUID URL
    const legacyFolder = getFolderByIdentifier(userId, param);
    if (!legacyFolder) {
      res.status(404).render('pages/not-found', {
        title: 'Folder Not Found — HF Frame',
        path: req.originalUrl,
      });
      return;
    }
    if (legacyFolder.isTrashed) {
      res.status(409).render('pages/forbidden', {
        title: 'Folder In Trash — HF Frame',
        heading: 'Folder Is in Trash',
        message: 'Restore this folder from Trash before opening it in your workspace.',
        backUrl: '/files/trash',
        backLabel: 'Open Trash',
      });
      return;
    }

    const safeSearch = sanitizePreservedSearch(req.originalUrl);
    redirectWithoutFragment(res, `${formatFolderUrl(legacyFolder.id)}${safeSearch}`, 302);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      forcedView: 'all',
      fallbackMessage: 'Unable to load this folder right now. Please try again.',
    });
  }
});

// Folder POST Form Actions
webRouter.post('/files/folder', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files');
  try {
    const folder = createFolder({
      userId: req.auth.user.id,
      name: req.body?.name,
      parentId: req.body?.parentId || null,
    });
    res.redirect(302, req.body?.openAfterCreate === '1' ? formatFolderUrl(folder.id) : redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to create folder. Please try again.',
    });
  }
});

webRouter.post('/files/folder/:id/rename', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files');
  try {
    const folder = renameFolder({
      userId: req.auth.user.id,
      folderId: req.params.id,
      name: req.body?.name,
    });
    const safeSearch = sanitizePreservedSearch(redirectTo);
    const redirectPath = redirectTo.split('?')[0];
    const isLegacyFolderUrl = redirectPath.startsWith('/files/f/');
    res.redirect(302, isLegacyFolderUrl ? `${formatFolderUrl(folder.id)}${safeSearch}` : redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to rename folder. Please try again.',
    });
  }
});

webRouter.post('/files/folder/:id/move', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files');
  try {
    moveFolder({
      userId: req.auth.user.id,
      folderId: req.params.id,
      parentId: req.body?.parentId || null,
    });
    res.redirect(302, redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to move folder. Please try again.',
    });
  }
});

webRouter.post('/files/folder/:id/duplicate', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files');
  try {
    duplicateFolder({
      userId: req.auth.user.id,
      folderId: req.params.id,
    });
    res.redirect(302, redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to duplicate folder. Please try again.',
    });
  }
});

webRouter.post('/files/folder/:id/trash', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files');
  const targetId = String(req.params.id || '').trim();
  try {
    const userId = req.auth.user.id;
    const existingTarget = getFolderById(userId, targetId);
    const parentBeforeTrash = existingTarget?.parentId ? getFolderById(userId, existingTarget.parentId) : null;
    const affectedCurrentView = existingTarget
      ? isFolderOrDescendantInReturnUrl(userId, existingTarget.id, redirectTo)
      : false;

    trashFolder({ userId, folderId: targetId });

    if (affectedCurrentView) {
      const fallbackParent = parentBeforeTrash && !parentBeforeTrash.isTrashed
        ? `${formatFolderUrl(parentBeforeTrash.id)}${sanitizePreservedSearch(redirectTo)}`
        : `/files${sanitizePreservedSearch(redirectTo)}`;
      res.redirect(302, buildUrlWithParams(fallbackParent, { notice: 'folder-trashed', stripParams: ['q'] }));
      return;
    }

    res.redirect(302, buildUrlWithParams(redirectTo, { notice: 'folder-trashed' }));
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to move folder to Trash. Please try again.',
    });
  }
});

webRouter.post('/files/folder/:id/restore', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files/trash');
  const targetId = String(req.params.id || '').trim();
  try {
    const userId = req.auth.user.id;
    const existingTarget = getFolderById(userId, targetId);
    const affectedCurrentView = existingTarget
      ? isFolderOrDescendantInReturnUrl(userId, existingTarget.id, redirectTo)
      : false;

    restoreFolder({ userId, folderId: targetId });

    if (affectedCurrentView) {
      const safeSearch = sanitizePreservedSearch(redirectTo);
      const targetUrl = buildUrlWithParams(`/files/trash${safeSearch}`, { notice: 'folder-restored', stripParams: ['q'] });
      res.redirect(302, targetUrl);
      return;
    }

    res.redirect(302, buildUrlWithParams(redirectTo, { notice: 'folder-restored' }));
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'trash',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to restore folder from Trash. Please try again.',
    });
  }
});

webRouter.post('/files/folder/:id/delete', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files/trash');
  const deletedId = String(req.params.id || '').trim();
  try {
    const userId = req.auth.user.id;
    const existingTarget = getFolderById(userId, deletedId);
    const parentBeforeDelete = existingTarget?.parentId ? getFolderById(userId, existingTarget.parentId) : null;
    const affectedCurrentView = existingTarget
      ? isFolderOrDescendantInReturnUrl(userId, existingTarget.id, redirectTo)
      : false;

    permanentlyDeleteFolder({
      userId,
      folderId: deletedId,
      requireTrashed: true,
    });

    if (affectedCurrentView) {
      const safeSearch = sanitizePreservedSearch(redirectTo);
      const fallbackUrl = parentBeforeDelete && parentBeforeDelete.isTrashed
        ? `${formatTrashFolderUrl(parentBeforeDelete.id)}${safeSearch}`
        : `/files/trash${safeSearch}`;
      res.redirect(302, buildUrlWithParams(fallbackUrl, { notice: 'folder-deleted-permanently', stripParams: ['q'] }));
      return;
    }

    res.redirect(302, buildUrlWithParams(redirectTo, { notice: 'folder-deleted-permanently' }));
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'trash',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to delete folder permanently. Please try again.',
    });
  }
});

// Project POST Form Actions
webRouter.post('/files/project/:slug/rename', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files');
  try {
    renameProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
      title: req.body?.title,
    });
    res.redirect(302, redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to rename project. Please try again.',
    });
  }
});

webRouter.post('/files/project/:slug/move', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files');
  try {
    moveProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
      folderId: req.body?.folderId || null,
    });
    res.redirect(302, redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to move project. Please try again.',
    });
  }
});

webRouter.post('/files/project/:slug/duplicate', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files');
  try {
    duplicateProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
    });
    res.redirect(302, redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to duplicate project. Please try again.',
    });
  }
});

webRouter.post('/files/project/:slug/trash', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files');
  try {
    trashProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
    });
    res.redirect(302, redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'all',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to move project to Trash. Please try again.',
    });
  }
});

webRouter.post('/files/project/:slug/restore', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files/trash');
  try {
    restoreProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
    });
    res.redirect(302, redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'trash',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to restore project from Trash. Please try again.',
    });
  }
});

webRouter.post('/files/project/:slug/delete', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files/trash');
  try {
    permanentlyDeleteProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
      requireTrashed: true,
    });
    res.redirect(302, redirectTo);
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'trash',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to delete project permanently. Please try again.',
    });
  }
});

webRouter.post('/files/trash/empty', requireAuth, requirePasswordChanged, (req, res) => {
  const redirectTo = sanitizeWorkspaceReturnUrl(req.body?.returnTo, '/files/trash');
  try {
    emptyUserTrash({ userId: req.auth.user.id });
    res.redirect(302, '/files/trash?notice=trash-emptied');
  } catch (err) {
    renderWorkspaceError(req, res, err, {
      fallbackView: 'trash',
      returnTo: redirectTo,
      fallbackMessage: 'Unable to empty Trash right now. Please try again.',
    });
  }
});

// Helper to render the editor page for a resolved, non-trashed owned project
function renderProjectEditor(req, res, next, existing) {
  try {
    const defaultBackUrl = existing.folderId
      ? formatFolderUrl(existing.folderId)
      : '/files';
    const validatedFrom = sanitizeWorkspaceReturnUrl(req.query.from, '');
    const backToFilesUrl = validatedFrom || defaultBackUrl;

    const health = getSystemHealth('STAGE-10.5');
    const loaded = getProjectForEditor({
      userId: req.auth.user.id,
      id: existing.id,
      existingProject: existing,
      includeShare: true,
    });

    const { project, engine, pages, activePageId, serializedDocumentJson, ownerShareConfig } = loaded;
    const SSR_INITIAL_LAYERS_LIMIT = 80;
    const flattenedLayers = activePageId
      ? (engine.getReadonlyFlatNodeTree ? engine.getReadonlyFlatNodeTree(activePageId) : engine.flattenNodeTree(activePageId))
      : [];
    const initialLayersTotal = flattenedLayers.length;
    const initialLayersTruncated = initialLayersTotal > SSR_INITIAL_LAYERS_LIMIT;
    const initialLayers = (initialLayersTruncated
      ? flattenedLayers.slice(0, SSR_INITIAL_LAYERS_LIMIT)
      : flattenedLayers).map((entry) => ({
        id: entry.node.id,
        type: entry.node.type,
        name: entry.node.name,
        icon: getNodeIconId(entry.node.type),
        depth: entry.depth,
        hasChildren: entry.hasChildren,
        ancestors: entry.ancestors,
        visible: entry.node.visible !== false,
        locked: Boolean(entry.node.locked),
      }));

    let ownerShare = null;
    try {
      ownerShare = buildPublicSharePayload(project.id, ownerShareConfig, { title: project.title });
    } catch {
      ownerShare = null;
    }

    const shareSlug = formatSlugSegment(project.title);
    const shareToken = buildShareToken(project.id);
    const urlId = formatProjectUrlId(project.id);
    const shareFrameUrl = `/share/frame/${urlId}`;
    const shareProtoUrl = `/share/proto/${urlId}`;

    const projectMetaJson = JSON.stringify({
      id: project.id,
      urlId,
      slug: project.slug,
      shareSlug,
      shareToken,
      editorUrl: formatProjectUrl(project.id),
      shareFrameUrl,
      shareProtoUrl,
      backToFilesUrl,
      appVersion: health.appVersion,
      title: project.title,
      status: project.status,
      revision: project.revision,
      thumbnailUrl: project.thumbnailUrl ?? null,
      thumbnailRevision: project.thumbnailRevision ?? null,
      folderId: project.folderId,
      folderName: project.folderName || 'Drafts',
      folderSlug: project.folderSlug || null,
      folderUrl: project.folderId ? formatFolderUrl(project.folderId) : '/files',
      product: project.product || DEFAULT_PRODUCT_ID,
      updatedAt: project.updatedAt,
      isOwner: true,
      isSharedEditor: false,
      ownerName: req.auth?.user?.displayName || req.auth?.user?.username || 'Owner',
      ownerUsername: req.auth?.user?.username || '',
      saveEndpoint: `/api/projects/${encodeURIComponent(project.id)}/document`,
      assetBaseUrl: '/api/assets',
      exportEndpoint: `/api/projects/${encodeURIComponent(project.id)}/export`,
      handoffEndpoint: `/api/projects/${encodeURIComponent(project.id)}/handoff`,
      share: ownerShare,
    }).replace(/</g, '\\u003c');

    res.setHeader('Cache-Control', 'no-store');
    res.render('pages/index', {
      title: `${project.title} — HF Frame — Design Editor`,
      health,
      project,
      isOwner: true,
      backToFilesUrl,
      docTitle: project.title,
      docFolder: project.folderName || 'Drafts',
      pages,
      activePageId,
      initialLayers,
      initialLayersTotal,
      initialLayersTruncated,
      serializedDocumentJson,
      projectMetaJson,
      toolGroups: EDITOR_TOOL_GROUPS,
      toolbarGroups: TOOLBAR_GROUPS,
      editorTools: EDITOR_TOOLS,
    });
  } catch (err) {
    if (err?.code === 'PROJECT_NOT_FOUND') {
      res.status(404).render('pages/not-found', {
        title: 'Project Not Found — HF Frame',
        path: req.originalUrl,
      });
      return;
    }
    if (err?.code === 'PROJECT_TRASHED') {
      res.status(409).render('pages/forbidden', {
        title: 'Project In Trash — HF Frame',
        heading: 'Project Is in Trash',
        message: 'Restore this project from Trash before opening it in the editor.',
        backUrl: '/files/trash',
        backLabel: 'Open Trash',
      });
      return;
    }
    next(err);
  }
}

// Canonical Editor Route: /files/frame/:uuid
webRouter.get('/files/frame/:uuid', requireAuth, requirePasswordChanged, (req, res, next) => {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidUuid(uuid)) {
    res.status(404).render('pages/not-found', {
      title: 'Project Not Found — HF Frame',
      path: req.originalUrl,
    });
    return;
  }

  const existing = getProjectByCanonicalUuid(req.auth.user.id, uuid, { includeShare: true });
  if (!existing) {
    res.status(404).render('pages/not-found', {
      title: 'Project Not Found — HF Frame',
      path: req.originalUrl,
    });
    return;
  }
  if (existing.isTrashed) {
    res.status(409).render('pages/forbidden', {
      title: 'Project In Trash — HF Frame',
      heading: 'Project Is in Trash',
      message: 'Restore this project from Trash before opening it in the editor.',
      backUrl: '/files/trash',
      backLabel: 'Open Trash',
    });
    return;
  }

  // Normalize uppercase UUID segments to canonical lowercase UUID URL once (no loop)
  const canonicalUrl = formatProjectUrl(existing.id);
  if (`/files/frame/${uuid}` !== canonicalUrl) {
    const safeSearch = sanitizePreservedSearch(req.originalUrl);
    redirectWithoutFragment(res, `${canonicalUrl}${safeSearch}`, 302);
    return;
  }

  renderProjectEditor(req, res, next, existing);
});

// Backward-compatible redirect: legacy /files/design/:uuid -> 302 canonical /files/frame/:uuid
webRouter.get('/files/design/:uuid', requireAuth, requirePasswordChanged, (req, res) => {
  const uuid = String(req.params.uuid || '').trim();
  if (!isValidUuid(uuid)) {
    res.status(404).render('pages/not-found', {
      title: 'Project Not Found — HF Frame',
      path: req.originalUrl,
    });
    return;
  }

  const existing = getProjectByCanonicalUuid(req.auth.user.id, uuid);
  if (!existing) {
    res.status(404).render('pages/not-found', {
      title: 'Project Not Found — HF Frame',
      path: req.originalUrl,
    });
    return;
  }
  if (existing.isTrashed) {
    res.status(409).render('pages/forbidden', {
      title: 'Project In Trash — HF Frame',
      heading: 'Project Is in Trash',
      message: 'Restore this project from Trash before opening it in the editor.',
      backUrl: '/files/trash',
      backLabel: 'Open Trash',
    });
    return;
  }

  const validatedFrom = sanitizeWorkspaceReturnUrl(req.query.from, '');
  redirectWithoutFragment(
    res,
    formatProjectUrl(existing.id, { from: validatedFrom }),
    302,
  );
});

// Legacy Editor Routes: /files/project/(design_<uuid> | doc_<uuid> | <slug>) -> 302 canonical /files/frame/:uuid
webRouter.get('/files/project/:slug', requireAuth, requirePasswordChanged, (req, res) => {
  const requestedKey = String(req.params.slug || '').trim();
  const existing = getProjectByIdentifier(req.auth.user.id, requestedKey);
  if (!existing) {
    res.status(404).render('pages/not-found', {
      title: 'Project Not Found — HF Frame',
      path: req.originalUrl,
    });
    return;
  }
  if (existing.isTrashed) {
    res.status(409).render('pages/forbidden', {
      title: 'Project In Trash — HF Frame',
      heading: 'Project Is in Trash',
      message: 'Restore this project from Trash before opening it in the editor.',
      backUrl: '/files/trash',
      backLabel: 'Open Trash',
    });
    return;
  }

  const validatedFrom = sanitizeWorkspaceReturnUrl(req.query.from, '');
  redirectWithoutFragment(
    res,
    formatProjectUrl(existing.id, { from: validatedFrom }),
    302,
  );
});

// Account Settings (Accessible even when mustChangePassword is true)
webRouter.get('/files/settings', requireAuth, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  renderSettingsPage(req, res);
});

webRouter.post('/files/settings/password', requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  await handleSettingsPasswordChange(req, res, renderSettingsPage);
});

// Admin Routes (Strict requireAdmin)
webRouter.get('/admin', requireAdmin, renderAdminDashboard);
webRouter.get('/admin/users', requireAdmin, renderAdminUsersList);
webRouter.get('/admin/users/create', requireAdmin, renderAdminCreateUser);
webRouter.post('/admin/users/create', requireAdmin, handleAdminCreateUser);
webRouter.get('/admin/users/:id', requireAdmin, (req, res) => renderAdminUserDetail(req, res));
webRouter.post('/admin/users/:id', requireAdmin, handleAdminUpdateUser);
webRouter.post('/admin/users/:id/reset-password', requireAdmin, handleAdminResetPassword);
webRouter.post('/admin/users/:id/delete', requireAdmin, handleAdminDeleteUser);

export default webRouter;
