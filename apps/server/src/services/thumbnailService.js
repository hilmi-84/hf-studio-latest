import crypto from 'node:crypto';
import fs from 'node:fs';
import { getDatabase } from '../database/client.js';
import { AppHttpError } from '../security/crypto.js';
import { ensureStorageDirectories, resolveSafeStoragePath } from '../storage/paths.js';

export const THUMBNAIL_WIDTH = 640;
export const THUMBNAIL_HEIGHT = 400;
export const MAX_THUMBNAIL_BYTES = 512 * 1024; // 512 KiB

export const ALLOWED_THUMBNAIL_MIMES = new Map([
  ['image/webp', '.webp'],
  ['image/png', '.png'],
]);

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROJECT_URL_ID_RE = /^design_[a-zA-Z0-9_-]{3,80}$/;

function parseJsonObjectSafe(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function extractThumbnailMeta(rawMetadataJson) {
  const obj = typeof rawMetadataJson === 'string'
    ? parseJsonObjectSafe(rawMetadataJson)
    : (rawMetadataJson && typeof rawMetadataJson === 'object' && !Array.isArray(rawMetadataJson) ? rawMetadataJson : {});

  const thumb = obj._thumbnail;
  if (!thumb || typeof thumb !== 'object' || Array.isArray(thumb)) {
    return { revision: null, updatedAt: null };
  }

  const rev = Number(thumb.revision);
  const updatedAt = Number(thumb.updatedAt);
  return {
    revision: Number.isInteger(rev) && rev >= 1 ? rev : null,
    updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : null,
  };
}

export function stripInternalDocumentMetadata(rawMetadataJson) {
  const obj = typeof rawMetadataJson === 'string'
    ? parseJsonObjectSafe(rawMetadataJson)
    : (rawMetadataJson && typeof rawMetadataJson === 'object' && !Array.isArray(rawMetadataJson) ? { ...rawMetadataJson } : {});
  if ('_thumbnail' in obj) {
    delete obj._thumbnail;
  }
  if ('_share' in obj) {
    delete obj._share;
  }
  return obj;
}

export function formatThumbnailUrl(documentId, thumbnailPath, thumbnailUpdatedAt = null) {
  if (!documentId || typeof thumbnailPath !== 'string' || thumbnailPath.trim() === '') {
    return null;
  }
  const base = `/api/projects/${encodeURIComponent(String(documentId))}/thumbnail`;
  const ver = Number(thumbnailUpdatedAt);
  return Number.isFinite(ver) && ver > 0 ? `${base}?v=${Math.floor(ver)}` : base;
}

export function detectThumbnailMimeFromMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89
    && buffer[1] === 0x50
    && buffer[2] === 0x4e
    && buffer[3] === 0x47
    && buffer[4] === 0x0d
    && buffer[5] === 0x0a
    && buffer[6] === 0x1a
    && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  return null;
}

export function decodeBase64ThumbnailPayload(rawPayload) {
  if (typeof rawPayload !== 'string' || rawPayload.trim() === '') {
    throw new AppHttpError(400, 'Thumbnail image payload is required.', 'INVALID_THUMBNAIL_DATA');
  }

  let base64 = rawPayload.trim();
  const dataUriMatch = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(base64);
  let dataUriMime = null;
  if (dataUriMatch) {
    dataUriMime = dataUriMatch[1].toLowerCase();
    base64 = dataUriMatch[2].trim();
  }

  if (dataUriMime && !ALLOWED_THUMBNAIL_MIMES.has(dataUriMime)) {
    throw new AppHttpError(
      415,
      'Unsupported thumbnail format. Allowed types: WebP and PNG.',
      'UNSUPPORTED_THUMBNAIL_TYPE',
    );
  }

  const compact = base64.replace(/\s+/g, '');
  if (!compact || compact.length % 4 !== 0 || !BASE64_RE.test(compact)) {
    throw new AppHttpError(400, 'Thumbnail payload must be valid base64 data.', 'INVALID_THUMBNAIL_DATA');
  }

  const estimatedBytes = Math.floor((compact.length * 3) / 4);
  if (estimatedBytes > MAX_THUMBNAIL_BYTES + 4) {
    throw new AppHttpError(
      413,
      `Thumbnail exceeds maximum allowed size of ${Math.floor(MAX_THUMBNAIL_BYTES / 1024)} KiB.`,
      'THUMBNAIL_TOO_LARGE',
    );
  }

  const buffer = Buffer.from(compact, 'base64');
  if (buffer.length === 0) {
    throw new AppHttpError(400, 'Thumbnail payload cannot be empty.', 'EMPTY_THUMBNAIL');
  }
  if (buffer.length > MAX_THUMBNAIL_BYTES) {
    throw new AppHttpError(
      413,
      `Thumbnail exceeds maximum allowed size of ${Math.floor(MAX_THUMBNAIL_BYTES / 1024)} KiB.`,
      'THUMBNAIL_TOO_LARGE',
    );
  }

  return { buffer, dataUriMime };
}

const TRANSIENT_UNLINK_CODES = new Set(['EBUSY', 'EPERM', 'EAGAIN']);

export function unlinkUnusedThumbnailPaths(thumbnailPaths) {
  if (!Array.isArray(thumbnailPaths) || thumbnailPaths.length === 0) {
    return { attempted: 0, unlinked: 0, failed: 0, failures: [] };
  }

  let attempted = 0;
  let unlinked = 0;
  let failed = 0;
  const failures = [];

  for (const relPath of thumbnailPaths) {
    if (typeof relPath !== 'string' || relPath.trim() === '') continue;
    const cleanRel = relPath.trim();
    attempted += 1;
    let lastErr = null;
    let removed = false;
    let resolvedFull = null;

    try {
      resolvedFull = resolveSafeStoragePath('thumbnails', cleanRel);
    } catch (err) {
      failed += 1;
      failures.push({ bucket: 'thumbnails', path: cleanRel, code: err?.code || 'INVALID_PATH' });
      console.warn('[HF Studio Storage Cleanup] Skipped invalid thumbnail target:', cleanRel, err?.code || 'INVALID_PATH');
      continue;
    }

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
        if (!TRANSIENT_UNLINK_CODES.has(err?.code)) {
          break;
        }
      }
    }

    if (!removed && lastErr) {
      failed += 1;
      failures.push({ bucket: 'thumbnails', path: cleanRel, code: lastErr?.code || 'UNLINK_ERROR' });
      console.warn('[HF Studio Storage Cleanup] Deferred thumbnail unlink failed:', cleanRel, lastErr?.code || 'UNLINK_ERROR');
    }
  }

  return { attempted, unlinked, failed, failures };
}

function resolveOwnedDocumentRow(sqlite, userId, identifier) {
  if (!userId || !identifier) return null;
  const key = String(identifier).trim();
  if (!key) return null;

  const baseSelect = `
    SELECT id, user_id, slug, revision, thumbnail_path, metadata_json, is_trashed, updated_at, last_opened_at
    FROM documents
  `;

  if (key.startsWith('design_')) {
    if (!PROJECT_URL_ID_RE.test(key)) return null;
    const suffix = key.slice('design_'.length);
    const dbId = `doc_${UUID_RE.test(suffix) ? suffix.toLowerCase() : suffix}`;
    return sqlite.prepare(`${baseSelect} WHERE user_id = ? AND id = ?`).get(userId, dbId) || null;
  }

  if (UUID_RE.test(key)) {
    return sqlite.prepare(`${baseSelect} WHERE user_id = ? AND id = ?`).get(userId, `doc_${key.toLowerCase()}`) || null;
  }

  const byId = sqlite.prepare(`${baseSelect} WHERE user_id = ? AND id = ?`).get(userId, key);
  if (byId) return byId;

  return sqlite.prepare(`${baseSelect} WHERE user_id = ? AND slug = ?`).get(userId, key) || null;
}

export function saveProjectThumbnail({
  userId,
  projectIdentifier,
  sourceRevision,
  mimeType = '',
  dataBase64,
  width = THUMBNAIL_WIDTH,
  height = THUMBNAIL_HEIGHT,
  onBeforeDbCommit = null,
} = {}) {
  const numericRevision = Number(sourceRevision);
  if (!Number.isInteger(numericRevision) || numericRevision < 1) {
    throw new AppHttpError(400, 'A valid sourceRevision integer is required.', 'INVALID_THUMBNAIL_REVISION');
  }

  const numericWidth = Number(width);
  const numericHeight = Number(height);
  if (!Number.isInteger(numericWidth) || numericWidth <= 0 || numericWidth > 2048
    || !Number.isInteger(numericHeight) || numericHeight <= 0 || numericHeight > 2048) {
    throw new AppHttpError(400, 'Thumbnail dimensions are invalid.', 'INVALID_THUMBNAIL_DIMENSIONS');
  }

  const { sqlite } = getDatabase();
  const initialRow = resolveOwnedDocumentRow(sqlite, userId, projectIdentifier);
  if (!initialRow) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (initialRow.is_trashed) {
    throw new AppHttpError(409, 'Restore this project from Trash before updating its thumbnail.', 'PROJECT_TRASHED');
  }
  if (numericRevision > Number(initialRow.revision || 1)) {
    throw new AppHttpError(400, 'Thumbnail sourceRevision exceeds the saved document revision.', 'INVALID_THUMBNAIL_REVISION');
  }

  const { buffer, dataUriMime } = decodeBase64ThumbnailPayload(dataBase64);
  const explicitMime = String(mimeType || '').trim().toLowerCase();
  if (explicitMime && dataUriMime && explicitMime !== dataUriMime) {
    throw new AppHttpError(
      400,
      'Declared thumbnail MIME type does not match the data URI MIME type.',
      'THUMBNAIL_MIME_MISMATCH',
    );
  }

  const declaredMime = explicitMime || dataUriMime || '';
  if (!ALLOWED_THUMBNAIL_MIMES.has(declaredMime)) {
    throw new AppHttpError(
      415,
      'Unsupported thumbnail format. Allowed types: WebP and PNG.',
      'UNSUPPORTED_THUMBNAIL_TYPE',
    );
  }

  const detectedMime = detectThumbnailMimeFromMagicBytes(buffer);
  if (!detectedMime || detectedMime !== declaredMime) {
    throw new AppHttpError(
      400,
      'Thumbnail binary content does not match the declared image format.',
      'THUMBNAIL_MIME_MISMATCH',
    );
  }

  const ext = ALLOWED_THUMBNAIL_MIMES.get(detectedMime);
  const storageFileName = `${crypto.randomUUID()}${ext}`;

  ensureStorageDirectories();
  const resolvedDiskPath = resolveSafeStoragePath('thumbnails', storageFileName);
  fs.writeFileSync(resolvedDiskPath, buffer, { flag: 'wx' });

  const now = Date.now();
  let previousPathToUnlink = null;
  let updatedDocId = null;

  try {
    const tx = sqlite.transaction(() => {
      const docRow = resolveOwnedDocumentRow(sqlite, userId, initialRow.id);
      if (!docRow) {
        throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
      }
      if (docRow.is_trashed) {
        throw new AppHttpError(409, 'Restore this project from Trash before updating its thumbnail.', 'PROJECT_TRASHED');
      }

      const currentDocRev = Number(docRow.revision || 1);
      if (numericRevision > currentDocRev) {
        throw new AppHttpError(
          400,
          'Thumbnail sourceRevision exceeds the saved document revision.',
          'INVALID_THUMBNAIL_REVISION',
          { sourceRevision: numericRevision, documentRevision: currentDocRev },
        );
      }

      const prevThumbMeta = extractThumbnailMeta(docRow.metadata_json);
      if (prevThumbMeta.revision !== null && numericRevision < prevThumbMeta.revision) {
        throw new AppHttpError(
          409,
          'Thumbnail revision is older than the latest saved thumbnail.',
          'STALE_THUMBNAIL_REVISION',
          {
            sourceRevision: numericRevision,
            latestThumbnailRevision: prevThumbMeta.revision,
            documentRevision: currentDocRev,
          },
        );
      }

      if (typeof onBeforeDbCommit === 'function') {
        onBeforeDbCommit({
          documentId: docRow.id,
          storageFileName,
          resolvedDiskPath,
        });
      }

      const metaObj = parseJsonObjectSafe(docRow.metadata_json);
      metaObj._thumbnail = {
        revision: numericRevision,
        updatedAt: now,
        width: numericWidth,
        height: numericHeight,
        mimeType: detectedMime,
      };

      const oldThumbPath = typeof docRow.thumbnail_path === 'string' && docRow.thumbnail_path.trim()
        ? docRow.thumbnail_path.trim()
        : null;

      // Metadata-only update: NEVER modify revision, updated_at, or last_opened_at.
      sqlite
        .prepare(
          `UPDATE documents
           SET thumbnail_path = ?,
               metadata_json = ?
           WHERE id = ? AND user_id = ?`,
        )
        .run(storageFileName, JSON.stringify(metaObj), docRow.id, userId);

      updatedDocId = docRow.id;

      if (oldThumbPath && oldThumbPath !== storageFileName) {
        const refRow = sqlite
          .prepare('SELECT COUNT(*) AS count FROM documents WHERE thumbnail_path = ?')
          .get(oldThumbPath);
        if (Number(refRow?.count ?? 0) === 0) {
          previousPathToUnlink = oldThumbPath;
        }
      }
    });

    tx.immediate();
  } catch (err) {
    try {
      fs.rmSync(resolvedDiskPath, { force: true });
    } catch {
      // Best-effort cleanup of orphan newly written file after DB rollback
    }
    throw err;
  }

  // Delete replaced thumbnail only after DB commit succeeds
  if (previousPathToUnlink) {
    unlinkUnusedThumbnailPaths([previousPathToUnlink]);
  }

  return {
    documentId: updatedDocId,
    sourceRevision: numericRevision,
    thumbnailRevision: numericRevision,
    thumbnailUpdatedAt: now,
    thumbnailUrl: formatThumbnailUrl(updatedDocId, storageFileName, now),
    mimeType: detectedMime,
    byteSize: buffer.length,
    width: numericWidth,
    height: numericHeight,
  };
}

export function getProjectThumbnailForServe({ userId, projectIdentifier } = {}) {
  const { sqlite } = getDatabase();
  const docRow = resolveOwnedDocumentRow(sqlite, userId, projectIdentifier);
  if (!docRow) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }

  const relPath = typeof docRow.thumbnail_path === 'string' ? docRow.thumbnail_path.trim() : '';
  if (!relPath) {
    throw new AppHttpError(404, 'Project thumbnail not found.', 'THUMBNAIL_NOT_FOUND');
  }

  let resolvedPath;
  try {
    resolvedPath = resolveSafeStoragePath('thumbnails', relPath);
  } catch {
    throw new AppHttpError(404, 'Project thumbnail not found.', 'THUMBNAIL_NOT_FOUND');
  }

  if (!fs.existsSync(resolvedPath)) {
    throw new AppHttpError(404, 'Thumbnail binary is missing from storage.', 'THUMBNAIL_MISSING');
  }

  let detectedMime = null;
  let fd = null;
  try {
    fd = fs.openSync(resolvedPath, 'r');
    const header = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, header, 0, 12, 0);
    if (bytesRead >= 12) {
      detectedMime = detectThumbnailMimeFromMagicBytes(header);
    }
  } catch {
    detectedMime = null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close failure
      }
    }
  }

  if (!detectedMime || !ALLOWED_THUMBNAIL_MIMES.has(detectedMime)) {
    throw new AppHttpError(404, 'Thumbnail binary is invalid or corrupted.', 'THUMBNAIL_CORRUPT');
  }

  return {
    documentId: docRow.id,
    mimeType: detectedMime,
    resolvedPath,
  };
}
