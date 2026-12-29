import fs from 'node:fs';
import { getDatabase } from '../database/client.js';
import {
  deleteUserAsset,
  listDocumentFonts,
  listProjectAssets,
  removeProjectFont,
  uploadProjectAsset,
  uploadProjectFont,
} from '../services/assetService.js';
import { resolveSafeStoragePath } from '../storage/paths.js';

function respondAssetError(res, err) {
  const status = typeof err?.status === 'number' ? err.status : 500;
  res.status(status).json({
    error: err?.message || 'Asset request failed.',
    code: err?.code || 'ASSET_ERROR',
    ...(err?.details ? { details: err.details } : {}),
  });
}

export function apiListProjectAssets(req, res) {
  try {
    const assets = listProjectAssets({
      userId: req.auth.user.id,
      projectIdentifier: req.params.slug,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({ assets, count: assets.length });
  } catch (err) {
    respondAssetError(res, err);
  }
}

export function apiUploadProjectAsset(req, res) {
  try {
    const asset = uploadProjectAsset({
      userId: req.auth.user.id,
      projectIdentifier: req.params.slug,
      fileName: req.body?.fileName,
      mimeType: req.body?.mimeType,
      dataBase64: req.body?.dataBase64,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(201).json({ asset });
  } catch (err) {
    respondAssetError(res, err);
  }
}

export function apiDeleteAsset(req, res) {
  try {
    const result = deleteUserAsset({
      userId: req.auth.user.id,
      assetId: req.params.id,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json(result);
  } catch (err) {
    respondAssetError(res, err);
  }
}

export function apiListProjectFonts(req, res) {
  try {
    const fonts = listDocumentFonts({
      userId: req.auth.user.id,
      projectIdentifier: req.params.slug,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).json(fonts);
  } catch (err) {
    respondAssetError(res, err);
  }
}

export function apiUploadProjectFont(req, res) {
  try {
    const result = uploadProjectFont({
      userId: req.auth.user.id,
      projectIdentifier: req.params.slug,
      fileName: req.body?.fileName,
      family: req.body?.family,
      weight: req.body?.weight,
      style: req.body?.style,
      mimeType: req.body?.mimeType,
      dataBase64: req.body?.dataBase64,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(result.deduplicated ? 200 : 201).json(result);
  } catch (err) {
    respondAssetError(res, err);
  }
}

export function apiDeleteProjectFont(req, res) {
  try {
    const result = removeProjectFont({
      userId: req.auth.user.id,
      projectIdentifier: req.params.slug,
      assetId: req.params.assetId,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).json(result);
  } catch (err) {
    respondAssetError(res, err);
  }
}

export function getProtectedAsset(req, res) {
  const assetId = req.params.id;
  const userId = req.auth.user.id;
  const { sqlite } = getDatabase();

  const asset = sqlite
    .prepare(
      `SELECT
        a.id,
        a.user_id AS userId,
        a.document_id AS documentId,
        a.file_name AS fileName,
        a.mime_type AS mimeType,
        a.storage_path AS storagePath,
        d.user_id AS documentUserId
       FROM assets a
       LEFT JOIN documents d ON d.id = a.document_id
       WHERE a.id = ?`,
    )
    .get(assetId);

  if (!asset) {
    res.status(404).json({ error: 'Asset not found.', code: 'ASSET_NOT_FOUND' });
    return;
  }

  const ownerId = asset.userId || asset.documentUserId;
  if (!ownerId || ownerId !== userId) {
    res.status(403).json({ error: 'Forbidden asset access.', code: 'FORBIDDEN_ASSET' });
    return;
  }

  let resolvedPath;
  try {
    resolvedPath = resolveSafeStoragePath('assets', asset.storagePath);
  } catch {
    res.status(400).json({ error: 'Invalid asset path.', code: 'INVALID_ASSET_PATH' });
    return;
  }

  if (!fs.existsSync(resolvedPath)) {
    res.status(404).json({ error: 'Asset binary is missing from storage.', code: 'ASSET_MISSING' });
    return;
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  if (asset.mimeType === 'image/svg+xml') {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  }
  res.type(asset.mimeType || 'application/octet-stream');
  res.sendFile(resolvedPath);
}
