export const DEMO_DB_NAME = 'hf-frame-demo-db';
export const DEMO_DB_VERSION = 1;
export const DEMO_MAX_ASSET_BYTES = 2 * 1024 * 1024; // 2 MiB per binary

export const DEMO_BUILT_IN_FAMILIES = [
  'Inter',
  'DM Sans',
  'Plus Jakarta Sans',
  'JetBrains Mono',
  'Arial',
  'Helvetica',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'sans-serif',
  'serif',
  'monospace',
];

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/svg+xml',
]);

export const ALLOWED_FONT_MIME_TYPES = new Set([
  'font/woff2',
  'font/woff',
  'font/ttf',
  'font/otf',
]);

export class DemoStorageError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'DemoStorageError';
    this.code = code;
    this.details = details;
  }
}

export function generateDemoEntityId(prefix = 'demo') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  return new Uint8Array(0);
}

export async function computeSha256Hex(bytes, cryptoSubtle = null) {
  const uint8 = toUint8Array(bytes);
  const subtle = cryptoSubtle || (typeof crypto !== 'undefined' ? crypto.subtle : null);
  if (subtle && typeof subtle.digest === 'function') {
    const digest = await subtle.digest('SHA-256', uint8);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new DemoStorageError('CRYPTO_UNAVAILABLE', 'WebCrypto SHA-256 is unavailable in this environment.');
}

function readAscii(bytes, start, end) {
  let out = '';
  const limit = Math.min(bytes.length, end);
  for (let i = start; i < limit; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function readUint32BE(bytes, offset) {
  return (
    ((bytes[offset] << 24) >>> 0)
    | (bytes[offset + 1] << 16)
    | (bytes[offset + 2] << 8)
    | bytes[offset + 3]
  ) >>> 0;
}

function readUint16BE(bytes, offset) {
  return ((bytes[offset] << 8) | bytes[offset + 1]) >>> 0;
}

export function isValidAvifBytesClient(bytes) {
  if (!bytes || bytes.length < 16) return false;
  const boxSize = readUint32BE(bytes, 0);
  const boxType = readAscii(bytes, 4, 8);
  if (boxType !== 'ftyp') return false;
  if (boxSize < 16 || boxSize > bytes.length || boxSize > 4096) return false;
  if ((boxSize - 16) % 4 !== 0) return false;

  const majorBrand = readAscii(bytes, 8, 12);
  const avifBrands = new Set(['avif', 'avis']);
  const allowedMajors = new Set(['avif', 'avis', 'mif1', 'msf1', 'heic', 'heix']);
  if (!allowedMajors.has(majorBrand)) return false;
  if (avifBrands.has(majorBrand)) return true;

  for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
    if (avifBrands.has(readAscii(bytes, offset, offset + 4))) {
      return true;
    }
  }
  return false;
}

export function detectImageMimeFromBytesClient(rawBytes) {
  const bytes = toUint8Array(rawBytes);
  if (bytes.length < 4) return null;

  if (
    bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 6) {
    const gifSig = readAscii(bytes, 0, 6);
    if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
      return 'image/gif';
    }
  }
  if (bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (isValidAvifBytesClient(bytes)) {
    return 'image/avif';
  }
  let hasNull = false;
  for (let i = 0; i < Math.min(bytes.length, 4096); i += 1) {
    if (bytes[i] === 0) {
      hasNull = true;
      break;
    }
  }
  if (!hasNull && typeof TextDecoder === 'function') {
    try {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      const trimmed = text.replace(/^\uFEFF/, '').trim().toLowerCase();
      if (trimmed.includes('<svg') && trimmed.includes('</svg')) {
        return 'image/svg+xml';
      }
    } catch {
      // ignore non-UTF8 binary
    }
  }
  return null;
}

export function detectFontMimeFromBytesClient(rawBytes) {
  const bytes = toUint8Array(rawBytes);
  if (bytes.length < 12) return null;
  const sig = readAscii(bytes, 0, 4);
  if (sig === 'wOF2') {
    const declaredLen = readUint32BE(bytes, 8);
    if (declaredLen >= 48 && declaredLen <= bytes.length + 16) return 'font/woff2';
    return null;
  }
  if (sig === 'wOFF') {
    const declaredLen = readUint32BE(bytes, 8);
    if (declaredLen >= 44 && declaredLen <= bytes.length + 16) return 'font/woff';
    return null;
  }
  if (sig === 'OTTO') {
    return 'font/otf';
  }
  if (
    (bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00)
    || sig === 'true'
  ) {
    const numTables = readUint16BE(bytes, 4);
    if (numTables > 0 && numTables <= 200) return 'font/ttf';
    return null;
  }
  return null;
}

export function sanitizeFontFamilyName(rawFamily, fallbackFileName = '') {
  const clean = (raw) => String(raw || '')
    .replace(/[\u0000-\u001f\u007f"'`\\;{}()<>:/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);

  let family = clean(rawFamily);
  if (!family && fallbackFileName) {
    const stem = String(fallbackFileName)
      .replace(/\\/g, '/')
      .split('/')
      .pop()
      .replace(/\.(woff2|woff|ttf|otf)$/i, '')
      .replace(/[-_]+(regular|normal|bold|italic|thin|light|medium|semibold|extrabold|black|\d{3})?$/i, '')
      .replace(/[-_]+/g, ' ');
    family = clean(stem);
  }
  if (!family || !/^[A-Za-z0-9 _-]+$/.test(family)) {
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

export function sanitizeDemoAssetFileName(rawName, fallbackExt = '.bin') {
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

function collectSnapshotNodes(snapshot) {
  const out = [];
  if (Array.isArray(snapshot?.nodes)) {
    for (const node of snapshot.nodes) {
      if (node) out.push(node);
    }
  }
  const pages = Array.isArray(snapshot?.pages) ? snapshot.pages : [];
  for (const page of pages) {
    if (Array.isArray(page?.nodes)) {
      for (const node of page.nodes) {
        if (node) out.push(node);
      }
    }
  }
  return out;
}

export function collectSnapshotUsedFonts(snapshot) {
  const used = new Set();
  for (const node of collectSnapshotNodes(snapshot)) {
    if (node.type !== 'TEXT' || !node.text) continue;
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
  return used;
}

export function collectSnapshotImageAssetIds(snapshot) {
  const used = new Set();
  for (const node of collectSnapshotNodes(snapshot)) {
    for (const fill of node.fills || []) {
      if (fill?.type === 'IMAGE' && typeof fill.assetId === 'string' && fill.assetId.trim()) {
        used.add(fill.assetId.trim());
      }
    }
    const overrides = node.componentOverrides && typeof node.componentOverrides === 'object'
      ? Object.values(node.componentOverrides)
      : [];
    for (const ov of overrides) {
      if (Array.isArray(ov?.fills)) {
        for (const fill of ov.fills) {
          if (fill?.type === 'IMAGE' && typeof fill.assetId === 'string' && fill.assetId.trim()) {
            used.add(fill.assetId.trim());
          }
        }
      }
    }
  }
  return used;
}

export function countSnapshotNodes(snapshot) {
  if (!snapshot) return 0;
  if (Array.isArray(snapshot.nodes)) {
    return snapshot.nodes.length;
  }
  if (!Array.isArray(snapshot.pages)) return 0;
  let total = 0;
  for (const page of snapshot.pages) {
    if (Array.isArray(page?.nodes)) total += page.nodes.length;
  }
  return total;
}

function wrapIdbError(err, fallbackCode = 'INDEXEDDB_ERROR', fallbackMessage = 'IndexedDB operation failed.') {
  if (err instanceof DemoStorageError) return err;
  if (err?.name === 'QuotaExceededError') {
    return new DemoStorageError(
      'QUOTA_EXCEEDED',
      'Browser local storage quota exceeded. Export your document package or delete unused demo projects to free space.',
      { originalMessage: err.message },
    );
  }
  return new DemoStorageError(fallbackCode, err?.message || fallbackMessage);
}

function idbRequestToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(wrapIdbError(req.error));
  });
}

function idbTxComplete(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(wrapIdbError(tx.error, 'TX_ABORTED', 'IndexedDB transaction aborted.'));
    tx.onerror = () => reject(wrapIdbError(tx.error));
  });
}

export function createDemoIndexedDbStore({
  indexedDB: idbFactory = (typeof globalThis !== 'undefined' ? globalThis.indexedDB : null),
  cryptoSubtle = (typeof crypto !== 'undefined' ? crypto.subtle : null),
  dbName = DEMO_DB_NAME,
  builtInFamilies = DEMO_BUILT_IN_FAMILIES,
} = {}) {
  let dbPromise = null;

  async function open() {
    if (dbPromise) return dbPromise;
    if (!idbFactory || typeof idbFactory.open !== 'function') {
      throw new DemoStorageError('INDEXEDDB_UNAVAILABLE', 'IndexedDB is unavailable in this browser.');
    }

    dbPromise = new Promise((resolve, reject) => {
      const req = idbFactory.open(dbName, DEMO_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('documents')) {
          const docStore = db.createObjectStore('documents', { keyPath: 'id' });
          docStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('assets')) {
          const assetStore = db.createObjectStore('assets', { keyPath: 'id' });
          assetStore.createIndex('docId', 'docId', { unique: false });
          assetStore.createIndex('sha256', 'sha256', { unique: false });
        }
        if (!db.objectStoreNames.contains('prefs')) {
          db.createObjectStore('prefs', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(wrapIdbError(req.error, 'INDEXEDDB_UNAVAILABLE', 'Could not open local demo database.'));
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new DemoStorageError('INDEXEDDB_BLOCKED', 'Local demo database upgrade was blocked by another tab.'));
      };
    });

    return dbPromise;
  }

  async function withStore(storeNames, mode, fn) {
    const db = await open();
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    const tx = db.transaction(names, mode);
    const stores = names.map((name) => tx.objectStore(name));
    const txDone = idbTxComplete(tx);
    try {
      const result = await fn(...stores, tx);
      await txDone;
      return result;
    } catch (err) {
      try {
        tx.abort();
      } catch {
        // ignore if already finished/aborted
      }
      await txDone.catch(() => {});
      throw wrapIdbError(err);
    }
  }

  async function getPref(key) {
    return withStore('prefs', 'readonly', async (store) => {
      const row = await idbRequestToPromise(store.get(String(key)));
      return row ? row.value : null;
    });
  }

  async function setPref(key, value) {
    return withStore('prefs', 'readwrite', async (store) => {
      await idbRequestToPromise(store.put({ key: String(key), value, updatedAt: Date.now() }));
      return value;
    });
  }

  async function listDocuments() {
    const docs = await withStore('documents', 'readonly', async (store) => (
      await idbRequestToPromise(store.getAll())
    ));
    return (Array.isArray(docs) ? docs : [])
      .slice()
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  }

  async function getDocument(docId) {
    if (!docId) return null;
    return withStore('documents', 'readonly', async (store) => (
      await idbRequestToPromise(store.get(String(docId)))
    )) || null;
  }

  async function putDocumentRecord(record) {
    return withStore('documents', 'readwrite', async (store) => {
      await idbRequestToPromise(store.put(record));
      return record;
    });
  }

  async function createBlankDocument({
    title = 'Untitled Demo',
    snapshotFactory,
    docId = null,
    setActive = true,
  } = {}) {
    if (typeof snapshotFactory !== 'function') {
      throw new DemoStorageError('VALIDATION_ERROR', 'snapshotFactory is required to create a demo document.');
    }
    const cleanTitle = String(title || 'Untitled Demo').trim().slice(0, 120) || 'Untitled Demo';
    const nextId = docId || generateDemoEntityId('demo_doc');
    const rawSnapshot = snapshotFactory({ id: nextId, title: cleanTitle });
    const snapshot = JSON.parse(JSON.stringify(rawSnapshot));
    if (snapshot?.document) {
      snapshot.document.id = nextId;
      snapshot.document.name = cleanTitle;
    }
    for (const page of snapshot?.pages || []) {
      page.documentId = nextId;
      for (const node of page.nodes || []) {
        node.documentId = nextId;
      }
    }
    for (const node of snapshot?.nodes || []) {
      if (node) node.documentId = nextId;
    }
    const now = Date.now();
    const record = {
      id: nextId,
      title: cleanTitle,
      revision: 1,
      thumbnailRevision: 0,
      createdAt: now,
      updatedAt: now,
      nodeCount: countSnapshotNodes(snapshot),
      thumbnail: null,
      snapshot,
    };
    await putDocumentRecord(record);
    if (setActive) {
      await setPref('activeDemoDocumentId', record.id);
    }
    return record;
  }

  async function ensureStarterDocument({ snapshotFactory, starterTitle = 'HF Frame Demo' } = {}) {
    const activeId = await getPref('activeDemoDocumentId');
    if (activeId) {
      const existingActive = await getDocument(activeId);
      if (existingActive) return existingActive;
    }
    const allDocs = await listDocuments();
    if (allDocs.length > 0) {
      await setPref('activeDemoDocumentId', allDocs[0].id);
      return allDocs[0];
    }
    return createBlankDocument({
      title: starterTitle,
      snapshotFactory,
      docId: 'demo-workspace-1',
      setActive: true,
    });
  }

  async function saveDocumentSnapshot(docId, snapshot, { title = null, expectedRevision = null } = {}) {
    const existing = await getDocument(docId);
    if (!existing) {
      throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    }
    if (expectedRevision !== null && Number.isFinite(Number(expectedRevision)) && Number(existing.revision) !== Number(expectedRevision)) {
      // In single-browser IndexedDB mode, bump cleanly above existing revision to avoid false conflicts
    }
    const cleanTitle = (typeof title === 'string' && title.trim())
      ? title.trim().slice(0, 120)
      : (typeof snapshot?.document?.name === 'string' && snapshot.document.name.trim()
        ? snapshot.document.name.trim().slice(0, 120)
        : existing.title);

    const cloned = JSON.parse(JSON.stringify(snapshot));
    if (cloned?.document) {
      cloned.document.id = existing.id;
      cloned.document.name = cleanTitle;
    }
    const now = Date.now();
    const nextRecord = {
      ...existing,
      title: cleanTitle,
      revision: Number(existing.revision || 1) + 1,
      updatedAt: now,
      nodeCount: countSnapshotNodes(cloned),
      snapshot: cloned,
    };
    await putDocumentRecord(nextRecord);
    return nextRecord;
  }

  async function renameDocument(docId, title) {
    const clean = String(title || '').trim().replace(/\s+/g, ' ').slice(0, 120);
    if (!clean) {
      throw new DemoStorageError('VALIDATION_ERROR', 'Document name cannot be empty.');
    }
    const existing = await getDocument(docId);
    if (!existing) {
      throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    }
    const nextSnapshot = JSON.parse(JSON.stringify(existing.snapshot));
    if (nextSnapshot?.document) {
      nextSnapshot.document.name = clean;
    }
    const nextRecord = {
      ...existing,
      title: clean,
      revision: Number(existing.revision || 1) + 1,
      updatedAt: Date.now(),
      snapshot: nextSnapshot,
    };
    await putDocumentRecord(nextRecord);
    return nextRecord;
  }

  async function listAssetsByDoc(docId) {
    const rows = await withStore('assets', 'readonly', async (store) => {
      if (store.indexNames.contains('docId')) {
        return idbRequestToPromise(store.index('docId').getAll(String(docId)));
      }
      const all = await idbRequestToPromise(store.getAll());
      return (all || []).filter((r) => r && r.docId === docId);
    });
    return Array.isArray(rows) ? rows : [];
  }

  async function getAsset(assetId) {
    if (!assetId) return null;
    return withStore('assets', 'readonly', async (store) => (
      await idbRequestToPromise(store.get(String(assetId)))
    )) || null;
  }

  async function putAssetRecord(record) {
    return withStore('assets', 'readwrite', async (store) => {
      await idbRequestToPromise(store.put(record));
      return record;
    });
  }

  async function deleteAssetRecord(assetId) {
    return withStore('assets', 'readwrite', async (store) => {
      await idbRequestToPromise(store.delete(String(assetId)));
      return true;
    });
  }

  async function putImageAsset(docId, {
    id = null,
    fileName = 'image.png',
    mimeType = '',
    bytes,
    width = null,
    height = null,
  } = {}) {
    const doc = await getDocument(docId);
    if (!doc) {
      throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    }
    const uint8 = toUint8Array(bytes);
    if (uint8.length === 0 || uint8.length > DEMO_MAX_ASSET_BYTES) {
      throw new DemoStorageError('INVALID_ASSET', 'Image asset must be non-empty and under 2 MB.');
    }
    const detectedMime = detectImageMimeFromBytesClient(uint8);
    if (!detectedMime || !ALLOWED_IMAGE_MIME_TYPES.has(detectedMime)) {
      throw new DemoStorageError('INVALID_ASSET', 'Unsupported image binary format.');
    }
    if (mimeType && String(mimeType).toLowerCase() !== detectedMime) {
      throw new DemoStorageError('ASSET_MIME_MISMATCH', 'Image binary does not match declared MIME type.');
    }
    const sha256 = await computeSha256Hex(uint8, cryptoSubtle);
    const existingAssets = await listAssetsByDoc(docId);
    const duplicate = existingAssets.find((a) => a.kind === 'image' && a.sha256 === sha256);
    if (duplicate) {
      return { asset: duplicate, deduplicated: true };
    }

    const assetRecord = {
      id: id || generateDemoEntityId('ast'),
      docId: doc.id,
      kind: 'image',
      fileName: sanitizeDemoAssetFileName(fileName, '.png'),
      mimeType: detectedMime,
      byteSize: uint8.byteLength,
      width: Number.isFinite(Number(width)) ? Number(width) : null,
      height: Number.isFinite(Number(height)) ? Number(height) : null,
      sha256,
      bytes: uint8,
      createdAt: Date.now(),
    };
    await putAssetRecord(assetRecord);
    return { asset: assetRecord, deduplicated: false };
  }

  function formatFontEntry(entry, assetRow, usedFamiliesSet) {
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
      sha256: entry?.sha256 || assetRow?.sha256 || null,
      source: 'custom',
      origin: entry?.origin || 'upload',
      usedInDocument: usedFamiliesSet.has(family.toLowerCase()),
      url: null,
      storageMode: 'demo',
      createdAt: Number(assetRow?.createdAt ?? entry?.createdAt ?? 0),
    };
  }

  async function listFonts(docId, { snapshotOverride = null } = {}) {
    const doc = await getDocument(docId);
    if (!doc && !snapshotOverride) {
      throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    }
    const snapshot = snapshotOverride || doc.snapshot;
    const usedFamilies = collectSnapshotUsedFonts(snapshot);
    const assets = doc ? await listAssetsByDoc(doc.id) : [];
    const assetById = new Map(assets.map((a) => [a.id, a]));
    const rawCustomFonts = Array.isArray(snapshot?.document?.metadata?.customFonts)
      ? snapshot.document.metadata.customFonts
      : [];

    const custom = rawCustomFonts
      .filter((f) => f && typeof f.family === 'string' && f.family.trim())
      .map((f) => formatFontEntry(f, assetById.get(f.assetId), usedFamilies));

    const builtIn = builtInFamilies.map((family) => ({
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

  async function putFontAsset(docId, {
    id = null,
    fileName = 'custom-font.woff2',
    family = '',
    weight = '400',
    style = 'normal',
    mimeType = '',
    unicodeRange = '',
    origin = 'upload',
    bytes,
    snapshotOverride = null,
  } = {}) {
    const doc = await getDocument(docId);
    if (!doc) {
      throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    }
    const uint8 = toUint8Array(bytes);
    if (uint8.length === 0 || uint8.length > DEMO_MAX_ASSET_BYTES) {
      throw new DemoStorageError('ASSET_TOO_LARGE', 'Font binary must be non-empty and under 2 MB.');
    }
    const detectedMime = detectFontMimeFromBytesClient(uint8);
    if (!detectedMime || !ALLOWED_FONT_MIME_TYPES.has(detectedMime)) {
      throw new DemoStorageError('UNSUPPORTED_FONT_FORMAT', 'Unsupported or invalid font binary. Allowed: WOFF2, WOFF, TTF, OTF.');
    }
    const safeFamily = sanitizeFontFamilyName(family, fileName);
    if (!safeFamily) {
      throw new DemoStorageError('INVALID_FONT_FAMILY', 'Provide a valid font family name.');
    }
    const normalizedWeight = normalizeFontWeightDescriptor(weight);
    const normalizedStyle = String(style || 'normal').trim().toLowerCase() === 'italic' ? 'italic' : 'normal';
    const sha256 = await computeSha256Hex(uint8, cryptoSubtle);

    const snapshot = JSON.parse(JSON.stringify(snapshotOverride || doc.snapshot));
    const existingCustomFonts = Array.isArray(snapshot?.document?.metadata?.customFonts)
      ? snapshot.document.metadata.customFonts.map((f) => ({ ...f }))
      : [];

    const docAssets = await listAssetsByDoc(doc.id);
    const assetById = new Map(docAssets.map((a) => [a.id, a]));
    const dupIndex = existingCustomFonts.findIndex((entry) => {
      if (!entry?.assetId) return false;
      if (entry.sha256 && entry.sha256 === sha256) return true;
      const row = assetById.get(entry.assetId);
      return Boolean(row?.sha256 && row.sha256 === sha256);
    });

    const usedFamilies = collectSnapshotUsedFonts(snapshot);
    const ext = detectedMime === 'font/woff2' ? '.woff2' : detectedMime === 'font/woff' ? '.woff' : detectedMime === 'font/otf' ? '.otf' : '.ttf';
    const safeFileName = sanitizeDemoAssetFileName(fileName || `${safeFamily}${ext}`, ext);
    const now = Date.now();

    if (dupIndex !== -1) {
      const dupEntry = existingCustomFonts[dupIndex];
      const mergedWeight = mergeFontWeightRanges(dupEntry.weight, normalizedWeight);
      const nextEntry = {
        ...dupEntry,
        weight: mergedWeight,
        sha256,
        family: dupEntry.family || safeFamily,
        style: dupEntry.style || normalizedStyle,
      };
      existingCustomFonts[dupIndex] = nextEntry;
      snapshot.document.metadata = {
        ...(snapshot.document.metadata || {}),
        customFonts: existingCustomFonts,
      };
      const updatedDoc = await saveDocumentSnapshot(doc.id, snapshot, { title: doc.title });
      return {
        font: formatFontEntry(nextEntry, assetById.get(nextEntry.assetId), usedFamilies),
        customFonts: existingCustomFonts,
        deduplicated: true,
        documentRecord: updatedDoc,
      };
    }

    const assetId = id || generateDemoEntityId('ast');
    const assetRecord = {
      id: assetId,
      docId: doc.id,
      kind: 'font',
      fileName: safeFileName,
      mimeType: detectedMime,
      byteSize: uint8.byteLength,
      width: null,
      height: null,
      sha256,
      bytes: uint8,
      createdAt: now,
    };
    await putAssetRecord(assetRecord);

    const newEntry = {
      assetId,
      family: safeFamily,
      weight: normalizedWeight,
      style: normalizedStyle,
      unicodeRange: typeof unicodeRange === 'string' ? unicodeRange : '',
      mimeType: detectedMime,
      fileName: safeFileName,
      byteSize: uint8.byteLength,
      sha256,
      origin: origin || 'upload',
      createdAt: now,
    };
    const updatedCustomFonts = [...existingCustomFonts, newEntry];
    snapshot.document.metadata = {
      ...(snapshot.document.metadata || {}),
      customFonts: updatedCustomFonts,
    };
    const updatedDoc = await saveDocumentSnapshot(doc.id, snapshot, { title: doc.title });

    return {
      font: formatFontEntry(newEntry, assetRecord, usedFamilies),
      customFonts: updatedCustomFonts,
      deduplicated: false,
      assetRecord,
      documentRecord: updatedDoc,
    };
  }

  async function removeFont(docId, assetId, { snapshotOverride = null } = {}) {
    const doc = await getDocument(docId);
    if (!doc) {
      throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    }
    const snapshot = JSON.parse(JSON.stringify(snapshotOverride || doc.snapshot));
    const customFonts = Array.isArray(snapshot?.document?.metadata?.customFonts)
      ? snapshot.document.metadata.customFonts
      : [];
    const idx = customFonts.findIndex((f) => f && f.assetId === assetId);
    if (idx === -1) {
      throw new DemoStorageError('FONT_NOT_FOUND', 'Custom font not found in this document.');
    }
    const targetEntry = customFonts[idx];
    const removedFamily = String(targetEntry.family || '').trim();
    const otherSameFamily = customFonts.some(
      (f, i) => i !== idx && f && String(f.family || '').trim().toLowerCase() === removedFamily.toLowerCase(),
    );
    if (!otherSameFamily && removedFamily) {
      const usedFamilies = collectSnapshotUsedFonts(snapshot);
      if (usedFamilies.has(removedFamily.toLowerCase())) {
        throw new DemoStorageError(
          'ASSET_IN_USE',
          `Font "${removedFamily}" is still used by one or more text layers in this document.`,
          { assetId, family: removedFamily, kind: 'font' },
        );
      }
    }

    const nextCustomFonts = customFonts.filter((_, i) => i !== idx);
    snapshot.document.metadata = {
      ...(snapshot.document.metadata || {}),
      customFonts: nextCustomFonts,
    };
    const updatedDoc = await saveDocumentSnapshot(doc.id, snapshot, { title: doc.title });
    await deleteAssetRecord(assetId);
    return {
      deleted: true,
      assetId,
      family: removedFamily,
      customFonts: nextCustomFonts,
      documentRecord: updatedDoc,
    };
  }

  async function deleteImageAssetIfUnused(docId, assetId, { snapshotOverride = null } = {}) {
    const doc = await getDocument(docId);
    if (!doc) throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    const snapshot = snapshotOverride || doc.snapshot;
    const refs = collectSnapshotImageAssetIds(snapshot);
    if (refs.has(assetId)) {
      throw new DemoStorageError(
        'ASSET_IN_USE',
        'This image asset is still used by one or more layers in the document.',
        { assetId },
      );
    }
    await deleteAssetRecord(assetId);
    return { deleted: true, assetId };
  }

  async function duplicateDocument(docId) {
    const source = await getDocument(docId);
    if (!source) {
      throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    }
    const nextDocId = generateDemoEntityId('demo_doc');
    const now = Date.now();
    const clonedSnapshot = JSON.parse(JSON.stringify(source.snapshot));
    const nextTitle = `${source.title} (Copy)`.slice(0, 120);
    const sourceAssets = await listAssetsByDoc(source.id);
    const idMap = new Map();

    for (const asset of sourceAssets) {
      const nextAssetId = generateDemoEntityId('ast');
      idMap.set(asset.id, nextAssetId);
      await putAssetRecord({
        ...asset,
        id: nextAssetId,
        docId: nextDocId,
        bytes: toUint8Array(asset.bytes).slice(),
        createdAt: now,
      });
    }

    if (clonedSnapshot?.document) {
      clonedSnapshot.document.id = nextDocId;
      clonedSnapshot.document.name = nextTitle;
      if (Array.isArray(clonedSnapshot.document.metadata?.customFonts)) {
        clonedSnapshot.document.metadata.customFonts = clonedSnapshot.document.metadata.customFonts.map((f) => ({
          ...f,
          assetId: idMap.get(f.assetId) || f.assetId,
        }));
      }
    }
    const remapNodeAssetIds = (node) => {
      if (!node) return;
      node.documentId = nextDocId;
      if (Array.isArray(node.fills)) {
        for (const fill of node.fills) {
          if (fill?.type === 'IMAGE' && fill.assetId && idMap.has(fill.assetId)) {
            fill.assetId = idMap.get(fill.assetId);
          }
        }
      }
      if (node.componentOverrides && typeof node.componentOverrides === 'object') {
        for (const ov of Object.values(node.componentOverrides)) {
          if (Array.isArray(ov?.fills)) {
            for (const fill of ov.fills) {
              if (fill?.type === 'IMAGE' && fill.assetId && idMap.has(fill.assetId)) {
                fill.assetId = idMap.get(fill.assetId);
              }
            }
          }
        }
      }
    };
    for (const node of clonedSnapshot?.nodes || []) {
      remapNodeAssetIds(node);
    }
    for (const page of clonedSnapshot?.pages || []) {
      page.documentId = nextDocId;
      for (const node of page.nodes || []) {
        remapNodeAssetIds(node);
      }
    }

    const dupRecord = {
      id: nextDocId,
      title: nextTitle,
      revision: 1,
      thumbnailRevision: source.thumbnail ? 1 : 0,
      createdAt: now,
      updatedAt: now,
      nodeCount: countSnapshotNodes(clonedSnapshot),
      thumbnail: source.thumbnail ? { ...source.thumbnail } : null,
      snapshot: clonedSnapshot,
    };
    await putDocumentRecord(dupRecord);
    return dupRecord;
  }

  async function deleteDocument(docId, { snapshotFactory } = {}) {
    const existing = await getDocument(docId);
    if (!existing) {
      throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    }
    const assets = await listAssetsByDoc(existing.id);
    await withStore(['documents', 'assets'], 'readwrite', async (docStore, assetStore) => {
      await idbRequestToPromise(docStore.delete(existing.id));
      for (const a of assets) {
        await idbRequestToPromise(assetStore.delete(a.id));
      }
    });

    const activeId = await getPref('activeDemoDocumentId');
    let nextActive = null;
    const remaining = await listDocuments();
    if (remaining.length === 0) {
      if (typeof snapshotFactory === 'function') {
        nextActive = await createBlankDocument({
          title: 'HF Frame Demo',
          snapshotFactory,
          setActive: true,
        });
      }
    } else if (activeId === existing.id) {
      nextActive = remaining[0];
      await setPref('activeDemoDocumentId', nextActive.id);
    } else {
      nextActive = remaining.find((d) => d.id === activeId) || remaining[0];
    }

    return {
      deletedId: existing.id,
      activeDocument: nextActive,
      remainingCount: remaining.length || (nextActive ? 1 : 0),
    };
  }

  async function saveThumbnail(docId, { dataBase64, mimeType, width, height, sourceRevision = 1 } = {}) {
    const existing = await getDocument(docId);
    if (!existing || !dataBase64) return null;
    const nextRecord = {
      ...existing,
      thumbnailRevision: Number(sourceRevision || existing.revision || 1),
      thumbnail: {
        dataBase64,
        mimeType: mimeType || 'image/png',
        width: Number(width || 320),
        height: Number(height || 200),
        sourceRevision: Number(sourceRevision || existing.revision || 1),
      },
    };
    await putDocumentRecord(nextRecord);
    return nextRecord.thumbnail;
  }

  async function importPreparedPackage(prepared, { setActive = true } = {}) {
    const now = Date.now();
    const docRecord = {
      id: prepared.documentId,
      title: prepared.title,
      revision: 1,
      thumbnailRevision: 0,
      createdAt: now,
      updatedAt: now,
      nodeCount: countSnapshotNodes(prepared.snapshot),
      thumbnail: null,
      snapshot: prepared.snapshot,
    };

    await withStore(['documents', 'assets'], 'readwrite', async (docStore, assetStore) => {
      for (const asset of prepared.assetRecords || []) {
        await idbRequestToPromise(assetStore.put({
          ...asset,
          docId: docRecord.id,
          createdAt: asset.createdAt || now,
        }));
      }
      await idbRequestToPromise(docStore.put(docRecord));
    });

    if (setActive) {
      await setPref('activeDemoDocumentId', docRecord.id);
    }
    return docRecord;
  }

  return {
    open,
    getPref,
    setPref,
    ensureStarterDocument,
    listDocuments,
    getDocument,
    createBlankDocument,
    saveDocumentSnapshot,
    renameDocument,
    duplicateDocument,
    deleteDocument,
    listAssetsByDoc,
    getAsset,
    putImageAsset,
    deleteImageAssetIfUnused,
    listFonts,
    putFontAsset,
    removeFont,
    saveThumbnail,
    importPreparedPackage,
    setActiveDocumentId: (docId) => setPref('activeDemoDocumentId', String(docId)),
    getActiveDocumentId: () => getPref('activeDemoDocumentId'),
  };
}
