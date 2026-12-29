import {
  ALLOWED_FONT_MIME_TYPES,
  ALLOWED_IMAGE_MIME_TYPES,
  DEMO_MAX_ASSET_BYTES,
  DemoStorageError,
  computeSha256Hex,
  detectFontMimeFromBytesClient,
  detectImageMimeFromBytesClient,
  generateDemoEntityId,
  normalizeFontWeightDescriptor,
  sanitizeDemoAssetFileName,
  sanitizeFontFamilyName,
  toUint8Array,
} from './demoIndexedDb.js';

export const DEMO_PACKAGE_FORMAT = 'hf-frame-demo-package';
export const DEMO_PACKAGE_SCHEMA_VERSION = 1;
export const DEMO_PACKAGE_MAX_JSON_BYTES = 24 * 1024 * 1024;
export const DEMO_PACKAGE_MAX_ASSETS = 200;

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

export function uint8ArrayToBase64Pure(rawBytes) {
  const bytes = toUint8Array(rawBytes);
  if (typeof Buffer === 'function') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8ArrayPure(rawBase64) {
  if (typeof rawBase64 !== 'string' || !rawBase64.trim()) {
    throw new DemoStorageError('INVALID_PACKAGE', 'Base64 payload cannot be empty.');
  }
  let b64 = rawBase64.trim();
  const dataMatch = /^data:[^;]+;base64,([\s\S]+)$/i.exec(b64);
  if (dataMatch) b64 = dataMatch[1].trim();
  const compact = b64.replace(/\s+/g, '');
  if (!compact || compact.length % 4 !== 0 || !BASE64_RE.test(compact)) {
    throw new DemoStorageError('INVALID_PACKAGE', 'Invalid base64 binary payload in package.');
  }
  const estimated = Math.floor((compact.length * 3) / 4);
  if (estimated > DEMO_MAX_ASSET_BYTES + 16) {
    throw new DemoStorageError('ASSET_TOO_LARGE', 'Embedded asset in package exceeds 2 MB limit.');
  }
  let out;
  if (typeof Buffer === 'function') {
    out = new Uint8Array(Buffer.from(compact, 'base64'));
  } else {
    const bin = atob(compact);
    out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
  }
  if (out.length === 0 || out.length > DEMO_MAX_ASSET_BYTES) {
    throw new DemoStorageError('ASSET_TOO_LARGE', 'Decoded package asset size is out of bounds.');
  }
  return out;
}

function isUnsafePackageUrl(value) {
  if (typeof value !== 'string') return false;
  const normalized = value.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  return (
    normalized.startsWith('javascript:')
    || normalized.startsWith('vbscript:')
    || normalized.startsWith('data:text/html')
    || normalized.startsWith('data:application/xhtml')
    || normalized.startsWith('file:')
  );
}

function sanitizeSnapshotUrlsInPlace(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (typeof value[i] === 'string' && isUnsafePackageUrl(value[i])) {
        value[i] = '';
      } else if (value[i] && typeof value[i] === 'object') {
        sanitizeSnapshotUrlsInPlace(value[i]);
      }
    }
    return value;
  }
  for (const key of Object.keys(value)) {
    const prop = value[key];
    if (typeof prop === 'string' && isUnsafePackageUrl(prop)) {
      value[key] = '';
    } else if (prop && typeof prop === 'object') {
      sanitizeSnapshotUrlsInPlace(prop);
    }
  }
  return value;
}

function fallbackValidateSvgClient(svgText) {
  if (typeof svgText !== 'string' || !svgText.trim()) {
    return { valid: false, reason: 'Empty SVG payload.' };
  }
  const lower = svgText.toLowerCase();
  if (!lower.includes('<svg') || !lower.includes('</svg')) {
    return { valid: false, reason: 'Malformed SVG root element.' };
  }
  if (/<script[\s>]|on[a-z]+\s*=|javascript:|<foreignobject/i.test(svgText)) {
    return { valid: false, reason: 'SVG contains forbidden active content.' };
  }
  return { valid: true, svgText };
}

function fallbackValidateSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return { valid: false, errors: ['Snapshot must be a JSON object.'] };
  }
  if (!snapshot.document || typeof snapshot.document !== 'object' || typeof snapshot.document.name !== 'string') {
    return { valid: false, errors: ['Snapshot missing valid document header.'] };
  }
  if (!Array.isArray(snapshot.pages) || snapshot.pages.length === 0) {
    return { valid: false, errors: ['Snapshot must contain at least one page.'] };
  }
  for (const page of snapshot.pages) {
    if (!page || typeof page !== 'object' || typeof page.id !== 'string' || !Array.isArray(page.nodes)) {
      return { valid: false, errors: ['Each page must define id and nodes array.'] };
    }
  }
  return { valid: true, errors: [] };
}

/**
 * Build a portable self-contained `.hf-frame.json` export package for Demo Workspace documents.
 */
export async function buildDemoPackagePayload({
  docRecord,
  assetRecords = [],
  cryptoSubtle = null,
} = {}) {
  if (!docRecord || !docRecord.snapshot) {
    throw new DemoStorageError('VALIDATION_ERROR', 'Document record and snapshot are required to build export package.');
  }

  const snapshot = JSON.parse(JSON.stringify(docRecord.snapshot));
  sanitizeSnapshotUrlsInPlace(snapshot);

  const customFontEntries = Array.isArray(snapshot?.document?.metadata?.customFonts)
    ? snapshot.document.metadata.customFonts
    : [];
  const customFontByAssetId = new Map();
  for (const f of customFontEntries) {
    if (f?.assetId) customFontByAssetId.set(f.assetId, f);
  }

  const assets = [];
  const fonts = [];

  for (const rec of assetRecords || []) {
    if (!rec?.id || !rec.bytes) continue;
    const uint8 = toUint8Array(rec.bytes);
    if (uint8.length === 0) continue;
    const sha256 = rec.sha256 || await computeSha256Hex(uint8, cryptoSubtle);
    const dataBase64 = uint8ArrayToBase64Pure(uint8);

    if (rec.kind === 'font' || ALLOWED_FONT_MIME_TYPES.has(String(rec.mimeType || '').toLowerCase())) {
      const meta = customFontByAssetId.get(rec.id) || {};
      fonts.push({
        assetId: rec.id,
        family: meta.family || rec.fileName || 'Custom Font',
        weight: normalizeFontWeightDescriptor(meta.weight || '400'),
        style: meta.style === 'italic' ? 'italic' : 'normal',
        format: meta.format || rec.mimeType || 'font/woff2',
        mimeType: rec.mimeType || meta.mimeType || 'font/woff2',
        unicodeRange: typeof meta.unicodeRange === 'string' ? meta.unicodeRange : '',
        fileName: rec.fileName || meta.fileName || `${rec.id}.woff2`,
        byteSize: uint8.byteLength,
        sha256,
        origin: meta.origin || 'upload',
        dataBase64,
      });
    } else {
      assets.push({
        assetId: rec.id,
        fileName: rec.fileName || `${rec.id}.png`,
        mimeType: rec.mimeType || 'image/png',
        byteSize: uint8.byteLength,
        width: rec.width ?? null,
        height: rec.height ?? null,
        sha256,
        dataBase64,
      });
    }
  }

  return {
    format: DEMO_PACKAGE_FORMAT,
    schemaVersion: DEMO_PACKAGE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    title: docRecord.title || snapshot?.document?.name || 'Untitled Demo',
    documentId: docRecord.id || snapshot?.document?.id || 'demo-doc',
    snapshot,
    assets,
    fonts,
  };
}

/**
 * Validates an imported `.hf-frame.json` package strictly (format, binary magic bytes,
 * SHA-256 checksums, SVG sanitization, URL sanitization, schema validation, fresh ID remapping).
 */
export async function validateAndPrepareDemoPackageImport(
  rawInput,
  {
    validateSerializedDocument = null,
    sanitizeSvgContent = null,
    cryptoSubtle = null,
  } = {},
) {
  let pkg = rawInput;
  if (typeof rawInput === 'string') {
    if (rawInput.length > DEMO_PACKAGE_MAX_JSON_BYTES) {
      throw new DemoStorageError('PACKAGE_TOO_LARGE', 'Imported package exceeds maximum allowed size (24 MB).');
    }
    try {
      pkg = JSON.parse(rawInput);
    } catch {
      throw new DemoStorageError('INVALID_PACKAGE', 'Selected file is not valid JSON.');
    }
  }

  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    throw new DemoStorageError('INVALID_PACKAGE', 'Package payload must be a JSON object.');
  }
  if (pkg.format !== DEMO_PACKAGE_FORMAT) {
    throw new DemoStorageError('INVALID_PACKAGE', 'Unrecognized package format. Expected an HF Frame (.hf-frame.json) package.');
  }
  if (pkg.schemaVersion !== DEMO_PACKAGE_SCHEMA_VERSION) {
    throw new DemoStorageError('UNSUPPORTED_VERSION', `Unsupported package schemaVersion "${String(pkg.schemaVersion)}".`);
  }
  if (!pkg.snapshot || typeof pkg.snapshot !== 'object') {
    throw new DemoStorageError('INVALID_PACKAGE', 'Package is missing a valid document snapshot.');
  }

  const rawAssets = Array.isArray(pkg.assets) ? pkg.assets : [];
  const rawFonts = Array.isArray(pkg.fonts) ? pkg.fonts : [];
  if (rawAssets.length + rawFonts.length > DEMO_PACKAGE_MAX_ASSETS) {
    throw new DemoStorageError('PACKAGE_TOO_LARGE', `Package contains too many assets (max ${DEMO_PACKAGE_MAX_ASSETS}).`);
  }

  const snapshot = JSON.parse(JSON.stringify(pkg.snapshot));
  sanitizeSnapshotUrlsInPlace(snapshot);

  const schemaCheck = typeof validateSerializedDocument === 'function'
    ? validateSerializedDocument(snapshot)
    : fallbackValidateSnapshot(snapshot);
  if (!schemaCheck?.valid) {
    const firstErr = Array.isArray(schemaCheck?.errors) ? schemaCheck.errors[0] : 'Invalid document snapshot.';
    throw new DemoStorageError('INVALID_DOCUMENT', `Imported document failed schema validation: ${firstErr}`);
  }

  const nextDocId = generateDemoEntityId('demo_doc');
  const nextTitle = String(pkg.title || snapshot?.document?.name || 'Imported Demo')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'Imported Demo';

  const assetIdMap = new Map();
  const assetRecords = [];
  const now = Date.now();

  for (const rawAsset of rawAssets) {
    if (!rawAsset || typeof rawAsset !== 'object' || typeof rawAsset.assetId !== 'string') {
      throw new DemoStorageError('INVALID_PACKAGE', 'Malformed image asset entry in package.');
    }
    let bytes = base64ToUint8ArrayPure(rawAsset.dataBase64);
    const actualHash = await computeSha256Hex(bytes, cryptoSubtle);
    if (rawAsset.sha256 && String(rawAsset.sha256).toLowerCase() !== actualHash.toLowerCase()) {
      throw new DemoStorageError('PACKAGE_CORRUPT_HASH', `Asset "${rawAsset.fileName || rawAsset.assetId}" failed SHA-256 verification.`);
    }

    const detectedMime = detectImageMimeFromBytesClient(bytes);
    if (!detectedMime || !ALLOWED_IMAGE_MIME_TYPES.has(detectedMime)) {
      throw new DemoStorageError('INVALID_ASSET', `Asset "${rawAsset.fileName || rawAsset.assetId}" failed image binary signature check.`);
    }
    if (rawAsset.mimeType && String(rawAsset.mimeType).toLowerCase() !== detectedMime) {
      throw new DemoStorageError('ASSET_MIME_MISMATCH', `Asset "${rawAsset.fileName || rawAsset.assetId}" MIME mismatch.`);
    }

    let finalSha256 = actualHash;
    if (detectedMime === 'image/svg+xml') {
      const svgRaw = typeof Buffer === 'function'
        ? Buffer.from(bytes).toString('utf8')
        : new TextDecoder('utf-8').decode(bytes);
      const sanitized = typeof sanitizeSvgContent === 'function'
        ? sanitizeSvgContent(svgRaw)
        : fallbackValidateSvgClient(svgRaw);
      if (!sanitized?.valid || !sanitized?.svgText) {
        throw new DemoStorageError('INVALID_SVG_CONTENT', sanitized?.reason || 'Embedded SVG failed security sanitization.');
      }
      bytes = typeof Buffer === 'function'
        ? new Uint8Array(Buffer.from(sanitized.svgText, 'utf8'))
        : new TextEncoder().encode(sanitized.svgText);
      finalSha256 = await computeSha256Hex(bytes, cryptoSubtle);
    }

    const newAssetId = generateDemoEntityId('ast');
    assetIdMap.set(rawAsset.assetId, newAssetId);
    assetRecords.push({
      id: newAssetId,
      docId: nextDocId,
      kind: 'image',
      fileName: sanitizeDemoAssetFileName(rawAsset.fileName, '.png'),
      mimeType: detectedMime,
      byteSize: bytes.byteLength,
      width: Number.isFinite(Number(rawAsset.width)) ? Number(rawAsset.width) : null,
      height: Number.isFinite(Number(rawAsset.height)) ? Number(rawAsset.height) : null,
      sha256: finalSha256,
      bytes,
      createdAt: now,
    });
  }

  for (const rawFont of rawFonts) {
    if (!rawFont || typeof rawFont !== 'object' || typeof rawFont.assetId !== 'string') {
      throw new DemoStorageError('INVALID_PACKAGE', 'Malformed custom font entry in package.');
    }
    const bytes = base64ToUint8ArrayPure(rawFont.dataBase64);
    const actualHash = await computeSha256Hex(bytes, cryptoSubtle);
    if (rawFont.sha256 && String(rawFont.sha256).toLowerCase() !== actualHash.toLowerCase()) {
      throw new DemoStorageError('PACKAGE_CORRUPT_HASH', `Font "${rawFont.family || rawFont.fileName || rawFont.assetId}" failed SHA-256 verification.`);
    }

    const detectedMime = detectFontMimeFromBytesClient(bytes);
    if (!detectedMime || !ALLOWED_FONT_MIME_TYPES.has(detectedMime)) {
      throw new DemoStorageError('UNSUPPORTED_FONT_FORMAT', `Font "${rawFont.fileName || rawFont.assetId}" failed font binary signature check.`);
    }
    const safeFamily = sanitizeFontFamilyName(rawFont.family, rawFont.fileName);
    if (!safeFamily) {
      throw new DemoStorageError('INVALID_FONT_FAMILY', `Font "${rawFont.fileName || rawFont.assetId}" has an invalid family name.`);
    }

    const newAssetId = generateDemoEntityId('ast');
    assetIdMap.set(rawFont.assetId, newAssetId);
    const ext = detectedMime === 'font/woff2' ? '.woff2' : detectedMime === 'font/woff' ? '.woff' : detectedMime === 'font/otf' ? '.otf' : '.ttf';
    assetRecords.push({
      id: newAssetId,
      docId: nextDocId,
      kind: 'font',
      fileName: sanitizeDemoAssetFileName(rawFont.fileName || `${safeFamily}${ext}`, ext),
      mimeType: detectedMime,
      byteSize: bytes.byteLength,
      width: null,
      height: null,
      sha256: actualHash,
      bytes,
      createdAt: now,
    });
  }

  // Remap documentId and all asset references inside the snapshot
  snapshot.document.id = nextDocId;
  snapshot.document.name = nextTitle;
  if (Array.isArray(snapshot.document.metadata?.customFonts)) {
    snapshot.document.metadata.customFonts = snapshot.document.metadata.customFonts
      .filter(Boolean)
      .map((f) => ({
        ...f,
        assetId: assetIdMap.get(f.assetId) || f.assetId,
        family: sanitizeFontFamilyName(f.family, f.fileName) || f.family,
        weight: normalizeFontWeightDescriptor(f.weight || '400'),
        style: f.style === 'italic' ? 'italic' : 'normal',
      }));
  }

  const remapImportedNode = (node) => {
    if (!node) return;
    node.documentId = nextDocId;
    for (const fill of node.fills || []) {
      if (fill?.type === 'IMAGE' && fill.assetId && assetIdMap.has(fill.assetId)) {
        fill.assetId = assetIdMap.get(fill.assetId);
      }
    }
    if (node.componentOverrides && typeof node.componentOverrides === 'object') {
      for (const ov of Object.values(node.componentOverrides)) {
        if (Array.isArray(ov?.fills)) {
          for (const fill of ov.fills) {
            if (fill?.type === 'IMAGE' && fill.assetId && assetIdMap.has(fill.assetId)) {
              fill.assetId = assetIdMap.get(fill.assetId);
            }
          }
        }
      }
    }
  };

  for (const node of snapshot.nodes || []) {
    remapImportedNode(node);
  }
  for (const page of snapshot.pages || []) {
    page.documentId = nextDocId;
    for (const node of page.nodes || []) {
      remapImportedNode(node);
    }
  }

  return {
    documentId: nextDocId,
    title: nextTitle,
    snapshot,
    assetRecords,
  };
}
