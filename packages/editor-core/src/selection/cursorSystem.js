import { getResizeHandleCursor } from './selectionBounds.js';

export const CURSOR_SIZE = 24;
export const CURSOR_HOTSPOT = Object.freeze({ x: 12, y: 12 });

const RESIZE_HANDLE_ANGLES = Object.freeze({
  e: 0,
  se: 45,
  s: 90,
  sw: 135,
  w: 180,
  nw: 225,
  n: 270,
  ne: 315,
});

const CURSOR_OUTLINE_COLOR = '#111318';
const CURSOR_FILL_COLOR = '#FFFFFF';
const CURSOR_ACTIVE_FILL_COLOR = '#E8F4FF';
const CURSOR_ACTIVE_OUTLINE_COLOR = '#0D99FF';

const resizeCursorCache = new Map();
const rotateCursorCache = new Map();

function normalizeHalfTurn(angleDeg) {
  const num = Number(angleDeg);
  if (!Number.isFinite(num)) return 0;
  const mod = ((num % 180) + 180) % 180;
  return mod >= 180 ? 0 : mod;
}

function normalizeFullTurn(angleDeg) {
  const num = Number(angleDeg);
  if (!Number.isFinite(num)) return 0;
  const mod = ((num % 360) + 360) % 360;
  return mod >= 360 ? 0 : mod;
}

/**
 * Compute the exact continuous screen-space angle (in [0, 180)) for a resize handle
 * accounting for arbitrary node rotation.
 *
 * @param {'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'} handle
 * @param {number} [rotationDeg=0]
 * @returns {number}
 */
export function getResizeCursorAngle(handle, rotationDeg = 0) {
  if (typeof handle !== 'string' || !Object.prototype.hasOwnProperty.call(RESIZE_HANDLE_ANGLES, handle)) {
    return 0;
  }
  const baseAngle = RESIZE_HANDLE_ANGLES[handle];
  const raw = normalizeHalfTurn(baseAngle + (Number.isFinite(Number(rotationDeg)) ? Number(rotationDeg) : 0));
  const rounded = Math.round(raw * 100) / 100;
  return rounded >= 180 ? 0 : rounded;
}

/**
 * Quantize an angle to integer degrees [0, period - 1] for cursor SVG caching.
 */
function quantizeAngle(angleDeg, period = 180) {
  const safe = period === 360 ? normalizeFullTurn(angleDeg) : normalizeHalfTurn(angleDeg);
  return Math.round(safe) % period;
}

/**
 * Generate an original, minimal HF Fig precision double-headed resize arrow SVG
 * rotated around center hotspot (12, 12) for any arbitrary angle.
 *
 * Visual geometry stays strictly within radius ~10px from (12, 12) so the arrow
 * never clips against the 24x24 viewport at any rotation angle.
 *
 * @param {number} [angleDeg=0]
 * @param {{ active?: boolean }} [options]
 * @returns {string}
 */
export function buildResizeCursorSvg(angleDeg = 0, options = {}) {
  const angle = normalizeHalfTurn(angleDeg);
  const roundedAngle = Math.round(angle * 100) / 100;
  const active = Boolean(options.active);
  const fill = active ? CURSOR_ACTIVE_FILL_COLOR : CURSOR_FILL_COLOR;
  const stroke = active ? CURSOR_ACTIVE_OUTLINE_COLOR : CURSOR_OUTLINE_COLOR;
  const halo = CURSOR_OUTLINE_COLOR;
  const arrowPath = 'M3 12L7.5 7.8V10.6H16.5V7.8L21 12L16.5 16.2V13.4H7.5V16.2Z';

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CURSOR_SIZE}" height="${CURSOR_SIZE}" viewBox="0 0 ${CURSOR_SIZE} ${CURSOR_SIZE}">`
    + `<g transform="rotate(${roundedAngle} ${CURSOR_HOTSPOT.x} ${CURSOR_HOTSPOT.y})">`
    + (active
      ? `<path d="${arrowPath}" fill="none" stroke="${halo}" stroke-width="3.2" stroke-linejoin="round" opacity="0.55"/>`
      : '')
    + `<path d="${arrowPath}" fill="${fill}" stroke="${stroke}" stroke-width="${active ? '1.35' : '1.4'}" stroke-linejoin="round"/>`
    + '</g>'
    + '</svg>'
  );
}

/**
 * Generate an original, minimal HF Fig curved bidirectional rotation cursor SVG
 * centered around hotspot (12, 12).
 *
 * @param {number} [angleDeg=0]
 * @param {{ active?: boolean }} [options]
 * @returns {string}
 */
export function buildRotateCursorSvg(angleDeg = 0, options = {}) {
  const angle = normalizeFullTurn(angleDeg);
  const roundedAngle = Math.round(angle * 100) / 100;
  const active = Boolean(options.active);
  const core = active ? CURSOR_ACTIVE_FILL_COLOR : CURSOR_FILL_COLOR;
  const outline = active ? CURSOR_ACTIVE_OUTLINE_COLOR : CURSOR_OUTLINE_COLOR;
  const halo = CURSOR_OUTLINE_COLOR;

  // Balanced curved arc spanning ~100° centered visually over (12, 12)
  const arcPath = 'M6.2 13.6A7.6 7.6 0 0 1 17.8 13.6';
  const leftHead = 'M3.9 15.2L5.6 10.7L8.8 13.9Z';
  const rightHead = 'M20.1 15.2L15.2 13.9L18.4 10.7Z';

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CURSOR_SIZE}" height="${CURSOR_SIZE}" viewBox="0 0 ${CURSOR_SIZE} ${CURSOR_SIZE}">`
    + `<g transform="rotate(${roundedAngle} ${CURSOR_HOTSPOT.x} ${CURSOR_HOTSPOT.y})">`
    + (active
      ? `<path d="${arcPath}" fill="none" stroke="${halo}" stroke-width="5" stroke-linecap="round" opacity="0.45"/>`
      : '')
    + `<path d="${arcPath}" fill="none" stroke="${outline}" stroke-width="3.6" stroke-linecap="round"/>`
    + `<path d="${leftHead}" fill="${core}" stroke="${outline}" stroke-width="1.25" stroke-linejoin="round"/>`
    + `<path d="${rightHead}" fill="${core}" stroke="${outline}" stroke-width="1.25" stroke-linejoin="round"/>`
    + `<path d="${arcPath}" fill="none" stroke="${core}" stroke-width="1.7" stroke-linecap="round"/>`
    + '</g>'
    + '</svg>'
  );
}

/**
 * Format an SVG string into a CSS `cursor: url("data:image/svg+xml,...") x y, fallback` declaration.
 *
 * @param {string} svgMarkup
 * @param {string} [fallback='default']
 * @param {{ x: number, y: number }} [hotspot=CURSOR_HOTSPOT]
 * @returns {string}
 */
export function buildSvgCursorValue(svgMarkup, fallback = 'default', hotspot = CURSOR_HOTSPOT) {
  const hx = Math.max(0, Math.min(CURSOR_SIZE - 1, Math.round(Number(hotspot?.x ?? CURSOR_HOTSPOT.x))));
  const hy = Math.max(0, Math.min(CURSOR_SIZE - 1, Math.round(Number(hotspot?.y ?? CURSOR_HOTSPOT.y))));
  const safeFallback = typeof fallback === 'string' && fallback.trim() ? fallback.trim() : 'default';
  const encoded = encodeURIComponent(String(svgMarkup || ''));
  return `url("data:image/svg+xml,${encoded}") ${hx} ${hy}, ${safeFallback}`;
}

/**
 * Return the cached custom SVG resize cursor descriptor for a handle and arbitrary rotation angle.
 *
 * @param {'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'} handle
 * @param {number} [rotationDeg=0]
 * @param {{ active?: boolean }} [options]
 */
export function getCustomResizeCursor(handle, rotationDeg = 0, options = {}) {
  const fallback = getResizeHandleCursor(handle, rotationDeg);
  if (fallback === 'default') {
    return {
      type: 'default',
      handle: String(handle || ''),
      angleDeg: 0,
      svg: null,
      fallback: 'default',
      hotspot: { ...CURSOR_HOTSPOT },
      cssValue: 'default',
    };
  }

  const exactAngle = getResizeCursorAngle(handle, rotationDeg);
  const cacheAngle = quantizeAngle(exactAngle, 180);
  const active = Boolean(options.active);
  const cacheKey = `${cacheAngle}:${active ? '1' : '0'}:${fallback}`;

  let cached = resizeCursorCache.get(cacheKey);
  if (!cached) {
    const svg = buildResizeCursorSvg(cacheAngle, { active });
    const cssValue = buildSvgCursorValue(svg, fallback, CURSOR_HOTSPOT);
    cached = Object.freeze({
      type: 'resize',
      angleDeg: cacheAngle,
      svg,
      fallback,
      hotspot: CURSOR_HOTSPOT,
      cssValue,
    });
    resizeCursorCache.set(cacheKey, cached);
  }

  return {
    ...cached,
    handle,
    exactAngleDeg: exactAngle,
  };
}

/**
 * Return the cached custom SVG rotation cursor descriptor.
 *
 * @param {number} [rotationDeg=0]
 * @param {{ active?: boolean, isTransforming?: boolean }} [options]
 */
export function getCustomRotateCursor(rotationDeg = 0, options = {}) {
  const active = Boolean(options.active || options.isTransforming);
  const fallback = active ? 'grabbing' : 'grab';
  const cacheAngle = quantizeAngle(rotationDeg, 360);
  const cacheKey = `${cacheAngle}:${active ? '1' : '0'}`;

  let cached = rotateCursorCache.get(cacheKey);
  if (!cached) {
    const svg = buildRotateCursorSvg(cacheAngle, { active });
    const cssValue = buildSvgCursorValue(svg, fallback, CURSOR_HOTSPOT);
    cached = Object.freeze({
      type: 'rotate',
      handle: 'rotate',
      angleDeg: cacheAngle,
      svg,
      fallback,
      hotspot: CURSOR_HOTSPOT,
      cssValue,
    });
    rotateCursorCache.set(cacheKey, cached);
  }

  return cached;
}

/**
 * Single-source cursor resolver for all HF Fig selection handles.
 * Preserves existing `move` cursor behavior for Line/Arrow endpoint handles.
 *
 * @param {string} handle
 * @param {number} [rotationDeg=0]
 * @param {{ active?: boolean, isTransforming?: boolean }} [options]
 */
export function getCustomHandleCursor(handle, rotationDeg = 0, options = {}) {
  if (handle === 'rotate') {
    return getCustomRotateCursor(rotationDeg, options);
  }
  if (
    handle === 'endpoint-start'
    || handle === 'endpoint-end'
    || handle === 'start'
    || handle === 'end'
  ) {
    return {
      type: 'endpoint',
      handle,
      angleDeg: 0,
      svg: null,
      fallback: 'move',
      hotspot: { ...CURSOR_HOTSPOT },
      cssValue: 'move',
    };
  }
  return getCustomResizeCursor(handle, rotationDeg, options);
}

/**
 * Clear internal SVG cursor caches (useful for testing or lifecycle teardown).
 */
export function clearCustomCursorCache() {
  resizeCursorCache.clear();
  rotateCursorCache.clear();
}
