import { traceEllipsePath, traceRoundedRectPath } from './clipping.js';
import {
  resolveCornerRadius,
  resolveNodeFills,
  resolveNodeStrokes,
} from './styleResolver.js';
import { resolveColorWithOpacity } from './utils.js';
import {
  computeTextLayout,
  createCanvasTextMeasurer,
  getNodeTextData,
  resolveTextFill,
} from '../../text-engine/src/index.js';
import {
  FILL_TYPES,
  IMAGE_SCALE_MODES,
  computeImageDrawRects,
  traceVectorPathOnCanvas,
} from '../../graphics-engine/src/index.js';

function applyStrokeOptions(ctx, stroke) {
  ctx.strokeStyle = stroke.cssColor;
  ctx.lineWidth = stroke.width;
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(stroke.dashPattern || []);
  }
}

function drawMissingImagePlaceholder(ctx, bounds, label = 'Image unavailable') {
  const { x, y, width: w, height: h } = bounds;
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y + h);
  ctx.moveTo(x + w, y);
  ctx.lineTo(x, y + h);
  ctx.stroke();
  if (w >= 64 && h >= 28) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.font = '500 10px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2, Math.max(20, w - 12));
  }
}

function paintImageFill(ctx, traceFn, fill, bounds, options = {}) {
  const { x, y, width: w, height: h } = bounds;
  if (w <= 0 || h <= 0) return;
  const fillRule = options.fillRule || 'nonzero';
  const entry = fill.assetId && typeof options.imageProvider === 'function'
    ? options.imageProvider(fill.assetId)
    : null;

  ctx.save();
  try {
    if (fill.opacity < 1) {
      ctx.globalAlpha *= fill.opacity;
    }
    traceFn();
    if (typeof ctx.clip === 'function') {
      if (fillRule === 'evenodd') ctx.clip('evenodd');
      else ctx.clip();
    }

    const img = entry && entry.status === 'loaded' ? entry.image : null;
    if (!img) {
      const label = !fill.assetId
        ? 'Select image'
        : entry?.status === 'loading'
          ? 'Loading…'
          : 'Image missing';
      drawMissingImagePlaceholder(ctx, bounds, label);
      return;
    }

    const iw = Number(img.naturalWidth || img.width || 1);
    const ih = Number(img.naturalHeight || img.height || 1);
    const rects = computeImageDrawRects(fill, bounds, iw, ih);

    if (rects.mode === IMAGE_SCALE_MODES.TILE) {
      const startX = x + (((rects.originX - x) % rects.tileW) + rects.tileW) % rects.tileW - rects.tileW;
      const startY = y + (((rects.originY - y) % rects.tileH) + rects.tileH) % rects.tileH - rects.tileH;
      for (let ty = startY; ty < y + h; ty += rects.tileH) {
        for (let tx = startX; tx < x + w; tx += rects.tileW) {
          if (typeof ctx.drawImage === 'function') {
            ctx.drawImage(img, tx, ty, rects.tileW, rects.tileH);
          }
        }
      }
    } else if (typeof ctx.drawImage === 'function') {
      ctx.drawImage(
        img,
        rects.sx,
        rects.sy,
        rects.sw,
        rects.sh,
        rects.drawX,
        rects.drawY,
        rects.drawW,
        rects.drawH,
      );
    }
  } finally {
    ctx.restore();
  }
}

function buildCanvasGradient(ctx, fill, bounds) {
  const { x, y, width: w, height: h } = bounds;
  let grad = null;

  if (fill.type === FILL_TYPES.GRADIENT_LINEAR && typeof ctx.createLinearGradient === 'function') {
    const x0 = x + fill.start.x * w;
    const y0 = y + fill.start.y * h;
    const x1 = x + fill.end.x * w;
    const y1 = y + fill.end.y * h;
    grad = ctx.createLinearGradient(x0, y0, x1, y1);
  } else if (fill.type === FILL_TYPES.GRADIENT_RADIAL && typeof ctx.createRadialGradient === 'function') {
    const cx = x + fill.center.x * w;
    const cy = y + fill.center.y * h;
    const baseSize = Math.max(1, Math.max(w, h));
    const r = Math.max(1, fill.radius * baseSize);
    grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  }

  if (!grad || typeof grad.addColorStop !== 'function') {
    return fill.stops?.[0]?.cssColor || '#0D99FF';
  }
  for (const stop of fill.stops || []) {
    grad.addColorStop(stop.position, stop.cssColor);
  }
  return grad;
}

function paintPathFills(ctx, traceFn, fills, bounds, options = {}) {
  const fillRule = options.fillRule || 'nonzero';
  for (const fill of fills) {
    if (fill.type === FILL_TYPES.GRADIENT_LINEAR || fill.type === FILL_TYPES.GRADIENT_RADIAL) {
      ctx.fillStyle = buildCanvasGradient(ctx, fill, bounds);
      traceFn();
      if (fillRule === 'evenodd') ctx.fill('evenodd');
      else ctx.fill();
      continue;
    }
    if (fill.type === FILL_TYPES.IMAGE) {
      paintImageFill(ctx, traceFn, fill, bounds, options);
      continue;
    }
    ctx.fillStyle = fill.cssColor;
    traceFn();
    if (fillRule === 'evenodd') ctx.fill('evenodd');
    else ctx.fill();
  }
}

let cachedBackdropScratchCanvas = null;

function extractBackdropBlurPx(node) {
  const effects = Array.isArray(node?.effects) ? node.effects : [];
  for (const fx of effects) {
    if (fx && fx.visible !== false && fx.type === 'BACKGROUND_BLUR') {
      const px = Number(fx.blur ?? fx.radius ?? 0);
      if (Number.isFinite(px) && px > 0.25) return Math.min(64, px);
    }
  }
  const rawBackdrop = node?.metadata?.layout?.sourceBackdropFilter || '';
  if (typeof rawBackdrop === 'string' && rawBackdrop) {
    const m = /blur\(\s*([0-9.]+)px\s*\)/i.exec(rawBackdrop);
    if (m) {
      const px = Number(m[1]);
      if (Number.isFinite(px) && px > 0.25) return Math.min(64, px);
    }
  }
  return 0;
}

function paintBackdropBlur(ctx, traceFn, node, bounds) {
  const blurPx = extractBackdropBlurPx(node);
  if (blurPx <= 0) return;
  if (!ctx || !ctx.canvas || typeof ctx.filter !== 'string' || typeof ctx.drawImage !== 'function') {
    return;
  }
  const { x, y, width: w, height: h } = bounds;
  if (w <= 0 || h <= 0) return;

  try {
    const canvas = ctx.canvas;
    const t = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    if (!t) return;
    const scaleX = Math.hypot(t.a, t.b) || 1;
    const scaleY = Math.hypot(t.c, t.d) || 1;
    const pad = Math.ceil(blurPx * 2);

    const sx = Math.max(0, Math.floor(t.a * x + t.c * y + t.e - pad * scaleX));
    const sy = Math.max(0, Math.floor(t.b * x + t.d * y + t.f - pad * scaleY));
    const sw = Math.min(canvas.width - sx, Math.ceil((w + pad * 2) * scaleX));
    const sh = Math.min(canvas.height - sy, Math.ceil((h + pad * 2) * scaleY));
    if (sw <= 1 || sh <= 1) return;

    let scratch = cachedBackdropScratchCanvas;
    if (!scratch) {
      if (typeof OffscreenCanvas === 'function') {
        scratch = new OffscreenCanvas(sw, sh);
      } else if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
        scratch = document.createElement('canvas');
      } else {
        return;
      }
      cachedBackdropScratchCanvas = scratch;
    }
    if (scratch.width !== sw) scratch.width = sw;
    if (scratch.height !== sh) scratch.height = sh;
    const sctx = typeof scratch.getContext === 'function' ? scratch.getContext('2d') : null;
    if (!sctx) return;

    sctx.clearRect(0, 0, sw, sh);
    sctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

    ctx.save();
    try {
      traceFn();
      if (typeof ctx.clip === 'function') ctx.clip();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.filter = `blur(${Math.round(blurPx * scaleX * 10) / 10}px)`;
      ctx.drawImage(scratch, 0, 0, sw, sh, sx, sy, sw, sh);
      ctx.filter = 'none';
    } finally {
      ctx.restore();
    }
  } catch {
    // Gracefully skip backdrop blur when Canvas 2D compositing/filter APIs are unavailable.
  }
}

function paintBoxStrokes(ctx, x, y, width, height, radius, strokes, isEllipse = false) {
  for (const stroke of strokes) {
    let offset = 0;
    if (stroke.align === 'INSIDE') {
      offset = stroke.width / 2;
    } else if (stroke.align === 'OUTSIDE') {
      offset = -stroke.width / 2;
    }

    const sx = x + offset;
    const sy = y + offset;
    const sw = Math.max(0, width - offset * 2);
    const sh = Math.max(0, height - offset * 2);
    const sr = Math.max(0, radius - offset);

    applyStrokeOptions(ctx, stroke);
    if (isEllipse) {
      traceEllipsePath(ctx, sx, sy, sw, sh);
    } else {
      traceRoundedRectPath(ctx, sx, sy, sw, sh, sr);
    }
    ctx.stroke();
  }
}

function renderCenteredLabel(ctx, node, color = '#FFFFFF') {
  const label = node?.metadata?.text;
  if (typeof label !== 'string' || label.trim() === '') return;

  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Number(node.size?.width ?? 0);
  const h = Number(node.size?.height ?? 0);
  if (w <= 0 || h <= 0) return;

  const fontSize = Math.max(11, Math.min(18, Math.round(h * 0.34)));
  ctx.save();
  try {
    ctx.fillStyle = color;
    ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", "DM Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2, Math.max(10, w - 12));
  } finally {
    ctx.restore();
  }
}

/**
 * Render a FRAME container's own background fills and strokes.
 */
export function renderFrameShape(ctx, node, options = {}) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const radius = resolveCornerRadius(node);
  const fills = resolveNodeFills(node);
  const strokes = resolveNodeStrokes(node);

  paintBackdropBlur(ctx, () => traceRoundedRectPath(ctx, x, y, w, h, radius), node, { x, y, width: w, height: h });
  paintPathFills(ctx, () => traceRoundedRectPath(ctx, x, y, w, h, radius), fills, { x, y, width: w, height: h }, options);

  if (strokes.length > 0) {
    paintBoxStrokes(ctx, x, y, w, h, radius, strokes, false);
  } else if (!node.parentId) {
    // Subtle frame outline for top-level artboards without explicit strokes
    ctx.save();
    try {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      traceRoundedRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  if (Array.isArray(node.childIds) && node.childIds.length === 0 && node.metadata?.text) {
    renderCenteredLabel(ctx, node, '#FFFFFF');
  }
}

/**
 * Render a Main COMPONENT or INSTANCE container background/stroke, with subtle UI3 purple outline
 * for top-level components when no explicit stroke is defined.
 */
export function renderComponentShape(ctx, node, options = {}) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const radius = resolveCornerRadius(node);
  const fills = resolveNodeFills(node);
  const strokes = resolveNodeStrokes(node);

  paintPathFills(ctx, () => traceRoundedRectPath(ctx, x, y, w, h, radius), fills, { x, y, width: w, height: h }, options);

  if (strokes.length > 0) {
    paintBoxStrokes(ctx, x, y, w, h, radius, strokes, false);
  } else if (node.type === 'COMPONENT' && !node.parentId) {
    ctx.save();
    try {
      ctx.strokeStyle = 'rgba(151, 71, 255, 0.55)';
      ctx.lineWidth = 1;
      traceRoundedRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  } else if (node.type === 'INSTANCE' && !node.parentId && options.missingComponent) {
    ctx.save();
    try {
      ctx.strokeStyle = 'rgba(242, 72, 34, 0.72)';
      ctx.lineWidth = 1;
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 4]);
      traceRoundedRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }
}

/**
 * Render a SECTION container with rounded corners and subtle border.
 */
export function renderSectionShape(ctx, node, options = {}) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const radius = resolveCornerRadius(node) || 8;
  const fills = resolveNodeFills(node);
  const strokes = resolveNodeStrokes(node);

  if (fills.length > 0) {
    paintPathFills(ctx, () => traceRoundedRectPath(ctx, x, y, w, h, radius), fills, { x, y, width: w, height: h }, options);
  } else {
    ctx.save();
    try {
      ctx.fillStyle = 'rgba(44, 49, 58, 0.92)';
      traceRoundedRectPath(ctx, x, y, w, h, radius);
      ctx.fill();
    } finally {
      ctx.restore();
    }
  }

  if (strokes.length > 0) {
    paintBoxStrokes(ctx, x, y, w, h, radius, strokes, false);
  } else {
    ctx.save();
    try {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      traceRoundedRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }
}

/**
 * Render a GROUP node's fills/strokes only if explicitly defined (Figma groups typically have no fills).
 */
export function renderGroupShape(ctx, node, options = {}) {
  const fills = resolveNodeFills(node);
  const strokes = resolveNodeStrokes(node);
  if (fills.length === 0 && strokes.length === 0) return;

  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const radius = resolveCornerRadius(node);

  paintPathFills(ctx, () => traceRoundedRectPath(ctx, x, y, w, h, radius), fills, { x, y, width: w, height: h }, options);
  if (strokes.length > 0) {
    paintBoxStrokes(ctx, x, y, w, h, radius, strokes, false);
  }
}

/**
 * Render a RECTANGLE node.
 */
export function renderRectangleShape(ctx, node, options = {}) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const radius = resolveCornerRadius(node);
  const fills = resolveNodeFills(node);
  const strokes = resolveNodeStrokes(node);

  paintBackdropBlur(ctx, () => traceRoundedRectPath(ctx, x, y, w, h, radius), node, { x, y, width: w, height: h });
  paintPathFills(ctx, () => traceRoundedRectPath(ctx, x, y, w, h, radius), fills, { x, y, width: w, height: h }, options);
  if (strokes.length > 0) {
    paintBoxStrokes(ctx, x, y, w, h, radius, strokes, false);
  }
  if (node.metadata?.text) {
    renderCenteredLabel(ctx, node, '#FFFFFF');
  }
}

/**
 * Render an ELLIPSE node.
 */
export function renderEllipseShape(ctx, node, options = {}) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const fills = resolveNodeFills(node);
  const strokes = resolveNodeStrokes(node);

  paintPathFills(ctx, () => traceEllipsePath(ctx, x, y, w, h), fills, { x, y, width: w, height: h }, options);
  if (strokes.length > 0) {
    paintBoxStrokes(ctx, x, y, w, h, 0, strokes, true);
  }
}

/**
 * Render a VECTOR node (single or multi-contour cubic Bézier path with fillRule support).
 */
export function renderVectorShape(ctx, node, options = {}) {
  if (!node?.vectorPath) return;
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const fillRule = node.vectorPath.fillRule === 'evenodd' ? 'evenodd' : 'nonzero';
  const fills = resolveNodeFills(node);
  const strokes = resolveNodeStrokes(node);

  if (fills.length > 0) {
    paintPathFills(
      ctx,
      () => traceVectorPathOnCanvas(ctx, node.vectorPath, x, y),
      fills,
      { x, y, width: w, height: h },
      { ...options, fillRule },
    );
  }

  for (const stroke of strokes) {
    applyStrokeOptions(ctx, stroke);
    if (typeof ctx.lineCap === 'string' || ctx.lineCap === undefined) {
      ctx.lineCap = 'round';
    }
    if (typeof ctx.lineJoin === 'string' || ctx.lineJoin === undefined) {
      ctx.lineJoin = 'round';
    }
    traceVectorPathOnCanvas(ctx, node.vectorPath, x, y);
    ctx.stroke();
  }
}

function resolveLinePolyline(node, x, y, w, h) {
  if (Array.isArray(node.metadata?.normalizedPoints) && node.metadata.normalizedPoints.length >= 2) {
    return node.metadata.normalizedPoints.map((pt) => ({
      x: x + Number(pt.x ?? 0) * w,
      y: y + Number(pt.y ?? 0) * h,
    }));
  }
  if (Array.isArray(node.metadata?.points) && node.metadata.points.length >= 2) {
    return node.metadata.points.map((pt) => ({
      x: x + Number(pt.x ?? 0),
      y: y + Number(pt.y ?? 0),
    }));
  }
  return null;
}

function resolveLineEndpoints(node, x, y, w, h) {
  const poly = resolveLinePolyline(node, x, y, w, h);
  if (poly && poly.length >= 2) {
    return { prev: poly[poly.length - 2], end: poly[poly.length - 1] };
  }
  if (h === 0) {
    return { prev: { x, y }, end: { x: x + w, y } };
  }
  if (w === 0) {
    return { prev: { x, y }, end: { x, y: y + h } };
  }
  return { prev: { x, y }, end: { x: x + w, y: y + h } };
}

function drawArrowHead(ctx, prev, end, strokeWidth) {
  const dx = end.x - prev.x;
  const dy = end.y - prev.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 0.001) return;

  const angle = Math.atan2(dy, dx);
  const headLength = Math.max(8, strokeWidth * 4.5);
  const wingSpread = Math.PI / 6;

  ctx.beginPath();
  ctx.moveTo(
    end.x - headLength * Math.cos(angle - wingSpread),
    end.y - headLength * Math.sin(angle - wingSpread),
  );
  ctx.lineTo(end.x, end.y);
  ctx.lineTo(
    end.x - headLength * Math.cos(angle + wingSpread),
    end.y - headLength * Math.sin(angle + wingSpread),
  );
  ctx.stroke();
}

/**
 * Render a LINE node using actual Document Engine geometry (`position` + `size`, optional `metadata.normalizedPoints`, `metadata.points`, `variant === 'curve'`, or `variant === 'arrow'`).
 */
export function renderLineShape(ctx, node) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Number(node.size?.width ?? 0);
  const h = Number(node.size?.height ?? 0);
  const strokes = resolveNodeStrokes(node);
  const effectiveStrokes = strokes.length > 0
    ? strokes
    : [{ type: 'SOLID', color: '#E6E6E6', width: 1.5, opacity: 1, align: 'CENTER', dashPattern: null, cssColor: '#E6E6E6' }];
  const isArrow = node.metadata?.variant === 'arrow' || node.metadata?.endCap === 'ARROW';
  const poly = resolveLinePolyline(node, x, y, w, h);

  for (const stroke of effectiveStrokes) {
    applyStrokeOptions(ctx, stroke);
    if (typeof ctx.lineCap === 'string' || ctx.lineCap === undefined) {
      ctx.lineCap = 'round';
    }
    if (typeof ctx.lineJoin === 'string' || ctx.lineJoin === undefined) {
      ctx.lineJoin = 'round';
    }

    ctx.beginPath();
    if (poly) {
      const [first, ...rest] = poly;
      ctx.moveTo(first.x, first.y);
      for (const pt of rest) {
        ctx.lineTo(pt.x, pt.y);
      }
    } else if (node.metadata?.variant === 'curve') {
      // Matches the Stage 01-03 Grid Flourish curve proportions inside node bounds
      ctx.moveTo(x + w * 0.06, y + h * 0.84);
      ctx.bezierCurveTo(
        x + w * 0.24,
        y + h * 0.38,
        x + w * 0.55,
        y + h * 0.81,
        x + w * 0.92,
        y + h * 0.15,
      );
    } else if (h === 0) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
    } else if (w === 0) {
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + h);
    } else {
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y + h);
    }
    ctx.stroke();

    if (isArrow && node.metadata?.variant !== 'curve') {
      const { prev, end } = resolveLineEndpoints(node, x, y, w, h);
      drawArrowHead(ctx, prev, end, Number(stroke.width ?? 2));
    }
  }
}

/**
 * Render a TEXT node using the centralized @hf-fig/text-engine layout and typography system.
 */
export function renderTextNode(ctx, node) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const textData = getNodeTextData(node);
  const fill = resolveTextFill(textData);
  if (!fill.visible || fill.opacity <= 0) return;

  const cssColor = resolveColorWithOpacity(fill.color, fill.opacity);
  const measurer = createCanvasTextMeasurer(ctx);
  const layout = computeTextLayout(textData, node.size, { measurer });
  const spaceWidth = textData.textAlign === 'justify'
    ? (typeof measurer.measureCharWidth === 'function'
      ? measurer.measureCharWidth(' ', layout.fontString)
      : measurer.measureTextWidth(' ', { ...textData, letterSpacing: 0 }))
    : 0;

  ctx.save();
  try {
    ctx.fillStyle = cssColor;
    ctx.strokeStyle = cssColor;
    ctx.font = layout.fontString;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const measureChar = typeof measurer.measureCharWidth === 'function'
      ? (ch) => measurer.measureCharWidth(ch, layout.fontString)
      : (ch) => measurer.measureTextWidth(ch, { ...textData, letterSpacing: 0 });

    for (const line of layout.lines) {
      if (!line.text) continue;

      const drawX = x + line.x;
      const baselineY = y + line.baselineY;

      if (Array.isArray(line.segments) && line.segments.length > 0) {
        for (const seg of line.segments) {
          if (!seg.text) continue;
          const segStyle = seg.style || textData;
          const segColor = resolveColorWithOpacity(segStyle.color || fill.color, segStyle.opacity ?? fill.opacity);
          ctx.fillStyle = segColor;
          ctx.strokeStyle = segColor;
          ctx.font = seg.fontString || layout.fontString;
          const segX = x + seg.x;
          const ls = Number(segStyle.letterSpacing) || 0;
          if (ls !== 0) {
            let charX = segX;
            const chars = Array.from(seg.text);
            const segMeasureChar = typeof measurer.measureCharWidth === 'function'
              ? (ch) => measurer.measureCharWidth(ch, seg.fontString || layout.fontString)
              : (ch) => measurer.measureTextWidth(ch, { ...segStyle, letterSpacing: 0 });
            for (const ch of chars) {
              ctx.fillText(ch, charX, baselineY);
              charX += segMeasureChar(ch) + ls;
            }
          } else {
            ctx.fillText(seg.text, segX, baselineY);
          }

          const segDeco = segStyle.textDecoration || 'none';
          if (segDeco === 'underline' || segDeco === 'strikethrough') {
            const segFontSize = Number(segStyle.fontSize) || textData.fontSize;
            const lineY = segDeco === 'underline'
              ? y + line.baselineY + Math.max(2, segFontSize * 0.14)
              : y + line.baselineY - segFontSize * 0.28;
            ctx.lineWidth = Math.max(1, segFontSize * 0.065);
            if (typeof ctx.setLineDash === 'function') {
              ctx.setLineDash([]);
            }
            ctx.beginPath();
            ctx.moveTo(segX, lineY);
            ctx.lineTo(segX + seg.width, lineY);
            ctx.stroke();
          }
        }
        ctx.fillStyle = cssColor;
        ctx.strokeStyle = cssColor;
        ctx.font = layout.fontString;
        continue;
      }

      if (line.extraWordGap > 0 && line.words.length > 1) {
        let wordX = drawX;
        for (let i = 0; i < line.words.length; i += 1) {
          const word = line.words[i];
          if (textData.letterSpacing === 0) {
            ctx.fillText(word, wordX, baselineY);
            wordX += measurer.measureTextWidth(word, textData);
          } else {
            const chars = Array.from(word);
            for (const ch of chars) {
              ctx.fillText(ch, wordX, baselineY);
              wordX += measureChar(ch) + textData.letterSpacing;
            }
          }
          if (i < line.words.length - 1) {
            wordX += spaceWidth + textData.letterSpacing + line.extraWordGap;
          }
        }
      } else if (textData.letterSpacing !== 0) {
        let charX = drawX;
        const chars = Array.from(line.text);
        for (const ch of chars) {
          ctx.fillText(ch, charX, baselineY);
          charX += measureChar(ch) + textData.letterSpacing;
        }
      } else {
        ctx.fillText(line.text, drawX, baselineY);
      }

      if (textData.textDecoration === 'underline' || textData.textDecoration === 'strikethrough') {
        const lineY = textData.textDecoration === 'underline'
          ? y + line.underlineY
          : y + line.strikethroughY;
        const thickness = Math.max(1, textData.fontSize * 0.065);
        ctx.lineWidth = thickness;
        if (typeof ctx.setLineDash === 'function') {
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.moveTo(drawX, lineY);
        ctx.lineTo(drawX + line.drawWidth, lineY);
        ctx.stroke();
      }
    }
  } finally {
    ctx.restore();
  }
}

export function renderTextPreview(ctx, node) {
  return renderTextNode(ctx, node);
}

/**
 * Safe placeholder renderer for unknown or future node types so rendering never crashes.
 */
export function renderUnsupportedNodeFallback(ctx, node) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));

  ctx.save();
  try {
    ctx.strokeStyle = 'rgba(255, 205, 41, 0.7)';
    ctx.fillStyle = 'rgba(255, 205, 41, 0.08)';
    ctx.lineWidth = 1;
    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([4, 4]);
    }
    traceRoundedRectPath(ctx, x, y, w, h, 4);
    ctx.fill();
    ctx.stroke();

    if (w >= 40 && h >= 18) {
      ctx.fillStyle = 'rgba(255, 205, 41, 0.9)';
      ctx.font = '500 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(node.type || 'UNKNOWN'), x + 6, y + 4);
    }
  } finally {
    ctx.restore();
  }
}
