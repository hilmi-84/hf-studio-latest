import {
  getNodeCorners,
  getRectBoundsFromPoints,
  isPointInRect,
  rotatePointAround,
} from './transformMath.js';

/**
 * Compute selection bounding box for 0, 1, or multiple nodes in document coordinates.
 *
 * - Empty selection returns `null`.
 * - Single selection preserves the node's own oriented bounding box (`obb`) and rotation
 *   alongside the enclosing axis-aligned world bounds (`x`, `y`, `width`, `height`).
 * - Multi-selection computes the combined world axis-aligned bounding box with `rotation: 0`.
 *
 * @param {Array<Record<string, any>>} nodes
 */
export function computeSelectionBounds(nodes) {
  if (!Array.isArray(nodes) || nodes.length === 0) return null;
  const valid = nodes.filter(Boolean);
  if (valid.length === 0) return null;

  if (valid.length === 1) {
    const node = valid[0];
    const x = Number(node.position?.x ?? 0);
    const y = Number(node.position?.y ?? 0);
    const width = Math.max(0, Number(node.size?.width ?? 0));
    const height = Math.max(0, Number(node.size?.height ?? 0));
    const rotation = Number(node.rotation ?? 0);
    const corners = getNodeCorners(node);
    const aabb = getRectBoundsFromPoints(corners) || {
      x,
      y,
      width,
      height,
      minX: x,
      minY: y,
      maxX: x + width,
      maxY: y + height,
      centerX: x + width / 2,
      centerY: y + height / 2,
    };

    return {
      ...aabb,
      rotation,
      isMulti: false,
      count: 1,
      obb: {
        x,
        y,
        width,
        height,
        rotation,
        centerX: x + width / 2,
        centerY: y + height / 2,
        corners,
      },
    };
  }

  const allCorners = [];
  for (const node of valid) {
    allCorners.push(...getNodeCorners(node));
  }
  const aabb = getRectBoundsFromPoints(allCorners);
  if (!aabb) return null;

  return {
    ...aabb,
    rotation: 0,
    isMulti: true,
    count: valid.length,
    obb: null,
  };
}

/**
 * Compute document-space coordinates for all 8 resize handles and the external rotation handle.
 * When `bounds.obb` exists (single selection), handle coordinates rotate with the node.
 *
 * @param {ReturnType<typeof computeSelectionBounds>} bounds
 * @param {{ rotateOffsetDoc?: number }} [options]
 */
export function getSelectionHandlePoints(bounds, options = {}) {
  if (!bounds) return null;
  const rotateOffset = Number.isFinite(options.rotateOffsetDoc) ? options.rotateOffsetDoc : 28;
  const box = bounds.obb || {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    rotation: 0,
    centerX: bounds.centerX,
    centerY: bounds.centerY,
  };

  const center = { x: box.centerX, y: box.centerY };
  const mapPoint = (pt) => (box.rotation ? rotatePointAround(pt, center, box.rotation) : pt);

  const midX = box.x + box.width / 2;
  const midY = box.y + box.height / 2;

  return {
    nw: mapPoint({ x: box.x, y: box.y }),
    n: mapPoint({ x: midX, y: box.y }),
    ne: mapPoint({ x: box.x + box.width, y: box.y }),
    e: mapPoint({ x: box.x + box.width, y: midY }),
    se: mapPoint({ x: box.x + box.width, y: box.y + box.height }),
    s: mapPoint({ x: midX, y: box.y + box.height }),
    sw: mapPoint({ x: box.x, y: box.y + box.height }),
    w: mapPoint({ x: box.x, y: midY }),
    rotateAnchor: mapPoint({ x: midX, y: box.y }),
    rotate: mapPoint({ x: midX, y: box.y - rotateOffset }),
  };
}

/**
 * Test whether a document point falls within the selection bounds (with optional padding).
 * Rotation-aware for single selection OBB; axis-aligned for multi-selection bounds.
 */
export function isPointInSelectionBounds(docPoint, bounds, padding = 0) {
  if (!docPoint || !bounds) return false;
  const pad = Math.max(0, Number(padding) || 0);

  if (bounds.obb) {
    const center = { x: bounds.obb.centerX, y: bounds.obb.centerY };
    const localPt = bounds.obb.rotation
      ? rotatePointAround(docPoint, center, -bounds.obb.rotation)
      : docPoint;
    return isPointInRect(localPt, {
      x: bounds.obb.x - pad,
      y: bounds.obb.y - pad,
      width: bounds.obb.width + pad * 2,
      height: bounds.obb.height + pad * 2,
    });
  }

  return isPointInRect(docPoint, {
    x: bounds.x - pad,
    y: bounds.y - pad,
    width: bounds.width + pad * 2,
    height: bounds.height + pad * 2,
  });
}

const RESIZE_HANDLE_BASE_ANGLES = Object.freeze({
  e: 0,
  se: 45,
  s: 90,
  sw: 135,
  w: 180,
  nw: 225,
  n: 270,
  ne: 315,
});

/**
 * Compute the screen-space CSS resize cursor for a handle accounting for node rotation.
 * Quantizes the rotated handle normal angle (mod 180°) into 45° sectors:
 * - 0°   -> ew-resize
 * - 45°  -> nwse-resize
 * - 90°  -> ns-resize
 * - 135° -> nesw-resize
 *
 * @param {'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'} handle
 * @param {number} [rotationDeg=0]
 * @returns {'ew-resize'|'nwse-resize'|'ns-resize'|'nesw-resize'|'default'}
 */
export function getResizeHandleCursor(handle, rotationDeg = 0) {
  if (typeof handle !== 'string' || !Object.prototype.hasOwnProperty.call(RESIZE_HANDLE_BASE_ANGLES, handle)) {
    return 'default';
  }
  const baseAngle = RESIZE_HANDLE_BASE_ANGLES[handle];
  const rot = Number.isFinite(Number(rotationDeg)) ? Number(rotationDeg) : 0;
  const normalized = (((baseAngle + rot) % 180) + 180) % 180;

  if (normalized < 22.5 || normalized >= 157.5) return 'ew-resize';
  if (normalized < 67.5) return 'nwse-resize';
  if (normalized < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

/**
 * Compute the CSS cursor for any selection handle (`nw|n|ne|e|se|s|sw|w`, `rotate`,
 * `endpoint-start`, `endpoint-end`, `start`, or `end`).
 *
 * @param {string} handle
 * @param {number} [rotationDeg=0]
 * @param {{ isTransforming?: boolean }} [options]
 * @returns {string}
 */
export function getHandleCursor(handle, rotationDeg = 0, options = {}) {
  if (handle === 'rotate') {
    return options.isTransforming ? 'grabbing' : 'grab';
  }
  if (
    handle === 'endpoint-start'
    || handle === 'endpoint-end'
    || handle === 'start'
    || handle === 'end'
  ) {
    return 'move';
  }
  return getResizeHandleCursor(handle, rotationDeg);
}

