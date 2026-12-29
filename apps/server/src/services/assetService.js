import crypto from 'node:crypto';
import fs from 'node:fs';
import { getDatabase } from '../database/client.js';
import { AppHttpError, generateEntityId } from '../security/crypto.js';
import { ensureStorageDirectories, resolveSafeStoragePath } from '../storage/paths.js';
import { recordAuditLog } from './auditService.js';
import { getProjectByIdentifier } from './projectService.js';
import { collectReferencedAssetIds } from '../../../../packages/graphics-engine/src/index.js';
import { collectComponentOverrideAssetIds } from '../../../../packages/document-engine/src/index.js';
import {
  isLikelySvgText,
  sanitizeSvgContent,
} from '../../../../packages/shared/src/index.js';

import {
  FONT_FAMILIES,
  isSafeCustomFontFamily,
} from '../../../../packages/text-engine/src/index.js';

export const MAX_ASSET_BYTES = 2 * 1024 * 1024; // 2 MiB binary cap (fits inside 4 MiB JSON body limit)

export const ALLOWED_IMAGE_MIMES = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['image/avif', '.avif'],
  ['image/gif', '.gif'],
  ['image/svg+xml', '.svg'],
]);

export const ALLOWED_FONT_MIMES = new Map([
  ['font/woff2', '.woff2'],
  ['font/woff', '.woff'],
  ['font/ttf', '.ttf'],
  ['font/otf', '.otf'],
]);

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Strips directory segments, control characters, and unsafe characters from user-supplied filenames.
 */
export function sanitizeAssetFileName(rawName, fallbackExt = '.bin') {
  const base = typeof rawName === 'string'
    ? rawName.replace(/\\/g, '/').split('/').pop() || ''
    : '';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return `asset${fallbackExt}`;
  }
  return cleaned;
}

/**
 * Validates binary magic bytes for supported raster images and XML/SVG signature for SVG.
 * Returns the detected MIME type or null if unrecognized.
 */
export function detectImageMimeFromMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8
    && buffer[0] === 0x89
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

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // GIF: GIF87a or GIF89a
  if (buffer.length >= 6) {
    const gifSig = buffer.subarray(0, 6).toString('ascii');
    if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
      return 'image/gif';
    }
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12
    && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // AVIF: ISOBMFF ftyp container with valid avif/avis major or compatible brand
  if (isValidAvifBuffer(buffer)) {
    return 'image/avif';
  }

  // SVG: strictly UTF-8 text containing root <svg> element without null bytes
  if (!buffer.includes(0)) {
    const text = buffer.toString('utf8');
    if (isLikelySvgText(text)) {
      return 'image/svg+xml';
    }
  }

  return null;
}

/**
 * Validate an AVIF container strictly via ISOBMFF `ftyp` box structure and brand identifiers.
 * Rejects spoofed `.avif` extensions, truncated headers, and non-AVIF MP4/HEIC containers.
 */
export function isValidAvifBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    return false;
  }
  const boxSize = buffer.readUInt32BE(0);
  const boxType = buffer.subarray(4, 8).toString('ascii');
  if (boxType !== 'ftyp') return false;
  if (boxSize < 16 || boxSize > buffer.length || boxSize > 4096) return false;
  if ((boxSize - 16) % 4 !== 0) return false;

  const majorBrand = buffer.subarray(8, 12).toString('ascii');
  const avifBrands = new Set(['avif', 'avis']);
  const allowedContainerMajors = new Set(['avif', 'avis', 'mif1', 'msf1', 'heic', 'heix']);
  if (!allowedContainerMajors.has(majorBrand)) {
    return false;
  }

  if (avifBrands.has(majorBrand)) {
    return true;
  }

  for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
    const compat = buffer.subarray(offset, offset + 4).toString('ascii');
    if (avifBrands.has(compat)) {
      return true;
    }
  }
  return false;
}

/**
 * Validate binary webfont magic signatures for WOFF2, WOFF, TTF, and OTF.
 */
export function detectFontMimeFromMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }
  const sig = buffer.subarray(0, 4).toString('ascii');
  if (sig === 'wOF2') {
    const declaredLen = buffer.readUInt32BE(8);
    if (declaredLen >= 48 && declaredLen <= buffer.length + 16) {
      return 'font/woff2';
    }
    return null;
  }
  if (sig === 'wOFF') {
    const declaredLen = buffer.readUInt32BE(8);
    if (declaredLen >= 44 && declaredLen <= buffer.length + 16) {
      return 'font/woff';
    }
    return null;
  }
  if (sig === 'OTTO') {
    return 'font/otf';
  }
  if (
    (buffer[0] === 0x00 && buffer[1] === 0x01 && buffer[2] === 0x00 && buffer[3] === 0x00)
    || sig === 'true'
  ) {
    const numTables = buffer.readUInt16BE(4);
    if (numTables > 0 && numTables <= 200) {
      return 'font/ttf';
    }
    return null;
  }
  return null;
}

/**
 * Validates and decodes a base64 (or data-URI-prefixed base64) payload safely.
 */
export function decodeBase64AssetPayload(rawPayload) {
  if (typeof rawPayload !== 'string' || rawPayload.trim() === '') {
    throw new AppHttpError(400, 'Asset payload is required.', 'INVALID_ASSET_DATA');
  }

  let base64 = rawPayload.trim();
  const dataUriMatch = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(base64);
  let dataUriMime = null;
  if (dataUriMatch) {
    dataUriMime = dataUriMatch[1].toLowerCase();
    base64 = dataUriMatch[2].trim();
  }

  const compact = base64.replace(/\s+/g, '');
  if (!compact || compact.length % 4 !== 0 || !BASE64_RE.test(compact)) {
    throw new AppHttpError(400, 'Asset payload must be valid base64 data.', 'INVALID_ASSET_DATA');
  }

  const estimatedBytes = Math.floor((compact.length * 3) / 4);
  if (estimatedBytes > MAX_ASSET_BYTES + 4) {
    throw new AppHttpError(
      413,
      `Asset exceeds maximum allowed size of ${Math.floor(MAX_ASSET_BYTES / (1024 * 1024))} MB.`,
      'ASSET_TOO_LARGE',
    );
  }

  const buffer = Buffer.from(compact, 'base64');
  if (buffer.length === 0) {
    throw new AppHttpError(400, 'Asset payload cannot be empty.', 'EMPTY_ASSET');
  }
  if (buffer.length > MAX_ASSET_BYTES) {
    throw new AppHttpError(
      413,
      `Asset exceeds maximum allowed size of ${Math.floor(MAX_ASSET_BYTES / (1024 * 1024))} MB.`,
      'ASSET_TOO_LARGE',
    );
  }

  return { buffer, dataUriMime };
}

function formatAssetResponse(row) {
  return {
    id: row.id,
    documentId: row.documentId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    byteSize: Number(row.byteSize),
    url: `/api/assets/${encodeURIComponent(row.id)}`,
    createdAt: Number(row.createdAt),
  };
}

export function listProjectAssets({ userId, projectIdentifier } = {}) {
  const project = getProjectByIdentifier(userId, projectIdentifier);
  if (!project) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }

  const { sqlite } = getDatabase();
  const rows = sqlite
    .prepare(
      `SELECT
        id,
        document_id AS documentId,
        file_name AS fileName,
        mime_type AS mimeType,
        byte_size AS byteSize,
        created_at AS createdAt
       FROM assets
       WHERE document_id = ? AND user_id = ?
       ORDER BY created_at DESC`,
    )
    .all(project.id, userId);

  return rows.map(formatAssetResponse);
}

export function uploadProjectAsset({
  userId,
  projectIdentifier,
  fileName,
  mimeType,
  dataBase64,
} = {}) {
  const project = getProjectByIdentifier(userId, projectIdentifier);
  if (!project) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (project.isTrashed) {
    throw new AppHttpError(409, 'Restore this project from Trash before uploading assets.', 'PROJECT_TRASHED');
  }

  const { buffer: rawBuffer, dataUriMime } = decodeBase64AssetPayload(dataBase64);
  const explicitMime = String(mimeType || '').trim().toLowerCase();
  if (explicitMime && dataUriMime && explicitMime !== dataUriMime) {
    throw new AppHttpError(
      400,
      'Declared MIME type does not match the data URI MIME type.',
      'ASSET_MIME_MISMATCH',
    );
  }
  const declaredMime = explicitMime || dataUriMime || '';

  if (!ALLOWED_IMAGE_MIMES.has(declaredMime)) {
    throw new AppHttpError(
      415,
      'Unsupported asset type. Allowed types: PNG, JPEG, WebP, AVIF, GIF, and sanitized SVG.',
      'UNSUPPORTED_ASSET_TYPE',
    );
  }

  const detectedMime = detectImageMimeFromMagicBytes(rawBuffer);
  if (!detectedMime || detectedMime !== declaredMime) {
    throw new AppHttpError(
      400,
      'Asset binary content does not match the declared image type.',
      'ASSET_MIME_MISMATCH',
    );
  }

  let buffer = rawBuffer;
  if (detectedMime === 'image/svg+xml') {
    const sanitized = sanitizeSvgContent(rawBuffer.toString('utf8'));
    if (!sanitized.valid || !sanitized.svgText) {
      throw new AppHttpError(
        400,
        sanitized.reason || 'SVG content failed security sanitization.',
        'INVALID_SVG_CONTENT',
      );
    }
    buffer = Buffer.from(sanitized.svgText, 'utf8');
    if (buffer.length > MAX_ASSET_BYTES) {
      throw new AppHttpError(
        413,
        `Asset exceeds maximum allowed size of ${Math.floor(MAX_ASSET_BYTES / (1024 * 1024))} MB.`,
        'ASSET_TOO_LARGE',
      );
    }
  }

  const ext = ALLOWED_IMAGE_MIMES.get(detectedMime);
  const safeFileName = sanitizeAssetFileName(fileName, ext);
  const assetId = generateEntityId('ast');
  const storageFileName = `${crypto.randomUUID()}${ext}`;

  ensureStorageDirectories();
  const resolvedDiskPath = resolveSafeStoragePath('assets', storageFileName);
  const { sqlite } = getDatabase();
  const now = Date.now();

  fs.writeFileSync(resolvedDiskPath, buffer, { flag: 'wx' });

  try {
    const tx = sqlite.transaction(() => {
      const ownedDoc = sqlite
        .prepare('SELECT id, is_trashed AS isTrashed FROM documents WHERE id = ? AND user_id = ?')
        .get(project.id, userId);
      if (!ownedDoc) {
        throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
      }
      if (ownedDoc.isTrashed) {
        throw new AppHttpError(409, 'Restore this project from Trash before uploading assets.', 'PROJECT_TRASHED');
      }

      sqlite
        .prepare(
          `INSERT INTO assets (
            id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          assetId,
          userId,
          ownedDoc.id,
          safeFileName,
          detectedMime,
          buffer.length,
          storageFileName,
          now,
        );
    });
    tx.immediate();
  } catch (err) {
    try {
      fs.rmSync(resolvedDiskPath, { force: true });
    } catch {
      // Best-effort cleanup of orphan file on DB rollback
    }
    throw err;
  }

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'asset_uploaded',
    details: {
      assetId,
      documentId: project.id,
      mimeType: detectedMime,
      byteSize: buffer.length,
    },
  });

  return formatAssetResponse({
    id: assetId,
    documentId: project.id,
    fileName: safeFileName,
    mimeType: detectedMime,
    byteSize: buffer.length,
    createdAt: now,
  });
}

export function sanitizeCustomFontFamily(rawFamily, fallbackFileName = '') {
  const cleanCandidate = (raw) => String(raw || '')
    .replace(/[\u0000-\u001f\u007f"'`\\;{}()<>:/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);

  let family = cleanCandidate(rawFamily);
  if (!family && fallbackFileName) {
    const stem = String(fallbackFileName)
      .replace(/\\/g, '/')
      .split('/')
      .pop()
      .replace(/\.(woff2|woff|ttf|otf)$/i, '')
      .replace(/[-_]+(regular|normal|bold|italic|thin|light|medium|semibold|extrabold|black|\d{3})?$/i, '')
      .replace(/[-_]+/g, ' ');
    family = cleanCandidate(stem);
  }
  if (!family || !isSafeCustomFontFamily(family)) {
    return null;
  }
  return family;
}

export function normalizeFontWeightDescriptor(rawWeight) {
  const s = String(rawWeight ?? '400').trim().toLowerCase();
  if (s === 'normal' || s === 'regular') return '400';
  if (s === 'bold') return '700';
  const matchRange = /^(\d{3})\s+(\d{3})$/.exec(s);
  if (matchRange) {
    const a = Math.max(100, Math.min(900, Number(matchRange[1])));
    const b = Math.max(100, Math.min(900, Number(matchRange[2])));
    const min = Math.min(a, b);
    const max = Math.max(a, b);
    return min === max ? String(min) : `${min} ${max}`;
  }
  const num = Number(s);
  if (Number.isFinite(num) && num >= 100 && num <= 900) {
    return String(Math.round(num / 100) * 100);
  }
  return '400';
}

export function mergeFontWeightRanges(existingWeight, incomingWeight) {
  const parseBounds = (wStr) => {
    const nums = String(wStr || '400').match(/\d{3}/g)?.map(Number) || [400];
    return [Math.max(100, Math.min(900, Math.min(...nums))), Math.max(100, Math.min(900, Math.max(...nums)))];
  };
  const [exMin, exMax] = parseBounds(existingWeight);
  const [inMin, inMax] = parseBounds(incomingWeight);
  const mergedMin = Math.min(exMin, inMin);
  const mergedMax = Math.max(exMax, inMax);
  return mergedMin === mergedMax ? String(mergedMin) : `${mergedMin} ${mergedMax}`;
}

export function getFontFormatLabel(mimeType) {
  switch (String(mimeType || '').toLowerCase()) {
    case 'font/woff2': return 'WOFF2';
    case 'font/woff': return 'WOFF';
    case 'font/ttf': return 'TTF';
    case 'font/otf': return 'OTF';
    default: return 'FONT';
  }
}

function collectUsedFontFamiliesInPages(sqlite, documentId) {
  const used = new Set();
  if (!documentId) return used;
  const pageRows = sqlite
    .prepare('SELECT nodes_json AS nodesJson FROM pages WHERE document_id = ?')
    .all(documentId);
  for (const row of pageRows) {
    let nodes = [];
    try {
      const parsed = JSON.parse(row.nodesJson || '[]');
      nodes = Array.isArray(parsed) ? parsed : [];
    } catch {
      continue;
    }
    for (const node of nodes) {
      if (!node || node.type !== 'TEXT' || !node.text) continue;
      if (typeof node.text.fontFamily === 'string' && node.text.fontFamily.trim()) {
        used.add(node.text.fontFamily.trim().toLowerCase());
      }
      if (Array.isArray(node.text.runs)) {
        for (const run of node.text.runs) {
          if (run && typeof run.fontFamily === 'string' && run.fontFamily.trim()) {
            used.add(run.fontFamily.trim().toLowerCase());
          }
        }
      }
    }
  }
  return used;
}

function readDocumentMetadataSafe(sqlite, documentId) {
  const row = sqlite
    .prepare('SELECT metadata_json AS metadataJson, is_trashed AS isTrashed, user_id AS userId FROM documents WHERE id = ?')
    .get(documentId);
  if (!row) return null;
  let metadata = {};
  try {
    const parsed = JSON.parse(row.metadataJson || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      metadata = parsed;
    }
  } catch {
    metadata = {};
  }
  return { row, metadata };
}

function formatCustomFontEntry(entry, assetRow, usedFamiliesSet) {
  const family = String(entry?.family || '').trim();
  const mimeType = String(entry?.mimeType || assetRow?.mimeType || 'font/woff2').toLowerCase();
  const assetId = entry?.assetId || assetRow?.id || null;
  return {
    assetId,
    family,
    format: getFontFormatLabel(mimeType),
    mimeType,
    weight: normalizeFontWeightDescriptor(entry?.weight || '400'),
    style: entry?.style === 'italic' ? 'italic' : 'normal',
    unicodeRange: typeof entry?.unicodeRange === 'string' ? entry.unicodeRange : '',
    fileName: entry?.fileName || assetRow?.fileName || '',
    byteSize: Number(assetRow?.byteSize ?? entry?.byteSize ?? 0),
    sha256: entry?.sha256 || null,
    source: 'custom',
    origin: entry?.origin || 'web-to-frame',
    usedInDocument: usedFamiliesSet.has(family.toLowerCase()),
    url: assetId ? `/api/assets/${encodeURIComponent(assetId)}` : null,
    createdAt: Number(assetRow?.createdAt ?? entry?.createdAt ?? 0),
  };
}

export function listDocumentFonts({ userId, projectIdentifier } = {}) {
  const project = getProjectByIdentifier(userId, projectIdentifier);
  if (!project) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }

  const { sqlite } = getDatabase();
  const metaWrap = readDocumentMetadataSafe(sqlite, project.id);
  const usedFamilies = collectUsedFontFamiliesInPages(sqlite, project.id);
  const rawCustomFonts = Array.isArray(metaWrap?.metadata?.customFonts)
    ? metaWrap.metadata.customFonts
    : [];

  const assetRows = sqlite
    .prepare(
      `SELECT id, file_name AS fileName, mime_type AS mimeType, byte_size AS byteSize, created_at AS createdAt
       FROM assets
       WHERE document_id = ? AND user_id = ?`,
    )
    .all(project.id, userId);
  const assetById = new Map(assetRows.map((r) => [r.id, r]));

  const custom = rawCustomFonts
    .filter((entry) => entry && typeof entry.family === 'string' && entry.family.trim())
    .map((entry) => formatCustomFontEntry(entry, assetById.get(entry.assetId), usedFamilies));

  const builtIn = FONT_FAMILIES.map((family) => ({
    family,
    format: 'SYSTEM',
    mimeType: null,
    weight: '100 900',
    style: 'normal / italic',
    source: 'built-in',
    origin: 'system',
    usedInDocument: usedFamilies.has(family.toLowerCase()),
    assetId: null,
    url: null,
  }));

  return { builtIn, custom };
}

function findMatchingFontBySha256(customFonts, assetById, targetSha256) {
  for (let i = 0; i < customFonts.length; i += 1) {
    const entry = customFonts[i];
    if (!entry || !entry.assetId) continue;
    if (entry.sha256 && entry.sha256 === targetSha256) {
      return { index: i, entry };
    }
    const row = assetById.get(entry.assetId);
    if (!row?.storagePath) continue;
    try {
      const diskPath = resolveSafeStoragePath('assets', row.storagePath);
      if (fs.existsSync(diskPath)) {
        const hash = crypto.createHash('sha256').update(fs.readFileSync(diskPath)).digest('hex');
        if (hash === targetSha256) {
          return { index: i, entry };
        }
      }
    } catch {
      // Ignore unreadable file while scanning for deduplication
    }
  }
  return null;
}

export function uploadProjectFont({
  userId,
  projectIdentifier,
  fileName,
  family,
  weight = '400',
  style = 'normal',
  mimeType = '',
  dataBase64,
} = {}) {
  const project = getProjectByIdentifier(userId, projectIdentifier);
  if (!project) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }
  if (project.isTrashed) {
    throw new AppHttpError(409, 'Restore this project from Trash before importing fonts.', 'PROJECT_TRASHED');
  }

  const { buffer: rawBuffer, dataUriMime } = decodeBase64AssetPayload(dataBase64);
  const detectedMime = detectFontMimeFromMagicBytes(rawBuffer);
  if (!detectedMime || !ALLOWED_FONT_MIMES.has(detectedMime)) {
    throw new AppHttpError(
      415,
      'Unsupported or invalid font binary. Allowed formats: WOFF2, WOFF, TTF, and OTF.',
      'UNSUPPORTED_FONT_FORMAT',
    );
  }

  const explicitMime = String(mimeType || dataUriMime || '').trim().toLowerCase();
  const GENERIC_FONT_DECLARED_MIMES = new Set([
    '',
    'application/octet-stream',
    'application/font-woff',
    'application/font-woff2',
    'application/x-font-ttf',
    'application/x-font-truetype',
    'application/x-font-opentype',
    'application/vnd.ms-opentype',
    'font/sfnt',
    'font/truetype',
    'font/opentype',
  ]);
  if (explicitMime && !GENERIC_FONT_DECLARED_MIMES.has(explicitMime) && explicitMime !== detectedMime) {
    throw new AppHttpError(
      400,
      'Font binary signature does not match the declared MIME type.',
      'ASSET_MIME_MISMATCH',
    );
  }

  const safeFamily = sanitizeCustomFontFamily(family, fileName);
  if (!safeFamily) {
    throw new AppHttpError(
      400,
      'Provide a valid font family name (letters, numbers, spaces, hyphens, or underscores only).',
      'INVALID_FONT_FAMILY',
    );
  }

  const normalizedWeight = normalizeFontWeightDescriptor(weight);
  const normalizedStyle = String(style || 'normal').trim().toLowerCase() === 'italic' ? 'italic' : 'normal';
  const sha256 = crypto.createHash('sha256').update(rawBuffer).digest('hex');

  const { sqlite } = getDatabase();
  const ext = ALLOWED_FONT_MIMES.get(detectedMime);
  const safeFileName = sanitizeAssetFileName(fileName || `${safeFamily}${ext}`, ext);
  const now = Date.now();

  ensureStorageDirectories();

  let resultFont = null;
  let updatedCustomFonts = [];
  let deduplicated = false;
  let createdDiskPath = null;
  let createdAssetId = null;

  const tx = sqlite.transaction(() => {
    const metaWrap = readDocumentMetadataSafe(sqlite, project.id);
    if (!metaWrap || metaWrap.row.userId !== userId) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }
    if (metaWrap.row.isTrashed) {
      throw new AppHttpError(409, 'Restore this project from Trash before importing fonts.', 'PROJECT_TRASHED');
    }

    const existingCustomFonts = Array.isArray(metaWrap.metadata.customFonts)
      ? metaWrap.metadata.customFonts.map((f) => ({ ...f }))
      : [];
    const assetRows = sqlite
      .prepare(
        `SELECT id, file_name AS fileName, mime_type AS mimeType, byte_size AS byteSize, storage_path AS storagePath, created_at AS createdAt
         FROM assets
         WHERE document_id = ? AND user_id = ?`,
      )
      .all(project.id, userId);
    const assetById = new Map(assetRows.map((r) => [r.id, r]));

    const dup = findMatchingFontBySha256(existingCustomFonts, assetById, sha256);
    const usedFamilies = collectUsedFontFamiliesInPages(sqlite, project.id);

    if (dup) {
      deduplicated = true;
      const mergedWeight = mergeFontWeightRanges(dup.entry.weight, normalizedWeight);
      const nextEntry = {
        ...dup.entry,
        weight: mergedWeight,
        sha256,
        family: dup.entry.family || safeFamily,
        style: dup.entry.style || normalizedStyle,
      };
      existingCustomFonts[dup.index] = nextEntry;
      updatedCustomFonts = existingCustomFonts;

      const nextMeta = { ...metaWrap.metadata, customFonts: updatedCustomFonts };
      sqlite
        .prepare('UPDATE documents SET metadata_json = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .run(JSON.stringify(nextMeta), now, project.id, userId);

      resultFont = formatCustomFontEntry(nextEntry, assetById.get(nextEntry.assetId), usedFamilies);
      return;
    }

    createdAssetId = generateEntityId('ast');
    const storageFileName = `${crypto.randomUUID()}${ext}`;
    createdDiskPath = resolveSafeStoragePath('assets', storageFileName);
    fs.writeFileSync(createdDiskPath, rawBuffer, { flag: 'wx' });

    sqlite
      .prepare(
        `INSERT INTO assets (
          id, user_id, document_id, file_name, mime_type, byte_size, storage_path, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        createdAssetId,
        userId,
        project.id,
        safeFileName,
        detectedMime,
        rawBuffer.length,
        storageFileName,
        now,
      );

    const newEntry = {
      assetId: createdAssetId,
      family: safeFamily,
      weight: normalizedWeight,
      style: normalizedStyle,
      unicodeRange: '',
      mimeType: detectedMime,
      fileName: safeFileName,
      byteSize: rawBuffer.length,
      sha256,
      origin: 'upload',
      createdAt: now,
    };

    updatedCustomFonts = [...existingCustomFonts, newEntry];
    const nextMeta = { ...metaWrap.metadata, customFonts: updatedCustomFonts };
    sqlite
      .prepare('UPDATE documents SET metadata_json = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(JSON.stringify(nextMeta), now, project.id, userId);

    resultFont = formatCustomFontEntry(
      newEntry,
      { id: createdAssetId, fileName: safeFileName, mimeType: detectedMime, byteSize: rawBuffer.length, createdAt: now },
      usedFamilies,
    );
  });

  try {
    tx.immediate();
  } catch (err) {
    if (createdDiskPath) {
      try {
        fs.rmSync(createdDiskPath, { force: true });
      } catch {
        // Best-effort cleanup of orphan file on DB rollback
      }
    }
    throw err;
  }

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: deduplicated ? 'font_deduplicated' : 'font_uploaded',
    details: {
      assetId: resultFont.assetId,
      documentId: project.id,
      family: resultFont.family,
      weight: resultFont.weight,
      mimeType: resultFont.mimeType,
      byteSize: resultFont.byteSize,
      deduplicated,
    },
  });

  return {
    font: resultFont,
    customFonts: updatedCustomFonts,
    deduplicated,
  };
}

export function removeProjectFont({ userId, projectIdentifier, assetId } = {}) {
  const project = getProjectByIdentifier(userId, projectIdentifier);
  if (!project) {
    throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
  }
  const cleanAssetId = String(assetId || '').trim();
  if (!cleanAssetId) {
    throw new AppHttpError(400, 'Font asset ID is required.', 'INVALID_ASSET_ID');
  }

  const { sqlite } = getDatabase();
  let storagePathToUnlink = null;
  let removedFamily = '';
  let nextCustomFonts = [];

  const tx = sqlite.transaction(() => {
    const metaWrap = readDocumentMetadataSafe(sqlite, project.id);
    if (!metaWrap || metaWrap.row.userId !== userId) {
      throw new AppHttpError(404, 'Project not found.', 'PROJECT_NOT_FOUND');
    }

    const customFonts = Array.isArray(metaWrap.metadata.customFonts)
      ? metaWrap.metadata.customFonts
      : [];
    const targetIdx = customFonts.findIndex((f) => f && f.assetId === cleanAssetId);
    if (targetIdx === -1) {
      throw new AppHttpError(404, 'Custom font not found in this document.', 'FONT_NOT_FOUND');
    }

    const targetEntry = customFonts[targetIdx];
    removedFamily = String(targetEntry.family || '').trim();
    const otherSameFamily = customFonts.some(
      (f, idx) => idx !== targetIdx && f && String(f.family || '').trim().toLowerCase() === removedFamily.toLowerCase(),
    );

    if (!otherSameFamily && removedFamily) {
      const usedFamilies = collectUsedFontFamiliesInPages(sqlite, project.id);
      if (usedFamilies.has(removedFamily.toLowerCase())) {
        throw new AppHttpError(
          409,
          `Font "${removedFamily}" is still used by one or more text layers in this document.`,
          'ASSET_IN_USE',
          { assetId: cleanAssetId, family: removedFamily, kind: 'font' },
        );
      }
    }

    nextCustomFonts = customFonts.filter((_, idx) => idx !== targetIdx);
    const nextMeta = { ...metaWrap.metadata, customFonts: nextCustomFonts };
    sqlite
      .prepare('UPDATE documents SET metadata_json = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(JSON.stringify(nextMeta), Date.now(), project.id, userId);

    const assetRow = sqlite
      .prepare('SELECT id, storage_path AS storagePath FROM assets WHERE id = ? AND document_id = ? AND user_id = ?')
      .get(cleanAssetId, project.id, userId);

    if (assetRow) {
      sqlite.prepare('DELETE FROM assets WHERE id = ?').run(assetRow.id);
      const refRow = sqlite
        .prepare('SELECT COUNT(*) AS count FROM assets WHERE storage_path = ?')
        .get(assetRow.storagePath);
      if (Number(refRow?.count ?? 0) === 0) {
        storagePathToUnlink = assetRow.storagePath;
      }
    }
  });

  tx.immediate();

  let unlinkedFile = false;
  if (storagePathToUnlink) {
    try {
      const diskPath = resolveSafeStoragePath('assets', storagePathToUnlink);
      if (fs.existsSync(diskPath)) {
        fs.unlinkSync(diskPath);
        unlinkedFile = true;
      }
    } catch {
      // Best-effort file cleanup after committed DB transaction
    }
  }

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'font_deleted',
    details: {
      assetId: cleanAssetId,
      documentId: project.id,
      family: removedFamily,
      unlinkedFile,
    },
  });

  return {
    deleted: true,
    assetId: cleanAssetId,
    family: removedFamily,
    customFonts: nextCustomFonts,
    unlinkedFile,
  };
}

export function deleteUserAsset({ userId, assetId } = {}) {
  const cleanId = typeof assetId === 'string' ? assetId.trim() : '';
  if (!cleanId) {
    throw new AppHttpError(400, 'Asset ID is required.', 'INVALID_ASSET_ID');
  }

  const { sqlite } = getDatabase();
  let storagePathToMaybeUnlink = null;
  let documentId = null;

  const tx = sqlite.transaction(() => {
    const asset = sqlite
      .prepare(
        `SELECT
          a.id,
          a.user_id AS userId,
          a.document_id AS documentId,
          a.storage_path AS storagePath,
          d.user_id AS documentUserId
         FROM assets a
         LEFT JOIN documents d ON d.id = a.document_id
         WHERE a.id = ?`,
      )
      .get(cleanId);

    if (!asset) {
      throw new AppHttpError(404, 'Asset not found.', 'ASSET_NOT_FOUND');
    }

    const ownerId = asset.userId || asset.documentUserId;
    if (!ownerId || ownerId !== userId) {
      throw new AppHttpError(403, 'Forbidden asset access.', 'FORBIDDEN_ASSET');
    }

    documentId = asset.documentId;

    // Protect assets still referenced by any IMAGE fill inside the owning document's pages.
    if (documentId) {
      const pageRows = sqlite
        .prepare('SELECT id, name, nodes_json AS nodesJson FROM pages WHERE document_id = ?')
        .all(documentId);
      let refCount = 0;
      for (const pageRow of pageRows) {
        let nodes = [];
        try {
          const parsed = JSON.parse(pageRow.nodesJson || '[]');
          nodes = Array.isArray(parsed) ? parsed : [];
        } catch {
          continue;
        }
        const refs = collectReferencedAssetIds(nodes);
        const overrideRefs = collectComponentOverrideAssetIds(nodes);
        if (refs.has(asset.id) || overrideRefs.has(asset.id)) {
          refCount += 1;
        }
      }
      if (refCount > 0) {
        throw new AppHttpError(
          409,
          'This image asset is still used by one or more layers in the document. Remove the image fill before deleting it.',
          'ASSET_IN_USE',
          { assetId: asset.id, referencingPages: refCount },
        );
      }

      // Also protect custom font assets referenced by document.metadata.customFonts or text nodes.
      const docMetaRow = sqlite
        .prepare('SELECT metadata_json AS metadataJson FROM documents WHERE id = ?')
        .get(documentId);
      if (docMetaRow?.metadataJson) {
        try {
          const docMeta = JSON.parse(docMetaRow.metadataJson);
          if (Array.isArray(docMeta?.customFonts)) {
            const matchedFont = docMeta.customFonts.find((f) => f && f.assetId === asset.id);
            if (matchedFont) {
              throw new AppHttpError(
                409,
                'This font asset is still referenced by the document typography metadata.',
                'ASSET_IN_USE',
                { assetId: asset.id, family: matchedFont.family || '', kind: 'font' },
              );
            }
          }
        } catch (err) {
          if (err instanceof AppHttpError) throw err;
        }
      }
    }

    sqlite.prepare('DELETE FROM assets WHERE id = ?').run(asset.id);

    const refRow = sqlite
      .prepare('SELECT COUNT(*) AS count FROM assets WHERE storage_path = ?')
      .get(asset.storagePath);
    if (Number(refRow?.count ?? 0) === 0) {
      storagePathToMaybeUnlink = asset.storagePath;
    }
  });

  tx.immediate();

  let unlinkedFile = false;
  if (storagePathToMaybeUnlink) {
    try {
      const diskPath = resolveSafeStoragePath('assets', storagePathToMaybeUnlink);
      if (fs.existsSync(diskPath)) {
        fs.unlinkSync(diskPath);
        unlinkedFile = true;
      }
    } catch {
      // Never throw on missing/invalid disk target after committed DB row deletion
    }
  }

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'asset_deleted',
    details: {
      assetId: cleanId,
      documentId,
      unlinkedFile,
    },
  });

  return {
    deleted: true,
    id: cleanId,
    documentId,
    unlinkedFile,
  };
}
