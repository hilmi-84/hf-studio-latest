import fs from 'node:fs';
import {
  buildHandoffBundle,
  extractRasterDimensionsFromBytes,
  packageHandoffBundleAsZip,
  sanitizeExportFileName,
} from '../../../../packages/editor-core/src/index.js';
import { extractSvgDimensions } from '../../../../packages/shared/src/index.js';
import { getDatabase } from '../database/client.js';
import { getProjectForEditor } from '../services/projectService.js';
import { loadDocumentForSharedAccess } from '../services/shareService.js';
import { resolveSafeStoragePath } from '../storage/paths.js';

const MAX_HANDOFF_NODES = 10000;

function respondHandoffError(res, err, fallbackMessage = 'Handoff export failed.') {
  const status = typeof err?.status === 'number' ? err.status : 500;
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json({
    error: status >= 500 ? fallbackMessage : (err?.message || fallbackMessage),
    code: err?.code || 'HANDOFF_EXPORT_ERROR',
  });
}

function countScopedNodes(engine, pageId, nodeIds) {
  const visited = new Set();
  const stack = [];

  if (Array.isArray(nodeIds) && nodeIds.length > 0) {
    for (const id of nodeIds) {
      if (id) stack.push(id);
    }
  } else if (pageId) {
    const page = typeof engine.getReadonlyPage === 'function'
      ? engine.getReadonlyPage(pageId)
      : engine.getPage(pageId);
    for (const rid of page?.rootNodeIds || []) {
      stack.push(rid);
    }
  }

  while (stack.length > 0) {
    const currentId = stack.pop();
    if (!currentId || visited.has(currentId)) continue;
    const node = typeof engine.getReadonlyNode === 'function'
      ? engine.getReadonlyNode(currentId)
      : engine.getNode(currentId);
    if (!node) continue;
    visited.add(currentId);
    if (visited.size > MAX_HANDOFF_NODES) {
      return visited.size;
    }
    if (Array.isArray(node.childIds)) {
      for (let i = node.childIds.length - 1; i >= 0; i -= 1) {
        stack.push(node.childIds[i]);
      }
    }
  }

  return visited.size;
}

function loadDocumentAssetMetadataAndBinaries({ documentId, isOwner, ownerUserId, assetUrlPrefix }) {
  const { sqlite } = getDatabase();
  const rows = isOwner && ownerUserId
    ? sqlite
        .prepare(
          `SELECT id, document_id AS documentId, file_name AS fileName, mime_type AS mimeType, byte_size AS byteSize, storage_path AS storagePath
           FROM assets
           WHERE document_id = ? AND user_id = ?
           ORDER BY created_at DESC`,
        )
        .all(documentId, ownerUserId)
    : sqlite
        .prepare(
          `SELECT id, document_id AS documentId, file_name AS fileName, mime_type AS mimeType, byte_size AS byteSize, storage_path AS storagePath
           FROM assets
           WHERE document_id = ?
           ORDER BY created_at DESC`,
        )
        .all(documentId);

  const enrichedAssets = [];
  const binaryMap = new Map();
  const includedAssetIds = new Set();

  for (const row of rows) {
    let width = null;
    let height = null;
    let bytes = null;

    if (row.storagePath) {
      try {
        const diskPath = resolveSafeStoragePath('assets', row.storagePath);
        if (fs.existsSync(diskPath)) {
          bytes = fs.readFileSync(diskPath);
          if (row.mimeType === 'image/svg+xml') {
            const dims = extractSvgDimensions(bytes.toString('utf8'));
            width = dims?.width ?? null;
            height = dims?.height ?? null;
          } else {
            const dims = extractRasterDimensionsFromBytes(new Uint8Array(bytes), row.mimeType);
            width = dims?.width ?? null;
            height = dims?.height ?? null;
          }
          binaryMap.set(row.id, new Uint8Array(bytes));
          includedAssetIds.add(row.id);
        }
      } catch {
        // Safely omit invalid or unreachable asset storage entries without leaking filesystem paths
      }
    }

    enrichedAssets.push({
      id: row.id,
      fileName: row.fileName,
      mimeType: row.mimeType,
      byteSize: Number(row.byteSize),
      width,
      height,
      url: `${assetUrlPrefix}/${encodeURIComponent(row.id)}`,
    });
  }

  return { enrichedAssets, binaryMap, includedAssetIds };
}

function executeHandoffForLoadedProject(req, res, loaded, { isOwner = false, ownerUserId = null, assetUrlPrefix = '/api/assets' } = {}) {
  const body = req.body || {};
  const doc = loaded.engine.getReadonlyDocument
    ? loaded.engine.getReadonlyDocument(loaded.doc.id)
    : loaded.engine.getDocument(loaded.doc.id);

  const requestedPageId = typeof body.pageId === 'string' && body.pageId.trim()
    ? body.pageId.trim()
    : (loaded.activePageId || doc?.activePageId || doc?.pageIds?.[0] || null);

  if (!requestedPageId || !doc?.pageIds?.includes(requestedPageId)) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(400).json({ error: 'Invalid target page for handoff export.', code: 'INVALID_HANDOFF_PAGE' });
    return;
  }

  const rawNodeIds = Array.isArray(body.nodeIds)
    ? body.nodeIds.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim())
    : [];
  const validNodeIds = rawNodeIds.filter((id) => {
    const node = loaded.engine.getReadonlyNode ? loaded.engine.getReadonlyNode(id) : loaded.engine.getNode(id);
    return Boolean(node && node.pageId === requestedPageId);
  });

  if (rawNodeIds.length > 0 && validNodeIds.length === 0) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(400).json({ error: 'No valid nodes found in target page.', code: 'INVALID_HANDOFF_TARGET' });
    return;
  }

  const scopedNodeCount = countScopedNodes(loaded.engine, requestedPageId, validNodeIds);
  if (scopedNodeCount > MAX_HANDOFF_NODES) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(400).json({
      error: `Handoff export scope exceeds maximum supported limit (${MAX_HANDOFF_NODES} layers). Select a smaller container or section.`,
      code: 'HANDOFF_SCOPE_TOO_LARGE',
    });
    return;
  }

  const { enrichedAssets, binaryMap, includedAssetIds } = loadDocumentAssetMetadataAndBinaries({
    documentId: loaded.doc.id,
    isOwner,
    ownerUserId,
    assetUrlPrefix,
  });

  const bundle = buildHandoffBundle(loaded.engine, loaded.doc.id, {
    pageId: requestedPageId,
    nodeIds: validNodeIds,
    assets: enrichedAssets,
    includedAssetIds,
    projectTitle: loaded.project.title,
  });

  const missingAssets = bundle.assets.filter((a) => !includedAssetIds.has(a.assetId));
  if (missingAssets.length > 0) {
    bundle.report.approximated.push(
      `${missingAssets.length} referenced asset(s) did not have a stored binary available to embed in assets/.`,
    );
  }

  if (body.format === 'preview') {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      manifest: bundle.manifest,
      report: bundle.report,
      tokensCss: bundle.tokensCss,
      css: bundle.css,
      html: bundle.htmlFragment,
      fullHtml: bundle.html,
      ejs: bundle.ejs,
      assets: bundle.assets,
    });
    return;
  }

  const scopedBinaries = new Map();
  for (const asset of bundle.assets) {
    if (binaryMap.has(asset.assetId)) {
      scopedBinaries.set(asset.assetId, binaryMap.get(asset.assetId));
    }
  }
  for (const font of bundle.fonts || []) {
    if (binaryMap.has(font.assetId)) {
      scopedBinaries.set(font.assetId, binaryMap.get(font.assetId));
    }
  }

  const zipBytes = packageHandoffBundleAsZip(bundle, scopedBinaries);
  const fileName = sanitizeExportFileName(`${body.fileName || loaded.project.title}-handoff`, {
    extension: 'zip',
  });

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.status(200).send(Buffer.from(zipBytes));
}

export function apiExportProjectHandoff(req, res) {
  try {
    const loaded = getProjectForEditor({
      userId: req.auth.user.id,
      slug: req.params.slug,
    });
    executeHandoffForLoadedProject(req, res, loaded, {
      isOwner: true,
      ownerUserId: req.auth.user.id,
      assetUrlPrefix: '/api/assets',
    });
  } catch (err) {
    respondHandoffError(res, err);
  }
}

export function apiExportSharedHandoff(req, res) {
  try {
    const loaded = loadDocumentForSharedAccess({
      documentIdentifier: req.params.documentId,
      authUser: req.auth?.user || null,
      routeMode: 'view',
    });
    const isOwner = Boolean(loaded.access?.isOwner);
    const assetUrlPrefix = isOwner
      ? '/api/assets'
      : `/api/share/frame/${encodeURIComponent(loaded.project.urlId)}/assets`;
    executeHandoffForLoadedProject(req, res, loaded, {
      isOwner,
      ownerUserId: isOwner ? loaded.doc.userId : null,
      assetUrlPrefix,
    });
  } catch (err) {
    respondHandoffError(res, err);
  }
}
