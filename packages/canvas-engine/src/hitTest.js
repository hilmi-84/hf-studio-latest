import { SUPPORTED_NODE_TYPES } from './constants.js';
import { degToRad } from './utils.js';
import { findMaskForSiblingIndex, hitTestVectorPath } from '../../graphics-engine/src/index.js';

/**
 * Transform a document point into a node's unrotated local alignment space around node center.
 * @param {{ x: number, y: number }} docPoint
 * @param {Record<string, any>} node
 * @returns {{ x: number, y: number }}
 */
export function toNodeUnrotatedPoint(docPoint, node) {
  const rotation = Number(node?.rotation ?? 0);
  if (!rotation || !Number.isFinite(rotation)) {
    return { x: docPoint.x, y: docPoint.y };
  }

  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Number(node.size?.width ?? 0);
  const h = Number(node.size?.height ?? 0);
  const cx = x + w / 2;
  const cy = y + h / 2;

  const rad = -degToRad(rotation);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = docPoint.x - cx;
  const dy = docPoint.y - cy;

  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

/**
 * Check if a point lies inside an axis-aligned rectangle `[x, x+width] x [y, y+height]`.
 */
export function isPointInRect(point, rect) {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

/**
 * Check if a point lies inside an axis-aligned ellipse inscribed in `rect`.
 */
export function isPointInEllipse(point, rect) {
  const rx = rect.width / 2;
  const ry = rect.height / 2;
  if (rx <= 0 || ry <= 0) return false;
  const cx = rect.x + rx;
  const cy = rect.y + ry;
  const nx = (point.x - cx) / rx;
  const ny = (point.y - cy) / ry;
  return nx * nx + ny * ny <= 1;
}

/**
 * Compute Euclidean distance from a point to segment `[a, b]`.
 */
export function distancePointToSegment(point, a, b) {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq === 0) {
    return Math.hypot(point.x - a.x, point.y - a.y);
  }
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * vx + (point.y - a.y) * vy) / lenSq));
  const projX = a.x + t * vx;
  const projY = a.y + t * vy;
  return Math.hypot(point.x - projX, point.y - projY);
}

/**
 * Basic hit-test for a single node in document coordinates (rotation-aware).
 * Note: Curve-variant LINE nodes approximate hit detection against their diagonal/bounds in Stage 04.
 * @param {{ x: number, y: number }} docPoint
 * @param {Record<string, any>} node
 * @param {{ lineTolerance?: number, includeHidden?: boolean }} [options]
 * @returns {boolean}
 */
export function isPointInNode(docPoint, node, options = {}) {
  if (!node || (!options.includeHidden && node.visible === false)) {
    return false;
  }

  const localPt = toNodeUnrotatedPoint(docPoint, node);
  const rect = {
    x: Number(node.position?.x ?? 0),
    y: Number(node.position?.y ?? 0),
    width: Math.max(0, Number(node.size?.width ?? 0)),
    height: Math.max(0, Number(node.size?.height ?? 0)),
  };

  if (node.type === SUPPORTED_NODE_TYPES.ELLIPSE) {
    return isPointInEllipse(localPt, rect);
  }

  if (node.type === SUPPORTED_NODE_TYPES.VECTOR && node.vectorPath) {
    const strokeWidth = Number(node.strokes?.[0]?.width ?? 2);
    const tolerance = Math.max(options.lineTolerance ?? 6, strokeWidth / 2 + 3);
    const hasVisibleFill = Array.isArray(node.fills) && node.fills.some((f) => f && f.visible !== false);
    const shiftedPoint = { x: localPt.x - rect.x, y: localPt.y - rect.y };
    return hitTestVectorPath(shiftedPoint, node.vectorPath, { tolerance, hasVisibleFill });
  }

  if (node.type === SUPPORTED_NODE_TYPES.LINE) {
    const strokeWidth = Number(node.strokes?.[0]?.width ?? 2);
    const tolerance = Math.max(options.lineTolerance ?? 6, strokeWidth / 2 + 4);
    if (node.metadata?.variant === 'curve') {
      return isPointInRect(localPt, {
        x: rect.x - tolerance,
        y: rect.y - tolerance,
        width: rect.width + tolerance * 2,
        height: rect.height + tolerance * 2,
      });
    }
    if (Array.isArray(node.metadata?.normalizedPoints) && node.metadata.normalizedPoints.length >= 2) {
      for (let i = 0; i < node.metadata.normalizedPoints.length - 1; i += 1) {
        const a = {
          x: rect.x + Number(node.metadata.normalizedPoints[i].x ?? 0) * rect.width,
          y: rect.y + Number(node.metadata.normalizedPoints[i].y ?? 0) * rect.height,
        };
        const b = {
          x: rect.x + Number(node.metadata.normalizedPoints[i + 1].x ?? 0) * rect.width,
          y: rect.y + Number(node.metadata.normalizedPoints[i + 1].y ?? 0) * rect.height,
        };
        if (distancePointToSegment(localPt, a, b) <= tolerance) {
          return true;
        }
      }
      return false;
    }
    if (Array.isArray(node.metadata?.points) && node.metadata.points.length >= 2) {
      for (let i = 0; i < node.metadata.points.length - 1; i += 1) {
        const a = {
          x: rect.x + Number(node.metadata.points[i].x ?? 0),
          y: rect.y + Number(node.metadata.points[i].y ?? 0),
        };
        const b = {
          x: rect.x + Number(node.metadata.points[i + 1].x ?? 0),
          y: rect.y + Number(node.metadata.points[i + 1].y ?? 0),
        };
        if (distancePointToSegment(localPt, a, b) <= tolerance) {
          return true;
        }
      }
      return false;
    }
    const start = { x: rect.x, y: rect.y };
    const end = rect.height === 0
      ? { x: rect.x + rect.width, y: rect.y }
      : rect.width === 0
        ? { x: rect.x, y: rect.y + rect.height }
        : { x: rect.x + rect.width, y: rect.y + rect.height };
    return distancePointToSegment(localPt, start, end) <= tolerance;
  }

  return isPointInRect(localPt, rect);
}

function hasPaintableSurface(node) {
  if (node.type !== SUPPORTED_NODE_TYPES.GROUP) return true;
  const hasVisibleFill = Array.isArray(node.fills) && node.fills.some((f) => f && f.visible !== false);
  const hasVisibleStroke = Array.isArray(node.strokes) && node.strokes.some((s) => s && s.visible !== false);
  return hasVisibleFill || hasVisibleStroke;
}

/**
 * Hit-test the active page tree matching HF Fig's final layer stacking rule:
 *   - Layers panel order is the single source of truth (index 0 = top / frontmost, last index = bottom / backmost).
 *   - Rendering draws last index FIRST (behind) through index 0 LAST (visually in front),
 *     and renders container children AFTER their parent FRAME/GROUP using the same rule.
 *   - Therefore hit-testing traverses from index 0 up to (length - 1), checking children before parents,
 *     so the visually frontmost painted object is selected first.
 *
 * Respects visibility and clipped FRAME boundaries.
 * @param {ReturnType<import('@hf-fig/document-engine').createDocumentEngine>} documentEngine
 * @param {string} pageId
 * @param {{ x: number, y: number }} docPoint
 * @param {{ lineTolerance?: number }} [options]
 * @returns {Record<string, any> | null}
 */
export function hitTestPage(documentEngine, pageId, docPoint, options = {}) {
  if (!documentEngine || !pageId) return null;
  let tree;
  try {
    tree = Array.isArray(options.branches)
      ? options.branches
      : typeof documentEngine.getReadonlyNodeTree === 'function'
        ? documentEngine.getReadonlyNodeTree(pageId)
        : documentEngine.getNodeTree(pageId);
  } catch {
    return null;
  }

  const resolveInstFn = typeof documentEngine.resolveInstanceTreeReadonly === 'function'
    ? documentEngine.resolveInstanceTreeReadonly
    : typeof documentEngine.resolveInstanceTree === 'function'
      ? documentEngine.resolveInstanceTree
      : null;

  function visitFrontToBack(branches) {
    let hasAnyMask = false;
    for (let m = 0; m < branches.length; m += 1) {
      if (branches[m]?.node?.metadata?.isMask) {
        hasAnyMask = true;
        break;
      }
    }
    const siblingNodes = hasAnyMask ? branches.map((b) => b?.node || null) : null;
    // Index 0 (topmost row in Layers) is rendered last (visually in front) and tested first.
    for (let i = 0; i < branches.length; i += 1) {
      const branch = branches[i];
      const node = branch?.node;
      if (!node || node.visible === false) continue;

      // Stage 13 masking: masked siblings can only intercept hits inside their active mask shape.
      if (hasAnyMask) {
        const activeMask = findMaskForSiblingIndex(siblingNodes, i);
        if (activeMask) {
          if (activeMask.visible === false) continue;
          if (!isPointInNode(docPoint, activeMask, options)) continue;
        }
      }

      // Expand INSTANCE virtual subtree for accurate hit-testing; return real INSTANCE node if hit.
      if (node.type === SUPPORTED_NODE_TYPES.INSTANCE && !node.isVirtual && resolveInstFn) {
        const resolved = resolveInstFn(node.id);
        const effNode = resolved?.node || node;
        if (effNode.visible === false) continue;
        const isClippedInst = Boolean(effNode.metadata?.clipContent);
        const insideClip = !isClippedInst || isPointInNode(docPoint, effNode, options);
        if (insideClip && Array.isArray(resolved?.children) && resolved.children.length > 0) {
          const hitChild = visitFrontToBack(resolved.children);
          if (hitChild) return node;
        }
        if (isPointInNode(docPoint, effNode, options)) {
          return node;
        }
        continue;
      }

      const isClippedFrame = (
        node.type === SUPPORTED_NODE_TYPES.FRAME ||
        node.type === SUPPORTED_NODE_TYPES.COMPONENT ||
        node.type === SUPPORTED_NODE_TYPES.INSTANCE
      ) && Boolean(node.metadata?.clipContent);
      const insideFrameClip = !isClippedFrame || isPointInNode(docPoint, node, options);

      if (insideFrameClip && Array.isArray(branch.children) && branch.children.length > 0) {
        const hitChild = visitFrontToBack(branch.children);
        if (hitChild) return hitChild;
      }

      if (hasPaintableSurface(node) && isPointInNode(docPoint, node, options)) {
        return node;
      }
    }
    return null;
  }

  return visitFrontToBack(tree);
}
