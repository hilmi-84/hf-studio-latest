import fs from 'node:fs';
import {
  DOCUMENT_SCHEMA_VERSION,
  cloneValue,
  createDocumentEngine,
  createEmptyDocument,
  createInitialDocument,
  generateComponentId,
  generateId,
  remapOverrideNodePaths,
  validateSerializedDocument,
} from '../../../../packages/document-engine/src/index.js';
import { getDatabase } from '../database/client.js';
import {
  AppHttpError,
  generateEntityId,
  generateUniqueSlug,
} from '../security/crypto.js';
import { resolveSafeStoragePath } from '../storage/paths.js';
import { recordAuditLog } from './auditService.js';
import {
  DEFAULT_PRODUCT_ID,
  getProductById,
  normalizeProductId,
  parseExplicitProductId,
} from '../../../../packages/shared/src/products.js';
import {
  extractThumbnailMeta,
  formatThumbnailUrl,
  stripInternalDocumentMetadata,
  unlinkUnusedThumbnailPaths,
} from './thumbnailService.js';

const recentCreateKeys = new Map();

function pruneIdempotencyCache(now = Date.now()) {
  if (recentCreateKeys.size < 200) return;
  for (const [key, entry] of recentCreateKeys.entries()) {
    if (entry.expiresAt <= now) {
      recentCreateKeys.delete(key);
    }
  }
}

export function sanitizeProjectTitle(raw, fallback = 'Untitled') {
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, ' ');
  return cleaned ? cleaned.slice(0, 120) : fallback;
}

export function sanitizeFolderName(raw, fallback = 'New Folder') {
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, ' ');
  return cleaned ? cleaned.slice(0, 80) : fallback;
}

function parseJsonSafe(raw, fallback = {}) {
  if (typeof raw !== 'string' || raw.trim() === '') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

const TRANSIENT_ASSET_UNLINK_CODES = new Set(['EBUSY', 'EPERM', 'EAGAIN']);

export function unlinkUnusedAssetPaths(assetPaths) {
  if (!Array.isArray(assetPaths) || assetPaths.length === 0) {
    return { attempted: 0, unlinked: 0, failed: 0, failures: [] };
  }
  let attempted = 0;
  let unlinked = 0;
  let failed = 0;
  const failures = [];

  for (const relPath of assetPaths) {
    if (typeof relPath !== 'string' || relPath.trim() === '') continue;
    const cleanRel = relPath.trim();
    attempted += 1;
    let resolvedFull = null;
    try {
      resolvedFull = resolveSafeStoragePath('assets', cleanRel);
    } catch (err) {
      failed += 1;
      failures.push({ bucket: 'assets', path: cleanRel, code: err?.code || 'INVALID_PATH' });
      console.warn('[HF Studio Storage Cleanup] Skipped invalid asset target:', cleanRel, err?.code || 'INVALID_PATH');
      continue;
    }

    let removed = false;
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        if (fs.existsSync(resolvedFull)) {
          fs.unlinkSync(resolvedFull);
          unlinked += 1;
        }
        removed = true;
        break;
      } catch (err) {
        lastErr = err;
        if (err?.code === 'ENOENT') {
          removed = true;
          break;
        }
        if (!TRANSIENT_ASSET_UNLINK_CODES.has(err?.code)) {
          break;
        }
      }
    }

    if (!removed && lastErr) {
      failed += 1;
      failures.push({ bucket: 'assets', path: cleanRel, code: lastErr?.code || 'UNLINK_ERROR' });
      console.warn('[HF Studio Storage Cleanup] Deferred asset unlink failed:', cleanRel, lastErr?.code || 'UNLINK_ERROR');
    }
  }

  return { attempted, unlinked, failed, failures };
}

export const PROJECT_ACTIVE_STATE_MAP = Object.freeze({
  active: 'Active',
  draft: 'Draft',
  published: 'Published',
  archived: 'Archived',
});

export function parseValidTimestamp(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return null;
  }
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) && time > 0 ? time : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isFinite(num) && num > 0 ? num : null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

export function formatRelativeTime(timestamp, now = Date.now()) {
  const ts = parseValidTimestamp(timestamp);
  if (ts === null) return '—';
  const refNow = parseValidTimestamp(now) ?? Date.now();
  const diffSec = Math.max(0, Math.floor((refNow - ts) / 1000));
  if (diffSec < 60) return 'Just now';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin} ${diffMin === 1 ? 'minute' : 'minutes'} ago`;
  }

  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `${diffHr} ${diffHr === 1 ? 'hour' : 'hours'} ago`;
  }

  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) {
    return `${diffDay} days ago`;
  }

  const diffWeek = Math.floor(diffDay / 7);
  if (diffDay < 30) {
    return `${diffWeek} ${diffWeek === 1 ? 'week' : 'weeks'} ago`;
  }

  const diffMonth = Math.max(1, Math.floor(diffDay / 30));
  if (diffDay < 365) {
    return `${diffMonth} ${diffMonth === 1 ? 'month' : 'months'} ago`;
  }

  const diffYear = Math.max(1, Math.floor(diffDay / 365));
  return `${diffYear} ${diffYear === 1 ? 'year' : 'years'} ago`;
}

export function formatRelativeActivity({ updatedAt = null, lastOpenedAt = null } = {}, now = Date.now()) {
  const updatedMs = parseValidTimestamp(updatedAt);
  const openedMs = parseValidTimestamp(lastOpenedAt);

  if (updatedMs === null && openedMs === null) {
    return 'No activity yet';
  }

  let action = 'Edited';
  let chosenTs = updatedMs;

  if (updatedMs !== null && openedMs !== null) {
    if (openedMs > updatedMs) {
      action = 'Viewed';
      chosenTs = openedMs;
    } else {
      action = 'Edited';
      chosenTs = updatedMs;
    }
  } else if (openedMs !== null) {
    action = 'Viewed';
    chosenTs = openedMs;
  }

  const relative = formatRelativeTime(chosenTs, now);
  if (relative === '—') return 'No activity yet';
  const normalizedRelative = relative === 'Just now' || relative === 'Yesterday'
    ? relative.toLowerCase()
    : relative;
  return `${action} ${normalizedRelative}`;
}

export const FOLDER_ID_PATTERN = /^fld_[a-zA-Z0-9_-]{3,80}$/;
export const FOLDER_DB_PREFIX = 'fld_';
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value) {
  if (typeof value !== 'string') return false;
  return UUID_PATTERN.test(value.trim());
}

export function isValidFolderIdentifier(value) {
  if (typeof value !== 'string') return false;
  return FOLDER_ID_PATTERN.test(value.trim());
}

export function extractFolderUuid(folderId) {
  const id = typeof folderId === 'string' ? folderId.trim() : '';
  if (!id) return '';
  if (id.startsWith(FOLDER_DB_PREFIX)) {
    const suffix = id.slice(FOLDER_DB_PREFIX.length);
    return isValidUuid(suffix) ? suffix.toLowerCase() : suffix;
  }
  return isValidUuid(id) ? id.toLowerCase() : id;
}

export function formatFolderUrl(folderId) {
  const uuid = extractFolderUuid(folderId);
  return uuid ? `/files/folder/${uuid}` : '/files';
}

export function formatTrashFolderUrl(folderId) {
  const uuid = extractFolderUuid(folderId);
  return uuid ? `/files/trash/folder/${uuid}` : '/files/trash';
}

export function resolveProjectActiveIn({ activePageName = null } = {}) {
  if (typeof activePageName !== 'string') {
    return '—';
  }
  const trimmed = activePageName.trim();
  return trimmed || '—';
}

export function resolveProjectActiveState({ status = null, isTrashed = false, trashedAt = null } = {}) {
  if (Boolean(isTrashed) || parseValidTimestamp(trashedAt) !== null) {
    return 'Trashed';
  }
  if (typeof status !== 'string') {
    return '—';
  }
  const normalized = status.trim().toLowerCase();
  return PROJECT_ACTIVE_STATE_MAP[normalized] || '—';
}

export const PROJECT_URL_PREFIX = 'design_';
export const PROJECT_DB_PREFIX = 'doc_';
export const PROJECT_URL_ID_PATTERN = /^design_[a-zA-Z0-9_-]{3,80}$/;

export function extractProjectUuid(documentId) {
  const id = typeof documentId === 'string' ? documentId.trim() : '';
  if (!id) return '';
  if (id.startsWith(PROJECT_DB_PREFIX)) {
    const suffix = id.slice(PROJECT_DB_PREFIX.length);
    return isValidUuid(suffix) ? suffix.toLowerCase() : suffix;
  }
  if (id.startsWith(PROJECT_URL_PREFIX)) {
    const suffix = id.slice(PROJECT_URL_PREFIX.length);
    return isValidUuid(suffix) ? suffix.toLowerCase() : suffix;
  }
  return isValidUuid(id) ? id.toLowerCase() : id;
}

export function formatProjectUrlId(documentId) {
  return extractProjectUuid(documentId);
}

export function isValidProjectUrlIdentifier(value) {
  if (typeof value !== 'string') return false;
  return PROJECT_URL_ID_PATTERN.test(value.trim());
}

export function isValidProjectUuid(value) {
  return isValidUuid(value);
}

export function toProjectDatabaseId(identifier) {
  const raw = typeof identifier === 'string' ? identifier.trim() : '';
  if (!raw) return '';
  if (raw.startsWith(PROJECT_URL_PREFIX)) {
    const suffix = raw.slice(PROJECT_URL_PREFIX.length);
    if (!suffix) return '';
    return `${PROJECT_DB_PREFIX}${isValidUuid(suffix) ? suffix.toLowerCase() : suffix}`;
  }
  if (isValidUuid(raw)) {
    return `${PROJECT_DB_PREFIX}${raw.toLowerCase()}`;
  }
  return raw;
}

export function formatProjectUrl(documentId, { from = '' } = {}) {
  const uuid = extractProjectUuid(documentId);
  if (!uuid) return '/files';
  const base = `/files/frame/${uuid}`;
  return from ? `${base}?from=${encodeURIComponent(from)}` : base;
}

export function resolveProjectProduct(rawMetadataJson) {
  const obj = typeof rawMetadataJson === 'string'
    ? parseJsonSafe(rawMetadataJson, {})
    : (rawMetadataJson && typeof rawMetadataJson === 'object' && !Array.isArray(rawMetadataJson) ? rawMetadataJson : {});
  return normalizeProductId(obj?.product, DEFAULT_PRODUCT_ID);
}

function buildProductFields(rawMetadataJson) {
  const productId = resolveProjectProduct(rawMetadataJson);
  const productMeta = getProductById(productId, { fallbackToDefault: true });
  return {
    product: productId,
    productName: productMeta ? productMeta.name : 'HF Frame',
    productShortName: productMeta ? productMeta.shortName : 'Frame',
    productLogoUrl: productMeta ? productMeta.logoUrl : null,
    productLogoAlt: productMeta ? productMeta.logoAlt : 'HF Frame',
    productStatus: productMeta ? productMeta.status : 'available',
  };
}

function formatProjectSummary(row, { includeShare = false } = {}) {
  const parsedMeta = parseJsonSafe(row.metadata_json, {});
  const thumbMeta = extractThumbnailMeta(parsedMeta);
  const productFields = buildProductFields(parsedMeta);
  const summary = {
    id: row.id,
    urlId: formatProjectUrlId(row.id),
    userId: row.user_id,
    folderId: row.folder_id ?? null,
    folderName: row.folderName ?? null,
    folderSlug: row.folderSlug ?? null,
    slug: row.slug,
    title: row.title,
    status: row.status,
    schemaVersion: Number(row.schema_version ?? DOCUMENT_SCHEMA_VERSION),
    activePageId: row.active_page_id ?? null,
    activePageName: row.activePageName ?? null,
    metadata: stripInternalDocumentMetadata(parsedMeta),
    revision: Number(row.revision ?? 1),
    thumbnailUrl: formatThumbnailUrl(row.id, row.thumbnail_path, thumbMeta.updatedAt),
    thumbnailRevision: thumbMeta.revision,
    thumbnailUpdatedAt: thumbMeta.updatedAt,
    isTrashed: Boolean(row.is_trashed),
    trashedAt: row.trashed_at ?? null,
    lastOpenedAt: row.last_opened_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    editorUrl: formatProjectUrl(row.id),
    ...productFields,
  };
  if (includeShare) {
    Object.defineProperty(summary, '_ownerShareConfig', {
      value: parsedMeta._share ?? null,
      enumerable: false,
      configurable: true,
    });
  }
  return summary;
}

function allocateUniqueFolderSlug(sqlite, userId, name) {
  for (let i = 0; i < 6; i += 1) {
    const candidate = generateUniqueSlug(name || 'folder', 'folder');
    const existing = sqlite
      .prepare('SELECT id FROM folders WHERE user_id = ? AND slug = ?')
      .get(userId, candidate);
    if (!existing) return candidate;
  }
  return `folder-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const WORKSPACE_SORT_OPTIONS = Object.freeze([
  { value: 'name-asc', group: 'Alphabetical', label: 'A-Z', triggerLabel: 'Alphabetical' },
  { value: 'name-desc', group: 'Alphabetical', label: 'Z-A', triggerLabel: 'Alphabetical' },
  { value: 'created-desc', group: 'Date created', label: 'Newest first', triggerLabel: 'Date created' },
  { value: 'created-asc', group: 'Date created', label: 'Older first', triggerLabel: 'Date created' },
  { value: 'updated-desc', group: 'Last modified', label: 'Newest first', triggerLabel: 'Last modified' },
  { value: 'updated-asc', group: 'Last modified', label: 'Older first', triggerLabel: 'Last modified' },
]);

export const DEFAULT_WORKSPACE_SORT = 'name-asc';
const WORKSPACE_SORT_VALUE_SET = new Set(WORKSPACE_SORT_OPTIONS.map((opt) => opt.value));

export function normalizeWorkspaceSort(rawSort, rawOrder = '') {
  const key = typeof rawSort === 'string' ? rawSort.trim().toLowerCase() : '';
  const ord = typeof rawOrder === 'string' ? rawOrder.trim().toLowerCase() : '';

  if (WORKSPACE_SORT_VALUE_SET.has(key)) {
    return key;
  }
  if (key === 'title' || key === 'name') {
    return ord === 'desc' ? 'name-desc' : 'name-asc';
  }
  if (key === 'created') {
    return ord === 'asc' ? 'created-asc' : 'created-desc';
  }
  if (key === 'updated' || key === 'modified') {
    return ord === 'asc' ? 'updated-asc' : 'updated-desc';
  }
  return DEFAULT_WORKSPACE_SORT;
}

export function getWorkspaceSortMeta(rawSort, rawOrder = '') {
  const value = normalizeWorkspaceSort(rawSort, rawOrder);
  return WORKSPACE_SORT_OPTIONS.find((opt) => opt.value === value) || WORKSPACE_SORT_OPTIONS[0];
}

function compareProjectTitles(a, b) {
  const diff = String(a?.title ?? a?.name ?? '').localeCompare(String(b?.title ?? b?.name ?? ''), undefined, {
    sensitivity: 'base',
    numeric: true,
  });
  if (diff !== 0) return diff;
  return String(a?.id ?? '').localeCompare(String(b?.id ?? ''));
}

function compareNullableTimestamps(tsA, tsB, direction = 'desc', itemA = null, itemB = null) {
  const a = parseValidTimestamp(tsA);
  const b = parseValidTimestamp(tsB);
  if (a !== null && b !== null) {
    if (a !== b) {
      return direction === 'asc' ? a - b : b - a;
    }
  } else if (a !== null) {
    return -1;
  } else if (b !== null) {
    return 1;
  }
  return compareProjectTitles(itemA, itemB);
}

export function sortFoldersForWorkspace(folders = [], sort = DEFAULT_WORKSPACE_SORT, order = '') {
  const normalizedSort = normalizeWorkspaceSort(sort, order);
  const list = Array.isArray(folders) ? [...folders] : [];
  list.sort((a, b) => {
    if (normalizedSort === 'name-desc') {
      return compareProjectTitles(b, a);
    }
    if (normalizedSort === 'created-desc') {
      return compareNullableTimestamps(a.createdAt, b.createdAt, 'desc', a, b);
    }
    if (normalizedSort === 'created-asc') {
      return compareNullableTimestamps(a.createdAt, b.createdAt, 'asc', a, b);
    }
    if (normalizedSort === 'updated-desc') {
      return compareNullableTimestamps(a.updatedAt, b.updatedAt, 'desc', a, b);
    }
    if (normalizedSort === 'updated-asc') {
      return compareNullableTimestamps(a.updatedAt, b.updatedAt, 'asc', a, b);
    }
    return compareProjectTitles(a, b);
  });
  return list;
}

function formatFolderRow(row) {
  if (!row) return null;
  return {
    ...row,
    isTrashed: Boolean(row.isTrashed),
    trashedAt: row.trashedAt ?? null,
    url: Boolean(row.isTrashed) ? formatTrashFolderUrl(row.id) : formatFolderUrl(row.id),
    canonicalUrl: formatFolderUrl(row.id),
    projectCount: row.projectCount !== undefined ? Number(row.projectCount ?? 0) : undefined,
    subfolderCount: row.subfolderCount !== undefined ? Number(row.subfolderCount ?? 0) : undefined,
  };
}

function collectFolderSubtreeIds(sqlite, userId, rootFolderId) {
  const allRows = sqlite
    .prepare(
      `SELECT id, user_id AS userId, parent_id AS parentId, name, slug,
              is_trashed AS isTrashed, trashed_at AS trashedAt,
              created_at AS createdAt, updated_at AS updatedAt
       FROM folders
       WHERE user_id = ?`,
    )
    .all(userId);

  const byId = new Map();
  const childrenMap = new Map();
  for (const row of allRows) {
    const formatted = formatFolderRow(row);
    byId.set(formatted.id, formatted);
    const parentKey = formatted.parentId || '__root__';
    if (!childrenMap.has(parentKey)) childrenMap.set(parentKey, []);
    childrenMap.get(parentKey).push(formatted);
  }

  const rootFolder = byId.get(String(rootFolderId || '').trim()) || null;
  if (!rootFolder) {
    return { rootFolder: null, folderIds: [], byId, childrenMap };
  }

  const folderIds = [];
  const visited = new Set();
  const stack = [rootFolder.id];
  while (stack.length > 0) {
    const currentId = stack.shift();
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    folderIds.push(currentId);
    const children = childrenMap.get(currentId) || [];
    for (const child of children) {
      if (!visited.has(child.id)) {
        stack.push(child.id);
      }
    }
  }

  return { rootFolder, folderIds, byId, childrenMap };
}

function buildSqlPlaceholders(count) {
  return Array.from({ length: count }, () => '?').join(', ');
}

export function listUserFolders(userId, { includeTrashed = false } = {}) {
  const { sqlite } = getDatabase();
  const trashedClause = includeTrashed ? '' : 'AND f.is_trashed = 0';
  const rows = sqlite
    .prepare(
      `SELECT
        f.id,
        f.user_id AS userId,
        f.parent_id AS parentId,
        f.name,
        f.slug,
        f.is_trashed AS isTrashed,
        f.trashed_at AS trashedAt,
        f.created_at AS createdAt,
        f.updated_at AS updatedAt,
        (SELECT COUNT(*) FROM documents d WHERE d.folder_id = f.id AND d.user_id = f.user_id AND d.is_trashed = 0) AS projectCount,
        (SELECT COUNT(*) FROM folders cf WHERE cf.parent_id = f.id AND cf.user_id = f.user_id AND cf.is_trashed = 0) AS subfolderCount
       FROM folders f
       WHERE f.user_id = ? ${trashedClause}
       ORDER BY LOWER(f.name) ASC, f.created_at ASC`,
    )
    .all(userId);

  return rows.map((r) => formatFolderRow(r));
}

export function buildHierarchicalFolders(folders = []) {
  const list = Array.isArray(folders) ? folders.filter((f) => f && f.id && !f.isTrashed) : [];
  const byId = new Map();
  const childrenMap = new Map();
  for (const f of list) {
    byId.set(f.id, f);
  }
  for (const f of list) {
    const key = f.parentId && byId.has(f.parentId) ? f.parentId : '__root__';
    if (!childrenMap.has(key)) childrenMap.set(key, []);
    childrenMap.get(key).push(f);
  }

  const ordered = [];
  const visited = new Set();
  const visit = (nodes, depth) => {
    for (const node of nodes) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      const safeDepth = Math.min(6, depth);
      const indentPrefix = safeDepth > 0 ? `${'\u00A0\u00A0'.repeat(safeDepth)}└ ` : '';
      ordered.push({
        ...node,
        depth: safeDepth,
        indentedLabel: `${indentPrefix}${node.name}`,
      });
      const children = childrenMap.get(node.id) || [];
      if (children.length > 0) {
        visit(children, depth + 1);
      }
    }
  };

  visit(childrenMap.get('__root__') || [], 0);
  // Fallback for any disconnected/cyclic nodes so none are lost
  for (const f of list) {
    if (!visited.has(f.id)) {
      visit([f], 0);
    }
  }
  return ordered;
}

function buildSidebarFolderSummaryList(userId) {
  const sidebarFolders = listUserFolders(userId);
  const folderCounts = sidebarFolders.map((f) => ({
    id: f.id,
    parentId: f.parentId ?? null,
    projectCount: f.projectCount ?? 0,
    subfolderCount: f.subfolderCount ?? 0,
  }));
  return { sidebarFolders, folderCounts };
}

export function getFolderById(userId, folderId) {
  if (!userId || !folderId) return null;
  const { sqlite } = getDatabase();
  const row = sqlite
    .prepare(
      `SELECT id, user_id AS userId, parent_id AS parentId, name, slug,
              is_trashed AS isTrashed, trashed_at AS trashedAt,
              created_at AS createdAt, updated_at AS updatedAt
       FROM folders WHERE id = ? AND user_id = ?`,
    )
    .get(String(folderId).trim(), userId);
  return formatFolderRow(row);
}

export function getFolderBySlug(userId, slug) {
  if (!userId || !slug) return null;
  const { sqlite } = getDatabase();
  const row = sqlite
    .prepare(
      `SELECT id, user_id AS userId, parent_id AS parentId, name, slug,
              is_trashed AS isTrashed, trashed_at AS trashedAt,
              created_at AS createdAt, updated_at AS updatedAt
       FROM folders WHERE slug = ? AND user_id = ?`,
    )
    .get(String(slug).trim(), userId);
  return formatFolderRow(row);
}

export function getFolderByUuid(userId, uuid) {
  if (!userId || !isValidUuid(uuid)) return null;
  const dbId = `${FOLDER_DB_PREFIX}${String(uuid).trim().toLowerCase()}`;
  return getFolderById(userId, dbId);
}

export function getFolderByIdentifier(userId, identifier) {
  if (!userId || !identifier) return null;
  const key = String(identifier).trim();
  if (!key) return null;
  if (isValidUuid(key)) {
    const byUuid = getFolderByUuid(userId, key);
    if (byUuid) return byUuid;
  }
  return getFolderById(userId, key) || getFolderBySlug(userId, key);
}

export function getFolderBreadcrumbs(userId, folderId, { includeTrashed = false } = {}) {
  if (!folderId) return [];
  const allFolders = listUserFolders(userId, { includeTrashed });
  const byId = new Map(allFolders.map((f) => [f.id, f]));
  const chain = [];
  const visited = new Set();
  let currentId = folderId;

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const folder = byId.get(currentId);
    if (!folder) break;
    if (includeTrashed && !folder.isTrashed) break;
    chain.unshift({
      id: folder.id,
      name: folder.name,
      slug: folder.slug,
      url: includeTrashed ? formatTrashFolderUrl(folder.id) : formatFolderUrl(folder.id),
      parentId: folder.parentId,
      isTrashed: folder.isTrashed,
    });
    currentId = folder.parentId;
  }

  return chain;
}

export function createFolder({ userId, name, parentId = null } = {}) {
  const cleanName = sanitizeFolderName(name, '');
  if (!cleanName) {
    throw new AppHttpError(400, 'Folder name is required.', 'INVALID_FOLDER_NAME');
  }

  const { sqlite } = getDatabase();
  let safeParentId = null;
  if (parentId) {
    const parent = getFolderById(userId, parentId);
    if (!parent) {
      throw new AppHttpError(404, 'Parent folder not found.', 'FOLDER_NOT_FOUND');
    }
    if (parent.isTrashed) {
      throw new AppHttpError(409, 'Cannot create a folder inside a trashed folder.', 'FOLDER_TRASHED');
    }
    safeParentId = parent.id;
  }

  const now = Date.now();
  const folderId = generateEntityId('fld');
  const slug = allocateUniqueFolderSlug(sqlite, userId, cleanName);

  sqlite
    .prepare(
      `INSERT INTO folders (id, user_id, parent_id, name, slug, is_trashed, trashed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
    )
    .run(folderId, userId, safeParentId, cleanName, slug, now, now);

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'folder_created',
    details: { folderId, slug },
  });

  return getFolderById(userId, folderId);
}

export function renameFolder({ userId, folderId, name } = {}) {
  const cleanName = sanitizeFolderName(name, '');
  if (!cleanName) {
    throw new AppHttpError(400, 'Folder name is required.', 'INVALID_FOLDER_NAME');
  }

  const { sqlite } = getDatabase();
  const now = Date.now();
  let previousName = null;

  const tx = sqlite.transaction(() => {
    const existing = getFolderById(userId, folderId);
    if (!existing) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }
    if (existing.isTrashed) {
      throw new AppHttpError(409, 'Restore this folder from Trash before renaming it.', 'FOLDER_TRASHED');
    }
    previousName = existing.name;
    sqlite
      .prepare('UPDATE folders SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(cleanName, now, folderId, userId);
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'folder_renamed',
    details: {
      folderId,
      previousName,
      name: cleanName,
      changed: previousName !== cleanName,
    },
  });

  return getFolderById(userId, folderId);
}

export function moveFolder({ userId, folderId, parentId = null } = {}) {
  const { sqlite } = getDatabase();
  let previousParentId = null;
  let nextParentId = null;
  const tx = sqlite.transaction(() => {
    const target = getFolderById(userId, folderId);
    if (!target) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }
    if (target.isTrashed) {
      throw new AppHttpError(409, 'Restore this folder from Trash before moving it.', 'FOLDER_TRASHED');
    }
    previousParentId = target.parentId ?? null;

    const cleanParentId = parentId ? String(parentId).trim() : null;
    if (cleanParentId) {
      if (cleanParentId === target.id) {
        throw new AppHttpError(400, 'A folder cannot be moved into itself.', 'CIRCULAR_FOLDER_HIERARCHY');
      }

      // Walk ancestors from cleanParentId upward; reject circular nesting or trashed destinations
      const visited = new Set();
      let cursorId = cleanParentId;
      while (cursorId) {
        if (visited.has(cursorId)) {
          throw new AppHttpError(400, 'Invalid folder hierarchy cycle detected.', 'CIRCULAR_FOLDER_HIERARCHY');
        }
        visited.add(cursorId);
        const parentRow = sqlite
          .prepare('SELECT id, parent_id AS parentId, is_trashed AS isTrashed FROM folders WHERE id = ? AND user_id = ?')
          .get(cursorId, userId);
        if (!parentRow) {
          if (cursorId === cleanParentId) {
            throw new AppHttpError(404, 'Destination folder not found.', 'FOLDER_NOT_FOUND');
          }
          break;
        }
        if (parentRow.isTrashed) {
          throw new AppHttpError(409, 'Cannot move a folder into a trashed folder.', 'FOLDER_TRASHED');
        }
        if (parentRow.id === target.id) {
          throw new AppHttpError(
            400,
            'Cannot move a folder inside one of its own subfolders.',
            'CIRCULAR_FOLDER_HIERARCHY',
          );
        }
        cursorId = parentRow.parentId;
      }
    }

    nextParentId = cleanParentId;
    sqlite
      .prepare('UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(cleanParentId, Date.now(), folderId, userId);
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'folder_moved',
    details: {
      folderId,
      previousParentId,
      parentId: nextParentId,
      changed: previousParentId !== nextParentId,
    },
  });

  return getFolderById(userId, folderId);
}

/**
 * Atomically moves one or more non-trashed folders (and optional selected projects)
 * owned by `userId` into a destination parent folder (or workspace root when `parentId`
 * is null/empty). Enforces cycle/self-nesting prevention, ownership, and Trash checks.
 */
export function moveFoldersBatch({
  userId,
  folderIds = [],
  projectIds = [],
  parentId = null,
} = {}) {
  const uniqueFolderIds = [];
  const seenFolderInput = new Set();
  if (Array.isArray(folderIds)) {
    for (const raw of folderIds) {
      const clean = typeof raw === 'string' ? raw.trim() : '';
      if (!clean || seenFolderInput.has(clean)) continue;
      seenFolderInput.add(clean);
      uniqueFolderIds.push(clean);
    }
  }

  const uniqueProjectIds = [];
  const seenProjectInput = new Set();
  if (Array.isArray(projectIds)) {
    for (const raw of projectIds) {
      const clean = typeof raw === 'string' ? raw.trim() : '';
      if (!clean || seenProjectInput.has(clean)) continue;
      seenProjectInput.add(clean);
      uniqueProjectIds.push(clean);
    }
  }

  const totalRequested = uniqueFolderIds.length + uniqueProjectIds.length;
  if (totalRequested === 0) {
    throw new AppHttpError(400, 'Select at least one folder or project to move.', 'EMPTY_BATCH_IDS');
  }
  if (totalRequested > 100) {
    throw new AppHttpError(400, 'Cannot move more than 100 items at once.', 'TOO_MANY_ITEMS');
  }

  const cleanParentId = parentId === null || parentId === undefined || String(parentId).trim() === ''
    ? null
    : String(parentId).trim();

  const { sqlite } = getDatabase();
  const now = Date.now();
  let safeParentId = null;
  let destName = 'All Files';
  const movedFolderIds = [];
  const skippedFolderIds = [];
  const movedProjectIds = [];
  const skippedProjectIds = [];
  const resolvedFolderIds = [];
  const resolvedDocIds = [];

  const tx = sqlite.transaction(() => {
    if (cleanParentId !== null) {
      const destFolder = getFolderById(userId, cleanParentId);
      if (!destFolder) {
        throw new AppHttpError(404, 'Destination folder not found.', 'FOLDER_NOT_FOUND');
      }
      if (destFolder.isTrashed) {
        throw new AppHttpError(409, 'Cannot move items into a trashed folder.', 'FOLDER_TRASHED');
      }
      safeParentId = destFolder.id;
      destName = destFolder.name;
    }

    const folderTargets = [];
    const seenFolders = new Set();
    for (const fid of uniqueFolderIds) {
      const folder = getFolderById(userId, fid);
      if (!folder) {
        throw new AppHttpError(404, 'One or more folders were not found.', 'FOLDER_NOT_FOUND');
      }
      if (folder.isTrashed) {
        throw new AppHttpError(409, 'Restore trashed folders before moving them.', 'FOLDER_TRASHED');
      }
      if (seenFolders.has(folder.id)) continue;
      seenFolders.add(folder.id);
      folderTargets.push(folder);
    }

    if (safeParentId !== null && seenFolders.size > 0) {
      if (seenFolders.has(safeParentId)) {
        throw new AppHttpError(400, 'A folder cannot be moved into itself.', 'CIRCULAR_FOLDER_HIERARCHY');
      }
      const visited = new Set();
      let cursorId = safeParentId;
      while (cursorId) {
        if (visited.has(cursorId)) {
          throw new AppHttpError(400, 'Invalid folder hierarchy cycle detected.', 'CIRCULAR_FOLDER_HIERARCHY');
        }
        visited.add(cursorId);
        const ancestor = sqlite
          .prepare('SELECT id, parent_id AS parentId, is_trashed AS isTrashed FROM folders WHERE id = ? AND user_id = ?')
          .get(cursorId, userId);
        if (!ancestor) break;
        if (ancestor.isTrashed) {
          throw new AppHttpError(409, 'Cannot move items into a trashed folder.', 'FOLDER_TRASHED');
        }
        if (seenFolders.has(ancestor.id)) {
          throw new AppHttpError(
            400,
            'Cannot move a folder inside one of its own subfolders.',
            'CIRCULAR_FOLDER_HIERARCHY',
          );
        }
        cursorId = ancestor.parentId;
      }
    }

    const projectTargets = [];
    const seenProjects = new Set();
    for (const pid of uniqueProjectIds) {
      const project = getProjectByIdentifier(userId, pid);
      if (!project) {
        throw new AppHttpError(404, 'One or more projects were not found.', 'PROJECT_NOT_FOUND');
      }
      if (project.isTrashed) {
        throw new AppHttpError(409, 'Restore trashed projects before moving them.', 'PROJECT_TRASHED');
      }
      if (seenProjects.has(project.id)) continue;
      seenProjects.add(project.id);
      projectTargets.push(project);
    }

    const updateFolderStmt = sqlite.prepare(
      'UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    );
    for (const folder of folderTargets) {
      resolvedFolderIds.push(folder.id);
      const currentParentId = folder.parentId || null;
      if (currentParentId === safeParentId) {
        skippedFolderIds.push(folder.id);
        continue;
      }
      updateFolderStmt.run(safeParentId, now, folder.id, userId);
      movedFolderIds.push(folder.id);
    }

    const updateProjectStmt = sqlite.prepare(
      `UPDATE documents
       SET folder_id = ?, metadata_json = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    );
    for (const project of projectTargets) {
      resolvedDocIds.push(project.id);
      const currentFolderId = project.folderId || null;
      if (currentFolderId === safeParentId) {
        skippedProjectIds.push(project.id);
        continue;
      }
      const rawMetaRow = sqlite
        .prepare('SELECT metadata_json AS metadataJson FROM documents WHERE id = ? AND user_id = ?')
        .get(project.id, userId);
      const nextMeta = { ...parseJsonSafe(rawMetaRow?.metadataJson, {}), folder: destName };
      updateProjectStmt.run(safeParentId, JSON.stringify(nextMeta), now, project.id, userId);
      movedProjectIds.push(project.id);
    }
  });

  tx.immediate();

  if (movedFolderIds.length > 0 || movedProjectIds.length > 0) {
    recordAuditLog({
      actorUserId: userId,
      targetUserId: userId,
      action: 'folders_moved',
      details: {
        parentId: safeParentId,
        movedFolderCount: movedFolderIds.length,
        movedProjectCount: movedProjectIds.length,
      },
    });
  }

  const { sidebarFolders, folderCounts } = buildSidebarFolderSummaryList(userId);
  const folderMap = new Map(sidebarFolders.map((f) => [f.id, f]));
  const folders = resolvedFolderIds.map((fid) => folderMap.get(fid)).filter(Boolean);
  const projects = resolvedDocIds.map((pid) => getProjectById(userId, pid)).filter(Boolean);

  return {
    parentId: safeParentId,
    folderId: safeParentId,
    folderName: destName,
    folderUrl: safeParentId ? formatFolderUrl(safeParentId) : '/files',
    movedFolderIds,
    skippedFolderIds,
    movedProjectIds,
    skippedProjectIds,
    movedIds: movedProjectIds,
    movedCount: movedFolderIds.length + movedProjectIds.length,
    skippedCount: skippedFolderIds.length + skippedProjectIds.length,
    folders,
    projects,
    folderCounts,
    sidebarFolders,
  };
}

/**
 * Cascading Move to Trash: marks the target folder, ALL nested descendant folders,
 * and ALL projects inside the subtree as trashed in a single atomic transaction.
 * Parent-child relationships and permanent IDs are preserved untouched for Restore.
 */
export function trashFolder({ userId, folderId } = {}) {
  const { sqlite } = getDatabase();
  const now = Date.now();
  let trashedFolderIds = [];
  let trashedProjectCount = 0;
  let alreadyTrashed = false;

  const tx = sqlite.transaction(() => {
    const { rootFolder, folderIds } = collectFolderSubtreeIds(sqlite, userId, folderId);
    if (!rootFolder) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }
    alreadyTrashed = Boolean(rootFolder.isTrashed);

    trashedFolderIds = folderIds;
    const placeholders = buildSqlPlaceholders(folderIds.length);

    sqlite
      .prepare(
        `UPDATE folders
         SET is_trashed = 1,
             trashed_at = COALESCE(trashed_at, ?)
         WHERE user_id = ? AND id IN (${placeholders})`,
      )
      .run(now, userId, ...folderIds);

    const projRes = sqlite
      .prepare(
        `UPDATE documents
         SET is_trashed = 1,
             trashed_at = COALESCE(trashed_at, ?)
         WHERE user_id = ? AND folder_id IN (${placeholders})`,
      )
      .run(now, userId, ...folderIds);
    trashedProjectCount = projRes.changes || 0;
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'folder_trashed',
    details: {
      folderId,
      trashedFolderCount: trashedFolderIds.length,
      trashedProjectCount,
      alreadyTrashed,
    },
  });

  return {
    folder: getFolderById(userId, folderId),
    trashedFolderCount: trashedFolderIds.length,
    trashedProjectCount,
  };
}

/**
 * Cascading Restore: restores a trashed folder, ALL descendant folders, and ALL projects
 * in the subtree within a single atomic transaction. If the original parent folder is missing,
 * deleted, cyclic, cross-user, or still in Trash, the root folder falls back to Workspace Root (NULL).
 */
export function restoreFolder({ userId, folderId } = {}) {
  const { sqlite } = getDatabase();
  let restoredFolderIds = [];
  let restoredProjectCount = 0;
  let fellBackToRoot = false;

  const tx = sqlite.transaction(() => {
    const { rootFolder, folderIds, byId } = collectFolderSubtreeIds(sqlite, userId, folderId);
    if (!rootFolder) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }

    const subtreeSet = new Set(folderIds);
    let safeRootParentId = null;
    if (rootFolder.parentId) {
      const parent = byId.get(rootFolder.parentId);
      if (parent && !parent.isTrashed && !subtreeSet.has(parent.id)) {
        // Ensure no ancestor of the parent is trashed or forms a cycle
        let validChain = true;
        const seen = new Set([rootFolder.id, ...subtreeSet]);
        let cursor = parent;
        while (cursor) {
          if (seen.has(cursor.id) || cursor.isTrashed) {
            validChain = false;
            break;
          }
          seen.add(cursor.id);
          cursor = cursor.parentId ? byId.get(cursor.parentId) : null;
        }
        if (validChain) {
          safeRootParentId = parent.id;
        } else {
          fellBackToRoot = true;
        }
      } else {
        fellBackToRoot = true;
      }
    }

    restoredFolderIds = folderIds;
    const placeholders = buildSqlPlaceholders(folderIds.length);

    sqlite
      .prepare(
        `UPDATE folders
         SET is_trashed = 0, trashed_at = NULL
         WHERE user_id = ? AND id IN (${placeholders})`,
      )
      .run(userId, ...folderIds);

    sqlite
      .prepare('UPDATE folders SET parent_id = ? WHERE id = ? AND user_id = ?')
      .run(safeRootParentId, rootFolder.id, userId);

    const projRes = sqlite
      .prepare(
        `UPDATE documents
         SET is_trashed = 0, trashed_at = NULL
         WHERE user_id = ? AND folder_id IN (${placeholders})`,
      )
      .run(userId, ...folderIds);
    restoredProjectCount = projRes.changes || 0;
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'folder_restored',
    details: {
      folderId,
      restoredFolderCount: restoredFolderIds.length,
      restoredProjectCount,
      fellBackToRoot,
    },
  });

  return {
    folder: getFolderById(userId, folderId),
    restoredFolderCount: restoredFolderIds.length,
    restoredProjectCount,
    fellBackToRoot,
  };
}

/**
 * Cascading Permanent Delete (Delete Forever): requires folder to be in Trash by default.
 * Permanently removes all descendant folders, contained projects, cascaded pages, and
 * unreferenced assets inside a single atomic transaction. Disk files are unlinked only
 * after commit and only when zero remaining DB asset rows reference them.
 */
export function permanentlyDeleteFolder({ userId, folderId, requireTrashed = true, forced = false } = {}) {
  const { sqlite } = getDatabase();
  const isForced = Boolean(forced || !requireTrashed);
  let wasTrashed = false;
  let deletedFolderIds = [];
  let deletedProjectCount = 0;
  let candidateAssetPaths = [];
  let candidateThumbnailPaths = [];

  const tx = sqlite.transaction(() => {
    const { rootFolder, folderIds } = collectFolderSubtreeIds(sqlite, userId, folderId);
    if (!rootFolder) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }
    wasTrashed = Boolean(rootFolder.isTrashed);
    if (requireTrashed && !rootFolder.isTrashed) {
      throw new AppHttpError(
        409,
        'Move this folder to Trash before deleting it permanently.',
        'FOLDER_NOT_TRASHED',
      );
    }

    deletedFolderIds = folderIds;
    const folderPlaceholders = buildSqlPlaceholders(folderIds.length);

    const docRows = sqlite
      .prepare(
        `SELECT id, thumbnail_path AS thumbnailPath FROM documents WHERE user_id = ? AND folder_id IN (${folderPlaceholders})`,
      )
      .all(userId, ...folderIds);
    const docIds = docRows.map((r) => r.id);
    const rawThumbnailPaths = Array.from(new Set(docRows.map((r) => r.thumbnailPath).filter(Boolean)));

    if (docIds.length > 0) {
      const docPlaceholders = buildSqlPlaceholders(docIds.length);
      const assetRows = sqlite
        .prepare(
          `SELECT DISTINCT storage_path AS storagePath
           FROM assets
           WHERE document_id IN (${docPlaceholders}) AND (user_id = ? OR user_id IS NULL)`,
        )
        .all(...docIds, userId);

      sqlite
        .prepare(
          `DELETE FROM assets WHERE document_id IN (${docPlaceholders}) AND (user_id = ? OR user_id IS NULL)`,
        )
        .run(...docIds, userId);

      const delDocsRes = sqlite
        .prepare(
          `DELETE FROM documents WHERE user_id = ? AND id IN (${docPlaceholders})`,
        )
        .run(userId, ...docIds);
      deletedProjectCount = delDocsRes.changes || 0;

      candidateAssetPaths = assetRows
        .map((r) => r.storagePath)
        .filter((sp) => {
          const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM assets WHERE storage_path = ?').get(sp);
          return Number(ref?.count ?? 0) === 0;
        });

      candidateThumbnailPaths = rawThumbnailPaths.filter((tp) => {
        const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM documents WHERE thumbnail_path = ?').get(tp);
        return Number(ref?.count ?? 0) === 0;
      });
    }

    // Delete child-first to keep self-referencing foreign keys tidy
    for (let i = folderIds.length - 1; i >= 0; i -= 1) {
      sqlite
        .prepare('DELETE FROM folders WHERE id = ? AND user_id = ?')
        .run(folderIds[i], userId);
    }
  });

  tx.immediate();
  unlinkUnusedAssetPaths(candidateAssetPaths);
  unlinkUnusedThumbnailPaths(candidateThumbnailPaths);

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: isForced ? 'folder_deleted_permanently_forced' : 'folder_deleted_permanently',
    details: {
      folderId,
      deletedFolderCount: deletedFolderIds.length,
      deletedProjectCount,
      forced: isForced,
      wasTrashed,
    },
  });

  return {
    deleted: true,
    id: folderId,
    deletedFolderCount: deletedFolderIds.length,
    deletedProjectCount,
  };
}

/**
 * Legacy non-destructive folder delete kept solely for Stage 10.5 API compatibility
 * (DELETE /api/folders/:id without permanent=true). Promotes children & projects up one level.
 */
export function deleteFolder({ userId, folderId } = {}) {
  const { sqlite } = getDatabase();
  const now = Date.now();
  let movedProjects = 0;
  let movedSubfolders = 0;

  const tx = sqlite.transaction(() => {
    const target = getFolderById(userId, folderId);
    if (!target) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }

    const fallbackParentId = target.parentId ?? null;
    const subRes = sqlite
      .prepare('UPDATE folders SET parent_id = ?, updated_at = ? WHERE parent_id = ? AND user_id = ?')
      .run(fallbackParentId, now, target.id, userId);
    movedSubfolders = subRes.changes || 0;

    const projRes = sqlite
      .prepare('UPDATE documents SET folder_id = ?, updated_at = ? WHERE folder_id = ? AND user_id = ?')
      .run(fallbackParentId, now, target.id, userId);
    movedProjects = projRes.changes || 0;

    sqlite.prepare('DELETE FROM folders WHERE id = ? AND user_id = ?').run(target.id, userId);
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'folder_deleted',
    details: { folderId, movedProjects, movedSubfolders },
  });

  return { deleted: true, id: folderId, movedProjects, movedSubfolders };
}

function cloneProjectRecord(sqlite, {
  userId,
  sourceDoc,
  targetFolderId,
  title,
  lastOpenedAt = null,
  now = Date.now(),
}) {
  if (!sourceDoc) return null;

  const newDocId = generateEntityId('doc');
  const newSlug = newDocId;
  const pageRows = sqlite
    .prepare('SELECT * FROM pages WHERE document_id = ? ORDER BY sort_order ASC, created_at ASC')
    .all(sourceDoc.id);

  const nodeIdMap = new Map();
  const componentIdMap = new Map();
  let newActivePageId = null;
  const pageDrafts = [];

  for (let i = 0; i < pageRows.length; i += 1) {
    const row = pageRows[i];
    const newPageId = generateEntityId('page');
    if (sourceDoc.active_page_id && sourceDoc.active_page_id === row.id) {
      newActivePageId = newPageId;
    } else if (!newActivePageId && i === 0) {
      newActivePageId = newPageId;
    }

    let rawNodes;
    try {
      rawNodes = JSON.parse(row.nodes_json || '[]');
    } catch {
      throw new AppHttpError(
        500,
        'Cannot duplicate project because a page contains corrupted node data.',
        'CORRUPT_PAGE_DATA',
        { documentId: sourceDoc.id, pageId: row.id },
      );
    }
    if (!Array.isArray(rawNodes)) {
      throw new AppHttpError(
        500,
        'Cannot duplicate project because a page node list is invalid.',
        'CORRUPT_PAGE_DATA',
        { documentId: sourceDoc.id, pageId: row.id },
      );
    }
    for (const rawNode of rawNodes) {
      if (rawNode?.id) {
        nodeIdMap.set(rawNode.id, generateId('node'));
      }
      if (rawNode?.type === 'COMPONENT' && typeof rawNode.componentId === 'string' && rawNode.componentId.trim()) {
        componentIdMap.set(rawNode.componentId, generateComponentId());
      }
    }
    pageDrafts.push({
      row,
      newPageId,
      sortOrder: i,
      rawNodes,
    });
  }

  // Pass 2: clone nodes with cross-page parentId, childIds, componentId, and override path remapping
  const pageInserts = pageDrafts.map(({ row, newPageId, sortOrder, rawNodes }) => {
    const clonedNodes = rawNodes.map((rawNode) => {
      const cloned = cloneValue(rawNode);
      cloned.id = nodeIdMap.get(rawNode.id) || generateId('node');
      cloned.documentId = newDocId;
      cloned.pageId = newPageId;
      cloned.parentId = rawNode.parentId ? (nodeIdMap.get(rawNode.parentId) ?? null) : null;
      cloned.childIds = Array.isArray(rawNode.childIds)
        ? rawNode.childIds.map((cid) => nodeIdMap.get(cid)).filter(Boolean)
        : [];
      if (cloned.type === 'COMPONENT' && typeof rawNode.componentId === 'string' && componentIdMap.has(rawNode.componentId)) {
        cloned.componentId = componentIdMap.get(rawNode.componentId);
      } else if (cloned.type === 'INSTANCE') {
        if (typeof rawNode.componentId === 'string' && componentIdMap.has(rawNode.componentId)) {
          cloned.componentId = componentIdMap.get(rawNode.componentId);
        }
        if (rawNode.overrides && typeof rawNode.overrides === 'object') {
          cloned.overrides = {
            root: cloneValue(rawNode.overrides.root || {}),
            nodes: remapOverrideNodePaths(rawNode.overrides.nodes || {}, nodeIdMap),
          };
        }
      }
      cloned.createdAt = now;
      cloned.updatedAt = now;
      return cloned;
    });

    return {
      id: newPageId,
      name: row.name,
      sortOrder,
      backgroundColor: row.background_color || '#3A3A3A',
      nodesJson: JSON.stringify(clonedNodes),
      metadataJson: row.metadata_json || '{}',
    };
  });

  const clonedMetaObj = stripInternalDocumentMetadata(sourceDoc.metadata_json);
  clonedMetaObj.product = resolveProjectProduct(sourceDoc.metadata_json);
  const clonedMetaJson = JSON.stringify(clonedMetaObj);

  sqlite
    .prepare(
      `INSERT INTO documents (
        id, user_id, folder_id, slug, title, status, schema_version,
        active_page_id, metadata_json, revision, thumbnail_path,
        is_trashed, trashed_at, last_opened_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, 1, NULL, 0, NULL, ?, ?, ?)`,
    )
    .run(
      newDocId,
      userId,
      targetFolderId,
      newSlug,
      sanitizeProjectTitle(title ?? sourceDoc.title),
      DOCUMENT_SCHEMA_VERSION,
      newActivePageId,
      clonedMetaJson,
      lastOpenedAt,
      now,
      now,
    );

  const insertPage = sqlite.prepare(
    `INSERT INTO pages (
      id, document_id, name, sort_order, background_color, nodes_json, metadata_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  for (const p of pageInserts) {
    insertPage.run(
      p.id,
      newDocId,
      p.name,
      p.sortOrder,
      p.backgroundColor,
      p.nodesJson,
      p.metadataJson,
      now,
      now,
    );
  }

  const sourceAssets = sqlite
    .prepare('SELECT file_name, mime_type, byte_size, storage_path FROM assets WHERE document_id = ? AND user_id = ?')
    .all(sourceDoc.id, userId);

  if (sourceAssets.length > 0) {
    const insertAsset = sqlite.prepare(
      `INSERT INTO assets (
        id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const asset of sourceAssets) {
      insertAsset.run(
        generateEntityId('ast'),
        userId,
        newDocId,
        asset.file_name,
        asset.mime_type,
        asset.byte_size,
        asset.storage_path,
        now,
      );
    }
  }

  return newDocId;
}

function cloneProjectRowIntoFolder(sqlite, { userId, sourceProjectId, targetFolderId, now }) {
  const sourceDoc = sqlite
    .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ? AND is_trashed = 0')
    .get(sourceProjectId, userId);
  if (!sourceDoc) return null;

  return cloneProjectRecord(sqlite, {
    userId,
    sourceDoc,
    targetFolderId,
    title: sourceDoc.title,
    lastOpenedAt: null,
    now,
  });
}

export function duplicateFolder({ userId, folderId } = {}) {
  const { sqlite } = getDatabase();
  const now = Date.now();
  let rootNewFolderId = null;
  let duplicatedFolderCount = 0;
  let duplicatedProjectCount = 0;

  const tx = sqlite.transaction(() => {
    const { rootFolder, folderIds, byId } = collectFolderSubtreeIds(sqlite, userId, folderId);
    if (!rootFolder) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }
    if (rootFolder.isTrashed) {
      throw new AppHttpError(409, 'Restore this folder from Trash before duplicating it.', 'FOLDER_TRASHED');
    }

    const activeFolderIds = folderIds.filter((fid) => !byId.get(fid)?.isTrashed);
    const idMap = new Map();

    for (const oldId of activeFolderIds) {
      const src = byId.get(oldId);
      const newId = generateEntityId('fld');
      idMap.set(oldId, newId);
      const isRoot = oldId === rootFolder.id;
      const newParentId = isRoot
        ? (rootFolder.parentId ?? null)
        : (idMap.get(src.parentId) ?? rootFolder.parentId ?? null);
      const newName = isRoot
        ? sanitizeFolderName(`${src.name} (Copy)`, 'New Folder (Copy)')
        : src.name;
      const newSlug = allocateUniqueFolderSlug(sqlite, userId, newName);

      sqlite
        .prepare(
          `INSERT INTO folders (id, user_id, parent_id, name, slug, is_trashed, trashed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
        )
        .run(newId, userId, newParentId, newName, newSlug, now, now);

      if (isRoot) rootNewFolderId = newId;
      duplicatedFolderCount += 1;
    }

    for (const oldId of activeFolderIds) {
      const targetFolderId = idMap.get(oldId);
      const docsInFolder = sqlite
        .prepare('SELECT id FROM documents WHERE user_id = ? AND folder_id = ? AND is_trashed = 0')
        .all(userId, oldId);
      for (const docRow of docsInFolder) {
        const clonedId = cloneProjectRowIntoFolder(sqlite, {
          userId,
          sourceProjectId: docRow.id,
          targetFolderId,
          now,
        });
        if (clonedId) duplicatedProjectCount += 1;
      }
    }
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'folder_duplicated',
    details: {
      sourceFolderId: folderId,
      newFolderId: rootNewFolderId,
      duplicatedFolderCount,
      duplicatedProjectCount,
    },
  });

  return getFolderById(userId, rootNewFolderId);
}

/**
 * Returns top-level trashed items for /files/trash so a trashed folder subtree
 * is represented cleanly by its root folder rather than flooding the view with children.
 */
export function listTrashOverview(userId, { folderId = null, allFolders: providedFolders = null } = {}) {
  const { sqlite } = getDatabase();
  const allFolders = Array.isArray(providedFolders)
    ? providedFolders
    : listUserFolders(userId, { includeTrashed: true });
  const foldersById = new Map(allFolders.map((f) => [f.id, f]));
  const trashedFolderIds = new Set(allFolders.filter((f) => f.isTrashed).map((f) => f.id));

  const childrenMap = new Map();
  for (const f of allFolders) {
    if (!f.isTrashed) continue;
    const key = f.parentId && trashedFolderIds.has(f.parentId) ? f.parentId : '__root__';
    if (!childrenMap.has(key)) childrenMap.set(key, []);
    childrenMap.get(key).push(f);
  }

  // Stage 16.3 Phase C: single GROUP BY query replaces N+1 per-folder COUNT queries.
  const directProjectCountByFolder = new Map();
  const countRows = sqlite
    .prepare(
      `SELECT folder_id AS folderId, COUNT(*) AS count
       FROM documents
       WHERE user_id = ? AND is_trashed = 1 AND folder_id IS NOT NULL
       GROUP BY folder_id`,
    )
    .all(userId);
  for (const row of countRows) {
    directProjectCountByFolder.set(row.folderId, Number(row.count ?? 0));
  }

  const subtreeMemo = new Map();
  const countSubtreeStats = (rootId) => {
    if (subtreeMemo.has(rootId)) return subtreeMemo.get(rootId);
    const visited = new Set();
    const stack = [rootId];
    let projectCount = 0;
    while (stack.length > 0) {
      const cur = stack.pop();
      if (visited.has(cur)) continue;
      visited.add(cur);
      projectCount += directProjectCountByFolder.get(cur) || 0;
      for (const child of (childrenMap.get(cur) || [])) {
        if (!visited.has(child.id)) stack.push(child.id);
      }
    }
    const stats = {
      subfolderCount: Math.max(0, visited.size - 1),
      projectCount,
    };
    subtreeMemo.set(rootId, stats);
    return stats;
  };

  const targetFolders = folderId ? (childrenMap.get(folderId) || []) : (childrenMap.get('__root__') || []);
  const visibleFolders = targetFolders.map((f) => ({
    ...f,
    ...countSubtreeStats(f.id),
  }));

  visibleFolders.sort((a, b) => compareNullableTimestamps(a.trashedAt, b.trashedAt, 'desc', { title: a.name, id: a.id }, { title: b.name, id: b.id }));

  const allTrashedProjects = listUserProjects({ userId, view: 'trash' });
  const visibleProjects = folderId
    ? allTrashedProjects.filter((p) => p.folderId === folderId)
    : allTrashedProjects.filter((p) => !p.folderId || !trashedFolderIds.has(p.folderId));

  const trashedRootFolderCount = (childrenMap.get('__root__') || []).length;
  const totalTrashedProjectsCount = allTrashedProjects.length;
  const trashedCount = trashedRootFolderCount + allTrashedProjects.filter((p) => !p.folderId || !trashedFolderIds.has(p.folderId)).length;

  return {
    folders: visibleFolders,
    projects: visibleProjects,
    activeTrashedFolder: folderId ? (foldersById.get(folderId) || null) : null,
    trashedCount,
    totalTrashedProjectsCount,
  };
}

/**
 * Lightweight trash badge counter for non-trash routes (avoids correlated pages subqueries
 * and metadata JSON parsing across all trashed documents).
 */
export function getTrashCounts(userId, { allFolders: providedFolders = null } = {}) {
  const { sqlite } = getDatabase();
  const allFolders = Array.isArray(providedFolders)
    ? providedFolders
    : listUserFolders(userId, { includeTrashed: true });
  const trashedFolderIds = new Set(allFolders.filter((f) => f.isTrashed).map((f) => f.id));

  let trashedRootFolderCount = 0;
  for (const f of allFolders) {
    if (f.isTrashed && (!f.parentId || !trashedFolderIds.has(f.parentId))) {
      trashedRootFolderCount += 1;
    }
  }

  const rows = sqlite
    .prepare('SELECT folder_id AS folderId FROM documents WHERE user_id = ? AND is_trashed = 1')
    .all(userId);
  let visibleRootProjects = 0;
  for (const row of rows) {
    if (!row.folderId || !trashedFolderIds.has(row.folderId)) {
      visibleRootProjects += 1;
    }
  }

  return {
    trashedCount: trashedRootFolderCount + visibleRootProjects,
    totalTrashedProjectsCount: rows.length,
  };
}

export function computeProductCountsFromProjects(projects = []) {
  const counts = {};
  for (const p of projects) {
    const pid = p?.product || DEFAULT_PRODUCT_ID;
    counts[pid] = (counts[pid] || 0) + 1;
  }
  return counts;
}

export function computeUserProductCounts(userId) {
  const { sqlite } = getDatabase();
  const rows = sqlite
    .prepare('SELECT metadata_json AS rawMetadataJson FROM documents WHERE user_id = ? AND is_trashed = 0')
    .all(userId);
  const counts = {};
  for (const row of rows) {
    const pid = resolveProjectProduct(row.rawMetadataJson);
    counts[pid] = (counts[pid] || 0) + 1;
  }
  return counts;
}

export function listUserProjects({
  userId,
  view = 'all',
  folderId = null,
  includeDescendants = false,
  search = '',
  product = null,
  sort = DEFAULT_WORKSPACE_SORT,
  order = '',
  limit = null,
} = {}) {
  const { sqlite } = getDatabase();
  const isTrash = view === 'trash' ? 1 : 0;
  const resolvedProductFilter = typeof product === 'string' && product.trim()
    ? parseExplicitProductId(product)
    : null;
  if (typeof product === 'string' && product.trim() && !resolvedProductFilter) {
    throw new AppHttpError(400, 'Invalid product identifier.', 'INVALID_PRODUCT');
  }

  let query = `
    SELECT
      d.id,
      d.user_id AS userId,
      d.folder_id AS folderId,
      d.slug,
      d.title,
      d.status,
      d.schema_version AS schemaVersion,
      d.active_page_id AS activePageId,
      d.revision,
      d.thumbnail_path AS rawThumbnailPath,
      d.metadata_json AS rawMetadataJson,
      d.is_trashed AS isTrashed,
      d.trashed_at AS trashedAt,
      d.last_opened_at AS lastOpenedAt,
      d.created_at AS createdAt,
      d.updated_at AS updatedAt,
      f.name AS folderName,
      f.slug AS folderSlug,
      f.is_trashed AS folderIsTrashed,
      (SELECT p.name FROM pages p WHERE p.id = d.active_page_id AND p.document_id = d.id) AS activePageName,
      (SELECT COUNT(*) FROM pages p WHERE p.document_id = d.id) AS pageCount
    FROM documents d
    LEFT JOIN folders f ON f.id = d.folder_id AND f.user_id = d.user_id
    WHERE d.user_id = ? AND d.is_trashed = ?
  `;
  const params = [userId, isTrash];

  if (folderId) {
    if (includeDescendants) {
      const { rootFolder, folderIds, byId } = collectFolderSubtreeIds(sqlite, userId, folderId);
      if (!rootFolder || Boolean(rootFolder.isTrashed) !== Boolean(isTrash)) {
        return [];
      }
      const scopedFolderIds = folderIds.filter((fid) => Boolean(byId.get(fid)?.isTrashed) === Boolean(isTrash));
      if (scopedFolderIds.length === 0) return [];
      const placeholders = buildSqlPlaceholders(scopedFolderIds.length);
      query += ` AND d.folder_id IN (${placeholders})`;
      params.push(...scopedFolderIds);
    } else if (!isTrash) {
      query += ' AND d.folder_id = ?';
      params.push(folderId);
    } else {
      query += ' AND d.folder_id = ?';
      params.push(folderId);
    }
  }

  const rows = sqlite.prepare(query).all(...params);
  const q = String(search ?? '').trim().toLowerCase();

  let items = rows.map((row) => {
    const parsedMeta = parseJsonSafe(row.rawMetadataJson, {});
    const thumbMeta = extractThumbnailMeta(parsedMeta);
    const productFields = buildProductFields(parsedMeta);
    const trashed = Boolean(row.isTrashed);
    const folderTrashed = Boolean(row.folderIsTrashed);
    const workspaceHref = trashed
      ? (row.folderId && folderTrashed ? formatTrashFolderUrl(row.folderId) : '/files/trash')
      : formatProjectUrl(row.id);
    return {
      id: row.id,
      userId: row.userId,
      folderId: row.folderId,
      slug: row.slug,
      title: row.title,
      status: row.status,
      schemaVersion: row.schemaVersion,
      activePageId: row.activePageId,
      revision: Number(row.revision ?? 1),
      thumbnailUrl: formatThumbnailUrl(row.id, row.rawThumbnailPath, thumbMeta.updatedAt),
      thumbnailRevision: thumbMeta.revision,
      thumbnailUpdatedAt: thumbMeta.updatedAt,
      isTrashed: trashed,
      trashedAt: row.trashedAt ?? null,
      lastOpenedAt: row.lastOpenedAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      folderName: row.folderName || null,
      folderSlug: row.folderSlug || null,
      folderIsTrashed: folderTrashed,
      activePageName: row.activePageName || null,
      pageCount: Number(row.pageCount ?? 0),
      urlId: formatProjectUrlId(row.id),
      editorUrl: formatProjectUrl(row.id),
      workspaceHref,
      ...productFields,
    };
  });

  if (resolvedProductFilter) {
    items = items.filter((item) => item.product === resolvedProductFilter);
  }

  if (q) {
    items = items.filter((item) => (
      item.title.toLowerCase().includes(q)
      || (item.folderName && item.folderName.toLowerCase().includes(q))
      || (item.activePageName && item.activePageName.toLowerCase().includes(q))
    ));
  }

  if (view === 'recent') {
    items.sort((a, b) => {
      const openedA = parseValidTimestamp(a.lastOpenedAt);
      const openedB = parseValidTimestamp(b.lastOpenedAt);
      if (openedA !== null && openedB !== null) {
        if (openedB !== openedA) return openedB - openedA;
      } else if (openedA !== null) {
        return -1;
      } else if (openedB !== null) {
        return 1;
      }
      const updatedCmp = compareNullableTimestamps(a.updatedAt, b.updatedAt, 'desc', a, b);
      if (updatedCmp !== 0) return updatedCmp;
      return compareNullableTimestamps(a.createdAt, b.createdAt, 'desc', a, b);
    });
  } else if (view === 'trash') {
    items.sort((a, b) => (
      compareNullableTimestamps(
        a.trashedAt ?? a.updatedAt,
        b.trashedAt ?? b.updatedAt,
        'desc',
        a,
        b,
      )
    ));
  } else {
    const normalizedSort = normalizeWorkspaceSort(sort, order);
    items.sort((a, b) => {
      if (normalizedSort === 'name-desc') {
        return compareProjectTitles(b, a);
      }
      if (normalizedSort === 'created-desc') {
        return compareNullableTimestamps(a.createdAt, b.createdAt, 'desc', a, b);
      }
      if (normalizedSort === 'created-asc') {
        return compareNullableTimestamps(a.createdAt, b.createdAt, 'asc', a, b);
      }
      if (normalizedSort === 'updated-desc') {
        return compareNullableTimestamps(a.updatedAt, b.updatedAt, 'desc', a, b);
      }
      if (normalizedSort === 'updated-asc') {
        return compareNullableTimestamps(a.updatedAt, b.updatedAt, 'asc', a, b);
      }
      return compareProjectTitles(a, b);
    });
  }

  if (limit !== null && limit !== undefined) {
    const parsedLimit = Number(limit);
    if (Number.isInteger(parsedLimit) && parsedLimit > 0) {
      return items.slice(0, Math.min(50, parsedLimit));
    }
  }

  return items;
}

export function searchWorkspace({
  userId,
  view = 'all',
  folderId = null,
  search = '',
  product = null,
  sort = DEFAULT_WORKSPACE_SORT,
  order = '',
  limit = null,
} = {}) {
  const { sqlite } = getDatabase();
  const resolvedProduct = typeof product === 'string' && product.trim()
    ? parseExplicitProductId(product)
    : null;
  if (typeof product === 'string' && product.trim() && !resolvedProduct) {
    throw new AppHttpError(400, 'Invalid product identifier.', 'INVALID_PRODUCT');
  }
  const normalizedView = view === 'trash'
    ? 'trash'
    : view === 'recent'
      ? 'recent'
      : (view === 'folder' || folderId)
        ? 'folder'
        : 'all';
  const q = String(search ?? '').trim();
  const qLower = q.toLowerCase();

  let resolvedFolder = null;
  if (folderId) {
    resolvedFolder = getFolderByIdentifier(userId, folderId);
    if (!resolvedFolder) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }
    if (normalizedView === 'trash' && !resolvedFolder.isTrashed) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }
    if (normalizedView !== 'trash' && resolvedFolder.isTrashed) {
      throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
    }
  } else if (normalizedView === 'folder') {
    throw new AppHttpError(400, 'Folder identifier is required for folder scope.', 'INVALID_FOLDER_ID');
  }

  const projects = listUserProjects({
    userId,
    view: normalizedView === 'folder' ? 'all' : normalizedView,
    folderId: resolvedFolder ? resolvedFolder.id : null,
    includeDescendants: Boolean(resolvedFolder && (q.length > 0 || normalizedView === 'trash')),
    search: q,
    product: resolvedProduct,
    sort,
    order,
    limit,
  });

  let folders = [];
  if (q.length > 0 || normalizedView === 'trash') {
    const isTrashScope = normalizedView === 'trash';
    const allUserFolders = listUserFolders(userId, { includeTrashed: isTrashScope });
    const byId = new Map(allUserFolders.map((f) => [f.id, f]));

    let candidateFolders;
    if (resolvedFolder) {
      const { folderIds } = collectFolderSubtreeIds(sqlite, userId, resolvedFolder.id);
      const subtreeSet = new Set(folderIds);
      subtreeSet.delete(resolvedFolder.id);
      candidateFolders = allUserFolders.filter(
        (f) => subtreeSet.has(f.id) && Boolean(f.isTrashed) === isTrashScope,
      );
    } else if (isTrashScope) {
      candidateFolders = allUserFolders.filter((f) => f.isTrashed);
    } else {
      candidateFolders = allUserFolders.filter((f) => !f.isTrashed);
    }

    if (qLower) {
      candidateFolders = candidateFolders.filter((f) => {
        const parent = f.parentId ? byId.get(f.parentId) : null;
        return (
          f.name.toLowerCase().includes(qLower)
          || (parent && Boolean(parent.isTrashed) === isTrashScope && parent.name.toLowerCase().includes(qLower))
        );
      });
    } else if (isTrashScope && !resolvedFolder) {
      // Without a query in Trash, keep folder list concise at top-level trashed roots
      candidateFolders = candidateFolders.filter((f) => {
        const parent = f.parentId ? byId.get(f.parentId) : null;
        return !parent || !parent.isTrashed;
      });
    }

    if (isTrashScope) {
      candidateFolders.sort((a, b) => compareNullableTimestamps(a.trashedAt, b.trashedAt, 'desc', { title: a.name, id: a.id }, { title: b.name, id: b.id }));
    } else {
      candidateFolders.sort((a, b) => compareProjectTitles({ title: a.name, id: a.id }, { title: b.name, id: b.id }));
    }

    const parsedLimit = Number(limit);
    if (Number.isInteger(parsedLimit) && parsedLimit > 0) {
      candidateFolders = candidateFolders.slice(0, Math.min(50, parsedLimit));
    }

    folders = candidateFolders.map((f) => {
      const parent = f.parentId ? byId.get(f.parentId) : null;
      const parentName = parent && Boolean(parent.isTrashed) === isTrashScope ? parent.name : null;
      const href = isTrashScope ? formatTrashFolderUrl(f.id) : (f.canonicalUrl || formatFolderUrl(f.id));
      return {
        ...f,
        parentName,
        href,
        workspaceHref: href,
      };
    });
  }

  return {
    scope: {
      view: normalizedView,
      folderId: resolvedFolder ? resolvedFolder.id : null,
      folderName: resolvedFolder ? resolvedFolder.name : null,
      product: resolvedProduct,
    },
    folders,
    projects,
  };
}

const PROJECT_SELECT_SQL = `
  SELECT
    d.*,
    f.name AS folderName,
    f.slug AS folderSlug,
    (SELECT p.name FROM pages p WHERE p.id = d.active_page_id AND p.document_id = d.id) AS activePageName
  FROM documents d
  LEFT JOIN folders f ON f.id = d.folder_id AND f.user_id = d.user_id
`;

function resolveRawDocumentByIdentifier(sqlite, userId, identifier, selectPrefix) {
  if (!userId || !identifier) return null;
  const key = String(identifier).trim();
  if (!key) return null;

  if (key.startsWith(PROJECT_URL_PREFIX)) {
    if (!isValidProjectUrlIdentifier(key)) return null;
    const dbId = toProjectDatabaseId(key);
    return dbId ? sqlite.prepare(`${selectPrefix} WHERE d.user_id = ? AND d.id = ?`).get(userId, String(dbId)) : null;
  }

  if (isValidUuid(key)) {
    const dbId = `${PROJECT_DB_PREFIX}${key.toLowerCase()}`;
    const byUuid = sqlite.prepare(`${selectPrefix} WHERE d.user_id = ? AND d.id = ?`).get(userId, dbId);
    if (byUuid) return byUuid;
  }

  const byId = sqlite.prepare(`${selectPrefix} WHERE d.user_id = ? AND d.id = ?`).get(userId, key);
  if (byId) return byId;

  return sqlite.prepare(`${selectPrefix} WHERE d.user_id = ? AND d.slug = ?`).get(userId, key);
}

export function getProjectById(userId, id, { includeShare = false } = {}) {
  if (!userId || !id) return null;
  const { sqlite } = getDatabase();
  const row = sqlite
    .prepare(`${PROJECT_SELECT_SQL} WHERE d.user_id = ? AND d.id = ?`)
    .get(userId, String(id));
  return row ? formatProjectSummary(row, { includeShare }) : null;
}

export function getProjectByCanonicalUuid(userId, uuid, { includeShare = false } = {}) {
  if (!userId || !isValidUuid(uuid)) return null;
  const dbId = `${PROJECT_DB_PREFIX}${String(uuid).trim().toLowerCase()}`;
  return getProjectById(userId, dbId, { includeShare });
}

export function getProjectByIdentifier(userId, identifier, { includeShare = false } = {}) {
  const { sqlite } = getDatabase();
  const row = resolveRawDocumentByIdentifier(sqlite, userId, identifier, PROJECT_SELECT_SQL);
  return row ? formatProjectSummary(row, { includeShare }) : null;
}

export function getProjectBySlug(userId, slug) {
  return getProjectByIdentifier(userId, slug);
}

export function createProject({
  userId,
  title = 'Untitled',
  folderId = null,
  template = 'blank',
  product = DEFAULT_PRODUCT_ID,
  idempotencyKey = '',
} = {}) {
  const rawProduct = product === undefined || product === null || String(product).trim() === ''
    ? DEFAULT_PRODUCT_ID
    : String(product).trim();
  const resolvedProduct = parseExplicitProductId(rawProduct);
  if (!resolvedProduct) {
    throw new AppHttpError(400, 'Invalid product identifier.', 'INVALID_PRODUCT');
  }
  const productMeta = getProductById(resolvedProduct);
  if (!productMeta || !productMeta.isAvailable) {
    throw new AppHttpError(
      400,
      `${productMeta ? productMeta.name : 'This product'} is coming soon and cannot create projects yet.`,
      'PRODUCT_NOT_AVAILABLE',
    );
  }

  const { sqlite } = getDatabase();
  const now = Date.now();
  pruneIdempotencyCache(now);

  const cleanKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim().slice(0, 120) : '';
  if (cleanKey) {
    const cacheKey = `${userId}:${cleanKey}`;
    const cached = recentCreateKeys.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      const existing = getProjectById(userId, cached.id);
      if (existing && !existing.isTrashed) {
        return existing;
      }
    }
  }

  let safeFolderId = null;
  let folderName = 'All Files';
  if (folderId) {
    const folder = getFolderById(userId, folderId);
    if (!folder) {
      throw new AppHttpError(404, 'Selected folder was not found.', 'FOLDER_NOT_FOUND');
    }
    if (folder.isTrashed) {
      throw new AppHttpError(409, 'Cannot create a project inside a trashed folder.', 'FOLDER_TRASHED');
    }
    safeFolderId = folder.id;
    folderName = folder.name;
  }

  const cleanTitle = sanitizeProjectTitle(title, 'Untitled');
  const docId = generateEntityId('doc');
  // Use the permanent, title-independent document ID as slug for all new projects
  const slug = docId;

  const engine = createDocumentEngine();
  let engineDoc;
  if (template === 'showcase') {
    const sourceEngine = createDocumentEngine();
    const rawDoc = createInitialDocument(sourceEngine);
    sourceEngine.renameDocument(rawDoc.id, cleanTitle);
    const serialized = JSON.parse(sourceEngine.serializeDocument(rawDoc.id));

    const pageIdMap = new Map();
    const nodeIdMap = new Map();
    for (const p of serialized.pages) {
      pageIdMap.set(p.id, generateEntityId('page'));
    }
    for (const n of serialized.nodes) {
      nodeIdMap.set(n.id, generateId('node'));
    }

    serialized.document.id = docId;
    serialized.document.name = cleanTitle;
    serialized.document.metadata = {
      ...(serialized.document.metadata || {}),
      folder: folderName,
    };
    serialized.document.pageIds = serialized.document.pageIds.map((pid) => pageIdMap.get(pid) || pid);
    serialized.document.activePageId = pageIdMap.get(serialized.document.activePageId) || serialized.document.pageIds[0] || null;

    serialized.pages = serialized.pages.map((p) => ({
      ...p,
      id: pageIdMap.get(p.id) || p.id,
      documentId: docId,
      rootNodeIds: Array.isArray(p.rootNodeIds) ? p.rootNodeIds.map((nid) => nodeIdMap.get(nid) || nid) : [],
    }));

    serialized.nodes = serialized.nodes.map((n) => ({
      ...n,
      id: nodeIdMap.get(n.id) || n.id,
      documentId: docId,
      pageId: pageIdMap.get(n.pageId) || n.pageId,
      parentId: n.parentId ? (nodeIdMap.get(n.parentId) ?? null) : null,
      childIds: Array.isArray(n.childIds) ? n.childIds.map((cid) => nodeIdMap.get(cid)).filter(Boolean) : [],
    }));

    engine.deserializeDocument(serialized);
    engineDoc = engine.getDocument(docId);
  } else {
    engineDoc = createEmptyDocument(engine, {
      id: docId,
      pageId: generateEntityId('page'),
      name: cleanTitle,
      folder: folderName,
    });
  }

  const pageInserts = engineDoc.pageIds.map((pid, idx) => {
    const p = engine.getPage(pid);
    return {
      id: pid,
      documentId: engineDoc.id,
      name: p.name,
      sortOrder: idx,
      backgroundColor: p.backgroundColor || '#3A3A3A',
      nodesJson: engine.exportPageNodesJson(pid),
      metadataJson: JSON.stringify(p.metadata || {}),
    };
  });

  const tx = sqlite.transaction(() => {
    sqlite
      .prepare(
        `INSERT INTO documents (
          id, user_id, folder_id, slug, title, status, schema_version,
          active_page_id, metadata_json, revision, thumbnail_path,
          is_trashed, trashed_at, last_opened_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, 1, NULL, 0, NULL, ?, ?, ?)`,
      )
      .run(
        engineDoc.id,
        userId,
        safeFolderId,
        slug,
        cleanTitle,
        DOCUMENT_SCHEMA_VERSION,
        engineDoc.activePageId,
        JSON.stringify({
          ...(engineDoc.metadata && typeof engineDoc.metadata === 'object' ? engineDoc.metadata : { folder: folderName }),
          product: resolvedProduct,
        }),
        now,
        now,
        now,
      );

    const insertPage = sqlite.prepare(
      `INSERT INTO pages (
        id, document_id, name, sort_order, background_color, nodes_json, metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const p of pageInserts) {
      insertPage.run(
        p.id,
        engineDoc.id,
        p.name,
        p.sortOrder,
        p.backgroundColor,
        p.nodesJson,
        p.metadataJson,
        now,
        now,
      );
    }
  });

  tx.immediate();

  if (cleanKey) {
    recentCreateKeys.set(`${userId}:${cleanKey}`, {
      id: engineDoc.id,
      slug,
      expiresAt: now + 15_000,
    });
  }

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'project_created',
    details: { documentId: engineDoc.id, slug, folderId: safeFolderId, product: resolvedProduct },
  });

  return getProjectById(userId, engineDoc.id);
}

export function buildEditorPayloadForProject(project, pageRows) {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({
    id: project.id,
    name: project.title,
    metadata: {
      ...project.metadata,
      folder: project.folderName || 'Drafts',
    },
  });

  let createdPages = [];
  if (!pageRows || pageRows.length === 0) {
    const fallbackPage = engine.createPage(doc.id, {
      id: generateEntityId('page'),
      name: 'Page 1',
      backgroundColor: '#3A3A3A',
      setActive: true,
    });
    createdPages = [fallbackPage];
  } else {
    for (let i = 0; i < pageRows.length; i += 1) {
      const row = pageRows[i];
      const page = engine.createPage(doc.id, {
        id: row.id,
        name: row.name,
        backgroundColor: row.backgroundColor || '#3A3A3A',
        metadata: parseJsonSafe(row.metadataJson, {}),
        setActive: project.activePageId ? row.id === project.activePageId : i === 0,
      });
      engine.importPageNodesJson(page.id, row.nodesJson || '[]');
      createdPages.push(engine.getPage(page.id));
    }

    const updatedDoc = engine.getDocument(doc.id);
    if (!updatedDoc.activePageId && createdPages.length > 0) {
      engine.setActivePage(doc.id, createdPages[0].id);
    }
  }

  const finalDoc = engine.getDocument(doc.id);
  const pages = finalDoc.pageIds
    .map((pid) => engine.getPage(pid))
    .filter(Boolean)
    .map((page) => ({
      id: page.id,
      name: page.name,
      backgroundColor: page.backgroundColor,
    }));

  const activePageId = finalDoc.activePageId;
  const serializedDocumentJson = engine.serializeDocument(finalDoc.id).replace(/</g, '\\u003c');

  return {
    engine,
    doc: finalDoc,
    pages,
    activePageId,
    serializedDocumentJson,
  };
}

export function getProjectForEditor({
  userId,
  slug,
  id,
  existingProject = null,
  includeShare = false,
} = {}) {
  const project = (existingProject && existingProject.userId === userId)
    ? existingProject
    : getProjectByIdentifier(userId, id || slug, { includeShare });
  if (!project) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (project.isTrashed) {
    throw new AppHttpError(
      409,
      'This project is in Trash. Restore it before opening in the editor.',
      'PROJECT_TRASHED',
      { slug: project.slug, title: project.title },
    );
  }

  const { sqlite } = getDatabase();
  let ownerShareConfig = null;
  if (includeShare) {
    if (Object.prototype.hasOwnProperty.call(project, '_ownerShareConfig')) {
      ownerShareConfig = project._ownerShareConfig ?? null;
    } else {
      const metaRow = sqlite
        .prepare('SELECT metadata_json AS metadataJson FROM documents WHERE id = ? AND user_id = ?')
        .get(project.id, userId);
      ownerShareConfig = metaRow ? (parseJsonSafe(metaRow.metadataJson, {})._share ?? null) : null;
    }
  }

  const pageRows = sqlite
    .prepare(
      `SELECT
        id,
        document_id AS documentId,
        name,
        sort_order AS sortOrder,
        background_color AS backgroundColor,
        nodes_json AS nodesJson,
        metadata_json AS metadataJson,
        created_at AS createdAt,
        updated_at AS updatedAt
       FROM pages
       WHERE document_id = ?
       ORDER BY sort_order ASC, created_at ASC`,
    )
    .all(project.id);

  const built = buildEditorPayloadForProject(project, pageRows);
  const now = Date.now();
  const hasPersistedPages = pageRows.length > 0;
  const fallbackPage = !hasPersistedPages && built.activePageId
    ? built.pages.find((p) => p.id === built.activePageId) || built.pages[0] || null
    : null;

  const persistTx = sqlite.transaction(() => {
    if (fallbackPage) {
      sqlite
        .prepare(
          `INSERT INTO pages (
            id, document_id, name, sort_order, background_color, nodes_json, metadata_json, created_at, updated_at
          ) VALUES (?, ?, ?, 0, ?, '[]', '{}', ?, ?)`,
        )
        .run(
          fallbackPage.id,
          project.id,
          String(fallbackPage.name || 'Page 1').slice(0, 100),
          /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(String(fallbackPage.backgroundColor || ''))
            ? String(fallbackPage.backgroundColor).toUpperCase()
            : '#3A3A3A',
          now,
          now,
        );
    }

    if (built.activePageId && project.activePageId !== built.activePageId) {
      sqlite
        .prepare('UPDATE documents SET active_page_id = ?, last_opened_at = ? WHERE id = ? AND user_id = ?')
        .run(built.activePageId, now, project.id, userId);
      project.activePageId = built.activePageId;
      project.activePageName = built.pages.find((p) => p.id === built.activePageId)?.name || project.activePageName || null;
    } else {
      sqlite
        .prepare('UPDATE documents SET last_opened_at = ? WHERE id = ? AND user_id = ?')
        .run(now, project.id, userId);
    }
  });
  persistTx.immediate();

  return {
    project,
    ...built,
    ...(includeShare ? { ownerShareConfig } : {}),
  };
}

export function saveProjectDocument({
  userId,
  slug,
  id,
  expectedRevision,
  snapshot,
  onPersistenceStats = null,
} = {}) {
  const numericRevision = Number(expectedRevision);
  if (!Number.isInteger(numericRevision) || numericRevision < 1) {
    throw new AppHttpError(400, 'A valid expectedRevision integer is required.', 'INVALID_REVISION');
  }

  const check = validateSerializedDocument(snapshot);
  if (!check.valid || !check.snapshot) {
    throw new AppHttpError(
      400,
      `Invalid document payload: ${check.errors.join(' ')}`,
      'INVALID_DOCUMENT_SNAPSHOT',
      { errors: check.errors },
    );
  }

  const validated = check.snapshot;
  if (!Array.isArray(validated.pages) || validated.pages.length === 0) {
    throw new AppHttpError(400, 'Document must contain at least one page.', 'EMPTY_DOCUMENT_PAGES');
  }

  // Build normalized in-memory store to export canonical page node lists cleanly
  const tempEngine = createDocumentEngine();
  tempEngine.deserializeDocument(validated);
  const incomingDoc = validated.document;

  const { sqlite } = getDatabase();
  const now = Date.now();
  let result = null;
  let persistenceStats = null;

  const tx = sqlite.transaction(() => {
    // Stage 16.3 Phase B: single ownership-scoped document lookup inside tx.immediate()
    const docRow = resolveRawDocumentByIdentifier(sqlite, userId, id || slug, 'SELECT d.* FROM documents d');
    if (!docRow) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }
    if (docRow.is_trashed) {
      throw new AppHttpError(409, 'Cannot save changes to a trashed project.', 'PROJECT_TRASHED');
    }
    if (incomingDoc.id !== docRow.id) {
      throw new AppHttpError(400, 'Snapshot document ID does not match target project.', 'DOCUMENT_ID_MISMATCH');
    }
    if (Number(docRow.revision) !== numericRevision) {
      throw new AppHttpError(
        409,
        'Project has been modified in another tab or session. Reload to get the latest revision.',
        'REVISION_CONFLICT',
        {
          expectedRevision: numericRevision,
          serverRevision: Number(docRow.revision),
          updatedAt: docRow.updated_at,
        },
      );
    }

    const nextRevision = Number(docRow.revision) + 1;
    // Stage 12.1: content autosave must NEVER overwrite DB title or folder metadata
    // changed concurrently by metadata mutations (renameProject / moveProject).
    const currentTitle = docRow.title;
    const nextActivePageId = incomingDoc.activePageId && validated.pages.some((p) => p.id === incomingDoc.activePageId)
      ? incomingDoc.activePageId
      : validated.pages[0].id;
    const existingMetaObj = parseJsonSafe(docRow.metadata_json, {});
    const incomingMetaObj = incomingDoc.metadata && typeof incomingDoc.metadata === 'object' && !Array.isArray(incomingDoc.metadata)
      ? incomingDoc.metadata
      : {};
    const mergedMetaObj = { ...incomingMetaObj };
    if (existingMetaObj && typeof existingMetaObj === 'object') {
      if ('folder' in existingMetaObj) {
        mergedMetaObj.folder = existingMetaObj.folder;
      }
      if ('_thumbnail' in existingMetaObj) {
        mergedMetaObj._thumbnail = existingMetaObj._thumbnail;
      }
      if ('_share' in existingMetaObj) {
        mergedMetaObj._share = existingMetaObj._share;
      }
    }
    // Preserve product identity strictly on the server so autosave cannot spoof/clear it.
    mergedMetaObj.product = resolveProjectProduct(existingMetaObj);
    const nextMetaJson = JSON.stringify(mergedMetaObj);

    const existingPages = sqlite
      .prepare(
        `SELECT
          id,
          name,
          sort_order AS sortOrder,
          background_color AS backgroundColor,
          nodes_json AS nodesJson,
          metadata_json AS metadataJson,
          created_at AS createdAt
         FROM pages
         WHERE document_id = ?`,
      )
      .all(docRow.id);
    const existingPagesById = new Map(existingPages.map((p) => [p.id, p]));

    const rawPageOrder = Array.isArray(incomingDoc.pageIds) && incomingDoc.pageIds.length > 0
      ? incomingDoc.pageIds
      : validated.pages.map((p) => p.id);
    const pagesById = new Map(validated.pages.map((p) => [p.id, p]));

    // Deduplicate ordered page IDs while preserving incoming order
    const seenPageIds = new Set();
    const pageOrder = [];
    for (const pageId of rawPageOrder) {
      if (!pagesById.has(pageId) || seenPageIds.has(pageId)) continue;
      seenPageIds.add(pageId);
      pageOrder.push(pageId);
    }

    // Batched ownership check ONLY for genuinely new page IDs not already owned by this document.
    const newPageIds = pageOrder.filter((pid) => !existingPagesById.has(pid));
    if (newPageIds.length > 0) {
      const placeholders = buildSqlPlaceholders(newPageIds.length);
      const conflicts = sqlite
        .prepare(`SELECT id, document_id AS documentId FROM pages WHERE id IN (${placeholders}) AND document_id != ?`)
        .all(...newPageIds, docRow.id);
      if (conflicts.length > 0) {
        throw new AppHttpError(
          409,
          'One or more page IDs belong to another document.',
          'PAGE_ID_CONFLICT',
          { pageId: conflicts[0].id },
        );
      }
    }

    sqlite
      .prepare(
        `UPDATE documents
         SET schema_version = ?,
             active_page_id = ?,
             metadata_json = ?,
             revision = ?,
             updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(
        DOCUMENT_SCHEMA_VERSION,
        nextActivePageId,
        nextMetaJson,
        nextRevision,
        now,
        docRow.id,
        userId,
      );

    // Server-side canonical dirty-page diff: never trusts client dirty flags.
    const removedPageIds = existingPages
      .map((p) => p.id)
      .filter((pid) => !seenPageIds.has(pid));

    let insertedCount = 0;
    let updatedFullCount = 0;
    let updatedMetaCount = 0;
    let unchangedCount = 0;

    if (removedPageIds.length > 0) {
      const delPlaceholders = buildSqlPlaceholders(removedPageIds.length);
      sqlite
        .prepare(`DELETE FROM pages WHERE document_id = ? AND id IN (${delPlaceholders})`)
        .run(docRow.id, ...removedPageIds);
    }

    let insertPageStmt = null;
    let updatePageFullStmt = null;
    let updatePageMetaStmt = null;
    const hexColorRe = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

    for (let sortIndex = 0; sortIndex < pageOrder.length; sortIndex += 1) {
      const pageId = pageOrder[sortIndex];
      const page = pagesById.get(pageId);
      const safeName = String(page.name || `Page ${sortIndex + 1}`).slice(0, 100);
      const safeBg = hexColorRe.test(String(page.backgroundColor || ''))
        ? String(page.backgroundColor).toUpperCase()
        : '#3A3A3A';
      const safePageMeta = page.metadata && typeof page.metadata === 'object' && !Array.isArray(page.metadata)
        ? page.metadata
        : {};
      const nextPageMetaJson = JSON.stringify(safePageMeta);
      const nextNodesJson = tempEngine.exportPageNodesJson(page.id);
      const existingPage = existingPagesById.get(page.id);

      if (!existingPage) {
        if (!insertPageStmt) {
          insertPageStmt = sqlite.prepare(
            `INSERT INTO pages (
              id, document_id, name, sort_order, background_color, nodes_json, metadata_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          );
        }
        const rawCreatedAt = Number(page.createdAt);
        const safeCreatedAt = Number.isFinite(rawCreatedAt) && rawCreatedAt > 0
          ? Math.floor(rawCreatedAt)
          : now;
        insertPageStmt.run(
          page.id,
          docRow.id,
          safeName,
          sortIndex,
          safeBg,
          nextNodesJson,
          nextPageMetaJson,
          safeCreatedAt,
          now,
        );
        insertedCount += 1;
        continue;
      }

      const nodesChanged = String(existingPage.nodesJson) !== nextNodesJson;
      const metaChanged = (
        String(existingPage.name) !== safeName
        || Number(existingPage.sortOrder) !== sortIndex
        || String(existingPage.backgroundColor) !== safeBg
        || String(existingPage.metadataJson) !== nextPageMetaJson
      );

      if (!nodesChanged && !metaChanged) {
        unchangedCount += 1;
        continue;
      }

      if (nodesChanged) {
        if (!updatePageFullStmt) {
          updatePageFullStmt = sqlite.prepare(
            `UPDATE pages
             SET name = ?,
                 sort_order = ?,
                 background_color = ?,
                 nodes_json = ?,
                 metadata_json = ?,
                 updated_at = ?
             WHERE id = ? AND document_id = ?`,
          );
        }
        updatePageFullStmt.run(
          safeName,
          sortIndex,
          safeBg,
          nextNodesJson,
          nextPageMetaJson,
          now,
          page.id,
          docRow.id,
        );
        updatedFullCount += 1;
      } else {
        if (!updatePageMetaStmt) {
          updatePageMetaStmt = sqlite.prepare(
            `UPDATE pages
             SET name = ?,
                 sort_order = ?,
                 background_color = ?,
                 metadata_json = ?,
                 updated_at = ?
             WHERE id = ? AND document_id = ?`,
          );
        }
        updatePageMetaStmt.run(
          safeName,
          sortIndex,
          safeBg,
          nextPageMetaJson,
          now,
          page.id,
          docRow.id,
        );
        updatedMetaCount += 1;
      }
    }

    persistenceStats = {
      inserted: insertedCount,
      updatedFull: updatedFullCount,
      updatedMeta: updatedMetaCount,
      deleted: removedPageIds.length,
      unchanged: unchangedCount,
      totalPages: pageOrder.length,
    };

    result = {
      id: docRow.id,
      urlId: formatProjectUrlId(docRow.id),
      slug: docRow.slug,
      editorUrl: formatProjectUrl(docRow.id),
      title: currentTitle,
      status: docRow.status,
      revision: nextRevision,
      updatedAt: now,
    };
  });

  tx.immediate();
  if (typeof onPersistenceStats === 'function' && persistenceStats) {
    onPersistenceStats(persistenceStats);
  }
  return result;
}

export function renameProject({ userId, slug, id, title } = {}) {
  const cleanTitle = sanitizeProjectTitle(title, '');
  if (!cleanTitle) {
    throw new AppHttpError(400, 'Project title is required.', 'INVALID_PROJECT_TITLE');
  }

  const { sqlite } = getDatabase();
  const now = Date.now();
  let projectId = null;
  let projectSlug = null;
  let previousTitle = null;

  const tx = sqlite.transaction(() => {
    const project = getProjectByIdentifier(userId, id || slug);
    if (!project) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }
    if (project.isTrashed) {
      throw new AppHttpError(409, 'Restore this project from Trash before renaming it.', 'PROJECT_TRASHED');
    }
    projectId = project.id;
    projectSlug = project.slug;
    previousTitle = project.title;
    // Stage 12.1: metadata mutation must NOT increment content revision
    sqlite
      .prepare(
        `UPDATE documents
         SET title = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(cleanTitle, now, project.id, userId);
  });
  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'project_renamed',
    details: {
      documentId: projectId,
      slug: projectSlug,
      previousTitle,
      title: cleanTitle,
      changed: previousTitle !== cleanTitle,
    },
  });

  return getProjectById(userId, projectId);
}

/**
 * Atomically moves one or more non-trashed projects owned by `userId` into a destination folder
 * (or workspace root when `folderId` is null/empty). Preserves project IDs, slugs, page IDs,
 * asset references, revision counters, and `last_opened_at`.
 * Rejects the entire transaction if any project or destination folder fails validation.
 */
export function moveProjectsBatch({ userId, projectIds = [], folderId = null } = {}) {
  if (!Array.isArray(projectIds) || projectIds.length === 0) {
    throw new AppHttpError(400, 'Select at least one project to move.', 'EMPTY_PROJECT_IDS');
  }
  const uniqueIds = [];
  const seen = new Set();
  for (const raw of projectIds) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      uniqueIds.push(clean);
    }
  }
  if (uniqueIds.length === 0) {
    throw new AppHttpError(400, 'Select at least one valid project to move.', 'EMPTY_PROJECT_IDS');
  }
  if (uniqueIds.length > 100) {
    throw new AppHttpError(400, 'Cannot move more than 100 projects at once.', 'TOO_MANY_PROJECTS');
  }

  const cleanFolderId = folderId === null || folderId === undefined || String(folderId).trim() === ''
    ? null
    : String(folderId).trim();

  const { sqlite } = getDatabase();
  const now = Date.now();
  let safeFolderId = null;
  let folderName = 'All Files';
  const movedIds = [];
  const skippedIds = [];
  const resolvedDocIds = [];

  const tx = sqlite.transaction(() => {
    if (cleanFolderId !== null) {
      const folder = getFolderById(userId, cleanFolderId);
      if (!folder) {
        throw new AppHttpError(404, 'Destination folder not found.', 'FOLDER_NOT_FOUND');
      }
      if (folder.isTrashed) {
        throw new AppHttpError(409, 'Cannot move projects into a trashed folder.', 'FOLDER_TRASHED');
      }
      safeFolderId = folder.id;
      folderName = folder.name;
    }

    const targets = [];
    const seenDocIds = new Set();
    for (const candidate of uniqueIds) {
      const project = getProjectByIdentifier(userId, candidate);
      if (!project) {
        throw new AppHttpError(404, 'One or more projects were not found.', 'PROJECT_NOT_FOUND');
      }
      if (project.isTrashed) {
        throw new AppHttpError(409, 'Restore trashed projects before moving them.', 'PROJECT_TRASHED');
      }
      if (seenDocIds.has(project.id)) continue;
      seenDocIds.add(project.id);
      targets.push(project);
    }

    const updateStmt = sqlite.prepare(
      `UPDATE documents
       SET folder_id = ?, metadata_json = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    );

    for (const project of targets) {
      resolvedDocIds.push(project.id);
      const currentFolderId = project.folderId || null;
      if (currentFolderId === safeFolderId) {
        skippedIds.push(project.id);
        continue;
      }
      const rawMetaRow = sqlite.prepare('SELECT metadata_json AS metadataJson FROM documents WHERE id = ? AND user_id = ?').get(project.id, userId);
      const nextMeta = { ...parseJsonSafe(rawMetaRow?.metadataJson, {}), folder: folderName };
      updateStmt.run(safeFolderId, JSON.stringify(nextMeta), now, project.id, userId);
      movedIds.push(project.id);
    }
  });

  tx.immediate();

  if (movedIds.length > 0) {
    recordAuditLog({
      actorUserId: userId,
      targetUserId: userId,
      action: 'projects_moved',
      details: {
        folderId: safeFolderId,
        movedCount: movedIds.length,
        skippedCount: skippedIds.length,
      },
    });
  }

  const projects = resolvedDocIds.map((pid) => getProjectById(userId, pid)).filter(Boolean);
  const { sidebarFolders, folderCounts } = buildSidebarFolderSummaryList(userId);

  return {
    folderId: safeFolderId,
    folderName,
    folderUrl: safeFolderId ? formatFolderUrl(safeFolderId) : '/files',
    movedIds,
    skippedIds,
    movedCount: movedIds.length,
    skippedCount: skippedIds.length,
    projects,
    folderCounts,
    sidebarFolders,
  };
}

export function moveProject({ userId, slug, id, folderId = null } = {}) {
  const { sqlite } = getDatabase();
  const now = Date.now();
  let projectId = null;
  let projectSlug = null;
  let previousFolderId = null;
  let nextFolderId = null;
  let nextFolderName = 'All Files';

  const tx = sqlite.transaction(() => {
    const project = getProjectByIdentifier(userId, id || slug);
    if (!project) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }
    if (project.isTrashed) {
      throw new AppHttpError(409, 'Restore this project from Trash before moving it.', 'PROJECT_TRASHED');
    }
    previousFolderId = project.folderId ?? null;

    let safeFolderId = null;
    let folderName = 'All Files';
    if (folderId) {
      const folder = getFolderById(userId, folderId);
      if (!folder) {
        throw new AppHttpError(404, 'Destination folder not found.', 'FOLDER_NOT_FOUND');
      }
      if (folder.isTrashed) {
        throw new AppHttpError(409, 'Cannot move a project into a trashed folder.', 'FOLDER_TRASHED');
      }
      safeFolderId = folder.id;
      folderName = folder.name;
    }

    projectId = project.id;
    projectSlug = project.slug;
    nextFolderId = safeFolderId;
    nextFolderName = folderName;
    const rawMetaRow = sqlite.prepare('SELECT metadata_json AS metadataJson FROM documents WHERE id = ? AND user_id = ?').get(project.id, userId);
    const nextMeta = { ...parseJsonSafe(rawMetaRow?.metadataJson, {}), folder: folderName };
    // Stage 12.1: metadata mutation must NOT increment content revision
    sqlite
      .prepare(
        `UPDATE documents
         SET folder_id = ?, metadata_json = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(safeFolderId, JSON.stringify(nextMeta), now, project.id, userId);
  });
  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'project_moved',
    details: {
      documentId: projectId,
      slug: projectSlug,
      previousFolderId,
      folderId: nextFolderId,
      folderName: nextFolderName,
      changed: previousFolderId !== nextFolderId,
    },
  });

  return getProjectById(userId, projectId);
}

export function duplicateProject({ userId, slug, id } = {}) {
  const project = getProjectByIdentifier(userId, id || slug);
  if (!project) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (project.isTrashed) {
    throw new AppHttpError(409, 'Restore this project from Trash before duplicating it.', 'PROJECT_TRASHED');
  }

  const { sqlite } = getDatabase();
  const now = Date.now();
  const newTitle = sanitizeProjectTitle(`${project.title} (Copy)`);
  let newDocId = null;

  const tx = sqlite.transaction(() => {
    const sourceDoc = sqlite
      .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ? AND is_trashed = 0')
      .get(project.id, userId);
    if (!sourceDoc) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }

    newDocId = cloneProjectRecord(sqlite, {
      userId,
      sourceDoc,
      targetFolderId: sourceDoc.folder_id ?? null,
      title: newTitle,
      lastOpenedAt: null,
      now,
    });
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'project_duplicated',
    details: { sourceDocumentId: project.id, newDocumentId: newDocId, slug: newDocId },
  });

  return getProjectById(userId, newDocId);
}

function normalizeBatchIds(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of rawList) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function duplicateFolderSubtreeTx(sqlite, { userId, folderId, now }) {
  const { rootFolder, folderIds, byId } = collectFolderSubtreeIds(sqlite, userId, folderId);
  if (!rootFolder) {
    throw new AppHttpError(404, 'Folder not found.', 'FOLDER_NOT_FOUND');
  }
  if (rootFolder.isTrashed) {
    throw new AppHttpError(409, 'Restore this folder from Trash before duplicating it.', 'FOLDER_TRASHED');
  }

  const activeFolderIds = folderIds.filter((fid) => !byId.get(fid)?.isTrashed);
  const idMap = new Map();
  let rootNewFolderId = null;

  for (const oldId of activeFolderIds) {
    const src = byId.get(oldId);
    const newId = generateEntityId('fld');
    idMap.set(oldId, newId);
    const isRoot = oldId === rootFolder.id;
    const newParentId = isRoot
      ? (rootFolder.parentId ?? null)
      : (idMap.get(src.parentId) ?? rootFolder.parentId ?? null);
    const newName = isRoot
      ? sanitizeFolderName(`${src.name} (Copy)`, 'New Folder (Copy)')
      : src.name;
    const newSlug = allocateUniqueFolderSlug(sqlite, userId, newName);

    sqlite
      .prepare(
        `INSERT INTO folders (id, user_id, parent_id, name, slug, is_trashed, trashed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
      )
      .run(newId, userId, newParentId, newName, newSlug, now, now);

    if (isRoot) rootNewFolderId = newId;
  }

  for (const oldId of activeFolderIds) {
    const targetFolderId = idMap.get(oldId);
    const docsInFolder = sqlite
      .prepare('SELECT id FROM documents WHERE user_id = ? AND folder_id = ? AND is_trashed = 0')
      .all(userId, oldId);
    for (const docRow of docsInFolder) {
      cloneProjectRowIntoFolder(sqlite, {
        userId,
        sourceProjectId: docRow.id,
        targetFolderId,
        now,
      });
    }
  }

  return rootNewFolderId;
}

export function duplicateProjectsBatch({ userId, projectIds = [], folderIds = [] } = {}) {
  const uniqueProjectIds = normalizeBatchIds(projectIds);
  const uniqueFolderIds = normalizeBatchIds(folderIds);
  const totalRequested = uniqueProjectIds.length + uniqueFolderIds.length;
  if (totalRequested === 0) {
    throw new AppHttpError(400, 'Select at least one file to duplicate.', 'EMPTY_BATCH_IDS');
  }
  if (totalRequested > 100) {
    throw new AppHttpError(400, 'Cannot duplicate more than 100 items at once.', 'TOO_MANY_ITEMS');
  }

  const { sqlite } = getDatabase();
  const now = Date.now();
  const createdProjectIds = [];
  const createdFolderIds = [];

  const tx = sqlite.transaction(() => {
    const sourceDocs = [];
    const seenDocIds = new Set();
    for (const candidate of uniqueProjectIds) {
      const project = getProjectByIdentifier(userId, candidate);
      if (!project) {
        throw new AppHttpError(404, 'One or more projects were not found.', 'PROJECT_NOT_FOUND');
      }
      if (project.isTrashed) {
        throw new AppHttpError(409, 'Restore trashed projects before duplicating them.', 'PROJECT_TRASHED');
      }
      if (seenDocIds.has(project.id)) continue;
      seenDocIds.add(project.id);
      const sourceDoc = sqlite
        .prepare('SELECT * FROM documents WHERE id = ? AND user_id = ? AND is_trashed = 0')
        .get(project.id, userId);
      if (!sourceDoc) {
        throw new AppHttpError(404, 'One or more projects were not found.', 'PROJECT_NOT_FOUND');
      }
      sourceDocs.push(sourceDoc);
    }

    const validFolders = [];
    const seenFolders = new Set();
    for (const candidate of uniqueFolderIds) {
      const folder = getFolderByIdentifier(userId, candidate);
      if (!folder) {
        throw new AppHttpError(404, 'One or more folders were not found.', 'FOLDER_NOT_FOUND');
      }
      if (folder.isTrashed) {
        throw new AppHttpError(409, 'Restore trashed folders before duplicating them.', 'FOLDER_TRASHED');
      }
      if (seenFolders.has(folder.id)) continue;
      seenFolders.add(folder.id);
      validFolders.push(folder.id);
    }

    for (const fid of validFolders) {
      const createdFolderId = duplicateFolderSubtreeTx(sqlite, { userId, folderId: fid, now });
      if (createdFolderId) createdFolderIds.push(createdFolderId);
    }

    for (const sourceDoc of sourceDocs) {
      const newDocId = cloneProjectRecord(sqlite, {
        userId,
        sourceDoc,
        targetFolderId: sourceDoc.folder_id ?? null,
        title: sanitizeProjectTitle(`${sourceDoc.title} (Copy)`),
        lastOpenedAt: null,
        now,
      });
      if (newDocId) createdProjectIds.push(newDocId);
    }
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'projects_duplicated',
    details: {
      duplicatedProjectCount: createdProjectIds.length,
      duplicatedFolderCount: createdFolderIds.length,
    },
  });

  const projects = createdProjectIds.map((pid) => {
    const p = getProjectById(userId, pid);
    if (!p) return null;
    return {
      ...p,
      createdLabel: formatRelativeTime(p.createdAt, now),
      updatedLabel: formatRelativeTime(p.updatedAt, now),
      openedLabel: formatRelativeTime(p.lastOpenedAt || p.updatedAt, now),
      activityLabel: formatRelativeActivity({ updatedAt: p.updatedAt, lastOpenedAt: p.lastOpenedAt }, now),
    };
  }).filter(Boolean);

  const { sidebarFolders, folderCounts } = buildSidebarFolderSummaryList(userId);
  const sidebarFolderMap = new Map(sidebarFolders.map((f) => [f.id, f]));
  const folders = createdFolderIds.map((fid) => {
    const f = sidebarFolderMap.get(fid) || getFolderById(userId, fid);
    if (!f) return null;
    const enriched = sidebarFolderMap.get(f.id) || { ...f, projectCount: 0, subfolderCount: 0 };
    return {
      ...enriched,
      createdLabel: formatRelativeTime(enriched.createdAt, now),
      updatedLabel: formatRelativeTime(enriched.updatedAt, now),
    };
  }).filter(Boolean);

  return {
    duplicatedCount: projects.length + folders.length,
    duplicatedProjectCount: projects.length,
    duplicatedFolderCount: folders.length,
    projects,
    folders,
    folderCounts,
    sidebarFolders,
  };
}

export function trashProjectsBatch({ userId, projectIds = [], folderIds = [] } = {}) {
  const uniqueProjectIds = normalizeBatchIds(projectIds);
  const uniqueFolderIds = normalizeBatchIds(folderIds);
  const totalRequested = uniqueProjectIds.length + uniqueFolderIds.length;
  if (totalRequested === 0) {
    throw new AppHttpError(400, 'Select at least one item to move to Trash.', 'EMPTY_BATCH_IDS');
  }
  if (totalRequested > 100) {
    throw new AppHttpError(400, 'Cannot trash more than 100 items at once.', 'TOO_MANY_ITEMS');
  }

  const { sqlite } = getDatabase();
  const now = Date.now();
  const trashedProjectIds = [];
  const trashedFolderIds = [];

  const tx = sqlite.transaction(() => {
    const validProjects = [];
    const seenDocs = new Set();
    for (const candidate of uniqueProjectIds) {
      const project = getProjectByIdentifier(userId, candidate);
      if (!project) {
        throw new AppHttpError(404, 'One or more projects were not found.', 'PROJECT_NOT_FOUND');
      }
      if (project.isTrashed) {
        throw new AppHttpError(409, 'One or more projects are already in Trash.', 'PROJECT_TRASHED');
      }
      if (seenDocs.has(project.id)) continue;
      seenDocs.add(project.id);
      validProjects.push(project.id);
    }

    const subtreeFolderSets = [];
    const seenFolders = new Set();
    for (const candidate of uniqueFolderIds) {
      const folder = getFolderByIdentifier(userId, candidate);
      if (!folder) {
        throw new AppHttpError(404, 'One or more folders were not found.', 'FOLDER_NOT_FOUND');
      }
      if (folder.isTrashed) {
        throw new AppHttpError(409, 'One or more folders are already in Trash.', 'FOLDER_TRASHED');
      }
      if (seenFolders.has(folder.id)) continue;
      seenFolders.add(folder.id);
      const { folderIds: subIds } = collectFolderSubtreeIds(sqlite, userId, folder.id);
      subtreeFolderSets.push({ rootId: folder.id, folderIds: subIds });
    }

    const allFolderIdsToTrash = new Set();
    for (const entry of subtreeFolderSets) {
      trashedFolderIds.push(entry.rootId);
      for (const fid of entry.folderIds) allFolderIdsToTrash.add(fid);
    }

    if (allFolderIdsToTrash.size > 0) {
      const folderList = Array.from(allFolderIdsToTrash);
      const placeholders = buildSqlPlaceholders(folderList.length);
      sqlite
        .prepare(
          `UPDATE folders
           SET is_trashed = 1,
               trashed_at = COALESCE(trashed_at, ?)
           WHERE user_id = ? AND id IN (${placeholders})`,
        )
        .run(now, userId, ...folderList);

      sqlite
        .prepare(
          `UPDATE documents
           SET is_trashed = 1,
               trashed_at = COALESCE(trashed_at, ?)
           WHERE user_id = ? AND folder_id IN (${placeholders})`,
        )
        .run(now, userId, ...folderList);
    }

    if (validProjects.length > 0) {
      const placeholders = buildSqlPlaceholders(validProjects.length);
      sqlite
        .prepare(
          `UPDATE documents
           SET is_trashed = 1,
               trashed_at = COALESCE(trashed_at, ?),
               updated_at = ?
           WHERE user_id = ? AND id IN (${placeholders})`,
        )
        .run(now, now, userId, ...validProjects);
      trashedProjectIds.push(...validProjects);
    }
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'projects_trashed',
    details: {
      trashedProjectCount: trashedProjectIds.length,
      trashedFolderCount: trashedFolderIds.length,
    },
  });

  const overview = listTrashOverview(userId);
  const { sidebarFolders, folderCounts } = buildSidebarFolderSummaryList(userId);

  return {
    trashedProjectIds,
    trashedFolderIds,
    trashedCount: trashedProjectIds.length + trashedFolderIds.length,
    trashedCountTotal: overview.trashedCount,
    folderCounts,
    sidebarFolders,
  };
}

export function restoreTrashBatch({ userId, projectIds = [], folderIds = [] } = {}) {
  const uniqueProjectIds = normalizeBatchIds(projectIds);
  const uniqueFolderIds = normalizeBatchIds(folderIds);
  const totalRequested = uniqueProjectIds.length + uniqueFolderIds.length;
  if (totalRequested === 0) {
    throw new AppHttpError(400, 'Select at least one trashed item to restore.', 'EMPTY_BATCH_IDS');
  }
  if (totalRequested > 100) {
    throw new AppHttpError(400, 'Cannot restore more than 100 items at once.', 'TOO_MANY_ITEMS');
  }

  const { sqlite } = getDatabase();
  const now = Date.now();
  const restoredFolderIds = [];
  const restoredProjectIds = [];

  const tx = sqlite.transaction(() => {
    const validFolders = [];
    const seenFolders = new Set();
    for (const candidate of uniqueFolderIds) {
      const folder = getFolderByIdentifier(userId, candidate);
      if (!folder) {
        throw new AppHttpError(404, 'One or more trashed folders were not found.', 'FOLDER_NOT_FOUND');
      }
      if (!folder.isTrashed) {
        throw new AppHttpError(409, 'Only trashed folders can be restored from Trash.', 'FOLDER_NOT_TRASHED');
      }
      if (seenFolders.has(folder.id)) continue;
      seenFolders.add(folder.id);
      validFolders.push(folder);
    }

    const validProjects = [];
    const seenDocs = new Set();
    for (const candidate of uniqueProjectIds) {
      const project = getProjectByIdentifier(userId, candidate);
      if (!project) {
        throw new AppHttpError(404, 'One or more trashed projects were not found.', 'PROJECT_NOT_FOUND');
      }
      if (!project.isTrashed) {
        throw new AppHttpError(409, 'Only trashed projects can be restored from Trash.', 'PROJECT_NOT_TRASHED');
      }
      if (seenDocs.has(project.id)) continue;
      seenDocs.add(project.id);
      validProjects.push(project);
    }

    // Collect all subtrees first so child+parent restored in any order keep parent linkage intact
    const folderTrees = [];
    const allRestoringFolderIds = new Set();
    for (const target of validFolders) {
      const subtree = collectFolderSubtreeIds(sqlite, userId, target.id);
      if (!subtree.rootFolder) continue;
      folderTrees.push(subtree);
      for (const fid of subtree.folderIds) {
        allRestoringFolderIds.add(fid);
      }
    }

    for (const { rootFolder, folderIds: subIds, byId } of folderTrees) {
      const subtreeSet = new Set(subIds);
      let safeRootParentId = null;
      if (rootFolder.parentId) {
        const parent = byId.get(rootFolder.parentId);
        const parentIsActiveOrRestoring = parent && (!parent.isTrashed || allRestoringFolderIds.has(parent.id));
        if (parentIsActiveOrRestoring && !subtreeSet.has(parent.id)) {
          let validChain = true;
          const seen = new Set([rootFolder.id, ...subtreeSet]);
          let cursor = parent;
          while (cursor) {
            const cursorOk = !cursor.isTrashed || allRestoringFolderIds.has(cursor.id);
            if (seen.has(cursor.id) || !cursorOk) {
              validChain = false;
              break;
            }
            seen.add(cursor.id);
            cursor = cursor.parentId ? byId.get(cursor.parentId) : null;
          }
          if (validChain) {
            safeRootParentId = parent.id;
          }
        }
      }

      const placeholders = buildSqlPlaceholders(subIds.length);
      sqlite
        .prepare(
          `UPDATE folders
           SET is_trashed = 0, trashed_at = NULL
           WHERE user_id = ? AND id IN (${placeholders})`,
        )
        .run(userId, ...subIds);

      sqlite
        .prepare('UPDATE folders SET parent_id = ? WHERE id = ? AND user_id = ?')
        .run(safeRootParentId, rootFolder.id, userId);

      sqlite
        .prepare(
          `UPDATE documents
           SET is_trashed = 0, trashed_at = NULL
           WHERE user_id = ? AND folder_id IN (${placeholders})`,
        )
        .run(userId, ...subIds);

      restoredFolderIds.push(rootFolder.id);
    }

    for (const project of validProjects) {
      const current = getProjectById(userId, project.id);
      if (!current || !current.isTrashed) {
        restoredProjectIds.push(project.id);
        continue;
      }

      let safeFolderId = current.folderId;
      if (safeFolderId) {
        const parent = getFolderById(userId, safeFolderId);
        if (!parent || parent.isTrashed) {
          safeFolderId = null;
        }
      }

      sqlite
        .prepare(
          `UPDATE documents
           SET is_trashed = 0, trashed_at = NULL, folder_id = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        )
        .run(safeFolderId, now, current.id, userId);

      restoredProjectIds.push(current.id);
    }
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'trash_batch_restored',
    details: {
      restoredFolderCount: restoredFolderIds.length,
      restoredProjectCount: restoredProjectIds.length,
    },
  });

  const overview = listTrashOverview(userId);
  const { sidebarFolders, folderCounts } = buildSidebarFolderSummaryList(userId);

  return {
    restoredFolderIds,
    restoredProjectIds,
    restoredCount: restoredFolderIds.length + restoredProjectIds.length,
    trashedCountTotal: overview.trashedCount,
    folderCounts,
    sidebarFolders,
  };
}

export function permanentlyDeleteTrashBatch({
  userId,
  projectIds = [],
  folderIds = [],
  requireTrashed = true,
} = {}) {
  const uniqueProjectIds = normalizeBatchIds(projectIds);
  const uniqueFolderIds = normalizeBatchIds(folderIds);
  const totalRequested = uniqueProjectIds.length + uniqueFolderIds.length;
  if (totalRequested === 0) {
    throw new AppHttpError(400, 'Select at least one trashed item to delete permanently.', 'EMPTY_BATCH_IDS');
  }
  if (totalRequested > 100) {
    throw new AppHttpError(400, 'Cannot delete more than 100 items at once.', 'TOO_MANY_ITEMS');
  }

  const { sqlite } = getDatabase();
  const deletedFolderIds = [];
  const deletedProjectIds = [];
  let candidateAssetPaths = [];
  let candidateThumbnailPaths = [];

  const tx = sqlite.transaction(() => {
    const folderTrees = [];
    const seenFolders = new Set();
    for (const candidate of uniqueFolderIds) {
      const folder = getFolderByIdentifier(userId, candidate);
      if (!folder) {
        throw new AppHttpError(404, 'One or more trashed folders were not found.', 'FOLDER_NOT_FOUND');
      }
      if (requireTrashed && !folder.isTrashed) {
        throw new AppHttpError(409, 'Move folders to Trash before deleting them permanently.', 'FOLDER_NOT_TRASHED');
      }
      if (seenFolders.has(folder.id)) continue;
      seenFolders.add(folder.id);
      const subtree = collectFolderSubtreeIds(sqlite, userId, folder.id);
      folderTrees.push(subtree);
      deletedFolderIds.push(folder.id);
    }

    const directProjects = [];
    const seenDocs = new Set();
    for (const candidate of uniqueProjectIds) {
      const project = getProjectByIdentifier(userId, candidate);
      if (!project) {
        throw new AppHttpError(404, 'One or more trashed projects were not found.', 'PROJECT_NOT_FOUND');
      }
      if (requireTrashed && !project.isTrashed) {
        throw new AppHttpError(409, 'Move projects to Trash before deleting them permanently.', 'PROJECT_NOT_TRASHED');
      }
      if (seenDocs.has(project.id)) continue;
      seenDocs.add(project.id);
      directProjects.push(project.id);
      deletedProjectIds.push(project.id);
    }

    const allFolderIdsToDelete = [];
    const seenAllFolders = new Set();
    for (const subtree of folderTrees) {
      // Push children in reverse BFS order so children delete before parents cleanly
      for (let i = subtree.folderIds.length - 1; i >= 0; i -= 1) {
        const fid = subtree.folderIds[i];
        if (!seenAllFolders.has(fid)) {
          seenAllFolders.add(fid);
          allFolderIdsToDelete.push(fid);
        }
      }
    }

    const allDocIdsToDelete = new Set(directProjects);
    if (allFolderIdsToDelete.length > 0) {
      const fPlaceholders = buildSqlPlaceholders(allFolderIdsToDelete.length);
      const docsInFolders = sqlite
        .prepare(`SELECT id FROM documents WHERE user_id = ? AND folder_id IN (${fPlaceholders})`)
        .all(userId, ...allFolderIdsToDelete);
      for (const row of docsInFolders) {
        allDocIdsToDelete.add(row.id);
      }
    }

    const docIds = Array.from(allDocIdsToDelete);
    if (docIds.length > 0) {
      const dPlaceholders = buildSqlPlaceholders(docIds.length);
      const thumbRows = sqlite
        .prepare(
          `SELECT DISTINCT thumbnail_path AS thumbnailPath
           FROM documents
           WHERE user_id = ? AND id IN (${dPlaceholders}) AND thumbnail_path IS NOT NULL`,
        )
        .all(userId, ...docIds);

      const assetRows = sqlite
        .prepare(
          `SELECT DISTINCT storage_path AS storagePath
           FROM assets
           WHERE document_id IN (${dPlaceholders}) AND (user_id = ? OR user_id IS NULL)`,
        )
        .all(...docIds, userId);

      sqlite
        .prepare(`DELETE FROM assets WHERE document_id IN (${dPlaceholders}) AND (user_id = ? OR user_id IS NULL)`)
        .run(...docIds, userId);

      sqlite
        .prepare(`DELETE FROM documents WHERE user_id = ? AND id IN (${dPlaceholders})`)
        .run(userId, ...docIds);

      candidateAssetPaths = assetRows
        .map((r) => r.storagePath)
        .filter((sp) => {
          const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM assets WHERE storage_path = ?').get(sp);
          return Number(ref?.count ?? 0) === 0;
        });

      candidateThumbnailPaths = thumbRows
        .map((r) => r.thumbnailPath)
        .filter((tp) => {
          const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM documents WHERE thumbnail_path = ?').get(tp);
          return Number(ref?.count ?? 0) === 0;
        });
    }

    for (const fid of allFolderIdsToDelete) {
      sqlite.prepare('DELETE FROM folders WHERE id = ? AND user_id = ?').run(fid, userId);
    }
  });

  tx.immediate();
  unlinkUnusedAssetPaths(candidateAssetPaths);
  unlinkUnusedThumbnailPaths(candidateThumbnailPaths);

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'trash_batch_deleted_permanently',
    details: {
      deletedFolderCount: deletedFolderIds.length,
      deletedProjectCount: deletedProjectIds.length,
    },
  });

  const overview = listTrashOverview(userId);
  const { sidebarFolders, folderCounts } = buildSidebarFolderSummaryList(userId);
  return {
    deleted: true,
    deletedFolderIds,
    deletedProjectIds,
    deletedCount: deletedFolderIds.length + deletedProjectIds.length,
    trashedCountTotal: overview.trashedCount,
    folderCounts,
    sidebarFolders,
  };
}

export function trashProject({ userId, slug, id } = {}) {
  const { sqlite } = getDatabase();
  const now = Date.now();
  let projectId = null;
  let projectSlug = null;
  let alreadyTrashed = false;

  const tx = sqlite.transaction(() => {
    const project = getProjectByIdentifier(userId, id || slug);
    if (!project) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }
    projectId = project.id;
    projectSlug = project.slug;
    alreadyTrashed = Boolean(project.isTrashed);
    sqlite
      .prepare(
        `UPDATE documents
         SET is_trashed = 1,
             trashed_at = COALESCE(trashed_at, ?),
             updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(now, now, project.id, userId);
  });
  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'project_trashed',
    details: { documentId: projectId, slug: projectSlug, alreadyTrashed },
  });

  return getProjectById(userId, projectId);
}

export function restoreProject({ userId, slug, id } = {}) {
  const { sqlite } = getDatabase();
  const now = Date.now();
  let projectId = null;
  let projectSlug = null;
  let safeFolderId = null;
  let restoredToRoot = false;

  const tx = sqlite.transaction(() => {
    const project = getProjectByIdentifier(userId, id || slug);
    if (!project) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }
    if (!project.isTrashed) {
      throw new AppHttpError(409, 'Only trashed projects can be restored from Trash.', 'PROJECT_NOT_TRASHED');
    }

    projectId = project.id;
    projectSlug = project.slug;
    safeFolderId = project.folderId;
    if (safeFolderId) {
      const folder = getFolderById(userId, safeFolderId);
      if (!folder || folder.isTrashed) {
        safeFolderId = null;
        restoredToRoot = true;
      }
    }

    sqlite
      .prepare(
        `UPDATE documents
         SET is_trashed = 0, trashed_at = NULL, folder_id = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .run(safeFolderId, now, project.id, userId);
  });
  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'project_restored',
    details: {
      documentId: projectId,
      slug: projectSlug,
      folderId: safeFolderId,
      restoredToRoot,
    },
  });

  return getProjectById(userId, projectId);
}

export function permanentlyDeleteProject({
  userId,
  slug,
  id,
  requireTrashed = true,
  forced = false,
} = {}) {
  const { sqlite } = getDatabase();
  let candidateAssetPaths = [];
  let candidateThumbnailPaths = [];
  let deletedId = null;
  let deletedSlug = null;
  let wasTrashed = false;

  const tx = sqlite.transaction(() => {
    const project = getProjectByIdentifier(userId, id || slug);
    if (!project) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }
    wasTrashed = Boolean(project.isTrashed);
    if (requireTrashed && !project.isTrashed) {
      throw new AppHttpError(
        409,
        'Move the project to Trash before deleting it permanently.',
        'PROJECT_NOT_TRASHED',
      );
    }

    deletedId = project.id;
    deletedSlug = project.slug;
    const thumbRow = sqlite
      .prepare('SELECT thumbnail_path AS thumbnailPath FROM documents WHERE id = ? AND user_id = ?')
      .get(project.id, userId);
    const assetRows = sqlite
      .prepare(
        `SELECT DISTINCT storage_path AS storagePath
         FROM assets
         WHERE document_id = ? AND (user_id = ? OR user_id IS NULL)`,
      )
      .all(project.id, userId);

    sqlite
      .prepare('DELETE FROM assets WHERE document_id = ? AND (user_id = ? OR user_id IS NULL)')
      .run(project.id, userId);
    sqlite.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').run(project.id, userId);

    candidateAssetPaths = assetRows
      .map((r) => r.storagePath)
      .filter((sp) => {
        const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM assets WHERE storage_path = ?').get(sp);
        return Number(ref?.count ?? 0) === 0;
      });

    if (thumbRow?.thumbnailPath) {
      const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM documents WHERE thumbnail_path = ?').get(thumbRow.thumbnailPath);
      if (Number(ref?.count ?? 0) === 0) {
        candidateThumbnailPaths = [thumbRow.thumbnailPath];
      }
    }
  });

  tx.immediate();
  unlinkUnusedAssetPaths(candidateAssetPaths);
  unlinkUnusedThumbnailPaths(candidateThumbnailPaths);

  const isForced = Boolean(forced || !requireTrashed);
  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: isForced ? 'project_deleted_permanently_forced' : 'project_deleted_permanently',
    details: {
      documentId: deletedId,
      slug: deletedSlug,
      forced: isForced,
      wasTrashed,
    },
  });

  return { deleted: true, id: deletedId, slug: deletedSlug };
}

export function emptyUserTrash({ userId } = {}) {
  const { sqlite } = getDatabase();
  let deletedCount = 0;
  let deletedFolderCount = 0;
  let candidateAssetPaths = [];
  let candidateThumbnailPaths = [];

  const tx = sqlite.transaction(() => {
    const trashedDocs = sqlite
      .prepare('SELECT id, thumbnail_path AS thumbnailPath FROM documents WHERE user_id = ? AND is_trashed = 1')
      .all(userId);
    const trashedFolders = sqlite
      .prepare('SELECT id FROM folders WHERE user_id = ? AND is_trashed = 1')
      .all(userId);

    if (trashedDocs.length === 0 && trashedFolders.length === 0) return;

    if (trashedDocs.length > 0) {
      const rawThumbnailPaths = Array.from(new Set(trashedDocs.map((r) => r.thumbnailPath).filter(Boolean)));
      const assetRows = sqlite
        .prepare(
          `SELECT DISTINCT storage_path AS storagePath
           FROM assets
           WHERE (user_id = ? OR user_id IS NULL)
             AND document_id IN (SELECT id FROM documents WHERE user_id = ? AND is_trashed = 1)`,
        )
        .all(userId, userId);

      sqlite
        .prepare(
          `DELETE FROM assets
           WHERE (user_id = ? OR user_id IS NULL)
             AND document_id IN (SELECT id FROM documents WHERE user_id = ? AND is_trashed = 1)`,
        )
        .run(userId, userId);

      const delRes = sqlite
        .prepare('DELETE FROM documents WHERE user_id = ? AND is_trashed = 1')
        .run(userId);
      deletedCount = delRes.changes || 0;

      candidateAssetPaths = assetRows
        .map((r) => r.storagePath)
        .filter((sp) => {
          const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM assets WHERE storage_path = ?').get(sp);
          return Number(ref?.count ?? 0) === 0;
        });

      candidateThumbnailPaths = rawThumbnailPaths.filter((tp) => {
        const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM documents WHERE thumbnail_path = ?').get(tp);
        return Number(ref?.count ?? 0) === 0;
      });
    }

    if (trashedFolders.length > 0) {
      const delFolderRes = sqlite
        .prepare('DELETE FROM folders WHERE user_id = ? AND is_trashed = 1')
        .run(userId);
      deletedFolderCount = delFolderRes.changes || 0;
    }
  });

  tx.immediate();
  unlinkUnusedAssetPaths(candidateAssetPaths);
  unlinkUnusedThumbnailPaths(candidateThumbnailPaths);

  if (deletedCount > 0 || deletedFolderCount > 0) {
    recordAuditLog({
      actorUserId: userId,
      targetUserId: userId,
      action: 'trash_emptied',
      details: { deletedCount, deletedFolderCount },
    });
  }

  return { deletedCount, deletedFolderCount };
}
