import crypto from 'node:crypto';
import { sanitizeSvgContent } from '../../../../../packages/shared/src/index.js';
import {
  DIAGNOSTIC_CATEGORIES,
  WEB_TO_FRAME_LIMITS,
} from '../../../../../packages/editor-core/src/webToFrame/constants.js';
import { extractCssBackgroundUrls } from '../../../../../packages/editor-core/src/webToFrame/colorAndStyle.js';
import { isSafeCustomFontFamily } from '../../../../../packages/text-engine/src/index.js';
import {
  detectFontMimeFromMagicBytes,
  detectImageMimeFromMagicBytes,
  sanitizeAssetFileName,
} from '../assetService.js';
import { fetchSafelyWithLimits, resolveAssetUrl } from './urlValidator.js';

const MIME_TO_EXT = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['image/avif', '.avif'],
  ['image/svg+xml', '.svg'],
]);

const FONT_MIME_TO_EXT = new Map([
  ['font/woff2', '.woff2'],
  ['font/woff', '.woff'],
  ['font/ttf', '.ttf'],
  ['font/otf', '.otf'],
]);

const FONT_ACCEPT_HEADER = 'font/woff2,font/woff,font/ttf,font/otf,application/font-woff2,*/*;q=0.5';
const IMAGE_ACCEPT_HEADER = 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml,*/*;q=0.5';
const FONT_CSS_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MAX_FONT_CSS_BYTES = 512 * 1024;
const MAX_FONTS_PER_IMPORT = 16;
const MAX_SINGLE_FONT_BYTES = 2 * 1024 * 1024;

function deriveAssetNameFromUrl(rawUrl, fallbackBase, ext) {
  const s = String(rawUrl || '').trim();
  if (!s || s.startsWith('data:')) {
    return sanitizeAssetFileName(`${fallbackBase}${ext}`, ext);
  }
  try {
    const parsed = new URL(s);
    const rawTail = parsed.pathname.split('/').pop() || fallbackBase;
    const hasExt = /\.[a-z0-9]{2,5}$/i.test(rawTail);
    const withExt = hasExt ? rawTail : `${rawTail}${ext}`;
    return sanitizeAssetFileName(withExt, ext);
  } catch {
    const hasExt = /\.[a-z0-9]{2,5}$/i.test(s);
    return sanitizeAssetFileName(hasExt ? s : `${s}${ext}`, ext);
  }
}

function decodeDataImageUri(dataUri) {
  const m = /^data:(image\/[a-z0-9.+-]+)(?:;(base64))?,([\s\S]*)$/i.exec(String(dataUri || '').trim());
  if (!m) return null;
  const declaredMime = m[1].toLowerCase();
  const isBase64 = Boolean(m[2]);
  const payload = m[3];
  if (!payload) return null;

  let buffer;
  if (isBase64) {
    buffer = Buffer.from(payload.replace(/\s+/g, ''), 'base64');
  } else {
    try {
      buffer = Buffer.from(decodeURIComponent(payload), 'utf8');
    } catch {
      buffer = Buffer.from(payload, 'utf8');
    }
  }
  return { declaredMime, buffer };
}

function extractPrimaryFontNames(rawList) {
  const names = new Set();
  for (const raw of rawList || []) {
    if (typeof raw === 'string') {
      for (const part of raw.split(',')) {
        const clean = part.trim().replace(/^['"]|['"]$/g, '');
        if (clean && isSafeCustomFontFamily(clean)) {
          names.add(clean.toLowerCase());
        }
      }
    } else if (raw && typeof raw === 'object' && typeof raw.family === 'string') {
      const clean = raw.family.trim().replace(/^['"]|['"]$/g, '');
      if (clean && isSafeCustomFontFamily(clean)) {
        names.add(clean.toLowerCase());
      }
    }
  }
  return names;
}

const FONT_FORMAT_RANK = {
  woff2: 4,
  woff: 3,
  truetype: 2,
  opentype: 2,
  ttf: 2,
  otf: 2,
};

function pickPreferredFontSource(sources) {
  if (!Array.isArray(sources) || sources.length === 0) return null;
  const ranked = sources
    .map((s) => {
      const fmt = String(s.format || '').toLowerCase();
      let rank = FONT_FORMAT_RANK[fmt] || 0;
      if (!rank && typeof s.url === 'string') {
        if (/\.woff2(\?|$)/i.test(s.url)) rank = 4;
        else if (/\.woff(\?|$)/i.test(s.url)) rank = 3;
        else if (/\.(ttf|otf)(\?|$)/i.test(s.url)) rank = 2;
      }
      return { ...s, rank };
    })
    .filter((s) => s.url && !/^data:/i.test(s.url));
  if (ranked.length === 0) return null;
  ranked.sort((a, b) => b.rank - a.rank);
  return ranked[0];
}

/**
 * Parse CSS `@font-face` rules deterministically without regex backtracking vulnerabilities.
 */
export function parseFontFaceRulesFromCss(cssText, baseUrl = '') {
  if (typeof cssText !== 'string' || !cssText) return [];
  const results = [];
  const blockRe = /@font-face\s*\{([\s\S]*?)\}/gi;
  let match;
  while ((match = blockRe.exec(cssText)) !== null) {
    const body = match[1];
    const famMatch = /font-family\s*:\s*(['"]?[^;\r\n]+['"]?)(?:\s*;|\s*$)/i.exec(body);
    const srcMatch = /src\s*:\s*([^;]+)/i.exec(body);
    if (!famMatch || !srcMatch) continue;

    const rawFam = famMatch[1].trim();
    // Reject unbalanced quotes (e.g. `'Bad;Injection'`) that may have been truncated at `;`
    if ((rawFam.startsWith("'") && !rawFam.endsWith("'")) || (rawFam.startsWith('"') && !rawFam.endsWith('"'))) {
      continue;
    }
    const family = rawFam.replace(/^['"]|['"]$/g, '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');
    if (!family || !isSafeCustomFontFamily(family)) continue;

    const weightMatch = /font-weight\s*:\s*([^;]+)/i.exec(body);
    const styleMatch = /font-style\s*:\s*([^;]+)/i.exec(body);
    const rangeMatch = /unicode-range\s*:\s*([^;]+)/i.exec(body);

    const sources = [];
    const srcUrlRe = /url\(\s*(['"]?)([^'")]+)\1\s*\)(?:\s*format\(\s*(['"]?)([^'")]+)\3\s*\))?/gi;
    let uMatch;
    while ((uMatch = srcUrlRe.exec(srcMatch[1])) !== null) {
      const rawUrl = String(uMatch[2] || '').trim();
      if (!rawUrl || /^data:/i.test(rawUrl)) continue;
      const resolved = resolveAssetUrl(rawUrl, baseUrl);
      if (resolved.ok && !resolved.isDataUri) {
        sources.push({
          url: resolved.url,
          format: String(uMatch[4] || '').trim().toLowerCase(),
        });
      }
    }
    if (sources.length === 0) continue;

    results.push({
      family,
      weight: (weightMatch ? weightMatch[1] : '400').trim(),
      style: (styleMatch ? styleMatch[1] : 'normal').trim(),
      unicodeRange: (rangeMatch ? rangeMatch[1] : '').trim(),
      sources,
    });
    if (results.length >= 80) break;
  }
  return results;
}

function normalizeFontWeightToken(raw) {
  const s = String(raw || '400').trim().toLowerCase();
  if (s === 'normal') return '400';
  if (s === 'bold') return '700';
  if (/^\d{3}(\s+\d{3})?$/.test(s)) return s;
  return '400';
}

function isLatinOrDefaultUnicodeRange(unicodeRange) {
  if (!unicodeRange) return true;
  const r = unicodeRange.toLowerCase();
  // Prefer Latin and default full-range subsets so we don't blow quota on unused scripts
  return /u\+0000|u\+0020|u\+00-ff|u\+0000-00ff/.test(r);
}

/**
 * Extract, resolve (via standard URL API against finalPageUrl), validate, sanitize (SVG),
 * and SHA-256 deduplicate image & custom font assets referenced across viewports.
 * Does NOT write assets to disk or SQLite yet — returns validated in-memory buffers staged
 * on the preview session until user confirms import.
 */
export async function extractAndStageAssets({
  captures = {},
  sourceUrl = '',
  allowLocalTestUrls = false,
} = {}) {
  const assetByHash = new Map();
  const assetIdByUrl = new Map();
  const stagedAssets = [];
  const fontByHash = new Map();
  const stagedFonts = [];
  const importedFontFamilies = new Set();
  const unavailableFonts = [];
  const seenUnavailableFontKeys = new Set();
  const trackUnavailableFont = (entry) => {
    if (!entry?.family) return;
    const key = `${String(entry.family).toLowerCase()}|${entry.weight || '400'}|${entry.style || 'normal'}`;
    if (seenUnavailableFontKeys.has(key)) return;
    seenUnavailableFontKeys.add(key);
    unavailableFonts.push({
      family: entry.family,
      weight: entry.weight || '400',
      style: entry.style || 'normal',
      reason: entry.reason || 'unavailable',
      ...(entry.assetUrl ? { assetUrl: entry.assetUrl } : {}),
    });
  };
  const failedUrls = new Set();
  const diagnostics = [];
  const seenDiagKeys = new Set();
  const formatCounts = {};

  const pushUniqueDiagnostic = (entry) => {
    const group = entry.group
      || ((entry.fontFamily || String(entry.code || '').includes('FONT')) ? 'Fonts' : 'Assets');
    const normalized = { ...entry, group };
    const key = `${normalized.category}:${normalized.group}:${normalized.code}:${normalized.assetUrl || ''}:${normalized.fontFamily || ''}:${normalized.message}`;
    if (seenDiagKeys.has(key)) return;
    seenDiagKeys.add(key);
    diagnostics.push(normalized);
  };

  let totalBytes = 0;
  let assetSeq = 1;
  let fontSeq = 1;
  let imageFetchSucceeded = 0;
  let imageFetchFailed = 0;
  let imageValidationFailed = 0;
  let fontFetchSucceeded = 0;
  let fontFetchFailed = 0;

  const tryRegisterAsset = ({ sourceKey, aliasKeys = [], buffer, fileNameHint, declaredMime = '' }) => {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      failedUrls.add(sourceKey);
      for (const a of aliasKeys) failedUrls.add(a);
      imageValidationFailed += 1;
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.FAILED_EXTRACTION,
        code: 'EMPTY_ASSET',
        message: `Asset "${sourceKey}" was empty and could not be imported.`,
        assetUrl: sourceKey,
      });
      return null;
    }

    if (buffer.length > WEB_TO_FRAME_LIMITS.MAX_SINGLE_ASSET_BYTES) {
      failedUrls.add(sourceKey);
      for (const a of aliasKeys) failedUrls.add(a);
      imageValidationFailed += 1;
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.FAILED_EXTRACTION,
        code: 'ASSET_TOO_LARGE',
        message: `Asset "${sourceKey}" exceeded 2 MiB size limit and was skipped.`,
        assetUrl: sourceKey,
      });
      return null;
    }

    const detectedMime = detectImageMimeFromMagicBytes(buffer);
    if (!detectedMime || !MIME_TO_EXT.has(detectedMime)) {
      failedUrls.add(sourceKey);
      for (const a of aliasKeys) failedUrls.add(a);
      imageValidationFailed += 1;
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.UNSUPPORTED,
        code: 'UNSUPPORTED_ASSET_MIME',
        message: `Asset "${sourceKey}" has unsupported or unrecognized binary format (${declaredMime || 'unknown'}).`,
        assetUrl: sourceKey,
      });
      return null;
    }

    let finalBuffer = buffer;
    if (detectedMime === 'image/svg+xml') {
      const sanitized = sanitizeSvgContent(buffer.toString('utf8'));
      if (!sanitized.valid || !sanitized.svgText) {
        failedUrls.add(sourceKey);
        for (const a of aliasKeys) failedUrls.add(a);
        imageValidationFailed += 1;
        pushUniqueDiagnostic({
          category: DIAGNOSTIC_CATEGORIES.FAILED_EXTRACTION,
          code: 'SVG_SANITIZATION_FAILED',
          message: `SVG "${sourceKey}" failed security sanitization (${sanitized.reason || 'invalid SVG'}).`,
          assetUrl: sourceKey,
        });
        return null;
      }
      finalBuffer = Buffer.from(sanitized.svgText, 'utf8');
      if (finalBuffer.length > WEB_TO_FRAME_LIMITS.MAX_SINGLE_ASSET_BYTES) {
        failedUrls.add(sourceKey);
        imageValidationFailed += 1;
        return null;
      }
    }

    const sha256 = crypto.createHash('sha256').update(finalBuffer).digest('hex');
    const existing = assetByHash.get(sha256);
    if (existing) {
      const mapped = {
        assetId: existing.tempAssetId,
        mimeType: existing.mimeType,
        fileName: existing.fileName,
      };
      assetIdByUrl.set(sourceKey, mapped);
      for (const a of aliasKeys) {
        if (a && !assetIdByUrl.has(a)) assetIdByUrl.set(a, mapped);
      }
      return existing;
    }

    if (stagedAssets.length >= WEB_TO_FRAME_LIMITS.MAX_ASSETS_PER_IMPORT) {
      failedUrls.add(sourceKey);
      for (const a of aliasKeys) failedUrls.add(a);
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        code: 'ASSET_COUNT_LIMIT',
        message: `Reached maximum asset import count (${WEB_TO_FRAME_LIMITS.MAX_ASSETS_PER_IMPORT}); additional assets skipped.`,
        assetUrl: sourceKey,
      });
      return null;
    }

    if (totalBytes + finalBuffer.length > WEB_TO_FRAME_LIMITS.MAX_TOTAL_ASSETS_BYTES) {
      failedUrls.add(sourceKey);
      for (const a of aliasKeys) failedUrls.add(a);
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        code: 'ASSET_TOTAL_SIZE_LIMIT',
        message: `Reached total asset budget (${Math.floor(WEB_TO_FRAME_LIMITS.MAX_TOTAL_ASSETS_BYTES / (1024 * 1024))} MiB); additional assets skipped.`,
        assetUrl: sourceKey,
      });
      return null;
    }

    const ext = MIME_TO_EXT.get(detectedMime);
    const tempAssetId = `tmp_ast_${assetSeq++}`;
    const safeName = deriveAssetNameFromUrl(fileNameHint || sourceKey, `web-asset-${assetSeq}`, ext);

    const record = {
      tempAssetId,
      sha256,
      fileName: safeName,
      mimeType: detectedMime,
      byteSize: finalBuffer.length,
      buffer: finalBuffer,
      sourceUrl: sourceKey,
    };

    totalBytes += finalBuffer.length;
    assetByHash.set(sha256, record);
    stagedAssets.push(record);
    formatCounts[detectedMime] = (formatCounts[detectedMime] || 0) + 1;

    const mapped = {
      assetId: tempAssetId,
      mimeType: detectedMime,
      fileName: safeName,
    };
    assetIdByUrl.set(sourceKey, mapped);
    for (const a of aliasKeys) {
      if (a && !assetIdByUrl.has(a)) assetIdByUrl.set(a, mapped);
    }
    return record;
  };

  // Collect all inline SVGs, remote/data image candidates (resolved against finalPageUrl),
  // and font metadata across captured viewports
  const imageJobs = new Map(); // resolvedPrimaryUrl -> { candidates: string[], aliasKeys: Set<string>, fileNameHint: string }
  const wantedFontFamilies = new Set();
  const discoveredFontFaces = [];
  const seenFontFaceKeys = new Set();
  const fontStylesheetJobs = new Map(); // resolvedSheetUrl -> true

  const registerImageCandidateGroup = (rawCandidates, fileNameHint, basePageUrl) => {
    const resolvedCandidates = [];
    const aliasKeys = [];

    for (const rawRef of rawCandidates) {
      if (typeof rawRef !== 'string') continue;
      const trimmed = rawRef.trim();
      if (!trimmed) continue;
      aliasKeys.push(trimmed);

      const resolved = resolveAssetUrl(trimmed, basePageUrl);
      if (!resolved.ok) {
        if (trimmed && !failedUrls.has(trimmed)) {
          failedUrls.add(trimmed);
          imageValidationFailed += 1;
          pushUniqueDiagnostic({
            category: DIAGNOSTIC_CATEGORIES.FAILED_EXTRACTION,
            code: 'INVALID_ASSET_URL',
            message: `Skipped invalid asset URL "${trimmed}": ${resolved.reason}`,
            assetUrl: trimmed,
          });
        }
        continue;
      }

      if (resolved.isDataUri) {
        const decoded = decodeDataImageUri(resolved.url);
        if (decoded) {
          tryRegisterAsset({
            sourceKey: resolved.url,
            aliasKeys,
            buffer: decoded.buffer,
            fileNameHint: fileNameHint || 'embedded-image',
            declaredMime: decoded.declaredMime,
          });
          return;
        }
        failedUrls.add(trimmed);
        imageValidationFailed += 1;
        pushUniqueDiagnostic({
          category: DIAGNOSTIC_CATEGORIES.UNSUPPORTED,
          code: 'UNSUPPORTED_DATA_URI',
          message: 'Embedded image data URI could not be decoded as a supported image type.',
          assetUrl: trimmed.slice(0, 64),
        });
        continue;
      }

      if (!resolvedCandidates.includes(resolved.url)) {
        resolvedCandidates.push(resolved.url);
      }
      if (!aliasKeys.includes(resolved.url)) {
        aliasKeys.push(resolved.url);
      }
    }

    if (resolvedCandidates.length === 0) return;
    const primary = resolvedCandidates[0];
    if (!imageJobs.has(primary)) {
      imageJobs.set(primary, {
        candidates: resolvedCandidates,
        aliasKeys: new Set(aliasKeys),
        fileNameHint: fileNameHint || primary,
      });
    } else {
      const existing = imageJobs.get(primary);
      for (const c of resolvedCandidates) {
        if (!existing.candidates.includes(c)) existing.candidates.push(c);
      }
      for (const a of aliasKeys) existing.aliasKeys.add(a);
    }
  };

  for (const vpCapture of Object.values(captures)) {
    if (!vpCapture) continue;
    const basePageUrl = vpCapture.finalUrl || sourceUrl || '';

    for (const svgItem of vpCapture.svgPayloads || []) {
      if (!svgItem?.key || !svgItem?.svgText || assetIdByUrl.has(svgItem.key)) continue;
      tryRegisterAsset({
        sourceKey: svgItem.key,
        buffer: Buffer.from(svgItem.svgText, 'utf8'),
        fileNameHint: svgItem.name || 'inline-graphic.svg',
        declaredMime: 'image/svg+xml',
      });
    }

    for (const el of vpCapture.nodes || []) {
      if (el?.tag === 'IMG') {
        const rawList = [];
        if (Array.isArray(el.imageCandidates) && el.imageCandidates.length > 0) {
          rawList.push(...el.imageCandidates);
        }
        if (el.imageUrl && !rawList.includes(el.imageUrl)) {
          rawList.unshift(el.imageUrl);
        }
        if (rawList.length > 0) {
          registerImageCandidateGroup(rawList, el.alt || '', basePageUrl);
        }
      }

      const bgUrls = extractCssBackgroundUrls(el?.styles?.backgroundImage);
      for (const bgUrl of bgUrls) {
        registerImageCandidateGroup([bgUrl], 'background-image', basePageUrl);
      }
    }

    for (const name of extractPrimaryFontNames(vpCapture.fontsDetected || [])) {
      wantedFontFamilies.add(name);
    }
    for (const name of extractPrimaryFontNames(vpCapture.loadedFontFamilies || [])) {
      wantedFontFamilies.add(name);
    }

    for (const face of vpCapture.fontFaces || []) {
      if (!face?.family || !Array.isArray(face.sources)) continue;
      const key = `${face.family.toLowerCase()}|${face.weight || '400'}|${face.style || 'normal'}|${face.unicodeRange || ''}`;
      if (seenFontFaceKeys.has(key)) continue;
      seenFontFaceKeys.add(key);

      const resolvedSources = [];
      for (const src of face.sources) {
        const res = resolveAssetUrl(src?.url || '', basePageUrl);
        if (res.ok && !res.isDataUri) {
          resolvedSources.push({ url: res.url, format: src?.format || '' });
        }
      }
      if (resolvedSources.length > 0) {
        discoveredFontFaces.push({
          family: face.family,
          weight: face.weight || '400',
          style: face.style || 'normal',
          unicodeRange: face.unicodeRange || '',
          sources: resolvedSources,
        });
      }
    }

    for (const sheetRef of vpCapture.fontStylesheetUrls || []) {
      const res = resolveAssetUrl(sheetRef, basePageUrl);
      if (res.ok && !res.isDataUri) {
        fontStylesheetJobs.set(res.url, true);
      }
    }
  }

  // Fetch remote image candidates with fallback across srcset/lazy candidates
  for (const [primaryUrl, job] of imageJobs.entries()) {
    if (stagedAssets.length >= WEB_TO_FRAME_LIMITS.MAX_ASSETS_PER_IMPORT) {
      failedUrls.add(primaryUrl);
      for (const a of job.aliasKeys) failedUrls.add(a);
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        code: 'ASSET_COUNT_LIMIT',
        message: `Reached maximum asset import count (${WEB_TO_FRAME_LIMITS.MAX_ASSETS_PER_IMPORT}); skipping "${primaryUrl}".`,
        assetUrl: primaryUrl,
      });
      continue;
    }

    let registered = null;
    let lastError = null;
    for (const candidateUrl of job.candidates) {
      try {
        const fetched = await fetchSafelyWithLimits(candidateUrl, {
          allowLocalTestUrls,
          maxBytes: WEB_TO_FRAME_LIMITS.MAX_SINGLE_ASSET_BYTES,
          timeoutMs: WEB_TO_FRAME_LIMITS.ASSET_FETCH_TIMEOUT_MS,
          accept: IMAGE_ACCEPT_HEADER,
        });
        const rec = tryRegisterAsset({
          sourceKey: candidateUrl,
          aliasKeys: Array.from(job.aliasKeys),
          buffer: fetched.buffer,
          fileNameHint: job.fileNameHint || candidateUrl,
          declaredMime: fetched.contentType,
        });
        if (rec) {
          registered = rec;
          imageFetchSucceeded += 1;
          break;
        }
      } catch (err) {
        lastError = err;
      }
    }

    if (!registered && lastError) {
      imageFetchFailed += 1;
      failedUrls.add(primaryUrl);
      for (const a of job.aliasKeys) failedUrls.add(a);
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.FAILED_EXTRACTION,
        code: lastError?.code || 'ASSET_FETCH_FAILED',
        message: `Failed to fetch asset "${primaryUrl}": ${lastError?.message || 'network or policy block'}.`,
        assetUrl: primaryUrl,
      });
    }
  }

  // Fetch public font stylesheets safely (e.g. Google Fonts CSS2) to extract WOFF2 @font-face rules
  for (const sheetUrl of fontStylesheetJobs.keys()) {
    try {
      const fetched = await fetchSafelyWithLimits(sheetUrl, {
        allowLocalTestUrls,
        maxBytes: MAX_FONT_CSS_BYTES,
        timeoutMs: WEB_TO_FRAME_LIMITS.ASSET_FETCH_TIMEOUT_MS,
        accept: 'text/css,*/*;q=0.1',
        userAgent: FONT_CSS_USER_AGENT,
      });
      const contentType = String(fetched.contentType || '').toLowerCase();
      if (contentType && !contentType.includes('css') && !contentType.includes('text/plain')) {
        continue;
      }
      const cssText = fetched.buffer.toString('utf8');
      const parsedFaces = parseFontFaceRulesFromCss(cssText, fetched.finalUrl || sheetUrl);
      for (const face of parsedFaces) {
        const key = `${face.family.toLowerCase()}|${face.weight}|${face.style}|${face.unicodeRange}`;
        if (seenFontFaceKeys.has(key)) continue;
        seenFontFaceKeys.add(key);
        discoveredFontFaces.push(face);
      }
    } catch (err) {
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        code: 'FONT_STYLESHEET_FETCH_FAILED',
        message: `Could not fetch font stylesheet "${sheetUrl}": ${err?.message || 'network or policy block'}.`,
        assetUrl: sheetUrl,
      });
    }
  }

  // Filter font faces to families actually used by the page (and skip icon fonts)
  const isIconFontFamily = (fam) => /font\s*awesome|bootstrap\s*icons|material\s*icons|ionicons|icomoon|dashicons|glyphicon/i.test(fam);
  const candidateFaces = discoveredFontFaces.filter((face) => {
    if (!face?.family || isIconFontFamily(face.family)) return false;
    if (!isSafeCustomFontFamily(face.family)) return false;
    const lower = face.family.toLowerCase();
    if (wantedFontFamilies.size > 0 && !wantedFontFamilies.has(lower)) return false;
    return isLatinOrDefaultUnicodeRange(face.unicodeRange);
  });

  // Download & validate font binaries (strict magic-byte check, size cap, SHA-256 deduplication)
  for (const face of candidateFaces) {
    if (stagedFonts.length >= MAX_FONTS_PER_IMPORT) {
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        code: 'FONT_COUNT_LIMIT',
        message: `Reached maximum custom font file limit (${MAX_FONTS_PER_IMPORT}); additional font files skipped.`,
        fontFamily: face.family,
      });
      break;
    }

    const bestSource = pickPreferredFontSource(face.sources);
    if (!bestSource) continue;

    if (totalBytes >= WEB_TO_FRAME_LIMITS.MAX_TOTAL_ASSETS_BYTES) {
      trackUnavailableFont({
        family: face.family,
        weight: normalizeFontWeightToken(face.weight),
        style: face.style === 'italic' ? 'italic' : 'normal',
        reason: 'budget_limit',
      });
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        code: 'ASSET_TOTAL_SIZE_LIMIT',
        message: `Reached total asset budget; skipped custom font "${face.family}" (${face.weight}).`,
        fontFamily: face.family,
      });
      break;
    }

    try {
      const fetched = await fetchSafelyWithLimits(bestSource.url, {
        allowLocalTestUrls,
        maxBytes: MAX_SINGLE_FONT_BYTES,
        timeoutMs: WEB_TO_FRAME_LIMITS.ASSET_FETCH_TIMEOUT_MS,
        accept: FONT_ACCEPT_HEADER,
      });

      const detectedMime = detectFontMimeFromMagicBytes(fetched.buffer);
      if (!detectedMime || !FONT_MIME_TO_EXT.has(detectedMime)) {
        fontFetchFailed += 1;
        trackUnavailableFont({
          family: face.family,
          weight: normalizeFontWeightToken(face.weight),
          style: face.style === 'italic' ? 'italic' : 'normal',
          reason: 'unsupported_format',
          assetUrl: bestSource.url,
        });
        pushUniqueDiagnostic({
          category: DIAGNOSTIC_CATEGORIES.UNSUPPORTED,
          code: 'UNSUPPORTED_FONT_FORMAT',
          message: `Font "${face.family}" (${bestSource.url}) had unsupported or invalid binary format (${fetched.contentType || 'unknown'}).`,
          assetUrl: bestSource.url,
          fontFamily: face.family,
        });
        continue;
      }

      if (totalBytes + fetched.buffer.length > WEB_TO_FRAME_LIMITS.MAX_TOTAL_ASSETS_BYTES) {
        trackUnavailableFont({
          family: face.family,
          weight: normalizeFontWeightToken(face.weight),
          style: face.style === 'italic' ? 'italic' : 'normal',
          reason: 'budget_limit',
          assetUrl: bestSource.url,
        });
        pushUniqueDiagnostic({
          category: DIAGNOSTIC_CATEGORIES.APPROXIMATED,
          code: 'ASSET_TOTAL_SIZE_LIMIT',
          message: `Skipped custom font "${face.family}" due to total import size budget.`,
          fontFamily: face.family,
        });
        continue;
      }

      const sha256 = crypto.createHash('sha256').update(fetched.buffer).digest('hex');
      const normalizedWeight = normalizeFontWeightToken(face.weight);
      const normalizedStyle = face.style === 'italic' ? 'italic' : 'normal';
      const existingFont = fontByHash.get(sha256);

      if (existingFont) {
        // Variable font WOFF2 shared across multiple @font-face weight blocks (e.g. Google Fonts CSS2).
        // Expand the weight descriptor range without duplicating binary bytes on disk.
        const parseRange = (wStr) => {
          const nums = String(wStr || '400').match(/\d{3}/g)?.map(Number) || [400];
          return [Math.min(...nums), Math.max(...nums)];
        };
        const [exMin, exMax] = parseRange(existingFont.weight);
        const [nMin, nMax] = parseRange(normalizedWeight);
        const mergedMin = Math.min(exMin, nMin);
        const mergedMax = Math.max(exMax, nMax);
        existingFont.weight = mergedMin === mergedMax ? String(mergedMin) : `${mergedMin} ${mergedMax}`;
        importedFontFamilies.add(face.family);
        continue;
      }

      const ext = FONT_MIME_TO_EXT.get(detectedMime);
      const tempAssetId = `tmp_fnt_${fontSeq++}`;
      const slug = face.family.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-font';
      const safeName = sanitizeAssetFileName(`${slug}-${normalizedWeight.replace(/\s+/g, '-')}${ext}`, ext);

      const fontRecord = {
        tempAssetId,
        sha256,
        family: face.family,
        weight: normalizedWeight,
        style: normalizedStyle,
        unicodeRange: face.unicodeRange || '',
        fileName: safeName,
        mimeType: detectedMime,
        byteSize: fetched.buffer.length,
        buffer: fetched.buffer,
        sourceUrl: bestSource.url,
        kind: 'font',
      };

      totalBytes += fetched.buffer.length;
      fontByHash.set(sha256, fontRecord);
      stagedFonts.push(fontRecord);
      importedFontFamilies.add(face.family);
      formatCounts[detectedMime] = (formatCounts[detectedMime] || 0) + 1;
      fontFetchSucceeded += 1;
    } catch (err) {
      fontFetchFailed += 1;
      trackUnavailableFont({
        family: face.family,
        weight: normalizeFontWeightToken(face.weight),
        style: face.style === 'italic' ? 'italic' : 'normal',
        reason: err?.code || 'fetch_failed',
        assetUrl: bestSource.url,
      });
      pushUniqueDiagnostic({
        category: DIAGNOSTIC_CATEGORIES.FAILED_EXTRACTION,
        code: err?.code || 'FONT_FETCH_FAILED',
        message: `Failed to fetch custom font "${face.family}" (${bestSource.url}): ${err?.message || 'network or policy block'}.`,
        assetUrl: bestSource.url,
        fontFamily: face.family,
      });
    }
  }

  return {
    stagedAssets,
    stagedFonts,
    importedFontFamilies: Array.from(importedFontFamilies),
    unavailableFonts,
    assetIdByUrl,
    failedUrls,
    diagnostics,
    totalBytes,
    stats: {
      imagesStaged: stagedAssets.length,
      imageFetchSucceeded,
      imageFetchFailed,
      imageValidationFailed,
      fontsStaged: stagedFonts.length,
      fontFetchSucceeded,
      fontFetchFailed,
      importedFontFamilies: Array.from(importedFontFamilies),
      unavailableFontsCount: unavailableFonts.length,
      formatCounts,
    },
  };
}
