import {
  DEFAULT_TEXT_FILL_COLOR,
  DEFAULT_TEXT_FILL_OPACITY,
  FONT_FAMILIES,
  FONT_STYLES,
  FONT_WEIGHTS,
  MAX_FONT_SIZE,
  MAX_LETTER_SPACING,
  MAX_LINE_HEIGHT,
  MIN_FONT_SIZE,
  MIN_LETTER_SPACING,
  MIN_LINE_HEIGHT,
  TEXT_DECORATIONS,
} from './constants.js';

export const MIXED_RUN_STYLE = '__mixed__';

const SAFE_CUSTOM_FONT_RE = /^[A-Za-z0-9][A-Za-z0-9 _\-+.]*$/;
const MAX_FONT_FAMILY_LENGTH = 80;

const RUN_STYLE_KEYS = Object.freeze([
  'fontFamily',
  'isCustomFont',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'color',
  'opacity',
  'letterSpacing',
  'textDecoration',
  'lineHeight',
]);

const registeredCustomFonts = new Set();

function clampNum(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n * 1000) / 1000));
}

function normHex(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `#${cleaned.split('').map((c) => c + c).join('').toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return null;
}

export function isSafeCustomFontFamily(rawName) {
  if (typeof rawName !== 'string') return false;
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.length > MAX_FONT_FAMILY_LENGTH) return false;
  if (!SAFE_CUSTOM_FONT_RE.test(trimmed)) return false;
  if (/[;"'(){}<>\\`]/.test(trimmed)) return false;
  return true;
}

export function registerCustomFontFamily(familyName) {
  if (!isSafeCustomFontFamily(familyName)) return false;
  const clean = familyName.trim();
  registeredCustomFonts.add(clean.toLowerCase());
  return true;
}

export function registerCustomFontFamilies(families) {
  if (!Array.isArray(families)) return 0;
  let added = 0;
  for (const item of families) {
    const name = typeof item === 'string' ? item : item?.family;
    if (registerCustomFontFamily(name)) {
      added += 1;
    }
  }
  return added;
}

export function isRegisteredCustomFontFamily(familyName) {
  if (typeof familyName !== 'string') return false;
  return registeredCustomFonts.has(familyName.trim().toLowerCase());
}

export function clearRegisteredCustomFontFamilies() {
  registeredCustomFonts.clear();
}

export function normalizeRunStyle(rawStyle = {}, allowCustomFont = false) {
  if (!rawStyle || typeof rawStyle !== 'object') return {};
  const out = {};

  if (typeof rawStyle.fontFamily === 'string' && rawStyle.fontFamily.trim()) {
    const trimmed = rawStyle.fontFamily.trim();
    const builtIn = FONT_FAMILIES.find((f) => f.toLowerCase() === trimmed.toLowerCase());
    if (builtIn) {
      out.fontFamily = builtIn;
    } else if (
      (allowCustomFont || rawStyle.isCustomFont === true || isRegisteredCustomFontFamily(trimmed))
      && isSafeCustomFontFamily(trimmed)
    ) {
      out.fontFamily = trimmed;
      out.isCustomFont = true;
    }
  }

  if (rawStyle.fontSize !== undefined && rawStyle.fontSize !== null) {
    const sz = clampNum(rawStyle.fontSize, MIN_FONT_SIZE, MAX_FONT_SIZE);
    if (sz !== null) out.fontSize = sz;
  }

  if (rawStyle.fontWeight !== undefined && rawStyle.fontWeight !== null) {
    const n = Number(rawStyle.fontWeight);
    if (Number.isFinite(n)) {
      const snapped = Math.min(900, Math.max(100, Math.round(n / 100) * 100));
      if (FONT_WEIGHTS.includes(snapped)) out.fontWeight = snapped;
    }
  }

  if (typeof rawStyle.fontStyle === 'string' && FONT_STYLES.includes(rawStyle.fontStyle)) {
    out.fontStyle = rawStyle.fontStyle;
  }

  if (rawStyle.color !== undefined && rawStyle.color !== null) {
    const hex = normHex(rawStyle.color);
    if (hex) out.color = hex;
  }

  if (rawStyle.opacity !== undefined && rawStyle.opacity !== null) {
    const op = clampNum(rawStyle.opacity, 0, 1);
    if (op !== null) out.opacity = op;
  }

  if (rawStyle.letterSpacing !== undefined && rawStyle.letterSpacing !== null) {
    const ls = clampNum(rawStyle.letterSpacing, MIN_LETTER_SPACING, MAX_LETTER_SPACING);
    if (ls !== null) out.letterSpacing = ls;
  }

  if (typeof rawStyle.textDecoration === 'string' && TEXT_DECORATIONS.includes(rawStyle.textDecoration)) {
    out.textDecoration = rawStyle.textDecoration;
  }

  if (rawStyle.lineHeight !== undefined && rawStyle.lineHeight !== null) {
    const lh = clampNum(rawStyle.lineHeight, MIN_LINE_HEIGHT, MAX_LINE_HEIGHT);
    if (lh !== null) out.lineHeight = lh;
  }

  return out;
}

function areRunStylesEqual(a, b) {
  for (const key of RUN_STYLE_KEYS) {
    if ((a?.[key] ?? undefined) !== (b?.[key] ?? undefined)) {
      return false;
    }
  }
  return true;
}

function hasAnyRunStyleProp(run) {
  for (const key of RUN_STYLE_KEYS) {
    if (run?.[key] !== undefined) return true;
  }
  return false;
}

/**
 * Normalize an array of range-based rich text runs `{ start, end, ...styleOverrides }`:
 * - clamps to `[0, charactersLength]`
 * - resolves overlapping ranges cleanly (later run overrides earlier run per property)
 * - drops empty or style-less ranges
 * - merges adjacent identical runs
 */
export function normalizeTextRuns(rawRuns, charactersLength = 0, { allowCustomFont = false } = {}) {
  if (!Array.isArray(rawRuns) || rawRuns.length === 0) return [];
  const maxLen = Math.max(0, Math.floor(Number(charactersLength) || 0));
  if (maxLen === 0) return [];

  const sanitized = [];
  for (const raw of rawRuns) {
    if (!raw || typeof raw !== 'object') continue;
    const startRaw = Number(raw.start);
    const endRaw = Number(raw.end);
    if (!Number.isFinite(startRaw) || !Number.isFinite(endRaw)) continue;
    const start = Math.max(0, Math.min(maxLen, Math.floor(startRaw)));
    const end = Math.max(0, Math.min(maxLen, Math.floor(endRaw)));
    if (end <= start) continue;

    const style = normalizeRunStyle(raw, allowCustomFont);
    if (!hasAnyRunStyleProp(style)) continue;
    sanitized.push({ start, end, ...style });
  }

  if (sanitized.length === 0) return [];

  // Partition on unique boundary offsets so overlapping runs resolve deterministically (later wins).
  const points = new Set();
  for (const r of sanitized) {
    points.add(r.start);
    points.add(r.end);
  }
  const sortedPoints = Array.from(points).sort((a, b) => a - b);

  const merged = [];
  for (let i = 0; i < sortedPoints.length - 1; i += 1) {
    const segStart = sortedPoints[i];
    const segEnd = sortedPoints[i + 1];
    if (segEnd <= segStart) continue;

    const combined = {};
    for (const r of sanitized) {
      if (r.start <= segStart && r.end >= segEnd) {
        for (const key of RUN_STYLE_KEYS) {
          if (r[key] !== undefined) {
            combined[key] = r[key];
          }
        }
      }
    }
    if (!hasAnyRunStyleProp(combined)) continue;

    const prev = merged[merged.length - 1];
    if (prev && prev.end === segStart && areRunStylesEqual(prev, combined)) {
      prev.end = segEnd;
    } else {
      merged.push({ start: segStart, end: segEnd, ...combined });
    }
  }

  return merged;
}

export function validateTextRuns(runs, charactersLength = 0) {
  const errors = [];
  if (runs === undefined || runs === null) {
    return { valid: true, errors };
  }
  if (!Array.isArray(runs)) {
    return { valid: false, errors: ['text.runs must be an array'] };
  }
  const maxLen = Math.max(0, Math.floor(Number(charactersLength) || 0));
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i];
    if (!run || typeof run !== 'object' || Array.isArray(run)) {
      errors.push(`text.runs[${i}] must be an object`);
      continue;
    }
    if (!Number.isInteger(run.start) || !Number.isInteger(run.end) || run.start < 0 || run.end <= run.start || run.end > maxLen) {
      errors.push(`text.runs[${i}] has invalid range [${run.start}, ${run.end}) for text length ${maxLen}`);
    }
    if (run.fontFamily !== undefined) {
      const builtIn = FONT_FAMILIES.includes(run.fontFamily);
      const safeCustom = (run.isCustomFont === true || isRegisteredCustomFontFamily(run.fontFamily))
        && isSafeCustomFontFamily(run.fontFamily);
      if (!builtIn && !safeCustom) {
        errors.push(`text.runs[${i}].fontFamily "${run.fontFamily}" is invalid`);
      }
    }
    if (run.fontSize !== undefined && (typeof run.fontSize !== 'number' || !Number.isFinite(run.fontSize) || run.fontSize < MIN_FONT_SIZE || run.fontSize > MAX_FONT_SIZE)) {
      errors.push(`text.runs[${i}].fontSize out of range`);
    }
    if (run.fontWeight !== undefined && !FONT_WEIGHTS.includes(run.fontWeight)) {
      errors.push(`text.runs[${i}].fontWeight must be 100..900 step 100`);
    }
    if (run.fontStyle !== undefined && !FONT_STYLES.includes(run.fontStyle)) {
      errors.push(`text.runs[${i}].fontStyle must be normal or italic`);
    }
    if (run.color !== undefined && normHex(run.color) === null) {
      errors.push(`text.runs[${i}].color must be a valid hex color`);
    }
    if (run.opacity !== undefined && (typeof run.opacity !== 'number' || !Number.isFinite(run.opacity) || run.opacity < 0 || run.opacity > 1)) {
      errors.push(`text.runs[${i}].opacity must be between 0 and 1`);
    }
    if (run.letterSpacing !== undefined && (typeof run.letterSpacing !== 'number' || !Number.isFinite(run.letterSpacing) || run.letterSpacing < MIN_LETTER_SPACING || run.letterSpacing > MAX_LETTER_SPACING)) {
      errors.push(`text.runs[${i}].letterSpacing out of range`);
    }
    if (run.textDecoration !== undefined && !TEXT_DECORATIONS.includes(run.textDecoration)) {
      errors.push(`text.runs[${i}].textDecoration invalid`);
    }
    if (run.lineHeight !== undefined && (typeof run.lineHeight !== 'number' || !Number.isFinite(run.lineHeight) || run.lineHeight < MIN_LINE_HEIGHT || run.lineHeight > MAX_LINE_HEIGHT)) {
      errors.push(`text.runs[${i}].lineHeight out of range`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Resolve effective style for a single character index inside `textData`.
 */
export function resolveEffectiveStyleAt(textData, charIndex) {
  const baseFill = Array.isArray(textData?.fills) && textData.fills.length > 0
    ? (textData.fills.find((f) => f && f.visible !== false) || textData.fills[0])
    : null;
  const effective = {
    fontFamily: textData.fontFamily,
    isCustomFont: Boolean(textData.isCustomFont),
    fontSize: textData.fontSize,
    fontWeight: textData.fontWeight,
    fontStyle: textData.fontStyle,
    color: normHex(baseFill?.color) || DEFAULT_TEXT_FILL_COLOR,
    opacity: Number.isFinite(Number(baseFill?.opacity)) ? Number(baseFill.opacity) : DEFAULT_TEXT_FILL_OPACITY,
    letterSpacing: textData.letterSpacing,
    textDecoration: textData.textDecoration,
    lineHeight: textData.lineHeight,
  };

  if (Array.isArray(textData.runs)) {
    for (const run of textData.runs) {
      if (run && run.start <= charIndex && charIndex < run.end) {
        if (run.fontFamily !== undefined) {
          effective.fontFamily = run.fontFamily;
          effective.isCustomFont = Boolean(run.isCustomFont);
        }
        if (run.fontSize !== undefined) effective.fontSize = run.fontSize;
        if (run.fontWeight !== undefined) effective.fontWeight = run.fontWeight;
        if (run.fontStyle !== undefined) effective.fontStyle = run.fontStyle;
        if (run.color !== undefined) effective.color = run.color;
        if (run.opacity !== undefined) effective.opacity = run.opacity;
        if (run.letterSpacing !== undefined) effective.letterSpacing = run.letterSpacing;
        if (run.textDecoration !== undefined) effective.textDecoration = run.textDecoration;
        if (run.lineHeight !== undefined) effective.lineHeight = run.lineHeight;
      }
    }
  }

  return effective;
}

/**
 * Split a slice of transformed text `[offset, offset + sliceText.length)` into ordered
 * contiguous styled segments using `textData.runs`.
 */
export function splitTextSliceIntoStyledSegments(textData, sliceText, offset = 0) {
  const str = typeof sliceText === 'string' ? sliceText : String(sliceText ?? '');
  if (!str.length) return [];

  const runs = Array.isArray(textData?.runs) ? textData.runs : [];
  if (runs.length === 0) {
    return [{
      text: str,
      start: offset,
      end: offset + str.length,
      style: resolveEffectiveStyleAt(textData, offset),
    }];
  }

  const sliceEnd = offset + str.length;
  const cuts = new Set([offset, sliceEnd]);
  for (const r of runs) {
    if (!r) continue;
    if (r.start > offset && r.start < sliceEnd) cuts.add(r.start);
    if (r.end > offset && r.end < sliceEnd) cuts.add(r.end);
  }
  const sortedCuts = Array.from(cuts).sort((a, b) => a - b);

  const segments = [];
  for (let i = 0; i < sortedCuts.length - 1; i += 1) {
    const absStart = sortedCuts[i];
    const absEnd = sortedCuts[i + 1];
    if (absEnd <= absStart) continue;
    const text = str.slice(absStart - offset, absEnd - offset);
    if (!text) continue;
    const style = resolveEffectiveStyleAt(textData, absStart);
    const prev = segments[segments.length - 1];
    if (prev && areRunStylesEqual(prev.style, style)) {
      prev.text += text;
      prev.end = absEnd;
    } else {
      segments.push({ text, start: absStart, end: absEnd, style });
    }
  }
  return segments;
}

/**
 * Remap existing range-based `runs` cleanly across a single text edit using
 * common prefix/suffix diffing so editing inside or around one run never flattens other runs.
 */
export function adjustTextRunsForEdit(runs, oldText = '', newText = '') {
  const oldStr = String(oldText ?? '').replace(/\r\n?/g, '\n');
  const newStr = String(newText ?? '').replace(/\r\n?/g, '\n');
  if (!Array.isArray(runs) || runs.length === 0) return [];
  if (!newStr.length) return [];
  if (oldStr === newStr) return normalizeTextRuns(runs, newStr.length, { allowCustomFont: true });

  // Find longest common prefix
  let prefixLen = 0;
  const maxPrefix = Math.min(oldStr.length, newStr.length);
  while (prefixLen < maxPrefix && oldStr[prefixLen] === newStr[prefixLen]) {
    prefixLen += 1;
  }

  // Find longest common suffix that does not overlap the prefix
  let suffixLen = 0;
  const maxSuffix = Math.min(oldStr.length - prefixLen, newStr.length - prefixLen);
  while (
    suffixLen < maxSuffix
    && oldStr[oldStr.length - 1 - suffixLen] === newStr[newStr.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const oldEditEnd = oldStr.length - suffixLen;
  const newEditEnd = newStr.length - suffixLen;
  const delta = newEditEnd - oldEditEnd;

  const adjusted = [];
  for (const run of runs) {
    if (!run || typeof run !== 'object') continue;
    const style = {};
    for (const key of RUN_STYLE_KEYS) {
      if (run[key] !== undefined) style[key] = run[key];
    }
    if (!hasAnyRunStyleProp(style)) continue;

    let ns = run.start;
    let ne = run.end;

    if (ne <= prefixLen) {
      // Strictly before edit
    } else if (ns >= oldEditEnd) {
      // Strictly after edit
      ns += delta;
      ne += delta;
    } else if (ns <= prefixLen && ne >= oldEditEnd) {
      // Edit strictly inside this run: expand or shrink run with inserted/deleted text
      ne += delta;
    } else if (ns < prefixLen && ne > prefixLen && ne < oldEditEnd) {
      // Tail overlapped edit: keep prefix portion, extend if user typed directly inside tail
      ne = prefixLen + (delta > 0 ? (newEditEnd - prefixLen) : 0);
    } else if (ns >= prefixLen && ns < oldEditEnd && ne > oldEditEnd) {
      // Head overlapped edit
      ns = newEditEnd;
      ne += delta;
    } else {
      // Fully contained inside deleted/replaced range
      continue;
    }

    ns = Math.max(0, Math.min(newStr.length, ns));
    ne = Math.max(0, Math.min(newStr.length, ne));
    if (ne > ns) {
      adjusted.push({ start: ns, end: ne, ...style });
    }
  }

  return normalizeTextRuns(adjusted, newStr.length, { allowCustomFont: true });
}

/**
 * Apply a style patch exclusively to `[start, end)` without disturbing other runs.
 * Strips redundant overrides that match the node's base style.
 */
export function applyStyleToTextRange(textData, rawStart, rawEnd, stylePatch = {}) {
  const chars = typeof textData?.characters === 'string' ? textData.characters : '';
  const maxLen = chars.length;
  const start = Math.max(0, Math.min(maxLen, Math.floor(Number(rawStart) || 0)));
  const end = Math.max(0, Math.min(maxLen, Math.floor(Number(rawEnd) || 0)));
  if (end <= start) {
    return Array.isArray(textData?.runs) ? normalizeTextRuns(textData.runs, maxLen, { allowCustomFont: true }) : [];
  }

  const normalizedPatch = normalizeRunStyle(stylePatch, stylePatch.isCustomFont === true);
  if (!hasAnyRunStyleProp(normalizedPatch)) {
    return Array.isArray(textData?.runs) ? normalizeTextRuns(textData.runs, maxLen, { allowCustomFont: true }) : [];
  }

  const existing = Array.isArray(textData?.runs) ? textData.runs : [];
  const nextRuns = [
    ...existing.map((r) => ({ ...r })),
    { start, end, ...normalizedPatch },
  ];

  // Cleanly resolve overlaps then prune properties matching base style
  const resolved = normalizeTextRuns(nextRuns, maxLen, { allowCustomFont: true });
  const baseFill = Array.isArray(textData?.fills) && textData.fills.length > 0
    ? (textData.fills.find((f) => f && f.visible !== false) || textData.fills[0])
    : null;
  const baseColor = normHex(baseFill?.color) || DEFAULT_TEXT_FILL_COLOR;
  const baseOpacity = Number.isFinite(Number(baseFill?.opacity)) ? Number(baseFill.opacity) : DEFAULT_TEXT_FILL_OPACITY;

  const cleaned = [];
  for (const run of resolved) {
    const pruned = { start: run.start, end: run.end };
    if (run.fontFamily !== undefined && run.fontFamily !== textData.fontFamily) {
      pruned.fontFamily = run.fontFamily;
      if (run.isCustomFont) pruned.isCustomFont = true;
    }
    if (run.fontSize !== undefined && run.fontSize !== textData.fontSize) pruned.fontSize = run.fontSize;
    if (run.fontWeight !== undefined && run.fontWeight !== textData.fontWeight) pruned.fontWeight = run.fontWeight;
    if (run.fontStyle !== undefined && run.fontStyle !== textData.fontStyle) pruned.fontStyle = run.fontStyle;
    if (run.color !== undefined && run.color !== baseColor) pruned.color = run.color;
    if (run.opacity !== undefined && run.opacity !== baseOpacity) pruned.opacity = run.opacity;
    if (run.letterSpacing !== undefined && run.letterSpacing !== textData.letterSpacing) pruned.letterSpacing = run.letterSpacing;
    if (run.textDecoration !== undefined && run.textDecoration !== textData.textDecoration) pruned.textDecoration = run.textDecoration;
    if (run.lineHeight !== undefined && run.lineHeight !== textData.lineHeight) pruned.lineHeight = run.lineHeight;
    if (hasAnyRunStyleProp(pruned)) {
      cleaned.push(pruned);
    }
  }

  return normalizeTextRuns(cleaned, maxLen, { allowCustomFont: true });
}

/**
 * Inspect the effective typography state across `[start, end)` (or whole text if omitted).
 * Any property whose value differs across segments returns `MIXED_RUN_STYLE`.
 */
export function getStyleStateForRange(textData, rawStart = 0, rawEnd = null) {
  const chars = typeof textData?.characters === 'string' ? textData.characters : '';
  const maxLen = chars.length;
  const start = Math.max(0, Math.min(maxLen, Math.floor(Number(rawStart) || 0)));
  const end = rawEnd === null || rawEnd === undefined
    ? maxLen
    : Math.max(start, Math.min(maxLen, Math.floor(Number(rawEnd))));

  if (maxLen === 0 || end <= start) {
    return resolveEffectiveStyleAt(textData, start);
  }

  const slice = chars.slice(start, end);
  const segments = splitTextSliceIntoStyledSegments(textData, slice, start);
  if (segments.length === 0) {
    return resolveEffectiveStyleAt(textData, start);
  }

  const first = { ...segments[0].style };
  for (let i = 1; i < segments.length; i += 1) {
    const s = segments[i].style;
    for (const key of Object.keys(first)) {
      if (first[key] !== s[key]) {
        first[key] = MIXED_RUN_STYLE;
      }
    }
  }
  return first;
}
