import { clamp, resolveColorWithOpacity } from './utils.js';

import {
  FILL_TYPES,
  IMAGE_SCALE_MODES,
  isValidAssetId,
  normalizeGradientStops,
  normalizeImageCrop,
} from '../../graphics-engine/src/index.js';

/**
 * Resolve visible fills from a Document Engine node.
 * Supports SOLID (100% backward compatible), GRADIENT_LINEAR, GRADIENT_RADIAL, and IMAGE fills.
 * @param {Record<string, any>} node
 * @returns {Array<Record<string, any>>}
 */
export function resolveNodeFills(node) {
  if (!node || !Array.isArray(node.fills)) return [];
  const resolved = [];

  for (const fill of node.fills) {
    if (!fill || fill.visible === false) continue;
    const type = typeof fill.type === 'string' ? fill.type.toUpperCase() : FILL_TYPES.SOLID;
    const fillOpacity = typeof fill.opacity === 'number' && Number.isFinite(fill.opacity)
      ? clamp(fill.opacity, 0, 1)
      : 1;

    if (type === FILL_TYPES.SOLID) {
      if (typeof fill.color !== 'string' || fill.color.trim() === '') continue;
      resolved.push({
        type,
        color: fill.color.trim(),
        opacity: fillOpacity,
        cssColor: resolveColorWithOpacity(fill.color, fillOpacity),
      });
      continue;
    }

    if (type === FILL_TYPES.GRADIENT_LINEAR) {
      const stops = normalizeGradientStops(fill.stops).map((s) => ({
        ...s,
        cssColor: resolveColorWithOpacity(s.color, clamp(s.opacity * fillOpacity, 0, 1)),
      }));
      resolved.push({
        type,
        opacity: fillOpacity,
        start: {
          x: Number.isFinite(Number(fill.start?.x)) ? Number(fill.start.x) : 0,
          y: Number.isFinite(Number(fill.start?.y)) ? Number(fill.start.y) : 0.5,
        },
        end: {
          x: Number.isFinite(Number(fill.end?.x)) ? Number(fill.end.x) : 1,
          y: Number.isFinite(Number(fill.end?.y)) ? Number(fill.end.y) : 0.5,
        },
        stops,
      });
      continue;
    }

    if (type === FILL_TYPES.GRADIENT_RADIAL) {
      const stops = normalizeGradientStops(fill.stops).map((s) => ({
        ...s,
        cssColor: resolveColorWithOpacity(s.color, clamp(s.opacity * fillOpacity, 0, 1)),
      }));
      resolved.push({
        type,
        opacity: fillOpacity,
        center: {
          x: Number.isFinite(Number(fill.center?.x)) ? Number(fill.center.x) : 0.5,
          y: Number.isFinite(Number(fill.center?.y)) ? Number(fill.center.y) : 0.5,
        },
        radius: Math.max(0.01, Number.isFinite(Number(fill.radius)) ? Number(fill.radius) : 0.5),
        stops,
      });
      continue;
    }

    if (type === FILL_TYPES.IMAGE) {
      const scaleModeRaw = String(fill.scaleMode || IMAGE_SCALE_MODES.FILL).toUpperCase();
      const scaleMode = Object.prototype.hasOwnProperty.call(IMAGE_SCALE_MODES, scaleModeRaw)
        ? scaleModeRaw
        : IMAGE_SCALE_MODES.FILL;
      resolved.push({
        type,
        opacity: fillOpacity,
        assetId: isValidAssetId(fill.assetId) ? fill.assetId.trim() : null,
        scaleMode,
        scale: Number.isFinite(Number(fill.scale)) ? clamp(Number(fill.scale), 0.1, 10) : 1,
        offsetX: Number.isFinite(Number(fill.offsetX)) ? clamp(Number(fill.offsetX), -5, 5) : 0,
        offsetY: Number.isFinite(Number(fill.offsetY)) ? clamp(Number(fill.offsetY), -5, 5) : 0,
        crop: normalizeImageCrop(fill.crop),
      });
    }
  }

  return resolved;
}

/**
 * Resolve visible solid strokes from a Document Engine node.
 * @param {Record<string, any>} node
 * @returns {Array<{
 *   type: string,
 *   color: string,
 *   width: number,
 *   opacity: number,
 *   align: 'CENTER' | 'INSIDE' | 'OUTSIDE',
 *   dashPattern: number[] | null,
 *   cssColor: string
 * }>}
 */
export function resolveNodeStrokes(node) {
  if (!node || !Array.isArray(node.strokes)) return [];
  const resolved = [];

  for (const stroke of node.strokes) {
    if (!stroke || stroke.visible === false) continue;
    const type = typeof stroke.type === 'string' ? stroke.type.toUpperCase() : 'SOLID';
    if (type !== 'SOLID') continue;
    if (typeof stroke.color !== 'string' || stroke.color.trim() === '') continue;

    const rawWidth = typeof stroke.width === 'number' && Number.isFinite(stroke.width)
      ? Math.max(0, stroke.width)
      : 1;
    if (rawWidth <= 0) continue;

    const strokeOpacity = typeof stroke.opacity === 'number' && Number.isFinite(stroke.opacity)
      ? clamp(stroke.opacity, 0, 1)
      : 1;

    const rawAlign = typeof stroke.align === 'string' ? stroke.align.toUpperCase() : 'CENTER';
    const align = rawAlign === 'INSIDE' || rawAlign === 'OUTSIDE' ? rawAlign : 'CENTER';

    const dashPattern = Array.isArray(stroke.dashPattern)
      ? stroke.dashPattern.filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)
      : null;

    resolved.push({
      type,
      color: stroke.color.trim(),
      width: rawWidth,
      opacity: strokeOpacity,
      align,
      dashPattern: dashPattern && dashPattern.length > 0 ? dashPattern : null,
      cssColor: resolveColorWithOpacity(stroke.color, strokeOpacity),
    });
  }

  return resolved;
}

/**
 * Resolve node opacity clamped to [0, 1].
 * @param {Record<string, any>} node
 * @returns {number}
 */
export function resolveNodeOpacity(node) {
  const raw = node?.opacity;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  return clamp(raw, 0, 1);
}

/**
 * Resolve clamped non-negative corner radius for rectangular/frame geometry.
 * @param {Record<string, any>} node
 * @returns {number}
 */
export function resolveCornerRadius(node) {
  const raw = node?.metadata?.cornerRadius;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0;
  const width = Math.max(0, Number(node?.size?.width ?? 0));
  const height = Math.max(0, Number(node?.size?.height ?? 0));
  const maxRadius = Math.min(width, height) / 2;
  return Math.min(raw, maxRadius);
}
