import { DEFAULT_GRID_OPTIONS } from './constants.js';

let patternCacheByCtx = new WeakMap();

export function clearGridPatternCache() {
  patternCacheByCtx = new WeakMap();
}

function createTileCanvas(width, height) {
  if (typeof OffscreenCanvas === 'function') {
    return new OffscreenCanvas(width, height);
  }
  if (typeof globalThis.document?.createElement === 'function') {
    const canvas = globalThis.document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return null;
}

/**
 * Compute adaptive document-space grid step so screen spacing remains legible across zoom levels.
 * @param {number} baseStep
 * @param {number} zoom
 * @returns {number}
 */
export function computeAdaptiveGridStep(baseStep, zoom) {
  const safeBase = baseStep > 0 ? baseStep : 20;
  const safeZoom = zoom > 0 ? zoom : 1;
  let step = safeBase;

  while (step * safeZoom < 14) {
    step *= 2;
  }
  while (step * safeZoom > 90 && step > 2) {
    step /= 2;
  }
  return step;
}

function tryRenderPatternGrid(ctx, grid, camera, viewport, step, majorEvery) {
  if (typeof ctx.createPattern !== 'function' || typeof DOMMatrix !== 'function') {
    return false;
  }

  const dpr = Math.max(0.5, Number(viewport.dpr || 1));
  const spacingPx = step * camera.zoom;
  const tileCssSize = spacingPx * majorEvery;
  const tilePx = Math.max(majorEvery, Math.round(tileCssSize * dpr));
  const cacheKey = `${tilePx}|${dpr}|${majorEvery}|${grid.minorColor}|${grid.majorColor}|${grid.baseStep}`;

  let entry = patternCacheByCtx.get(ctx);
  if (!entry || entry.key !== cacheKey) {
    const tileCanvas = createTileCanvas(tilePx, tilePx);
    if (!tileCanvas) return false;
    const tileCtx = tileCanvas.getContext('2d');
    if (!tileCtx) return false;

    const minorDotPx = 1.25 * dpr;
    const majorDotPx = 1.75 * dpr;
    const cellPx = tilePx / majorEvery;

    tileCtx.clearRect(0, 0, tilePx, tilePx);
    tileCtx.fillStyle = grid.minorColor;
    tileCtx.beginPath();
    for (let ix = 0; ix < majorEvery; ix += 1) {
      const cx = Math.round(ix * cellPx);
      for (let iy = 0; iy < majorEvery; iy += 1) {
        if (ix === 0 && iy === 0) continue;
        const cy = Math.round(iy * cellPx);
        tileCtx.rect(cx - minorDotPx / 2, cy - minorDotPx / 2, minorDotPx, minorDotPx);
      }
    }
    tileCtx.fill();

    // Paint major intersection at tile corners/edges cleanly so repeat seamlessly wraps dot center at (0,0)
    tileCtx.fillStyle = grid.majorColor;
    const halfMajor = majorDotPx / 2;
    tileCtx.fillRect(-halfMajor, -halfMajor, majorDotPx, majorDotPx);
    tileCtx.fillRect(tilePx - halfMajor, -halfMajor, majorDotPx, majorDotPx);
    tileCtx.fillRect(-halfMajor, tilePx - halfMajor, majorDotPx, majorDotPx);
    tileCtx.fillRect(tilePx - halfMajor, tilePx - halfMajor, majorDotPx, majorDotPx);

    const pattern = ctx.createPattern(tileCanvas, 'repeat');
    if (!pattern || typeof pattern.setTransform !== 'function') {
      return false;
    }

    entry = { key: cacheKey, pattern, tilePx };
    patternCacheByCtx.set(ctx, entry);
  }

  const pixelW = Math.max(1, Math.round(viewport.pixelWidth || viewport.width * dpr));
  const pixelH = Math.max(1, Math.round(viewport.pixelHeight || viewport.height * dpr));
  const exactTilePx = tileCssSize * dpr;
  const scale = exactTilePx / entry.tilePx;
  const originPxX = (0 - camera.x) * camera.zoom * dpr;
  const originPxY = (0 - camera.y) * camera.zoom * dpr;

  entry.pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, originPxX, originPxY]));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = entry.pattern;
  ctx.fillRect(0, 0, pixelW, pixelH);
  return true;
}

function renderGroupedFillRectGrid(ctx, grid, camera, viewport, step, majorEvery, startXIndex, endXIndex, startYIndex, endYIndex) {
  ctx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);

  const minorDotSize = 1.25;
  const majorDotSize = 1.75;
  const minorHalf = minorDotSize / 2;
  const majorHalf = majorDotSize / 2;

  const colCount = endXIndex - startXIndex + 1;
  const xs = new Array(colCount);
  const isMajorCol = new Uint8Array(colCount);
  for (let c = 0; c < colCount; c += 1) {
    const ix = startXIndex + c;
    xs[c] = Math.round((ix * step - camera.x) * camera.zoom);
    isMajorCol[c] = ix % majorEvery === 0 ? 1 : 0;
  }

  const rowCount = endYIndex - startYIndex + 1;
  const ys = new Array(rowCount);
  const isMajorRow = new Uint8Array(rowCount);
  for (let r = 0; r < rowCount; r += 1) {
    const iy = startYIndex + r;
    ys[r] = Math.round((iy * step - camera.y) * camera.zoom);
    isMajorRow[r] = iy % majorEvery === 0 ? 1 : 0;
  }

  // Pass 1: all minor dots with a single fillStyle assignment
  ctx.fillStyle = grid.minorColor;
  for (let c = 0; c < colCount; c += 1) {
    const sx = xs[c] - minorHalf;
    const majorC = isMajorCol[c] === 1;
    for (let r = 0; r < rowCount; r += 1) {
      if (majorC && isMajorRow[r] === 1) continue;
      ctx.fillRect(sx, ys[r] - minorHalf, minorDotSize, minorDotSize);
    }
  }

  // Pass 2: all major dots with a single fillStyle assignment
  ctx.fillStyle = grid.majorColor;
  for (let c = 0; c < colCount; c += 1) {
    if (isMajorCol[c] === 0) continue;
    const sx = xs[c] - majorHalf;
    for (let r = 0; r < rowCount; r += 1) {
      if (isMajorRow[r] === 0) continue;
      ctx.fillRect(sx, ys[r] - majorHalf, majorDotSize, majorDotSize);
    }
  }
}

/**
 * Render an adaptive, zoom-synchronized workspace grid in screen pixel space (no zoom blur/distortion).
 * Uses a cached CanvasPattern tile when supported by the rendering context, falling back cleanly
 * to grouped fillRect passes without per-dot fillStyle assignments in headless/mock contexts.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ x: number, y: number, zoom: number }} camera
 * @param {{ width: number, height: number, dpr: number, pixelWidth?: number, pixelHeight?: number }} viewport
 * @param {Partial<typeof DEFAULT_GRID_OPTIONS>} [options]
 */
export function renderGrid(ctx, camera, viewport, options = {}) {
  const grid = { ...DEFAULT_GRID_OPTIONS, ...options };
  if (!grid.visible) return;
  if (viewport.width <= 0 || viewport.height <= 0) return;

  const step = computeAdaptiveGridStep(grid.baseStep, camera.zoom);
  const majorEvery = Math.max(1, Math.round(grid.majorInterval || 5));

  const docLeft = camera.x;
  const docTop = camera.y;
  const docRight = camera.x + viewport.width / camera.zoom;
  const docBottom = camera.y + viewport.height / camera.zoom;

  const startXIndex = Math.floor(docLeft / step);
  const endXIndex = Math.ceil(docRight / step);
  const startYIndex = Math.floor(docTop / step);
  const endYIndex = Math.ceil(docBottom / step);

  // Guard against excessive dot counts on pathological viewports
  if ((endXIndex - startXIndex) * (endYIndex - startYIndex) > 18000) {
    return;
  }

  ctx.save();
  try {
    const usedPattern = tryRenderPatternGrid(ctx, grid, camera, viewport, step, majorEvery);
    if (!usedPattern) {
      renderGroupedFillRectGrid(ctx, grid, camera, viewport, step, majorEvery, startXIndex, endXIndex, startYIndex, endYIndex);
    }

    // Subtle origin indicator at document (0, 0) when visible
    const originX = (0 - camera.x) * camera.zoom;
    const originY = (0 - camera.y) * camera.zoom;
    if (originX >= -12 && originX <= viewport.width + 12 && originY >= -12 && originY <= viewport.height + 12) {
      ctx.setTransform(viewport.dpr, 0, 0, viewport.dpr, 0, 0);
      ctx.strokeStyle = grid.originColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(originX - 8, originY);
      ctx.lineTo(originX + 8, originY);
      ctx.moveTo(originX, originY - 8);
      ctx.lineTo(originX, originY + 8);
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}
