import { resolveCornerRadius } from './styleResolver.js';
import { traceVectorPathOnCanvas } from '../../graphics-engine/src/index.js';

/**
 * Trace a rectangle or rounded-rectangle path on a Canvas 2D context without requiring `ctx.roundRect`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {number} [radius]
 */
export function traceRoundedRectPath(ctx, x, y, width, height, radius = 0) {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));

  ctx.beginPath();
  if (r <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }

  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Trace an ellipse path inscribed in `[x, y, width, height]`.
 */
export function traceEllipsePath(ctx, x, y, width, height) {
  const cx = x + width / 2;
  const cy = y + height / 2;
  const rx = Math.max(0, width / 2);
  const ry = Math.max(0, height / 2);

  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    return;
  }

  const kappa = 0.5522847498;
  const ox = rx * kappa;
  const oy = ry * kappa;
  ctx.moveTo(cx - rx, cy);
  ctx.bezierCurveTo(cx - rx, cy - oy, cx - ox, cy - ry, cx, cy - ry);
  ctx.bezierCurveTo(cx + ox, cy - ry, cx + rx, cy - oy, cx + rx, cy);
  ctx.bezierCurveTo(cx + rx, cy + oy, cx + ox, cy + ry, cx, cy + ry);
  ctx.bezierCurveTo(cx - ox, cy + ry, cx - rx, cy + oy, cx - rx, cy);
  ctx.closePath();
}

/**
 * Trace the geometric outline path of a mask-capable or fillable node (`RECTANGLE`, `ELLIPSE`, `VECTOR`, `FRAME`, `SECTION`).
 * Returns `{ fillRule }` so clip/fill honors evenodd holes on boolean results.
 */
export function traceNodeClipPath(ctx, node) {
  const x = Number(node?.position?.x ?? 0);
  const y = Number(node?.position?.y ?? 0);
  const width = Math.max(0, Number(node?.size?.width ?? 0));
  const height = Math.max(0, Number(node?.size?.height ?? 0));

  if (node?.type === 'ELLIPSE') {
    traceEllipsePath(ctx, x, y, width, height);
    return { fillRule: 'nonzero' };
  }
  if (node?.type === 'VECTOR' && node.vectorPath) {
    traceVectorPathOnCanvas(ctx, node.vectorPath, x, y);
    return { fillRule: node.vectorPath.fillRule === 'evenodd' ? 'evenodd' : 'nonzero' };
  }
  const radius = resolveCornerRadius(node);
  traceRoundedRectPath(ctx, x, y, width, height, radius);
  return { fillRule: 'nonzero' };
}

/**
 * Apply frame clipping path to the current saved Canvas context state.
 * Must always be called inside a `ctx.save()` / `try ... finally { ctx.restore() }` scope.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Record<string, any>} node
 */
export function applyFrameClip(ctx, node) {
  const x = Number(node?.position?.x ?? 0);
  const y = Number(node?.position?.y ?? 0);
  const width = Math.max(0, Number(node?.size?.width ?? 0));
  const height = Math.max(0, Number(node?.size?.height ?? 0));
  const radius = resolveCornerRadius(node);

  traceRoundedRectPath(ctx, x, y, width, height, radius);
  ctx.clip();
}

/**
 * Apply a mask node's geometric clip path (supports RECTANGLE, ELLIPSE, and multi-contour VECTOR with fillRule).
 */
export function applyNodeMaskClip(ctx, maskNode) {
  if (!maskNode || typeof ctx.clip !== 'function') return false;
  const { fillRule } = traceNodeClipPath(ctx, maskNode);
  if (fillRule === 'evenodd') {
    ctx.clip('evenodd');
  } else {
    ctx.clip();
  }
  return true;
}
