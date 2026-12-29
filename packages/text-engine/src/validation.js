import {
  AUTO_RESIZE_MODES,
  DEFAULT_TEXT_FILL_COLOR,
  DEFAULT_TEXT_FILL_OPACITY,
  DEFAULT_TEXT_STYLE,
  FONT_FAMILIES,
  FONT_STACK_BY_FAMILY,
  FONT_STYLES,
  FONT_WEIGHTS,
  MAX_FONT_SIZE,
  MAX_LETTER_SPACING,
  MAX_LINE_HEIGHT,
  MAX_PARAGRAPH_SPACING,
  MIN_FONT_SIZE,
  MIN_LETTER_SPACING,
  MIN_LINE_HEIGHT,
  MIN_PARAGRAPH_SPACING,
  TEXT_ALIGNS,
  TEXT_DECORATIONS,
  TEXT_TRANSFORMS,
  VERTICAL_ALIGNS,
} from './constants.js';
import {
  isRegisteredCustomFontFamily,
  isSafeCustomFontFamily,
  normalizeTextRuns,
  validateTextRuns,
} from './textRuns.js';

function clampFinite(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num * 1000) / 1000));
}

export function normalizeHexColor(raw, fallback = DEFAULT_TEXT_FILL_COLOR) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((ch) => ch + ch)
      .join('');
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return fallback;
}

export function normalizeFontFamily(value, { allowCustom = false } = {}) {
  if (typeof value !== 'string') return DEFAULT_TEXT_STYLE.fontFamily;
  const trimmed = value.trim();
  const match = FONT_FAMILIES.find((fam) => fam.toLowerCase() === trimmed.toLowerCase());
  if (match) return match;
  if ((allowCustom || isRegisteredCustomFontFamily(trimmed)) && isSafeCustomFontFamily(trimmed)) {
    return trimmed;
  }
  return DEFAULT_TEXT_STYLE.fontFamily;
}

export function resolveFontStack(fontFamily) {
  if (typeof fontFamily === 'string') {
    const trimmed = fontFamily.trim();
    const builtIn = FONT_FAMILIES.find((fam) => fam.toLowerCase() === trimmed.toLowerCase());
    if (builtIn) {
      return FONT_STACK_BY_FAMILY[builtIn] || FONT_STACK_BY_FAMILY[DEFAULT_TEXT_STYLE.fontFamily];
    }
    if (isSafeCustomFontFamily(trimmed)) {
      return `"${trimmed}", ${FONT_STACK_BY_FAMILY[DEFAULT_TEXT_STYLE.fontFamily]}`;
    }
  }
  return FONT_STACK_BY_FAMILY[DEFAULT_TEXT_STYLE.fontFamily];
}

export function normalizeFontWeight(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_TEXT_STYLE.fontWeight;
  const snapped = Math.round(num / 100) * 100;
  const clamped = Math.min(900, Math.max(100, snapped));
  return FONT_WEIGHTS.includes(clamped) ? clamped : DEFAULT_TEXT_STYLE.fontWeight;
}

export function normalizeFontStyle(value) {
  return FONT_STYLES.includes(value) ? value : DEFAULT_TEXT_STYLE.fontStyle;
}

export function normalizeTextAlign(value) {
  return TEXT_ALIGNS.includes(value) ? value : DEFAULT_TEXT_STYLE.textAlign;
}

export function normalizeVerticalAlign(value) {
  return VERTICAL_ALIGNS.includes(value) ? value : DEFAULT_TEXT_STYLE.verticalAlign;
}

export function normalizeTextDecoration(value) {
  return TEXT_DECORATIONS.includes(value) ? value : DEFAULT_TEXT_STYLE.textDecoration;
}

export function normalizeTextTransform(value) {
  return TEXT_TRANSFORMS.includes(value) ? value : DEFAULT_TEXT_STYLE.textTransform;
}

export function normalizeAutoResize(value) {
  return AUTO_RESIZE_MODES.includes(value) ? value : DEFAULT_TEXT_STYLE.autoResize;
}

export function normalizeFontSize(value) {
  return clampFinite(value, MIN_FONT_SIZE, MAX_FONT_SIZE, DEFAULT_TEXT_STYLE.fontSize);
}

export function normalizeLineHeight(value) {
  return clampFinite(value, MIN_LINE_HEIGHT, MAX_LINE_HEIGHT, DEFAULT_TEXT_STYLE.lineHeight);
}

export function normalizeLetterSpacing(value) {
  return clampFinite(value, MIN_LETTER_SPACING, MAX_LETTER_SPACING, DEFAULT_TEXT_STYLE.letterSpacing);
}

export function normalizeParagraphSpacing(value) {
  return clampFinite(
    value,
    MIN_PARAGRAPH_SPACING,
    MAX_PARAGRAPH_SPACING,
    DEFAULT_TEXT_STYLE.paragraphSpacing,
  );
}

export function normalizeFillOpacity(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_TEXT_FILL_OPACITY;
  return Math.min(1, Math.max(0, Math.round(num * 1000) / 1000));
}

export function normalizeTextFills(rawFills, fallbackFills = null) {
  const source = Array.isArray(rawFills) && rawFills.length > 0
    ? rawFills
    : Array.isArray(fallbackFills) && fallbackFills.length > 0
      ? fallbackFills
      : null;

  if (!source) {
    return [{
      type: 'SOLID',
      color: DEFAULT_TEXT_FILL_COLOR,
      visible: true,
      opacity: DEFAULT_TEXT_FILL_OPACITY,
    }];
  }

  return source.map((fill) => ({
    type: fill?.type === 'SOLID' ? 'SOLID' : 'SOLID',
    color: normalizeHexColor(fill?.color, DEFAULT_TEXT_FILL_COLOR),
    visible: fill?.visible !== false,
    opacity: normalizeFillOpacity(fill?.opacity ?? DEFAULT_TEXT_FILL_OPACITY),
  }));
}

export function normalizeTextData(rawText = {}, fallback = {}) {
  const src = rawText && typeof rawText === 'object' ? rawText : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : {};

  let characters = '';
  if (typeof src.characters === 'string') {
    characters = src.characters;
  } else if (typeof fb.characters === 'string') {
    characters = fb.characters;
  } else if (typeof fb.metadataText === 'string') {
    characters = fb.metadataText;
  } else {
    characters = DEFAULT_TEXT_STYLE.characters;
  }

  const normalizedChars = characters.replace(/\r\n?/g, '\n');
  const rawFont = src.fontFamily ?? fb.fontFamily;
  const isCustomFlag = Boolean(src.isCustomFont || fb.isCustomFont);
  const resolvedFamily = normalizeFontFamily(rawFont, { allowCustom: isCustomFlag });
  const isActualCustom = !FONT_FAMILIES.includes(resolvedFamily);
  const normalizedRuns = normalizeTextRuns(src.runs, normalizedChars.length, {
    allowCustomFont: isCustomFlag,
  });

  const result = {
    characters: normalizedChars,
    fontFamily: resolvedFamily,
    fontSize: normalizeFontSize(src.fontSize ?? fb.fontSize),
    fontWeight: normalizeFontWeight(src.fontWeight ?? fb.fontWeight),
    fontStyle: normalizeFontStyle(src.fontStyle ?? fb.fontStyle),
    textAlign: normalizeTextAlign(src.textAlign ?? fb.textAlign),
    verticalAlign: normalizeVerticalAlign(src.verticalAlign ?? fb.verticalAlign),
    lineHeight: normalizeLineHeight(src.lineHeight ?? fb.lineHeight),
    letterSpacing: normalizeLetterSpacing(src.letterSpacing ?? fb.letterSpacing),
    paragraphSpacing: normalizeParagraphSpacing(src.paragraphSpacing ?? fb.paragraphSpacing),
    textDecoration: normalizeTextDecoration(src.textDecoration ?? fb.textDecoration),
    textTransform: normalizeTextTransform(src.textTransform ?? fb.textTransform),
    autoResize: normalizeAutoResize(src.autoResize ?? fb.autoResize),
    fills: normalizeTextFills(src.fills, fb.fills),
  };

  if (isActualCustom) {
    result.isCustomFont = true;
  }
  if (normalizedRuns.length > 0) {
    result.runs = normalizedRuns;
  }
  return result;
}

export function validateTextData(textData) {
  const errors = [];
  if (!textData || typeof textData !== 'object' || Array.isArray(textData)) {
    return { valid: false, errors: ['text must be an object'] };
  }

  if (typeof textData.characters !== 'string') {
    errors.push('text.characters must be a string');
  }
  const builtInFont = FONT_FAMILIES.includes(textData.fontFamily);
  const validCustomFont = (textData.isCustomFont === true || isRegisteredCustomFontFamily(textData.fontFamily))
    && isSafeCustomFontFamily(textData.fontFamily);
  if (!builtInFont && !validCustomFont) {
    errors.push(`text.fontFamily must be one of: ${FONT_FAMILIES.join(', ')}`);
  }
  if (
    typeof textData.fontSize !== 'number'
    || !Number.isFinite(textData.fontSize)
    || textData.fontSize < MIN_FONT_SIZE
    || textData.fontSize > MAX_FONT_SIZE
  ) {
    errors.push(`text.fontSize must be between ${MIN_FONT_SIZE} and ${MAX_FONT_SIZE}`);
  }
  if (!FONT_WEIGHTS.includes(textData.fontWeight)) {
    errors.push('text.fontWeight must be 100..900 step 100');
  }
  if (!FONT_STYLES.includes(textData.fontStyle)) {
    errors.push('text.fontStyle must be normal or italic');
  }
  if (!TEXT_ALIGNS.includes(textData.textAlign)) {
    errors.push('text.textAlign must be left, center, right, or justify');
  }
  if (!VERTICAL_ALIGNS.includes(textData.verticalAlign)) {
    errors.push('text.verticalAlign must be top, center, or bottom');
  }
  if (
    typeof textData.lineHeight !== 'number'
    || !Number.isFinite(textData.lineHeight)
    || textData.lineHeight < MIN_LINE_HEIGHT
    || textData.lineHeight > MAX_LINE_HEIGHT
  ) {
    errors.push(`text.lineHeight must be between ${MIN_LINE_HEIGHT} and ${MAX_LINE_HEIGHT}`);
  }
  if (
    typeof textData.letterSpacing !== 'number'
    || !Number.isFinite(textData.letterSpacing)
    || textData.letterSpacing < MIN_LETTER_SPACING
    || textData.letterSpacing > MAX_LETTER_SPACING
  ) {
    errors.push(`text.letterSpacing must be between ${MIN_LETTER_SPACING} and ${MAX_LETTER_SPACING}`);
  }
  if (
    typeof textData.paragraphSpacing !== 'number'
    || !Number.isFinite(textData.paragraphSpacing)
    || textData.paragraphSpacing < MIN_PARAGRAPH_SPACING
    || textData.paragraphSpacing > MAX_PARAGRAPH_SPACING
  ) {
    errors.push(`text.paragraphSpacing must be between ${MIN_PARAGRAPH_SPACING} and ${MAX_PARAGRAPH_SPACING}`);
  }
  if (!TEXT_DECORATIONS.includes(textData.textDecoration)) {
    errors.push('text.textDecoration must be none, underline, or strikethrough');
  }
  if (!TEXT_TRANSFORMS.includes(textData.textTransform)) {
    errors.push('text.textTransform must be none, uppercase, lowercase, or capitalize');
  }
  if (!AUTO_RESIZE_MODES.includes(textData.autoResize)) {
    errors.push('text.autoResize must be width, height, or none');
  }
  if (!Array.isArray(textData.fills)) {
    errors.push('text.fills must be an array');
  }
  if (textData.runs !== undefined) {
    const runsCheck = validateTextRuns(textData.runs, textData.characters?.length || 0);
    if (!runsCheck.valid) {
      errors.push(...runsCheck.errors);
    }
  }

  return { valid: errors.length === 0, errors };
}
