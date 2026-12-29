import {
  DEFAULT_TEXT_FILL_COLOR,
  DEFAULT_TEXT_FILL_OPACITY,
} from './constants.js';
import {
  normalizeFillOpacity,
  normalizeHexColor,
  resolveFontStack,
} from './validation.js';

export function applyTextTransform(value, textTransform = 'none') {
  const str = typeof value === 'string' ? value : String(value ?? '');
  if (textTransform === 'uppercase') return str.toUpperCase();
  if (textTransform === 'lowercase') return str.toLowerCase();
  if (textTransform === 'capitalize') {
    return str.replace(/(^|[\s(\["'])(\p{L})/gu, (match, prefix, ch) => `${prefix}${ch.toUpperCase()}`);
  }
  return str;
}

export function buildCssFontString(textStyle = {}) {
  const fontStyle = textStyle.fontStyle === 'italic' ? 'italic' : 'normal';
  const fontWeight = Number.isFinite(Number(textStyle.fontWeight)) ? Number(textStyle.fontWeight) : 400;
  const fontSize = Number.isFinite(Number(textStyle.fontSize)) ? Number(textStyle.fontSize) : 16;
  const fontStack = resolveFontStack(textStyle.fontFamily);
  return `${fontStyle} ${fontWeight} ${fontSize}px ${fontStack}`;
}

export function getEffectiveLineHeightPx(textStyle = {}) {
  const fontSize = Number.isFinite(Number(textStyle.fontSize)) ? Number(textStyle.fontSize) : 16;
  const lineHeight = Number.isFinite(Number(textStyle.lineHeight)) ? Number(textStyle.lineHeight) : 1.2;
  return Math.max(1, fontSize * lineHeight);
}

export function resolveTextFill(nodeOrText) {
  const fills = Array.isArray(nodeOrText?.fills) && nodeOrText.fills.length > 0
    ? nodeOrText.fills
    : Array.isArray(nodeOrText?.text?.fills) && nodeOrText.text.fills.length > 0
      ? nodeOrText.text.fills
      : null;

  if (!fills) {
    return {
      color: DEFAULT_TEXT_FILL_COLOR,
      opacity: DEFAULT_TEXT_FILL_OPACITY,
      visible: true,
    };
  }

  const visibleFill = fills.find((f) => f && f.visible !== false) || fills[0];
  return {
    color: normalizeHexColor(visibleFill?.color, DEFAULT_TEXT_FILL_COLOR),
    opacity: normalizeFillOpacity(visibleFill?.opacity ?? DEFAULT_TEXT_FILL_OPACITY),
    visible: visibleFill ? visibleFill.visible !== false : true,
  };
}

export function hexToRgba(hex, alpha = 1) {
  const norm = normalizeHexColor(hex, DEFAULT_TEXT_FILL_COLOR);
  const r = Number.parseInt(norm.slice(1, 3), 16);
  const g = Number.parseInt(norm.slice(3, 5), 16);
  const b = Number.parseInt(norm.slice(5, 7), 16);
  const a = Math.min(1, Math.max(0, Number.isFinite(Number(alpha)) ? Number(alpha) : 1));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
