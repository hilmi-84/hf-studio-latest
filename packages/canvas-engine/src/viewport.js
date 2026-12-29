import { DEFAULT_VIEWPORT } from './constants.js';
import { assertFiniteNumber, clamp } from './utils.js';

/**
 * Compute visible document bounds safely for frustum culling (`null` when viewport/camera dimensions are invalid or zero-sized).
 * @param {{ x?: number, y?: number, zoom?: number } | null | undefined} camera
 * @param {{ width?: number, height?: number } | null | undefined} viewport
 * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
 */
export function getVisibleDocumentRect(camera, viewport) {
  if (!camera || !viewport) return null;
  const zoom = Number(camera.zoom);
  const w = Number(viewport.width);
  const h = Number(viewport.height);
  const cx = Number(camera.x);
  const cy = Number(camera.y);
  if (!Number.isFinite(zoom) || zoom <= 0 || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return null;
  }
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
  return {
    minX: cx,
    minY: cy,
    maxX: cx + w / zoom,
    maxY: cy + h / zoom,
  };
}

/**
 * Create a Canvas Engine viewport controller tracking CSS dimensions and HiDPI backing-store size.
 * Does not touch global `window` or `document` directly.
 * @param {{
 *   width?: number,
 *   height?: number,
 *   dpr?: number,
 *   maxDpr?: number,
 *   canvas?: { width: number, height: number, style?: Record<string, string> }
 * }} [options]
 */
export function createViewport(options = {}) {
  const maxDpr = assertFiniteNumber(options.maxDpr ?? 4, 'viewport.maxDpr', { exclusiveMin: 0 });
  let canvas = options.canvas || null;

  let width = assertFiniteNumber(options.width ?? DEFAULT_VIEWPORT.width, 'viewport.width', { min: 0 });
  let height = assertFiniteNumber(options.height ?? DEFAULT_VIEWPORT.height, 'viewport.height', { min: 0 });
  let dpr = clamp(
    assertFiniteNumber(options.dpr ?? DEFAULT_VIEWPORT.dpr, 'viewport.dpr', { exclusiveMin: 0 }),
    0.5,
    maxDpr,
  );

  function computeBackingStore() {
    return {
      pixelWidth: Math.max(1, Math.round(width * dpr)),
      pixelHeight: Math.max(1, Math.round(height * dpr)),
    };
  }

  function syncCanvasDimensions() {
    if (!canvas) return;
    const { pixelWidth, pixelHeight } = computeBackingStore();
    if (canvas.width !== pixelWidth) {
      canvas.width = pixelWidth;
    }
    if (canvas.height !== pixelHeight) {
      canvas.height = pixelHeight;
    }
  }

  function getState() {
    const { pixelWidth, pixelHeight } = computeBackingStore();
    return {
      width,
      height,
      dpr,
      pixelWidth,
      pixelHeight,
    };
  }

  function setSize(nextWidth, nextHeight, nextDpr = dpr) {
    width = assertFiniteNumber(nextWidth, 'viewport.width', { min: 0 });
    height = assertFiniteNumber(nextHeight, 'viewport.height', { min: 0 });
    dpr = clamp(assertFiniteNumber(nextDpr, 'viewport.dpr', { exclusiveMin: 0 }), 0.5, maxDpr);
    syncCanvasDimensions();
    return getState();
  }

  function setCanvas(nextCanvas) {
    canvas = nextCanvas || null;
    syncCanvasDimensions();
  }

  syncCanvasDimensions();

  return {
    getState,
    setSize,
    setCanvas,
    syncCanvasDimensions,
    getVisibleBounds(camera) {
      return getVisibleDocumentRect(camera, { width, height });
    },
  };
}
