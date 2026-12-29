import {
  isSafeCustomFontFamily,
  normalizeFontFamilyKey,
  normalizeFontStyleKey,
  parseWeightRange,
  registerCustomFontFamilies,
} from '/packages/text-engine/src/index.js';

const loadedFontKeys = new Set();
const fontStatusByFamily = new Map(); // lowerFamily -> 'loading' | 'loaded' | 'failed'
const fontDescriptorRecords = new Map(); // exactKey -> { familyLower, weightMin, weightMax, style, status }
const pendingLoads = new Map(); // key -> Promise<boolean>

function isSafeApiFontUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  return trimmed.startsWith('/api/') && !trimmed.includes('..') && !/[\r\n"'()]/.test(trimmed);
}

function recordDescriptorStatus(family, weightRaw, styleRaw, status) {
  const familyLower = normalizeFontFamilyKey(family);
  if (!familyLower) return;
  const style = normalizeFontStyleKey(styleRaw);
  const { min, max } = parseWeightRange(weightRaw);
  const exactKey = `${familyLower}|${min}-${max}|${style}`;
  fontDescriptorRecords.set(exactKey, {
    familyLower,
    weightMin: min,
    weightMax: max,
    style,
    status,
  });

  // Maintain family-level map for backward compatibility
  if (status === 'loaded') {
    fontStatusByFamily.set(familyLower, 'loaded');
  } else if (status === 'loading' && fontStatusByFamily.get(familyLower) !== 'loaded') {
    fontStatusByFamily.set(familyLower, 'loading');
  } else if (status === 'failed' && fontStatusByFamily.get(familyLower) !== 'loaded') {
    fontStatusByFamily.set(familyLower, 'failed');
  }
}

export function getFontLoadStatus(family) {
  if (typeof family !== 'string' || !family.trim()) return 'unknown';
  return fontStatusByFamily.get(normalizeFontFamilyKey(family)) || 'unknown';
}

export function getFontDescriptorLoadStatus(family, weight = 400, style = 'normal') {
  const familyLower = normalizeFontFamilyKey(family);
  if (!familyLower) return 'unknown';
  const targetStyle = normalizeFontStyleKey(style);
  const { min, max } = parseWeightRange(weight);

  let foundLoading = false;
  let foundFailed = false;
  for (const rec of fontDescriptorRecords.values()) {
    if (rec.familyLower !== familyLower || rec.style !== targetStyle) continue;
    if (rec.weightMin <= max && rec.weightMax >= min) {
      if (rec.status === 'loaded') return 'loaded';
      if (rec.status === 'loading') foundLoading = true;
      else if (rec.status === 'failed') foundFailed = true;
    }
  }
  if (foundLoading) return 'loading';
  if (foundFailed) return 'failed';
  return 'unknown';
}

export function isFontDescriptorLoaded(family, weight = 400, style = 'normal') {
  return getFontDescriptorLoadStatus(family, weight, style) === 'loaded';
}

export function markFontDescriptorLoadedForTests(family, weight = '400', style = 'normal', status = 'loaded') {
  recordDescriptorStatus(family, weight, style, status);
}

export function clearFontLoadRegistry() {
  loadedFontKeys.clear();
  fontStatusByFamily.clear();
  fontDescriptorRecords.clear();
  pendingLoads.clear();
}

/**
 * Load document-scoped or preview-scoped custom fonts via the native browser FontFace API.
 * Supports same-origin `/api/` URLs AND direct Uint8Array / IndexedDB byte loaders (CSP-safe).
 */
export async function loadCustomFonts(
  fonts = [],
  { baseUrl = '', assetBytesLoader = null, onLoad = null, onError = null } = {},
) {
  if (!Array.isArray(fonts) || fonts.length === 0) {
    return { loaded: 0, failed: 0, families: [], failedFamilies: [] };
  }
  if (typeof document === 'undefined' || !document.fonts || typeof FontFace !== 'function') {
    const names = fonts.map((f) => f?.family).filter((fam) => fam && isSafeCustomFontFamily(fam));
    if (names.length > 0) registerCustomFontFamilies(names);
    return { loaded: 0, failed: 0, families: names, failedFamilies: [] };
  }

  const familiesToRegister = [];
  const tasks = [];
  const failedFamilies = new Set();

  for (const font of fonts) {
    const family = typeof font?.family === 'string' ? font.family.trim() : '';
    if (!family || !isSafeCustomFontFamily(family)) continue;
    familiesToRegister.push(family);

    const weight = String(font.weight || '400').trim();
    const style = normalizeFontStyleKey(font.style);
    const unicodeRange = typeof font.unicodeRange === 'string' ? font.unicodeRange.trim() : '';

    const rawBytes = font.binaryBytes instanceof Uint8Array
      ? font.binaryBytes
      : (font.bytes instanceof Uint8Array ? font.bytes : null);

    let url = '';
    if (typeof font.previewUrl === 'string' && font.previewUrl.trim()) {
      url = font.previewUrl.trim();
    } else if (typeof font.url === 'string' && font.url.trim()) {
      url = font.url.trim();
    } else if (font.assetId && baseUrl) {
      url = `${baseUrl.replace(/\/$/, '')}/${encodeURIComponent(String(font.assetId))}`;
    } else if (font.assetId && typeof assetBytesLoader !== 'function') {
      url = `/api/assets/${encodeURIComponent(String(font.assetId))}`;
    }

    const sourceTag = rawBytes
      ? `bytes:${font.sha256 || font.assetId || family}`
      : (typeof assetBytesLoader === 'function' && font.assetId && (!url || !isSafeApiFontUrl(url))
        ? `idb:${font.assetId}`
        : url);

    if (!rawBytes && typeof assetBytesLoader !== 'function' && !isSafeApiFontUrl(url)) {
      recordDescriptorStatus(family, weight, style, 'failed');
      failedFamilies.add(family);
      continue;
    }

    const key = `${normalizeFontFamilyKey(family)}|${weight}|${style}|${unicodeRange}|${sourceTag}`;
    if (loadedFontKeys.has(key)) {
      if (pendingLoads.has(key)) {
        tasks.push(pendingLoads.get(key));
      }
      continue;
    }
    loadedFontKeys.add(key);
    recordDescriptorStatus(family, weight, style, 'loading');

    const descriptors = { weight, style };
    if (unicodeRange) descriptors.unicodeRange = unicodeRange;

    const promise = (async () => {
      try {
        let sourceArg = null;
        if (rawBytes) {
          sourceArg = rawBytes;
        } else if (typeof assetBytesLoader === 'function' && font.assetId && !isSafeApiFontUrl(url)) {
          const loadedBytes = await assetBytesLoader(font.assetId);
          if (!(loadedBytes instanceof Uint8Array) && !(loadedBytes instanceof ArrayBuffer)) {
            throw new Error('Custom font binary payload unavailable.');
          }
          sourceArg = loadedBytes;
        } else {
          sourceArg = `url("${url}")`;
        }

        const face = new FontFace(family, sourceArg, descriptors);
        const loaded = await face.load();
        document.fonts.add(loaded);
        recordDescriptorStatus(family, weight, style, 'loaded');
        return true;
      } catch (err) {
        loadedFontKeys.delete(key);
        recordDescriptorStatus(family, weight, style, 'failed');
        failedFamilies.add(family);
        if (typeof onError === 'function') {
          onError({ family, weight, style, url, error: err });
        }
        return false;
      } finally {
        pendingLoads.delete(key);
      }
    })();

    pendingLoads.set(key, promise);
    tasks.push(promise);
  }

  if (familiesToRegister.length > 0) {
    registerCustomFontFamilies(familiesToRegister);
  }

  const results = await Promise.all(tasks);
  const loadedCount = results.filter(Boolean).length;
  const failedCount = results.filter((ok) => !ok).length;
  if (loadedCount > 0 && typeof onLoad === 'function') {
    onLoad();
  }
  return {
    loaded: loadedCount,
    failed: failedCount,
    families: Array.from(new Set(familiesToRegister)),
    failedFamilies: Array.from(failedFamilies),
  };
}

/**
 * Wait for any in-flight custom font loads and `document.fonts.ready` before rendering thumbnails/exports.
 */
export async function awaitPendingCustomFonts(timeoutMs = 2000) {
  const waiters = [];
  if (pendingLoads.size > 0) {
    waiters.push(Promise.allSettled(Array.from(pendingLoads.values())));
  }
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    waiters.push(Promise.resolve(document.fonts.ready).catch(() => {}));
  }
  if (waiters.length === 0) return;
  await Promise.race([
    Promise.all(waiters),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
