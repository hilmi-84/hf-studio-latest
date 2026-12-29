import crypto from 'node:crypto';
import { getDatabase } from '../database/client.js';
import { AppHttpError } from '../security/crypto.js';
import { recordAuditLog } from './auditService.js';
import {
  buildEditorPayloadForProject,
  extractProjectUuid,
  isValidUuid,
  resolveProjectProduct,
} from './projectService.js';
import { extractThumbnailMeta, formatThumbnailUrl } from './thumbnailService.js';

export const SHARE_VISIBILITIES = Object.freeze({
  PRIVATE: 'private',
  LINK: 'link',
});

export const SHARE_ACCESS_LEVELS = Object.freeze({
  VIEW: 'view',
  EDIT: 'edit',
});

const VALID_VISIBILITIES = new Set(Object.values(SHARE_VISIBILITIES));
const VALID_ACCESS_LEVELS = new Set(Object.values(SHARE_ACCESS_LEVELS));
const PROJECT_URL_ID_RE = /^design_[a-zA-Z0-9_-]{3,80}$/;

function parseJsonSafe(raw, fallback = {}) {
  if (typeof raw !== 'string' || raw.trim() === '') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function formatSlugSegment(title = 'Project') {
  const cleaned = String(title || 'Project')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'Project';
}

export function formatDesignNodeParam(nodeId) {
  const raw = String(nodeId || '').trim();
  if (!raw) return '0-1';
  return raw.replace(/:/g, '-');
}

export function buildShareToken(documentId) {
  const raw = String(documentId || '').trim();
  if (!raw) return 'hf00000000000000';
  return crypto.createHash('sha256').update(`hf-share:${raw}`).digest('base64url').slice(0, 16);
}

export function normalizeShareConfig(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const visibility = VALID_VISIBILITIES.has(obj.visibility)
    ? obj.visibility
    : SHARE_VISIBILITIES.PRIVATE;
  const accessLevel = VALID_ACCESS_LEVELS.has(obj.accessLevel)
    ? obj.accessLevel
    : SHARE_ACCESS_LEVELS.VIEW;
  const updatedAt = Number(obj.updatedAt);
  return {
    visibility,
    accessLevel,
    updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : null,
    updatedBy: typeof obj.updatedBy === 'string' && obj.updatedBy.trim() ? obj.updatedBy.trim() : null,
  };
}

export function extractShareConfigFromMetadata(rawMetadataJson) {
  const meta = typeof rawMetadataJson === 'string'
    ? parseJsonSafe(rawMetadataJson, {})
    : (rawMetadataJson && typeof rawMetadataJson === 'object' && !Array.isArray(rawMetadataJson) ? rawMetadataJson : {});
  return normalizeShareConfig(meta._share);
}

export function formatShareUrls(documentId, title = 'Project') {
  const uuid = extractProjectUuid(documentId);
  if (!uuid) {
    return {
      viewUrl: '',
      editUrl: '',
      shareFrameUrl: '',
      shareProtoUrl: '',
      slug: formatSlugSegment(title),
      shareToken: '',
    };
  }
  const slug = formatSlugSegment(title);
  return {
    viewUrl: `/share/view/frame/${uuid}`,
    editUrl: `/share/edit/frame/${uuid}`,
    shareFrameUrl: `/share/frame/${uuid}`,
    shareProtoUrl: `/share/proto/${uuid}`,
    slug,
    shareToken: buildShareToken(documentId),
  };
}

export function buildPublicSharePayload(documentId, rawShareConfig, { title = 'Project' } = {}) {
  const share = normalizeShareConfig(rawShareConfig);
  const urls = formatShareUrls(documentId, title);
  const activeUrl = urls.shareFrameUrl;
  return {
    documentId,
    urlId: extractProjectUuid(documentId),
    slug: urls.slug,
    shareToken: urls.shareToken,
    visibility: share.visibility,
    accessLevel: share.accessLevel,
    updatedAt: share.updatedAt,
    viewUrl: urls.viewUrl,
    editUrl: urls.editUrl,
    shareFrameUrl: urls.shareFrameUrl,
    shareProtoUrl: urls.shareProtoUrl,
    shareUrl: activeUrl,
  };
}

function resolveDocumentIdCandidates(identifier) {
  const raw = String(identifier || '').trim();
  if (!raw) return null;
  if (isValidUuid(raw)) {
    return { id: `doc_${raw.toLowerCase()}`, uuid: raw.toLowerCase() };
  }
  if (raw.startsWith('design_') && PROJECT_URL_ID_RE.test(raw)) {
    const suffix = raw.slice('design_'.length);
    const norm = isValidUuid(suffix) ? suffix.toLowerCase() : suffix;
    return { id: `doc_${norm}`, uuid: norm };
  }
  if (raw.startsWith('doc_')) {
    const suffix = raw.slice(4);
    if (isValidUuid(suffix)) {
      return { id: `doc_${suffix.toLowerCase()}`, uuid: suffix.toLowerCase() };
    }
  }
  return null;
}

export function getDocumentRowByCanonicalId(identifier) {
  const resolved = resolveDocumentIdCandidates(identifier);
  if (!resolved) return null;
  const { sqlite } = getDatabase();
  const row = sqlite
    .prepare(
      `SELECT
        d.id,
        d.user_id AS userId,
        d.folder_id AS folderId,
        d.slug,
        d.title,
        d.status,
        d.schema_version AS schemaVersion,
        d.active_page_id AS activePageId,
        d.metadata_json AS metadataJson,
        d.revision,
        d.thumbnail_path AS thumbnailPath,
        d.is_trashed AS isTrashed,
        d.trashed_at AS trashedAt,
        d.last_opened_at AS lastOpenedAt,
        d.created_at AS createdAt,
        d.updated_at AS updatedAt,
        f.name AS folderName,
        f.slug AS folderSlug
       FROM documents d
       LEFT JOIN folders f ON f.id = d.folder_id
       WHERE d.id = ?`,
    )
    .get(resolved.id);
  return row || null;
}

function getOwnedDocumentRow(userId, identifier) {
  if (!userId || !identifier) return null;
  const raw = String(identifier).trim();
  if (!raw) return null;
  const { sqlite } = getDatabase();
  const candidate = resolveDocumentIdCandidates(raw);

  if (candidate) {
    return sqlite
      .prepare('SELECT id, user_id AS userId, title, slug, active_page_id AS activePageId, is_trashed AS isTrashed, metadata_json AS metadataJson FROM documents WHERE id = ? AND user_id = ?')
      .get(candidate.id, userId) || null;
  }

  return sqlite
    .prepare('SELECT id, user_id AS userId, title, slug, active_page_id AS activePageId, is_trashed AS isTrashed, metadata_json AS metadataJson FROM documents WHERE user_id = ? AND (id = ? OR slug = ?)')
    .get(userId, raw, raw) || null;
}

/**
 * Evaluate exact Stage 15 sharing access matrix for a document row and requester.
 *
 * Matrix:
 * - Private + View/Edit: Guest = denied; Auth non-owner = denied; Owner = full edit
 * - Link + View: Guest = read-only; Auth non-owner = read-only; Owner = owner (edit allowed on /files/frame)
 * - Link + Edit: Guest = read-only (+ login prompt); Auth (eligible) = edit; Owner = full edit
 */
export function evaluateDocumentAccess(docRow, authUser = null, { routeMode = 'view' } = {}) {
  if (!docRow || docRow.isTrashed) {
    return {
      allowed: false,
      canView: false,
      canEdit: false,
      isOwner: false,
      isGuest: !authUser,
      requiresLoginForEdit: false,
      share: normalizeShareConfig(null),
      reason: docRow?.isTrashed ? 'trashed' : 'not_found',
    };
  }

  const share = extractShareConfigFromMetadata(docRow.metadataJson);
  const isAuthenticated = Boolean(authUser && authUser.id);
  const isOwner = Boolean(isAuthenticated && docRow.userId && authUser.id === docRow.userId);
  const isEligibleAuthAccount = Boolean(
    isAuthenticated
    && authUser.status !== 'disabled'
    && !authUser.mustChangePassword,
  );

  if (isOwner) {
    const canEdit = routeMode === 'edit' || routeMode === 'editor';
    return {
      allowed: true,
      canView: true,
      canEdit,
      isOwner: true,
      isGuest: false,
      requiresLoginForEdit: false,
      share,
      reason: 'owner',
    };
  }

  if (share.visibility !== SHARE_VISIBILITIES.LINK) {
    return {
      allowed: false,
      canView: false,
      canEdit: false,
      isOwner: false,
      isGuest: !isAuthenticated,
      requiresLoginForEdit: false,
      share,
      reason: 'private_denied',
    };
  }

  // Visibility is 'link'
  if (routeMode === 'edit' && share.accessLevel === SHARE_ACCESS_LEVELS.EDIT) {
    if (isEligibleAuthAccount) {
      return {
        allowed: true,
        canView: true,
        canEdit: true,
        isOwner: false,
        isGuest: false,
        requiresLoginForEdit: false,
        share,
        reason: 'shared_edit',
      };
    }
    return {
      allowed: true,
      canView: true,
      canEdit: false,
      isOwner: false,
      isGuest: !isAuthenticated,
      requiresLoginForEdit: !isAuthenticated,
      requiresPasswordChangeForEdit: Boolean(isAuthenticated && authUser?.mustChangePassword),
      share,
      reason: 'shared_edit_readonly_guest',
    };
  }

  // View route OR accessLevel === 'view'
  return {
    allowed: true,
    canView: true,
    canEdit: false,
    isOwner: false,
    isGuest: !isAuthenticated,
    requiresLoginForEdit: false,
    share,
    reason: 'shared_view',
  };
}

export function getShareSettingsForOwner({ userId, projectIdentifier } = {}) {
  const row = getOwnedDocumentRow(userId, projectIdentifier);
  if (!row) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }
  const share = extractShareConfigFromMetadata(row.metadataJson);
  return buildPublicSharePayload(row.id, share, {
    title: row.title,
    pageId: row.activePageId || '',
    nodeId: row.activePageId || '',
  });
}

export function updateShareSettingsForOwner({ userId, projectIdentifier, visibility, accessLevel } = {}) {
  if (typeof visibility !== 'string' || !VALID_VISIBILITIES.has(visibility.trim().toLowerCase())) {
    throw new AppHttpError(400, 'Invalid visibility. Expected "private" or "link".', 'INVALID_SHARE_VISIBILITY');
  }
  if (typeof accessLevel !== 'string' || !VALID_ACCESS_LEVELS.has(accessLevel.trim().toLowerCase())) {
    throw new AppHttpError(400, 'Invalid access level. Expected "view" or "edit".', 'INVALID_SHARE_ACCESS_LEVEL');
  }

  const nextVisibility = visibility.trim().toLowerCase();
  const nextAccessLevel = accessLevel.trim().toLowerCase();
  const { sqlite } = getDatabase();
  const now = Date.now();
  let updatedPayload = null;

  const tx = sqlite.transaction(() => {
    const row = getOwnedDocumentRow(userId, projectIdentifier);
    if (!row) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }
    if (row.isTrashed) {
      throw new AppHttpError(409, 'Restore this project from Trash before changing sharing settings.', 'PROJECT_TRASHED');
    }

    const metaObj = parseJsonSafe(row.metadataJson, {});
    const nextShare = {
      visibility: nextVisibility,
      accessLevel: nextAccessLevel,
      updatedAt: now,
      updatedBy: userId,
    };
    metaObj._share = nextShare;
    metaObj.product = resolveProjectProduct(metaObj);

    sqlite
      .prepare('UPDATE documents SET metadata_json = ? WHERE id = ? AND user_id = ?')
      .run(JSON.stringify(metaObj), row.id, userId);

    updatedPayload = buildPublicSharePayload(row.id, nextShare, {
      title: row.title,
      pageId: row.activePageId || '',
      nodeId: row.activePageId || '',
    });
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    action: 'project.share.updated',
    details: {
      documentId: updatedPayload.documentId,
      visibility: updatedPayload.visibility,
      accessLevel: updatedPayload.accessLevel,
    },
  });

  return updatedPayload;
}

export function loadDocumentForSharedAccess({ documentIdentifier, authUser = null, routeMode = 'view' } = {}) {
  const docRow = getDocumentRowByCanonicalId(documentIdentifier);
  if (!docRow) {
    throw new AppHttpError(404, 'Shared document not found.', 'SHARED_DOCUMENT_NOT_FOUND');
  }

  const access = evaluateDocumentAccess(docRow, authUser, { routeMode });
  if (!access.allowed) {
    // Do not leak private document existence or metadata
    throw new AppHttpError(404, 'Shared document not found.', 'SHARED_DOCUMENT_NOT_FOUND');
  }

  const { sqlite } = getDatabase();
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
    .all(docRow.id);

  const thumbMeta = extractThumbnailMeta(docRow.metadataJson);
  const rawMeta = parseJsonSafe(docRow.metadataJson, {});
  const safeMeta = { ...rawMeta };
  delete safeMeta._share;
  delete safeMeta._thumbnail;

  const project = {
    id: docRow.id,
    urlId: extractProjectUuid(docRow.id),
    slug: docRow.slug,
    title: docRow.title,
    status: docRow.status,
    schemaVersion: Number(docRow.schemaVersion ?? 1),
    activePageId: docRow.activePageId ?? null,
    metadata: safeMeta,
    revision: Number(docRow.revision ?? 1),
    folderName: access.isOwner ? (docRow.folderName || 'Drafts') : 'Shared',
    thumbnailUrl: access.isOwner ? formatThumbnailUrl(docRow.id, docRow.thumbnailPath, thumbMeta.updatedAt) : null,
    thumbnailRevision: access.isOwner ? thumbMeta.revision : null,
    product: resolveProjectProduct(docRow.metadataJson),
    updatedAt: docRow.updatedAt,
  };

  const built = buildEditorPayloadForProject(project, pageRows);
  const firstPageId = built.activePageId || project.activePageId || '';
  return {
    project,
    docRow,
    access,
    share: buildPublicSharePayload(docRow.id, access.share, {
      title: project.title,
      pageId: firstPageId,
      nodeId: firstPageId,
    }),
    ...built,
  };
}
