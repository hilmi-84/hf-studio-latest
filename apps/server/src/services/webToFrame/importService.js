import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  DOCUMENT_SCHEMA_VERSION,
  createDocumentEngine,
  generateId,
  validateSerializedDocument,
} from '../../../../../packages/document-engine/src/index.js';
import {
  WEB_TO_FRAME_LIMITS,
  reconstructWebToFrameDocument,
} from '../../../../../packages/editor-core/src/webToFrame/index.js';
import { getDatabase } from '../../database/client.js';
import { AppHttpError, generateEntityId } from '../../security/crypto.js';
import { ensureStorageDirectories, resolveSafeStoragePath } from '../../storage/paths.js';
import { recordAuditLog } from '../auditService.js';
import {
  formatProjectUrl,
  formatProjectUrlId,
  getFolderById,
  getProjectByIdentifier,
  sanitizeProjectTitle,
} from '../projectService.js';
import { registerCustomFontFamilies } from '../../../../../packages/text-engine/src/index.js';
import { captureWebPage, detectBrowserAvailability } from './captureEngine.js';
import { extractAndStageAssets } from './assetExtractor.js';

const MIME_TO_EXT = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['image/avif', '.avif'],
  ['image/svg+xml', '.svg'],
  ['font/woff2', '.woff2'],
  ['font/woff', '.woff'],
  ['font/ttf', '.ttf'],
  ['font/otf', '.otf'],
]);

const previewSessions = new Map();

function pruneExpiredSessions(now = Date.now()) {
  for (const [id, session] of previewSessions.entries()) {
    if (!session || session.expiresAt <= now) {
      previewSessions.delete(id);
    }
  }
}

function enforceUserSessionQuota(userId) {
  const userSessions = [];
  for (const session of previewSessions.values()) {
    if (session.userId === userId) {
      userSessions.push(session);
    }
  }
  userSessions.sort((a, b) => a.createdAt - b.createdAt);
  while (userSessions.length >= WEB_TO_FRAME_LIMITS.MAX_PREVIEW_SESSIONS_PER_USER) {
    const oldest = userSessions.shift();
    if (oldest) {
      previewSessions.delete(oldest.previewId);
    }
  }
}

function deriveTitleFromUrl(urlStr, captures) {
  const desktopTitle = String(captures?.desktop?.pageTitle || '').trim();
  const mobileTitle = String(captures?.mobile?.pageTitle || '').trim();
  const rawTitle = desktopTitle || mobileTitle;
  if (rawTitle) {
    return sanitizeProjectTitle(rawTitle, 'Web Import');
  }
  try {
    const parsed = new URL(urlStr);
    return sanitizeProjectTitle(parsed.hostname.replace(/^www\./i, ''), 'Web Import');
  } catch {
    return 'Web Import';
  }
}

function formatPreviewResponse(session, { assetUrlPrefix = '/api/web-to-frame/previews' } = {}) {
  const resolvedPrefix = session?.isDemo
    ? '/api/demo/web-to-frame/previews'
    : assetUrlPrefix;
  return {
    previewId: session.previewId,
    sourceUrl: session.sourceUrl,
    defaultTitle: session.defaultTitle,
    browserVersion: session.browserVersion,
    blockedRequestCount: session.blockedRequestCount,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    screenshots: {
      desktop: session.captures?.desktop?.screenshotDataUri || null,
      mobile: session.captures?.mobile?.screenshotDataUri || null,
    },
    viewports: {
      desktop: session.captures?.desktop
        ? {
          width: session.captures.desktop.viewport.width,
          height: session.captures.desktop.viewport.height,
          documentHeight: session.captures.desktop.documentHeight,
          finalUrl: session.captures.desktop.finalUrl,
        }
        : null,
      mobile: session.captures?.mobile
        ? {
          width: session.captures.mobile.viewport.width,
          height: session.captures.mobile.viewport.height,
          documentHeight: session.captures.mobile.documentHeight,
          finalUrl: session.captures.mobile.finalUrl,
        }
        : null,
    },
    snapshot: session.reconstructed.serializedSnapshot,
    pagesSummary: session.reconstructed.pagesSummary,
    totals: {
      ...session.reconstructed.totals,
      assetCount: session.stagedAssets.length,
      fontCount: session.stagedFonts.length,
      totalAssetBytes: session.totalAssetBytes,
    },
    assetStats: session.assetStats || null,
    assets: session.stagedAssets.map((a) => ({
      id: a.tempAssetId,
      fileName: a.fileName,
      mimeType: a.mimeType,
      byteSize: a.byteSize,
      previewUrl: `${resolvedPrefix}/${encodeURIComponent(session.previewId)}/assets/${encodeURIComponent(a.tempAssetId)}`,
    })),
    fonts: session.stagedFonts.map((f) => ({
      id: f.tempAssetId,
      family: f.family,
      weight: f.weight,
      style: f.style,
      unicodeRange: f.unicodeRange,
      fileName: f.fileName,
      mimeType: f.mimeType,
      byteSize: f.byteSize,
      previewUrl: `${resolvedPrefix}/${encodeURIComponent(session.previewId)}/assets/${encodeURIComponent(f.tempAssetId)}`,
    })),
    diagnostics: session.reconstructed.diagnostics,
    responsive: session.reconstructed.responsive,
    layerTree: session.reconstructed.layerTree,
  };
}

function requireOwnedSession(userId, previewId) {
  pruneExpiredSessions();
  const cleanId = typeof previewId === 'string' ? previewId.trim() : '';
  if (!cleanId) {
    throw new AppHttpError(400, 'Preview ID is required.', 'INVALID_PREVIEW_ID');
  }
  const session = previewSessions.get(cleanId);
  if (!session) {
    throw new AppHttpError(404, 'Web to Frame preview session was not found or expired.', 'PREVIEW_NOT_FOUND');
  }
  if (session.userId !== userId) {
    throw new AppHttpError(403, 'Forbidden preview session access.', 'FORBIDDEN_PREVIEW');
  }
  return session;
}

function remapSnapshotEntities(snapshot, { targetDocId, targetTitle, assetIdMap }) {
  const cloned = JSON.parse(JSON.stringify(snapshot));
  const pageIdMap = new Map();
  const nodeIdMap = new Map();

  for (const p of cloned.pages || []) {
    pageIdMap.set(p.id, generateEntityId('page'));
  }
  for (const n of cloned.nodes || []) {
    nodeIdMap.set(n.id, generateId('node'));
  }

  cloned.document.id = targetDocId;
  cloned.document.name = targetTitle;
  cloned.document.pageIds = (cloned.document.pageIds || []).map((pid) => pageIdMap.get(pid) || pid);
  cloned.document.activePageId = pageIdMap.get(cloned.document.activePageId) || cloned.document.pageIds[0] || null;
  if (cloned.document.metadata && Array.isArray(cloned.document.metadata.customFonts)) {
    cloned.document.metadata.customFonts = cloned.document.metadata.customFonts.map((f) => ({
      ...f,
      assetId: assetIdMap.get(f.assetId) || f.assetId,
    }));
  }

  cloned.pages = (cloned.pages || []).map((p) => ({
    ...p,
    id: pageIdMap.get(p.id) || p.id,
    documentId: targetDocId,
    rootNodeIds: (p.rootNodeIds || []).map((nid) => nodeIdMap.get(nid) || nid),
  }));

  cloned.nodes = (cloned.nodes || []).map((n) => {
    const nextFills = Array.isArray(n.fills)
      ? n.fills.map((f) => {
        if (f && f.type === 'IMAGE' && typeof f.assetId === 'string' && assetIdMap.has(f.assetId)) {
          return { ...f, assetId: assetIdMap.get(f.assetId) };
        }
        return f;
      })
      : [];

    return {
      ...n,
      id: nodeIdMap.get(n.id) || n.id,
      documentId: targetDocId,
      pageId: pageIdMap.get(n.pageId) || n.pageId,
      parentId: n.parentId ? (nodeIdMap.get(n.parentId) ?? null) : null,
      childIds: (n.childIds || []).map((cid) => nodeIdMap.get(cid)).filter(Boolean),
      fills: nextFills,
    };
  });

  return cloned;
}

export function getWebToFrameStatus() {
  const browser = detectBrowserAvailability();
  return {
    available: browser.available,
    browserVersion: browser.version,
    transport: browser.transport,
    zeroAi: true,
    limits: WEB_TO_FRAME_LIMITS,
    reason: browser.reason,
  };
}

/**
 * Execute capture -> DOM/CSS extraction -> asset staging -> deterministic reconstruction
 * and create an owner-scoped transient Preview Session (zero DB/disk persistence yet).
 */
export async function createWebToFramePreview({
  userId,
  url,
  viewports = ['desktop', 'mobile'],
  allowLocalTestUrls = false,
  isDemo = false,
} = {}) {
  if (!userId) {
    throw new AppHttpError(401, 'Authentication required.', 'UNAUTHORIZED');
  }

  pruneExpiredSessions();

  const captureResult = await captureWebPage({
    url,
    viewports,
    allowLocalTestUrls,
  });

  const resolvedSourceUrl = captureResult.finalUrl || captureResult.sourceUrl;
  const assetResult = await extractAndStageAssets({
    captures: captureResult.captures,
    sourceUrl: resolvedSourceUrl,
    allowLocalTestUrls,
  });

  const defaultTitle = deriveTitleFromUrl(resolvedSourceUrl, captureResult.captures);
  const reconstructed = reconstructWebToFrameDocument({
    title: defaultTitle,
    sourceUrl: resolvedSourceUrl,
    desktopCapture: captureResult.captures.desktop || null,
    mobileCapture: captureResult.captures.mobile || null,
    assetIdByUrl: assetResult.assetIdByUrl,
    assetDiagnostics: assetResult.diagnostics,
    importedFontFamilies: assetResult.importedFontFamilies,
    stagedFonts: assetResult.stagedFonts,
    failedAssetUrls: assetResult.failedUrls,
    assetStats: assetResult.stats,
  });

  const now = Date.now();
  const previewId = generateEntityId('wtf');
  const allStagedForPreview = [...assetResult.stagedAssets, ...assetResult.stagedFonts];
  const session = {
    previewId,
    userId,
    isDemo: Boolean(isDemo || String(userId).startsWith('demo:')),
    sourceUrl: resolvedSourceUrl,
    defaultTitle,
    browserVersion: captureResult.browserVersion,
    blockedRequestCount: captureResult.blockedRequestCount,
    captures: captureResult.captures,
    stagedAssets: assetResult.stagedAssets,
    stagedFonts: assetResult.stagedFonts,
    stagedAssetsById: new Map(allStagedForPreview.map((a) => [a.tempAssetId, a])),
    totalAssetBytes: assetResult.totalBytes,
    assetStats: assetResult.stats,
    reconstructed,
    createdAt: now,
    expiresAt: now + WEB_TO_FRAME_LIMITS.PREVIEW_SESSION_TTL_MS,
  };

  enforceUserSessionQuota(userId);
  previewSessions.set(previewId, session);

  return formatPreviewResponse(session);
}

export function getWebToFramePreview({ userId, previewId } = {}) {
  const session = requireOwnedSession(userId, previewId);
  return formatPreviewResponse(session);
}

export function getWebToFramePreviewAsset({ userId, previewId, assetId } = {}) {
  const session = requireOwnedSession(userId, previewId);
  const cleanAssetId = typeof assetId === 'string' ? assetId.trim() : '';
  const asset = session.stagedAssetsById.get(cleanAssetId);
  if (!asset) {
    throw new AppHttpError(404, 'Preview asset not found.', 'PREVIEW_ASSET_NOT_FOUND');
  }
  return asset;
}

export function deleteWebToFramePreview({ userId, previewId } = {}) {
  const session = requireOwnedSession(userId, previewId);
  previewSessions.delete(session.previewId);
  return {
    deleted: true,
    previewId: session.previewId,
  };
}

/**
 * Commit a previewed Web to Frame reconstruction atomically into HF Studio persistence.
 * Supports `mode: 'new-document'` (default) and `mode: 'current-page'`.
 */
export function confirmWebToFrameImport({
  userId,
  previewId,
  mode = 'new-document',
  title = '',
  folderId = null,
  targetProjectSlug = '',
  targetPageId = '',
} = {}) {
  if (String(userId || '').startsWith('demo:')) {
    throw new AppHttpError(403, 'Demo previews cannot be saved to server workspace.', 'DEMO_SERVER_WRITE_BLOCKED');
  }
  const session = requireOwnedSession(userId, previewId);
  const normalizedMode = mode === 'current-page' ? 'current-page' : 'new-document';
  const cleanTitle = sanitizeProjectTitle(title || session.defaultTitle, session.defaultTitle || 'Web Import');

  const { sqlite } = getDatabase();
  const now = Date.now();
  ensureStorageDirectories();

  // Stage asset disk writes and rollback helper so partial failure never leaves orphan files
  const writtenDiskPaths = [];
  const rollbackFiles = () => {
    for (const diskPath of writtenDiskPaths) {
      try {
        if (fs.existsSync(diskPath)) {
          fs.unlinkSync(diskPath);
        }
      } catch {
        // best-effort rollback
      }
    }
  };

  if (normalizedMode === 'current-page') {
    const targetProject = getProjectByIdentifier(userId, targetProjectSlug);
    if (!targetProject) {
      throw new AppHttpError(404, 'Target project was not found.', 'PROJECT_NOT_FOUND');
    }
    if (targetProject.isTrashed) {
      throw new AppHttpError(409, 'Restore this project from Trash before importing.', 'PROJECT_TRASHED');
    }

    const pageRow = sqlite
      .prepare('SELECT id FROM pages WHERE id = ? AND document_id = ?')
      .get(targetPageId, targetProject.id);
    if (!pageRow) {
      throw new AppHttpError(404, 'Target page was not found inside this project.', 'PAGE_NOT_FOUND');
    }

    const assetIdMap = new Map();
    const assetInserts = [];
    const fontInserts = [];
    try {
      for (const staged of [...session.stagedAssets, ...(session.stagedFonts || [])]) {
        const realAssetId = generateEntityId('ast');
        const ext = MIME_TO_EXT.get(staged.mimeType) || '.bin';
        const storageFileName = `${crypto.randomUUID()}${ext}`;
        const diskPath = resolveSafeStoragePath('assets', storageFileName);
        fs.writeFileSync(diskPath, staged.buffer, { flag: 'wx' });
        writtenDiskPaths.push(diskPath);
        assetIdMap.set(staged.tempAssetId, realAssetId);
        const rec = {
          id: realAssetId,
          userId,
          documentId: targetProject.id,
          fileName: staged.fileName,
          mimeType: staged.mimeType,
          byteSize: staged.byteSize,
          storagePath: storageFileName,
        };
        assetInserts.push(rec);
        if (staged.kind === 'font') {
          fontInserts.push({
            ...rec,
            family: staged.family,
            weight: staged.weight || '400',
            style: staged.style || 'normal',
            unicodeRange: staged.unicodeRange || '',
          });
        }
      }

      const tx = sqlite.transaction(() => {
        const ownedDoc = sqlite
          .prepare('SELECT id, is_trashed AS isTrashed, metadata_json AS metadataJson FROM documents WHERE id = ? AND user_id = ?')
          .get(targetProject.id, userId);
        if (!ownedDoc || ownedDoc.isTrashed) {
          throw new AppHttpError(409, 'Target project is unavailable.', 'PROJECT_UNAVAILABLE');
        }
        const insertAsset = sqlite.prepare(
          `INSERT INTO assets (
            id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const a of assetInserts) {
          insertAsset.run(a.id, a.userId, a.documentId, a.fileName, a.mimeType, a.byteSize, a.storagePath, now);
        }
        if (fontInserts.length > 0) {
          let meta = {};
          try { meta = JSON.parse(ownedDoc.metadataJson || '{}'); } catch { meta = {}; }
          const existingFonts = Array.isArray(meta.customFonts) ? meta.customFonts : [];
          const nextFonts = [...existingFonts];
          for (const f of fontInserts) {
            nextFonts.push({
              assetId: f.id,
              family: f.family,
              weight: f.weight,
              style: f.style,
              unicodeRange: f.unicodeRange,
              mimeType: f.mimeType,
              fileName: f.fileName,
            });
          }
          meta.customFonts = nextFonts;
          sqlite
            .prepare('UPDATE documents SET metadata_json = ?, updated_at = ? WHERE id = ? AND user_id = ?')
            .run(JSON.stringify(meta), now, targetProject.id, userId);
        }
      });
      tx.immediate();
    } catch (err) {
      rollbackFiles();
      throw err;
    }

    const remapped = remapSnapshotEntities(session.reconstructed.serializedSnapshot, {
      targetDocId: targetProject.id,
      targetTitle: targetProject.title,
      assetIdMap,
    });

    const importedPagesNodes = (remapped.pages || []).map((p) => ({
      pageId: p.id,
      name: p.name,
      nodes: (remapped.nodes || []).filter((n) => n.pageId === p.id),
    }));

    previewSessions.delete(session.previewId);

    recordAuditLog({
      actorUserId: userId,
      targetUserId: userId,
      action: 'web_to_frame_imported',
      details: {
        mode: 'current-page',
        documentId: targetProject.id,
        targetPageId,
        sourceUrl: session.sourceUrl,
        nodeCount: session.reconstructed.totals.nodeCount,
        assetCount: assetInserts.length,
        fontCount: fontInserts.length,
      },
    });

    return {
      mode: 'current-page',
      projectSlug: targetProject.slug,
      documentId: targetProject.id,
      targetPageId,
      uploadedAssets: assetInserts.filter((a) => !fontInserts.some((f) => f.id === a.id)).map((a) => ({
        id: a.id,
        documentId: a.documentId,
        fileName: a.fileName,
        mimeType: a.mimeType,
        byteSize: a.byteSize,
        url: `/api/assets/${encodeURIComponent(a.id)}`,
        createdAt: now,
      })),
      uploadedFonts: fontInserts.map((f) => ({
        assetId: f.id,
        family: f.family,
        weight: f.weight,
        style: f.style,
        unicodeRange: f.unicodeRange,
        mimeType: f.mimeType,
        fileName: f.fileName,
        url: `/api/assets/${encodeURIComponent(f.id)}`,
      })),
      importedPagesNodes,
      totals: session.reconstructed.totals,
      diagnostics: session.reconstructed.diagnostics,
      responsive: session.reconstructed.responsive,
    };
  }

  // mode === 'new-document'
  let safeFolderId = null;
  let folderName = 'All Files';
  if (folderId) {
    const folder = getFolderById(userId, folderId);
    if (!folder) {
      throw new AppHttpError(404, 'Selected folder was not found.', 'FOLDER_NOT_FOUND');
    }
    if (folder.isTrashed) {
      throw new AppHttpError(409, 'Cannot import inside a trashed folder.', 'FOLDER_TRASHED');
    }
    safeFolderId = folder.id;
    folderName = folder.name;
  }

  const docId = generateEntityId('doc');
  const slug = docId;
  const assetIdMap = new Map();
  const assetInserts = [];

  try {
    for (const staged of [...session.stagedAssets, ...(session.stagedFonts || [])]) {
      const realAssetId = generateEntityId('ast');
      const ext = MIME_TO_EXT.get(staged.mimeType) || '.bin';
      const storageFileName = `${crypto.randomUUID()}${ext}`;
      const diskPath = resolveSafeStoragePath('assets', storageFileName);
      fs.writeFileSync(diskPath, staged.buffer, { flag: 'wx' });
      writtenDiskPaths.push(diskPath);
      assetIdMap.set(staged.tempAssetId, realAssetId);
      assetInserts.push({
        id: realAssetId,
        userId,
        documentId: docId,
        fileName: staged.fileName,
        mimeType: staged.mimeType,
        byteSize: staged.byteSize,
        storagePath: storageFileName,
      });
    }

    const remapped = remapSnapshotEntities(session.reconstructed.serializedSnapshot, {
      targetDocId: docId,
      targetTitle: cleanTitle,
      assetIdMap,
    });
    remapped.document.metadata = {
      ...(remapped.document.metadata || {}),
      folder: folderName,
      product: 'frame',
    };

    const customFontNames = (remapped.document.metadata.customFonts || [])
      .map((f) => f?.family)
      .filter(Boolean);
    if (customFontNames.length > 0) {
      registerCustomFontFamilies(customFontNames);
    }

    const check = validateSerializedDocument(remapped);
    if (!check.valid) {
      throw new AppHttpError(
        500,
        `Reconstructed document failed schema validation: ${check.errors.join(' ')}`,
        'INVALID_RECONSTRUCTED_DOCUMENT',
      );
    }

    const engine = createDocumentEngine();
    engine.deserializeDocument(check.snapshot);
    const engineDoc = engine.getDocument(docId);

    const pageInserts = engineDoc.pageIds.map((pid, idx) => {
      const p = engine.getPage(pid);
      return {
        id: pid,
        documentId: docId,
        name: p.name,
        sortOrder: idx,
        backgroundColor: p.backgroundColor || '#2A2C32',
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
          docId,
          userId,
          safeFolderId,
          slug,
          cleanTitle,
          DOCUMENT_SCHEMA_VERSION,
          engineDoc.activePageId,
          JSON.stringify(engineDoc.metadata || { product: 'frame', folder: folderName }),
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
          docId,
          p.name,
          p.sortOrder,
          p.backgroundColor,
          p.nodesJson,
          p.metadataJson,
          now,
          now,
        );
      }

      const insertAsset = sqlite.prepare(
        `INSERT INTO assets (
          id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const a of assetInserts) {
        insertAsset.run(a.id, a.userId, a.documentId, a.fileName, a.mimeType, a.byteSize, a.storagePath, now);
      }
    });
    tx.immediate();
  } catch (err) {
    rollbackFiles();
    throw err;
  }

  previewSessions.delete(session.previewId);

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'web_to_frame_imported',
    details: {
      mode: 'new-document',
      documentId: docId,
      slug,
      sourceUrl: session.sourceUrl,
      nodeCount: session.reconstructed.totals.nodeCount,
      assetCount: assetInserts.length,
    },
  });

  const urlId = formatProjectUrlId(docId);
  const canonicalUrl = formatProjectUrl(docId);

  return {
    mode: 'new-document',
    project: {
      id: docId,
      slug,
      urlId,
      canonicalUrl,
      title: cleanTitle,
      editorUrl: canonicalUrl,
    },
    editorUrl: canonicalUrl,
    assetCount: assetInserts.length,
    totals: session.reconstructed.totals,
  };
}

/**
 * Package a visitor-owned Demo Web to Frame preview into a self-contained JSON payload
 * containing reconstructed document JSON, page nodes, and base64 assets/fonts for IndexedDB storage.
 * Performs ZERO SQLite database writes and ZERO server disk writes.
 */
export function createDemoWebToFramePackage({ visitorId, previewId } = {}) {
  if (!visitorId) {
    throw new AppHttpError(403, 'Demo visitor session required.', 'DEMO_VISITOR_REQUIRED');
  }
  const ownerKey = `demo:${visitorId}`;
  const session = requireOwnedSession(ownerKey, previewId);
  if (!session.isDemo) {
    throw new AppHttpError(403, 'Forbidden preview session access.', 'FORBIDDEN_PREVIEW');
  }

  const tempDocId = generateEntityId('doc');
  const assetIdMap = new Map();
  for (const staged of [...session.stagedAssets, ...(session.stagedFonts || [])]) {
    assetIdMap.set(staged.tempAssetId, staged.tempAssetId);
  }

  const remapped = remapSnapshotEntities(session.reconstructed.serializedSnapshot, {
    targetDocId: tempDocId,
    targetTitle: session.defaultTitle || 'Web Import',
    assetIdMap,
  });
  remapped.document.metadata = {
    ...(remapped.document.metadata || {}),
    folder: 'Demo Workspace',
    product: 'frame',
  };

  const check = validateSerializedDocument(remapped);
  if (!check.valid) {
    throw new AppHttpError(
      500,
      `Reconstructed document failed schema validation: ${check.errors.join(' ')}`,
      'INVALID_RECONSTRUCTED_DOCUMENT',
    );
  }

  const importedPagesNodes = (check.snapshot.pages || []).map((p) => ({
    pageId: p.id,
    name: p.name,
    nodes: (check.snapshot.nodes || []).filter((n) => n.pageId === p.id),
  }));

  const assets = (session.stagedAssets || []).map((a) => ({
    assetId: a.tempAssetId,
    fileName: a.fileName,
    mimeType: a.mimeType,
    byteSize: a.byteSize,
    width: a.width ?? null,
    height: a.height ?? null,
    dataBase64: Buffer.from(a.buffer).toString('base64'),
  }));

  const fonts = (session.stagedFonts || []).map((f) => ({
    assetId: f.tempAssetId,
    family: f.family,
    weight: f.weight || '400',
    style: f.style || 'normal',
    unicodeRange: f.unicodeRange || '',
    fileName: f.fileName,
    mimeType: f.mimeType,
    byteSize: f.byteSize,
    dataBase64: Buffer.from(f.buffer).toString('base64'),
  }));

  const missingFonts = Array.isArray(check.snapshot?.document?.metadata?.missingFonts)
    ? check.snapshot.document.metadata.missingFonts
    : [];

  previewSessions.delete(session.previewId);

  return {
    mode: 'demo-package',
    defaultTitle: session.defaultTitle,
    sourceUrl: session.sourceUrl,
    snapshot: check.snapshot,
    importedPagesNodes,
    assets,
    fonts,
    missingFonts,
    totals: session.reconstructed.totals,
    diagnostics: session.reconstructed.diagnostics,
    responsive: session.reconstructed.responsive,
    assetStats: session.assetStats || null,
  };
}

export function clearAllWebToFramePreviewSessions() {
  previewSessions.clear();
}
