import {
  getNodeAABB,
  getNodeCorners,
  intersectRects,
  rectIntersectsPolygon,
  rectIntersectsSegment,
  rectsIntersect,
  rotatePointAround,
} from './transformMath.js';

/**
 * Normalize marquee drag start/current points in document coordinates into a positive-size rectangle.
 * @param {{ x: number, y: number }} startPoint
 * @param {{ x: number, y: number }} currentPoint
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function normalizeMarqueeRect(startPoint, currentPoint) {
  const sx = Number(startPoint?.x ?? 0);
  const sy = Number(startPoint?.y ?? 0);
  const cx = Number(currentPoint?.x ?? sx);
  const cy = Number(currentPoint?.y ?? sy);
  const minX = Math.min(sx, cx);
  const minY = Math.min(sy, cy);
  const maxX = Math.max(sx, cx);
  const maxY = Math.max(sy, cy);
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function hasPaintableSurface(node) {
  if (node.type !== 'GROUP') return true;
  const hasVisibleFill = Array.isArray(node.fills) && node.fills.some((f) => f && f.visible !== false);
  const hasVisibleStroke = Array.isArray(node.strokes) && node.strokes.some((s) => s && s.visible !== false);
  return hasVisibleFill || hasVisibleStroke;
}

function nodeIntersectsMarquee(node, effectiveMarquee) {
  if (!node || !effectiveMarquee) return false;
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const width = Math.max(0, Number(node.size?.width ?? 0));
  const height = Math.max(0, Number(node.size?.height ?? 0));
  const rotation = Number(node.rotation ?? 0);

  if (node.type === 'LINE') {
    const start = { x, y };
    const end = height === 0
      ? { x: x + width, y }
      : width === 0
        ? { x, y: y + height }
        : { x: x + width, y: y + height };
    const center = { x: x + width / 2, y: y + height / 2 };
    const p1 = rotation ? rotatePointAround(start, center, rotation) : start;
    const p2 = rotation ? rotatePointAround(end, center, rotation) : end;
    return rectIntersectsSegment(effectiveMarquee, p1, p2);
  }

  if (rotation) {
    return rectIntersectsPolygon(effectiveMarquee, getNodeCorners(node));
  }

  return rectsIntersect(effectiveMarquee, { x, y, width, height });
}

/**
 * Find selectable nodes intersecting a document-space marquee rectangle.
 *
 * Selection policy (HF Fig Stage 05):
 * - **Intersection policy**: any visible, unlocked, paintable node intersecting the marquee box matches
 *   (rotation-aware for rotated rectangles/frames/text/lines).
 * - **Hidden & locked nodes**: always skipped.
 * - **Container clipping**: respects `FRAME.metadata.clipContent` — descendants inside a clipped frame
 *   only match within the frame's visible clip intersection.
 * - **Additive (`Shift`)**: when `options.additive` is true, newly matched IDs are merged with
 *   `options.existingSelectedIds` without duplicates.
 *
 * @param {Record<string, any>} documentEngine
 * @param {string} pageId
 * @param {{ x: number, y: number }} startPoint
 * @param {{ x: number, y: number }} currentPoint
 * @param {{ additive?: boolean, existingSelectedIds?: string[] }} [options]
 * @returns {{ rect: { x: number, y: number, width: number, height: number }, matchedIds: string[], nextSelectedIds: string[] }}
 */
export function selectNodesInMarquee(documentEngine, pageId, startPoint, currentPoint, options = {}) {
  const rect = normalizeMarqueeRect(startPoint, currentPoint);
  const existingIds = Array.isArray(options.existingSelectedIds) ? options.existingSelectedIds : [];
  if (!documentEngine || !pageId) {
    return { rect, matchedIds: [], nextSelectedIds: options.additive ? [...existingIds] : [] };
  }

  let tree;
  try {
    tree = typeof documentEngine.getReadonlyNodeTree === 'function'
      ? documentEngine.getReadonlyNodeTree(pageId)
      : documentEngine.getNodeTree(pageId);
  } catch {
    return { rect, matchedIds: [], nextSelectedIds: options.additive ? [...existingIds] : [] };
  }

  const matchedIds = [];
  const seen = new Set();

  function visit(branches, activeClipRect, activeClipPolygons, parentLocked) {
    for (const branch of branches) {
      const node = branch?.node;
      if (!node || node.visible === false) continue;

      const effectiveLocked = parentLocked || Boolean(node.locked);
      const nodeMarquee = activeClipRect ? intersectRects(rect, activeClipRect) : rect;
      if (!nodeMarquee) continue;

      const passesClipPolygons = activeClipPolygons.every((poly) => rectIntersectsPolygon(rect, poly));
      if (!passesClipPolygons) continue;

      if (!effectiveLocked && hasPaintableSurface(node) && nodeIntersectsMarquee(node, nodeMarquee)) {
        if (!seen.has(node.id)) {
          seen.add(node.id);
          matchedIds.push(node.id);
        }
      }

      if (Array.isArray(branch.children) && branch.children.length > 0) {
        let nextClip = activeClipRect;
        let nextPolys = activeClipPolygons;
        if (node.type === 'FRAME' && Boolean(node.metadata?.clipContent)) {
          const rotation = Number(node.rotation ?? 0);
          if (rotation !== 0 && Number.isFinite(rotation)) {
            const corners = getNodeCorners(node);
            const aabb = getNodeAABB(node);
            if (!aabb) continue;
            nextClip = activeClipRect ? intersectRects(activeClipRect, aabb) : aabb;
            nextPolys = [...activeClipPolygons, corners];
          } else {
            const frameBox = {
              x: Number(node.position?.x ?? 0),
              y: Number(node.position?.y ?? 0),
              width: Math.max(0, Number(node.size?.width ?? 0)),
              height: Math.max(0, Number(node.size?.height ?? 0)),
            };
            nextClip = activeClipRect ? intersectRects(activeClipRect, frameBox) : frameBox;
          }
          if (!nextClip) continue;
        }
        visit(branch.children, nextClip, nextPolys, effectiveLocked);
      }
    }
  }

  visit(tree, null, [], false);

  if (!options.additive) {
    return { rect, matchedIds, nextSelectedIds: matchedIds };
  }

  const merged = [...existingIds];
  const mergedSet = new Set(merged);
  for (const id of matchedIds) {
    if (!mergedSet.has(id)) {
      mergedSet.add(id);
      merged.push(id);
    }
  }
  return { rect, matchedIds, nextSelectedIds: merged };
}
