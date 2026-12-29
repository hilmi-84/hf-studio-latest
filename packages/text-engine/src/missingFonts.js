import {
  DEFAULT_TEXT_STYLE,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  GENERIC_CSS_FONT_FAMILIES,
} from './constants.js';
import {
  resolveEffectiveStyleAt,
  splitTextSliceIntoStyledSegments,
} from './textRuns.js';

const BUILT_IN_FAMILY_SET = new Set(FONT_FAMILIES.map((f) => f.toLowerCase()));

export function normalizeFontFamilyKey(rawFamily) {
  if (typeof rawFamily !== 'string') return '';
  return rawFamily.trim().replace(/^['"]|['"]$/g, '').replace(/\s+/g, ' ').toLowerCase();
}

export function cleanFontFamilyDisplay(rawFamily) {
  if (typeof rawFamily !== 'string') return '';
  return rawFamily.trim().replace(/^['"]|['"]$/g, '').replace(/\s+/g, ' ');
}

export function parseWeightRange(rawWeight) {
  if (typeof rawWeight === 'number' && Number.isFinite(rawWeight)) {
    const clamped = Math.min(1000, Math.max(1, Math.round(rawWeight)));
    return { min: clamped, max: clamped };
  }
  const str = String(rawWeight ?? '400').trim().toLowerCase();
  if (!str || str === 'normal' || str === 'regular') {
    return { min: 400, max: 400 };
  }
  if (str === 'bold') {
    return { min: 700, max: 700 };
  }
  const nums = str.match(/\d{2,4}/g)?.map(Number).filter((n) => Number.isFinite(n) && n >= 1 && n <= 1000);
  if (nums && nums.length > 0) {
    return { min: Math.min(...nums), max: Math.max(...nums) };
  }
  return { min: 400, max: 400 };
}

export function normalizeFontStyleKey(rawStyle) {
  const s = String(rawStyle || 'normal').trim().toLowerCase();
  if (s === 'italic' || s === 'oblique' || s.startsWith('oblique ')) {
    return 'italic';
  }
  return 'normal';
}

export function normalizeTargetFontWeight(rawWeight) {
  const { min, max } = parseWeightRange(rawWeight);
  const target = min === max ? min : Math.round((min + max) / 2);
  let best = 400;
  let bestDist = Infinity;
  for (const w of FONT_WEIGHTS) {
    const d = Math.abs(w - target);
    if (d < bestDist) {
      bestDist = d;
      best = w;
    }
  }
  return best;
}

export function isBuiltInOrGenericFontFamily(rawFamily) {
  const key = normalizeFontFamilyKey(rawFamily);
  if (!key) return true;
  return BUILT_IN_FAMILY_SET.has(key) || GENERIC_CSS_FONT_FAMILIES.has(key);
}

/**
 * Determine if a candidate custom font record matches a required (family, weight, style) descriptor.
 */
export function doesFontDescriptorMatch(required = {}, candidate = {}) {
  const reqFamily = normalizeFontFamilyKey(required.family || required.fontFamily);
  const candFamily = normalizeFontFamilyKey(candidate.family || candidate.fontFamily);
  if (!reqFamily || !candFamily || reqFamily !== candFamily) {
    return false;
  }

  const reqStyle = normalizeFontStyleKey(required.style || required.fontStyle);
  const candStyle = normalizeFontStyleKey(candidate.style || candidate.fontStyle);
  if (reqStyle !== candStyle) {
    return false;
  }

  const reqRange = parseWeightRange(required.weight ?? required.fontWeight ?? 400);
  const candRange = parseWeightRange(candidate.weight ?? candidate.fontWeight ?? 400);
  return candRange.min <= reqRange.max && candRange.max >= reqRange.min;
}

export function findMatchingCustomFonts(descriptor = {}, docCustomFonts = []) {
  if (!Array.isArray(docCustomFonts) || docCustomFonts.length === 0) return [];
  return docCustomFonts.filter((cand) => cand && doesFontDescriptorMatch(descriptor, cand));
}

export function findMatchingCustomFont(descriptor = {}, docCustomFonts = []) {
  return findMatchingCustomFonts(descriptor, docCustomFonts)[0] || null;
}

export function descriptorKey(descriptor = {}) {
  const fam = normalizeFontFamilyKey(descriptor.family || descriptor.fontFamily);
  const weight = normalizeTargetFontWeight(descriptor.weight ?? descriptor.fontWeight ?? 400);
  const style = normalizeFontStyleKey(descriptor.style || descriptor.fontStyle);
  return `${fam}|${weight}|${style}`;
}

/**
 * Check whether a font descriptor `(family, weight, style)` is available and loaded.
 * - Built-in/generic fonts are always available.
 * - Custom fonts require both a matching document customFont entry AND (when loader callbacks
 *   are provided) confirmed `FontFace` load status (not `loading` or `failed`).
 */
export function isFontDescriptorAvailable(descriptor = {}, docCustomFonts = [], opts = {}) {
  const family = cleanFontFamilyDisplay(descriptor.family || descriptor.fontFamily || DEFAULT_TEXT_STYLE.fontFamily);
  const weight = normalizeTargetFontWeight(descriptor.weight ?? descriptor.fontWeight ?? 400);
  const style = normalizeFontStyleKey(descriptor.style || descriptor.fontStyle);

  if (isBuiltInOrGenericFontFamily(family)) {
    return {
      available: true,
      status: 'builtin',
      family,
      weight,
      style,
      matchedFont: null,
    };
  }

  const matches = findMatchingCustomFonts({ family, weight, style }, docCustomFonts);
  if (matches.length === 0) {
    return {
      available: false,
      status: 'missing',
      family,
      weight,
      style,
      matchedFont: null,
    };
  }

  const hasLoadedChecker = typeof opts.isDescriptorLoaded === 'function';
  const hasStatusChecker = typeof opts.getDescriptorStatus === 'function';

  if (hasLoadedChecker || hasStatusChecker) {
    let sawLoading = false;
    let sawFailed = false;
    for (const cand of matches) {
      const status = hasStatusChecker
        ? opts.getDescriptorStatus(cand.family || family, weight, style)
        : (opts.isDescriptorLoaded(cand.family || family, weight, style) ? 'loaded' : 'missing');
      if (status === 'loaded') {
        return {
          available: true,
          status: 'loaded',
          family: cand.family || family,
          weight,
          style,
          matchedFont: cand,
        };
      }
      if (status === 'loading') sawLoading = true;
      else if (status === 'failed') sawFailed = true;
    }

    return {
      available: false,
      status: sawFailed && !sawLoading ? 'failed' : (sawLoading ? 'loading' : 'unloaded'),
      family: matches[0].family || family,
      weight,
      style,
      matchedFont: matches[0],
    };
  }

  // Headless schema/package evaluation without runtime FontFace registry
  const failedMatch = matches.find((m) => m.loadStatus === 'failed');
  if (failedMatch && matches.every((m) => m.loadStatus === 'failed')) {
    return {
      available: false,
      status: 'failed',
      family: failedMatch.family || family,
      weight,
      style,
      matchedFont: failedMatch,
    };
  }

  return {
    available: true,
    status: 'registered',
    family: matches[0].family || family,
    weight,
    style,
    matchedFont: matches[0],
  };
}

/**
 * Inspect all font descriptors used by a single TEXT node (base style + runs).
 */
export function getTextNodeMissingFonts(node, docCustomFonts = [], opts = {}) {
  if (!node || node.type !== 'TEXT' || !node.text) {
    return {
      anyMissing: false,
      locked: false,
      affectedNodeBase: false,
      affectedRunIndices: [],
      missingDescriptors: [],
    };
  }

  const t = node.text;
  const chars = typeof t.characters === 'string' ? t.characters : '';
  const runs = Array.isArray(t.runs) ? t.runs : [];

  const missingMap = new Map();
  const affectedRunIndices = [];
  let affectedNodeBase = false;

  const trackMissing = (statusRes) => {
    if (!statusRes || statusRes.available) return;
    const key = descriptorKey(statusRes);
    if (!missingMap.has(key)) {
      missingMap.set(key, {
        family: statusRes.family,
        weight: statusRes.weight,
        style: statusRes.style,
        status: statusRes.status,
      });
    }
  };

  // Determine whether any character falls outside runs (uses node base typography)
  let baseCharsExist = chars.length === 0 || runs.length === 0;
  if (!baseCharsExist && chars.length > 0) {
    let covered = 0;
    const merged = runs
      .map((r) => ({ s: Math.max(0, r.start), e: Math.min(chars.length, r.end) }))
      .filter((r) => r.e > r.s)
      .sort((a, b) => a.s - b.s);
    let cursor = 0;
    for (const seg of merged) {
      if (seg.s > cursor) {
        baseCharsExist = true;
        break;
      }
      cursor = Math.max(cursor, seg.e);
    }
    covered = cursor;
    if (covered < chars.length) baseCharsExist = true;
  }

  const baseDesc = {
    family: t.fontFamily || DEFAULT_TEXT_STYLE.fontFamily,
    weight: t.fontWeight ?? DEFAULT_TEXT_STYLE.fontWeight,
    style: t.fontStyle || DEFAULT_TEXT_STYLE.fontStyle,
  };
  const baseCheck = isFontDescriptorAvailable(baseDesc, docCustomFonts, opts);
  if (!baseCheck.available && baseCharsExist) {
    affectedNodeBase = true;
    trackMissing(baseCheck);
  } else if (!baseCheck.available && runs.some((r) => r.fontFamily === undefined)) {
    affectedNodeBase = true;
    trackMissing(baseCheck);
  }

  for (let i = 0; i < runs.length; i += 1) {
    const r = runs[i];
    if (!r) continue;
    const runDesc = {
      family: r.fontFamily ?? baseDesc.family,
      weight: r.fontWeight ?? baseDesc.weight,
      style: r.fontStyle ?? baseDesc.style,
    };
    const check = isFontDescriptorAvailable(runDesc, docCustomFonts, opts);
    if (!check.available) {
      affectedRunIndices.push(i);
      trackMissing(check);
    }
  }

  const missingDescriptors = Array.from(missingMap.values());
  const anyMissing = missingDescriptors.length > 0;
  return {
    anyMissing,
    locked: anyMissing,
    affectedNodeBase,
    affectedRunIndices,
    missingDescriptors,
  };
}

/**
 * Inspect whether a selection/caret range `[start, end)` inside a TEXT node touches any missing font.
 * If only an unrelated run uses a missing font, `[start, end)` returns `{ locked: false }` so
 * healthy runs remain editable and stylable.
 */
export function getTextRangeMissingFonts(node, rawStart = null, rawEnd = null, docCustomFonts = [], opts = {}) {
  if (!node || node.type !== 'TEXT' || !node.text) {
    return {
      anyMissing: false,
      locked: false,
      missingDescriptors: [],
    };
  }

  const t = node.text;
  const chars = typeof t.characters === 'string' ? t.characters : '';
  const maxLen = chars.length;

  if (rawStart === null || rawStart === undefined || rawEnd === null || rawEnd === undefined) {
    return getTextNodeMissingFonts(node, docCustomFonts, opts);
  }

  const start = Math.max(0, Math.min(maxLen, Math.floor(Number(rawStart) || 0)));
  const end = Math.max(start, Math.min(maxLen, Math.floor(Number(rawEnd) || 0)));
  const missingMap = new Map();

  const recordIfMissing = (effStyle) => {
    const check = isFontDescriptorAvailable({
      family: effStyle.fontFamily,
      weight: effStyle.fontWeight,
      style: effStyle.fontStyle,
    }, docCustomFonts, opts);
    if (!check.available) {
      const key = descriptorKey(check);
      if (!missingMap.has(key)) {
        missingMap.set(key, {
          family: check.family,
          weight: check.weight,
          style: check.style,
          status: check.status,
        });
      }
    }
  };

  if (maxLen === 0) {
    recordIfMissing(resolveEffectiveStyleAt(t, 0));
  } else if (start === end) {
    const probeIdx = start < maxLen ? start : Math.max(0, maxLen - 1);
    recordIfMissing(resolveEffectiveStyleAt(t, probeIdx));
  } else {
    const slice = chars.slice(start, end);
    const segments = splitTextSliceIntoStyledSegments(t, slice, start);
    for (const seg of segments) {
      recordIfMissing(seg.style);
    }
  }

  const missingDescriptors = Array.from(missingMap.values());
  return {
    anyMissing: missingDescriptors.length > 0,
    locked: missingDescriptors.length > 0,
    missingDescriptors,
  };
}

export function isTextNodeLockedByMissingFont(node, docCustomFonts = [], opts = {}) {
  return getTextNodeMissingFonts(node, docCustomFonts, opts).locked;
}

export function isTextRangeLockedByMissingFont(node, start, end, docCustomFonts = [], opts = {}) {
  return getTextRangeMissingFonts(node, start, end, docCustomFonts, opts).locked;
}

/**
 * Collect all missing/unloaded font descriptors across an entire DocumentEngine or serialized snapshot.
 */
export function collectDocumentMissingFonts(engineOrSnapshot, opts = {}) {
  let docMeta = {};
  let nodes = [];

  if (engineOrSnapshot && typeof engineOrSnapshot.exportSnapshot === 'function') {
    const snap = engineOrSnapshot.exportSnapshot();
    docMeta = snap?.document?.metadata || {};
    nodes = Array.isArray(snap?.nodes) ? snap.nodes : [];
  } else if (engineOrSnapshot && typeof engineOrSnapshot.serializeDocument === 'function') {
    const docId = opts.documentId || engineOrSnapshot.getActiveDocumentId?.() || null;
    if (docId) {
      const raw = engineOrSnapshot.serializeDocument(docId);
      const snap = typeof raw === 'string' ? JSON.parse(raw) : raw;
      docMeta = snap?.document?.metadata || {};
      nodes = Array.isArray(snap?.nodes) ? snap.nodes : [];
    }
  } else if (engineOrSnapshot?.document) {
    docMeta = engineOrSnapshot.document.metadata || {};
    nodes = Array.isArray(engineOrSnapshot.nodes) ? engineOrSnapshot.nodes : [];
  }

  const docCustomFonts = Array.isArray(docMeta.customFonts) ? docMeta.customFonts : [];
  const byKey = new Map();

  for (const node of nodes) {
    if (!node || node.type !== 'TEXT') continue;
    const res = getTextNodeMissingFonts(node, docCustomFonts, opts);
    if (!res.anyMissing) continue;
    for (const desc of res.missingDescriptors) {
      const key = descriptorKey(desc);
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.nodeIds.includes(node.id)) {
          existing.nodeIds.push(node.id);
        }
      } else {
        byKey.set(key, {
          family: desc.family,
          weight: desc.weight,
          style: desc.style,
          status: desc.status,
          nodeIds: [node.id],
        });
      }
    }
  }

  return Array.from(byKey.values());
}
