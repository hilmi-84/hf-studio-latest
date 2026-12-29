export const MIN_NODE_SIZE = 4;
export const ROTATION_SNAP_STEP = 15;
export const SELECTION_HANDLE_IDS = Object.freeze([
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
]);

/**
 * Convert degrees to radians.
 * @param {number} deg
 * @returns {number}
 */
export function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Convert radians to degrees.
 * @param {number} rad
 * @returns {number}
 */
export function radToDeg(rad) {
  return (rad * 180) / Math.PI;
}

/**
 * Round a finite number to fixed decimal precision and eliminate -0.
 * @param {number} value
 * @param {number} [precision=2]
 * @returns {number}
 */
export function roundCoord(value, precision = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** precision;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Normalize angle into signed design-editor range (-180, 180].
 * @param {number} deg
 * @returns {number}
 */
export function normalizeAngle(deg) {
  if (!Number.isFinite(deg)) return 0;
  let normalized = ((deg % 360) + 360) % 360;
  if (normalized > 180) normalized -= 360;
  const rounded = roundCoord(normalized, 2);
  if (rounded === -180) return 180;
  return rounded;
}

/**
 * Normalize angle into [0, 360).
 * @param {number} deg
 * @returns {number}
 */
export function normalizeAngle360(deg) {
  if (!Number.isFinite(deg)) return 0;
  const normalized = ((deg % 360) + 360) % 360;
  const rounded = roundCoord(normalized, 2);
  return rounded === 360 ? 0 : rounded;
}

/**
 * Rotate a 2D point around a center by `angleDeg` (clockwise positive in y-down space).
 * @param {{ x: number, y: number }} point
 * @param {{ x: number, y: number }} center
 * @param {number} angleDeg
 * @returns {{ x: number, y: number }}
 */
export function rotatePointAround(point, center, angleDeg) {
  if (!angleDeg) {
    return { x: point.x, y: point.y };
  }
  const rad = degToRad(angleDeg);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

/**
 * Return the geometric center of a node in document coordinates.
 * @param {Record<string, any>} node
 * @returns {{ x: number, y: number }}
 */
export function getNodeCenter(node) {
  const x = Number(node?.position?.x ?? 0);
  const y = Number(node?.position?.y ?? 0);
  const w = Math.max(0, Number(node?.size?.width ?? 0));
  const h = Math.max(0, Number(node?.size?.height ?? 0));
  return { x: x + w / 2, y: y + h / 2 };
}

/**
 * Return the 4 rotated corner points [nw, ne, se, sw] of a node in document coordinates.
 * @param {Record<string, any>} node
 * @returns {Array<{ x: number, y: number }>}
 */
export function getNodeCorners(node) {
  const x = Number(node?.position?.x ?? 0);
  const y = Number(node?.position?.y ?? 0);
  const w = Math.max(0, Number(node?.size?.width ?? 0));
  const h = Math.max(0, Number(node?.size?.height ?? 0));
  const rotation = Number(node?.rotation ?? 0);
  const center = { x: x + w / 2, y: y + h / 2 };

  const raw = [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];

  if (!rotation) return raw;
  return raw.map((pt) => rotatePointAround(pt, center, rotation));
}

/**
 * Compute axis-aligned bounding box from an array of 2D points.
 * @param {Array<{ x: number, y: number }>} points
 */
export function getRectBoundsFromPoints(points) {
  if (!Array.isArray(points) || points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pt of points) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    minX = Math.min(minX, pt.x);
    minY = Math.min(minY, pt.y);
    maxX = Math.max(maxX, pt.x);
    maxY = Math.max(maxY, pt.y);
  }

  if (!Number.isFinite(minX)) return null;
  const width = maxX - minX;
  const height = maxY - minY;
  return {
    x: minX,
    y: minY,
    width,
    height,
    minX,
    minY,
    maxX,
    maxY,
    centerX: minX + width / 2,
    centerY: minY + height / 2,
  };
}

/**
 * Compute the world-space axis-aligned bounding box enclosing a (possibly rotated) node.
 * @param {Record<string, any>} node
 */
export function getNodeAABB(node) {
  if (!node) return null;
  return getRectBoundsFromPoints(getNodeCorners(node));
}

/**
 * Check if two axis-aligned rectangles overlap or touch.
 * @param {{ x: number, y: number, width: number, height: number }} a
 * @param {{ x: number, y: number, width: number, height: number }} b
 * @returns {boolean}
 */
export function rectsIntersect(a, b) {
  if (!a || !b) return false;
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

/**
 * Return the intersection of two axis-aligned rectangles, or null if disjoint.
 */
export function intersectRects(a, b) {
  if (!a || !b) return null;
  const minX = Math.max(a.x, b.x);
  const minY = Math.max(a.y, b.y);
  const maxX = Math.min(a.x + a.width, b.x + b.width);
  const maxY = Math.min(a.y + a.height, b.y + b.height);
  if (maxX < minX || maxY < minY) return null;
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Check if point lies inside axis-aligned rectangle.
 */
export function isPointInRect(point, rect) {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

function orientation(a, b, c) {
  return (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
}

function onSegment(a, b, p) {
  return (
    p.x <= Math.max(a.x, b.x) &&
    p.x >= Math.min(a.x, b.x) &&
    p.y <= Math.max(a.y, b.y) &&
    p.y >= Math.min(a.y, b.y)
  );
}

/**
 * Check whether line segments [p1, q1] and [p2, q2] intersect.
 */
export function segmentsIntersect(p1, q1, p2, q2) {
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);

  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  if (o1 === 0 && onSegment(p1, q1, p2)) return true;
  if (o2 === 0 && onSegment(p1, q1, q2)) return true;
  if (o3 === 0 && onSegment(p2, q2, p1)) return true;
  if (o4 === 0 && onSegment(p2, q2, q1)) return true;
  return false;
}

/**
 * Check whether a point lies inside (or on edge of) a convex/simple polygon.
 */
export function isPointInPolygon(point, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersects = (yi > point.y) !== (yj > point.y) &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Check whether an axis-aligned rectangle intersects a polygon (for rotation-aware marquee selection).
 */
export function rectIntersectsPolygon(rect, polygon) {
  if (!rect || !Array.isArray(polygon) || polygon.length === 0) return false;
  const polyAabb = getRectBoundsFromPoints(polygon);
  if (!polyAabb || !rectsIntersect(rect, polyAabb)) return false;

  const rectCorners = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ];

  if (polygon.some((pt) => isPointInRect(pt, rect))) return true;
  if (rectCorners.some((pt) => isPointInPolygon(pt, polygon))) return true;

  for (let i = 0; i < rectCorners.length; i += 1) {
    const a1 = rectCorners[i];
    const a2 = rectCorners[(i + 1) % rectCorners.length];
    for (let j = 0; j < polygon.length; j += 1) {
      const b1 = polygon[j];
      const b2 = polygon[(j + 1) % polygon.length];
      if (segmentsIntersect(a1, a2, b1, b2)) return true;
    }
  }

  return false;
}

/**
 * Check whether an axis-aligned rectangle intersects a line segment.
 */
export function rectIntersectsSegment(rect, start, end) {
  if (!rect || !start || !end) return false;
  if (isPointInRect(start, rect) || isPointInRect(end, rect)) return true;
  const c = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ];
  for (let i = 0; i < 4; i += 1) {
    if (segmentsIntersect(start, end, c[i], c[(i + 1) % 4])) return true;
  }
  return false;
}

/**
 * Clamp a dimension to at least `minSize`.
 */
export function clampMinSize(value, minSize = MIN_NODE_SIZE) {
  const safeMin = Math.max(1, Number.isFinite(minSize) ? minSize : MIN_NODE_SIZE);
  if (!Number.isFinite(value)) return safeMin;
  return Math.max(safeMin, value);
}

/**
 * Compute resized local rectangle for one of the 8 handles (`nw|n|ne|e|se|s|sw|w`)
 * while mathematically pinning the opposite edge/corner anchor.
 *
 * @param {{ x: number, y: number, width: number, height: number }} startRect
 * @param {'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'} handle
 * @param {number} dx - local delta X
 * @param {number} dy - local delta Y
 * @param {number} [minSize=MIN_NODE_SIZE]
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function computeResizedLocalRect(startRect, handle, dx, dy, minSize = MIN_NODE_SIZE) {
  const safeMin = Math.max(1, Number.isFinite(minSize) ? minSize : MIN_NODE_SIZE);
  let left = startRect.x;
  let right = startRect.x + startRect.width;
  let top = startRect.y;
  let bottom = startRect.y + startRect.height;

  const movesWest = handle.includes('w');
  const movesEast = handle.includes('e');
  const movesNorth = handle.includes('n');
  const movesSouth = handle.includes('s');

  if (movesWest) {
    left = Math.min(startRect.x + dx, right - safeMin);
  }
  if (movesEast) {
    right = Math.max(startRect.x + startRect.width + dx, left + safeMin);
  }
  if (movesNorth) {
    top = Math.min(startRect.y + dy, bottom - safeMin);
  }
  if (movesSouth) {
    bottom = Math.max(startRect.y + startRect.height + dy, top + safeMin);
  }

  return {
    x: left,
    y: top,
    width: Math.max(safeMin, right - left),
    height: Math.max(safeMin, bottom - top),
  };
}
