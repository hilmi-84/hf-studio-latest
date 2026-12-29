import { ANCHOR_POINT_TYPES, FILL_RULES } from './constants.js';

const POINT_TYPE_SET = new Set(Object.values(ANCHOR_POINT_TYPES));
const FILL_RULE_SET = new Set(Object.values(FILL_RULES));

function roundNum(value, precision = 3) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** precision;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function isFinitePoint(pt) {
  return Boolean(
    pt
    && typeof pt === 'object'
    && typeof pt.x === 'number'
    && Number.isFinite(pt.x)
    && typeof pt.y === 'number'
    && Number.isFinite(pt.y),
  );
}

function clonePoint(pt) {
  return { x: roundNum(Number(pt.x)), y: roundNum(Number(pt.y)) };
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

function rotatePoint(pt, center, angleDeg) {
  if (!angleDeg || !Number.isFinite(angleDeg)) {
    return { x: pt.x, y: pt.y };
  }
  const rad = degToRad(angleDeg);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - center.x;
  const dy = pt.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

/**
 * Create a normalized vector anchor segment.
 * `handleIn` and `handleOut` are stored as absolute coordinates in the same space as `(x, y)`
 * (local node coordinates when stored inside `node.vectorPath`, document coordinates during drafting).
 */
export function createAnchorSegment({
  x = 0,
  y = 0,
  handleIn = null,
  handleOut = null,
  pointType = ANCHOR_POINT_TYPES.CORNER,
} = {}) {
  const safeType = POINT_TYPE_SET.has(String(pointType || '').toUpperCase())
    ? String(pointType).toUpperCase()
    : ANCHOR_POINT_TYPES.CORNER;
  return {
    x: roundNum(Number(x)),
    y: roundNum(Number(y)),
    handleIn: isFinitePoint(handleIn) ? clonePoint(handleIn) : null,
    handleOut: isFinitePoint(handleOut) ? clonePoint(handleOut) : null,
    pointType: safeType,
  };
}

export function hasCurveHandle(seg, key) {
  const h = seg?.[key];
  if (!isFinitePoint(h)) return false;
  return Math.hypot(h.x - seg.x, h.y - seg.y) > 0.01;
}

export function cloneVectorPath(vectorPath) {
  if (!vectorPath || typeof vectorPath !== 'object') return null;
  const contours = Array.isArray(vectorPath.contours)
    ? vectorPath.contours.map((c) => ({
        closed: Boolean(c?.closed),
        segments: Array.isArray(c?.segments)
          ? c.segments.map((s) => createAnchorSegment(s))
          : [],
      }))
    : [];
  const fillRule = FILL_RULE_SET.has(vectorPath.fillRule)
    ? vectorPath.fillRule
    : FILL_RULES.NONZERO;
  return { contours, fillRule };
}

/**
 * Validate a serializable vectorPath structure strictly.
 * Rejects malformed contours, non-finite coords, or invalid handle/point types.
 */
export function validateVectorPath(vectorPath) {
  const errors = [];
  if (!vectorPath || typeof vectorPath !== 'object' || Array.isArray(vectorPath)) {
    return { valid: false, errors: ['vectorPath must be a plain object.'] };
  }
  if (vectorPath.fillRule !== undefined && !FILL_RULE_SET.has(vectorPath.fillRule)) {
    errors.push(`Invalid vectorPath fillRule "${String(vectorPath.fillRule)}".`);
  }
  if (!Array.isArray(vectorPath.contours) || vectorPath.contours.length === 0) {
    errors.push('vectorPath must contain at least one contour.');
    return { valid: false, errors };
  }

  for (let ci = 0; ci < vectorPath.contours.length; ci += 1) {
    const contour = vectorPath.contours[ci];
    if (!contour || typeof contour !== 'object' || Array.isArray(contour)) {
      errors.push(`vectorPath.contours[${ci}] must be an object.`);
      continue;
    }
    if (typeof contour.closed !== 'boolean') {
      errors.push(`vectorPath.contours[${ci}].closed must be a boolean.`);
    }
    if (!Array.isArray(contour.segments) || contour.segments.length < 2) {
      errors.push(`vectorPath.contours[${ci}] must contain at least 2 anchor segments.`);
      continue;
    }
    if (contour.closed && contour.segments.length < 3) {
      errors.push(`Closed contour ${ci} must contain at least 3 anchor segments.`);
    }
    for (let si = 0; si < contour.segments.length; si += 1) {
      const seg = contour.segments[si];
      if (!isFinitePoint(seg)) {
        errors.push(`Contour ${ci} segment ${si} must have finite x and y numbers.`);
        continue;
      }
      if (seg.handleIn !== null && seg.handleIn !== undefined && !isFinitePoint(seg.handleIn)) {
        errors.push(`Contour ${ci} segment ${si} handleIn must be null or a finite {x, y} point.`);
      }
      if (seg.handleOut !== null && seg.handleOut !== undefined && !isFinitePoint(seg.handleOut)) {
        errors.push(`Contour ${ci} segment ${si} handleOut must be null or a finite {x, y} point.`);
      }
      if (seg.pointType !== undefined && !POINT_TYPE_SET.has(seg.pointType)) {
        errors.push(`Contour ${ci} segment ${si} has invalid pointType "${String(seg.pointType)}".`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function normalizeVectorPath(vectorPath) {
  const cloned = cloneVectorPath(vectorPath);
  if (!cloned) {
    return { contours: [], fillRule: FILL_RULES.NONZERO };
  }
  return cloned;
}

/**
 * Evaluate a cubic Bézier curve at parameter t in [0, 1].
 */
export function evaluateCubicBezier(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const mt3 = mt2 * mt;
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: mt3 * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t3 * p3.x,
    y: mt3 * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t3 * p3.y,
  };
}

/**
 * Subdivide a single contour edge `(segA -> segB)` into polyline points (excluding `segA`, including `segB`).
 */
export function sampleContourEdge(segA, segB, steps = 16) {
  const c1 = hasCurveHandle(segA, 'handleOut') ? segA.handleOut : segA;
  const c2 = hasCurveHandle(segB, 'handleIn') ? segB.handleIn : segB;
  const isStraight = c1 === segA && c2 === segB;
  if (isStraight) {
    return [{ x: segB.x, y: segB.y }];
  }
  const safeSteps = Math.max(4, Math.min(64, Math.round(steps)));
  const pts = [];
  for (let i = 1; i <= safeSteps; i += 1) {
    pts.push(evaluateCubicBezier(segA, c1, c2, segB, i / safeSteps));
  }
  return pts;
}

/**
 * Flatten a single contour into a dense polygon point list.
 */
export function flattenContourToPolygon(contour, curveSteps = 16) {
  const segs = Array.isArray(contour?.segments) ? contour.segments : [];
  if (segs.length === 0) return [];
  const points = [{ x: segs[0].x, y: segs[0].y }];
  const edgeCount = contour.closed ? segs.length : segs.length - 1;
  for (let i = 0; i < edgeCount; i += 1) {
    const a = segs[i];
    const b = segs[(i + 1) % segs.length];
    const edgePts = sampleContourEdge(a, b, curveSteps);
    if (contour.closed && i === edgeCount - 1) {
      // Drop duplicated closing point
      for (let j = 0; j < edgePts.length - 1; j += 1) {
        points.push(edgePts[j]);
      }
    } else {
      for (const pt of edgePts) {
        points.push(pt);
      }
    }
  }
  return points;
}

/**
 * Compute tight axis-aligned bounding box of a vectorPath (including sampled Bézier curves).
 */
export function computeVectorPathBounds(vectorPath, curveSteps = 20) {
  const contours = Array.isArray(vectorPath?.contours) ? vectorPath.contours : [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const contour of contours) {
    const segs = Array.isArray(contour?.segments) ? contour.segments : [];
    if (segs.length === 0) continue;
    for (const seg of segs) {
      if (!isFinitePoint(seg)) continue;
      minX = Math.min(minX, seg.x);
      minY = Math.min(minY, seg.y);
      maxX = Math.max(maxX, seg.x);
      maxY = Math.max(maxY, seg.y);
    }
    const edgeCount = contour.closed ? segs.length : Math.max(0, segs.length - 1);
    for (let i = 0; i < edgeCount; i += 1) {
      const a = segs[i];
      const b = segs[(i + 1) % segs.length];
      if (!hasCurveHandle(a, 'handleOut') && !hasCurveHandle(b, 'handleIn')) continue;
      const pts = sampleContourEdge(a, b, curveSteps);
      for (const pt of pts) {
        minX = Math.min(minX, pt.x);
        minY = Math.min(minY, pt.y);
        maxX = Math.max(maxX, pt.x);
        maxY = Math.max(maxY, pt.y);
      }
    }
  }

  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return {
    x: roundNum(minX),
    y: roundNum(minY),
    width: roundNum(Math.max(0, maxX - minX)),
    height: roundNum(Math.max(0, maxY - minY)),
  };
}

/**
 * Translate every anchor & handle in a vectorPath by `(dx, dy)`.
 */
export function translateVectorPath(vectorPath, dx, dy) {
  const cloned = cloneVectorPath(vectorPath);
  if (!cloned) return null;
  for (const contour of cloned.contours) {
    for (const seg of contour.segments) {
      seg.x = roundNum(seg.x + dx);
      seg.y = roundNum(seg.y + dy);
      if (seg.handleIn) {
        seg.handleIn.x = roundNum(seg.handleIn.x + dx);
        seg.handleIn.y = roundNum(seg.handleIn.y + dy);
      }
      if (seg.handleOut) {
        seg.handleOut.x = roundNum(seg.handleOut.x + dx);
        seg.handleOut.y = roundNum(seg.handleOut.y + dy);
      }
    }
  }
  return cloned;
}

/**
 * Scale every anchor & handle in a vectorPath by `(scaleX, scaleY)` around local origin `(0, 0)`.
 */
export function scaleVectorPath(vectorPath, scaleX, scaleY) {
  const cloned = cloneVectorPath(vectorPath);
  if (!cloned) return null;
  const sx = Number.isFinite(scaleX) && scaleX >= 0 ? scaleX : 1;
  const sy = Number.isFinite(scaleY) && scaleY >= 0 ? scaleY : 1;
  for (const contour of cloned.contours) {
    for (const seg of contour.segments) {
      seg.x = roundNum(seg.x * sx);
      seg.y = roundNum(seg.y * sy);
      if (seg.handleIn) {
        seg.handleIn.x = roundNum(seg.handleIn.x * sx);
        seg.handleIn.y = roundNum(seg.handleIn.y * sy);
      }
      if (seg.handleOut) {
        seg.handleOut.x = roundNum(seg.handleOut.x * sx);
        seg.handleOut.y = roundNum(seg.handleOut.y * sy);
      }
    }
  }
  return cloned;
}

/**
 * Scale a local vectorPath from `prevSize` to `nextSize` safely (preserving zero-width/height lines).
 */
export function scaleVectorPathToSize(vectorPath, prevSize, nextSize) {
  if (!vectorPath) return null;
  const prevW = Number(prevSize?.width ?? 0);
  const prevH = Number(prevSize?.height ?? 0);
  const nextW = Math.max(0, Number(nextSize?.width ?? 0));
  const nextH = Math.max(0, Number(nextSize?.height ?? 0));
  const sx = prevW > 0.0001 ? nextW / prevW : 1;
  const sy = prevH > 0.0001 ? nextH / prevH : 1;
  return scaleVectorPath(vectorPath, sx, sy);
}

/**
 * Re-normalize a world-space vectorPath (or shifted local vectorPath) into local node bounds.
 * Returns `{ position: { x, y }, size: { width, height }, vectorPath }`.
 */
export function normalizeVectorNodeGeometry(worldOrLocalPath, originOffset = { x: 0, y: 0 }) {
  const bounds = computeVectorPathBounds(worldOrLocalPath);
  const localPath = translateVectorPath(worldOrLocalPath, -bounds.x, -bounds.y);
  return {
    position: {
      x: roundNum((originOffset.x || 0) + bounds.x),
      y: roundNum((originOffset.y || 0) + bounds.y),
    },
    size: {
      width: roundNum(Math.max(0, bounds.width)),
      height: roundNum(Math.max(0, bounds.height)),
    },
    vectorPath: localPath,
  };
}

/**
 * Return SVG path `d` string from a vectorPath (optionally shifted by `(offsetX, offsetY)`).
 */
export function toSvgPathData(vectorPath, offsetX = 0, offsetY = 0) {
  const contours = Array.isArray(vectorPath?.contours) ? vectorPath.contours : [];
  const parts = [];
  for (const contour of contours) {
    const segs = Array.isArray(contour?.segments) ? contour.segments : [];
    if (segs.length === 0) continue;
    const first = segs[0];
    parts.push(`M ${roundNum(first.x + offsetX)} ${roundNum(first.y + offsetY)}`);
    const edgeCount = contour.closed ? segs.length : segs.length - 1;
    for (let i = 0; i < edgeCount; i += 1) {
      const a = segs[i];
      const b = segs[(i + 1) % segs.length];
      const hasOut = hasCurveHandle(a, 'handleOut');
      const hasIn = hasCurveHandle(b, 'handleIn');
      if (hasOut || hasIn) {
        const c1 = hasOut ? a.handleOut : a;
        const c2 = hasIn ? b.handleIn : b;
        parts.push(
          `C ${roundNum(c1.x + offsetX)} ${roundNum(c1.y + offsetY)} ${roundNum(c2.x + offsetX)} ${roundNum(c2.y + offsetY)} ${roundNum(b.x + offsetX)} ${roundNum(b.y + offsetY)}`,
        );
      } else if (!(contour.closed && i === edgeCount - 1)) {
        parts.push(`L ${roundNum(b.x + offsetX)} ${roundNum(b.y + offsetY)}`);
      }
    }
    if (contour.closed) {
      parts.push('Z');
    }
  }
  return parts.join(' ');
}

/**
 * Trace a vectorPath onto a Canvas 2D context at `(offsetX, offsetY)`.
 * Calls `ctx.beginPath()` first and leaves path ready for `fill(fillRule)`, `stroke()`, or `clip(fillRule)`.
 */
export function traceVectorPathOnCanvas(ctx, vectorPath, offsetX = 0, offsetY = 0) {
  if (!ctx || typeof ctx.beginPath !== 'function') return;
  const contours = Array.isArray(vectorPath?.contours) ? vectorPath.contours : [];
  ctx.beginPath();
  for (const contour of contours) {
    const segs = Array.isArray(contour?.segments) ? contour.segments : [];
    if (segs.length === 0) continue;
    ctx.moveTo(segs[0].x + offsetX, segs[0].y + offsetY);
    const edgeCount = contour.closed ? segs.length : segs.length - 1;
    for (let i = 0; i < edgeCount; i += 1) {
      const a = segs[i];
      const b = segs[(i + 1) % segs.length];
      const hasOut = hasCurveHandle(a, 'handleOut');
      const hasIn = hasCurveHandle(b, 'handleIn');
      if (hasOut || hasIn) {
        const c1 = hasOut ? a.handleOut : a;
        const c2 = hasIn ? b.handleIn : b;
        ctx.bezierCurveTo(
          c1.x + offsetX,
          c1.y + offsetY,
          c2.x + offsetX,
          c2.y + offsetY,
          b.x + offsetX,
          b.y + offsetY,
        );
      } else if (!(contour.closed && i === edgeCount - 1)) {
        ctx.lineTo(b.x + offsetX, b.y + offsetY);
      }
    }
    if (contour.closed && typeof ctx.closePath === 'function') {
      ctx.closePath();
    }
  }
}

/**
 * Point-in-polygon test using either `evenodd` or `nonzero` winding rule across multiple contours.
 */
export function isPointInPolygons(point, polygons, fillRule = FILL_RULES.NONZERO) {
  if (!Array.isArray(polygons) || polygons.length === 0) return false;
  if (fillRule === FILL_RULES.EVENODD) {
    let crossings = 0;
    for (const poly of polygons) {
      if (!Array.isArray(poly) || poly.length < 3) continue;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
        const xi = poly[i].x;
        const yi = poly[i].y;
        const xj = poly[j].x;
        const yj = poly[j].y;
        const crosses = (yi > point.y) !== (yj > point.y)
          && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
        if (crosses) crossings += 1;
      }
    }
    return crossings % 2 === 1;
  }

  // nonzero winding number
  let winding = 0;
  const isLeft = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (px - ax) * (by - ay);
  for (const poly of polygons) {
    if (!Array.isArray(poly) || poly.length < 3) continue;
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (a.y <= point.y) {
        if (b.y > point.y && isLeft(a.x, a.y, b.x, b.y, point.x, point.y) > 0) {
          winding += 1;
        }
      } else if (b.y <= point.y && isLeft(a.x, a.y, b.x, b.y, point.x, point.y) < 0) {
        winding -= 1;
      }
    }
  }
  return winding !== 0;
}

export function distancePointToSegment(point, a, b) {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * vx + (point.y - a.y) * vy) / lenSq));
  return Math.hypot(point.x - (a.x + t * vx), point.y - (a.y + t * vy));
}

export function distancePointToContourEdge(point, segA, segB, steps = 20) {
  const c1 = hasCurveHandle(segA, 'handleOut') ? segA.handleOut : segA;
  const c2 = hasCurveHandle(segB, 'handleIn') ? segB.handleIn : segB;
  if (c1 === segA && c2 === segB) {
    return distancePointToSegment(point, segA, segB);
  }
  let minDist = Infinity;
  let prev = segA;
  const samples = sampleContourEdge(segA, segB, steps);
  for (const pt of samples) {
    const d = distancePointToSegment(point, prev, pt);
    if (d < minDist) minDist = d;
    prev = pt;
  }
  return minDist;
}

/**
 * Hit-test a local-space point against a vectorPath (supports closed fills & open/closed strokes).
 */
export function hitTestVectorPath(localPoint, vectorPath, { tolerance = 6, hasVisibleFill = true } = {}) {
  const contours = Array.isArray(vectorPath?.contours) ? vectorPath.contours : [];
  if (contours.length === 0) return false;

  const closedPolys = [];
  for (const contour of contours) {
    const segs = Array.isArray(contour?.segments) ? contour.segments : [];
    if (segs.length < 2) continue;
    const edgeCount = contour.closed ? segs.length : segs.length - 1;
    for (let i = 0; i < edgeCount; i += 1) {
      if (distancePointToContourEdge(localPoint, segs[i], segs[(i + 1) % segs.length]) <= tolerance) {
        return true;
      }
    }
    if (contour.closed && segs.length >= 3) {
      closedPolys.push(flattenContourToPolygon(contour, 16));
    }
  }

  if (hasVisibleFill && closedPolys.length > 0) {
    return isPointInPolygons(localPoint, closedPolys, vectorPath.fillRule || FILL_RULES.NONZERO);
  }
  return false;
}

/**
 * Check whether a vectorPath has at least one closed contour with >= 3 anchors.
 */
export function isClosedVectorPath(vectorPath) {
  return Boolean(
    vectorPath
    && Array.isArray(vectorPath.contours)
    && vectorPath.contours.some((c) => c?.closed && Array.isArray(c.segments) && c.segments.length >= 3),
  );
}

/**
 * Anchor & Handle editing helpers (immutable — return a cloned updated vectorPath).
 */
export function moveVectorAnchor(vectorPath, contourIndex, segmentIndex, nextPos) {
  const next = cloneVectorPath(vectorPath);
  const seg = next?.contours?.[contourIndex]?.segments?.[segmentIndex];
  if (!seg || !isFinitePoint(nextPos)) return null;
  const dx = nextPos.x - seg.x;
  const dy = nextPos.y - seg.y;
  seg.x = roundNum(nextPos.x);
  seg.y = roundNum(nextPos.y);
  if (seg.handleIn) {
    seg.handleIn.x = roundNum(seg.handleIn.x + dx);
    seg.handleIn.y = roundNum(seg.handleIn.y + dy);
  }
  if (seg.handleOut) {
    seg.handleOut.x = roundNum(seg.handleOut.x + dx);
    seg.handleOut.y = roundNum(seg.handleOut.y + dy);
  }
  return next;
}

export function moveVectorHandle(vectorPath, contourIndex, segmentIndex, handleKey, nextPos, { breakMirror = false } = {}) {
  if (handleKey !== 'handleIn' && handleKey !== 'handleOut') return null;
  const next = cloneVectorPath(vectorPath);
  const seg = next?.contours?.[contourIndex]?.segments?.[segmentIndex];
  if (!seg || !isFinitePoint(nextPos)) return null;

  seg[handleKey] = clonePoint(nextPos);
  const otherKey = handleKey === 'handleIn' ? 'handleOut' : 'handleIn';
  const vx = nextPos.x - seg.x;
  const vy = nextPos.y - seg.y;
  const len = Math.hypot(vx, vy);

  if (!breakMirror && seg[otherKey] && len > 0.001) {
    if (seg.pointType === ANCHOR_POINT_TYPES.SYMMETRIC) {
      seg[otherKey] = { x: roundNum(seg.x - vx), y: roundNum(seg.y - vy) };
    } else if (seg.pointType === ANCHOR_POINT_TYPES.SMOOTH) {
      const otherLen = Math.hypot(seg[otherKey].x - seg.x, seg[otherKey].y - seg.y);
      const scale = otherLen / len;
      seg[otherKey] = { x: roundNum(seg.x - vx * scale), y: roundNum(seg.y - vy * scale) };
    }
  } else if (breakMirror) {
    seg.pointType = ANCHOR_POINT_TYPES.CORNER;
  }

  return next;
}

export function setVectorAnchorType(vectorPath, contourIndex, segmentIndex, pointType) {
  const safeType = String(pointType || '').toUpperCase();
  if (!POINT_TYPE_SET.has(safeType)) return null;
  const next = cloneVectorPath(vectorPath);
  const contour = next?.contours?.[contourIndex];
  const seg = contour?.segments?.[segmentIndex];
  if (!seg) return null;

  seg.pointType = safeType;
  if (safeType === ANCHOR_POINT_TYPES.CORNER) {
    // Keep existing handles independent or clear if requested via separate op
    return next;
  }

  // Smooth/Symmetric: synthesize missing opposing handles along tangent between prev and next anchors
  const segs = contour.segments;
  const prevSeg = segs[(segmentIndex - 1 + segs.length) % segs.length];
  const nextSeg = segs[(segmentIndex + 1) % segs.length];
  const tx = (nextSeg && prevSeg) ? (nextSeg.x - prevSeg.x) : 40;
  const ty = (nextSeg && prevSeg) ? (nextSeg.y - prevSeg.y) : 0;
  const tLen = Math.hypot(tx, ty) || 1;
  const ux = tx / tLen;
  const uy = ty / tLen;

  const existingIn = seg.handleIn ? Math.hypot(seg.handleIn.x - seg.x, seg.handleIn.y - seg.y) : 0;
  const existingOut = seg.handleOut ? Math.hypot(seg.handleOut.x - seg.x, seg.handleOut.y - seg.y) : 0;
  const defaultLen = Math.max(16, Math.min(60, tLen * 0.2));

  if (safeType === ANCHOR_POINT_TYPES.SYMMETRIC) {
    const symLen = Math.max(existingIn, existingOut) || defaultLen;
    seg.handleIn = { x: roundNum(seg.x - ux * symLen), y: roundNum(seg.y - uy * symLen) };
    seg.handleOut = { x: roundNum(seg.x + ux * symLen), y: roundNum(seg.y + uy * symLen) };
  } else {
    const inLen = existingIn || defaultLen;
    const outLen = existingOut || defaultLen;
    seg.handleIn = { x: roundNum(seg.x - ux * inLen), y: roundNum(seg.y - uy * inLen) };
    seg.handleOut = { x: roundNum(seg.x + ux * outLen), y: roundNum(seg.y + uy * outLen) };
  }

  return next;
}

export function deleteVectorAnchor(vectorPath, contourIndex, segmentIndex) {
  const next = cloneVectorPath(vectorPath);
  const contour = next?.contours?.[contourIndex];
  if (!contour || !Array.isArray(contour.segments)) return null;
  if (segmentIndex < 0 || segmentIndex >= contour.segments.length) return null;
  const minCount = contour.closed ? 3 : 2;
  if (contour.segments.length <= minCount) return null;
  contour.segments.splice(segmentIndex, 1);
  return next;
}

export function insertVectorAnchorOnEdge(vectorPath, contourIndex, edgeIndex, t = 0.5) {
  const next = cloneVectorPath(vectorPath);
  const contour = next?.contours?.[contourIndex];
  if (!contour || !Array.isArray(contour.segments)) return null;
  const segs = contour.segments;
  const maxEdge = contour.closed ? segs.length : segs.length - 1;
  if (edgeIndex < 0 || edgeIndex >= maxEdge) return null;

  const u = Math.max(0.05, Math.min(0.95, Number.isFinite(t) ? t : 0.5));
  const a = segs[edgeIndex];
  const b = segs[(edgeIndex + 1) % segs.length];
  const hasOut = hasCurveHandle(a, 'handleOut');
  const hasIn = hasCurveHandle(b, 'handleIn');

  if (!hasOut && !hasIn) {
    const inserted = createAnchorSegment({
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
      pointType: ANCHOR_POINT_TYPES.CORNER,
    });
    segs.splice(edgeIndex + 1, 0, inserted);
    return next;
  }

  // De Casteljau split so inserting a point never distorts the curve!
  const lerp = (p, q) => ({ x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u });
  const c1 = hasOut ? a.handleOut : a;
  const c2 = hasIn ? b.handleIn : b;
  const p01 = lerp(a, c1);
  const p12 = lerp(c1, c2);
  const p23 = lerp(c2, b);
  const p012 = lerp(p01, p12);
  const p123 = lerp(p12, p23);
  const mid = lerp(p012, p123);

  a.handleOut = clonePoint(p01);
  b.handleIn = clonePoint(p23);
  const inserted = createAnchorSegment({
    x: mid.x,
    y: mid.y,
    handleIn: p012,
    handleOut: p123,
    pointType: ANCHOR_POINT_TYPES.SMOOTH,
  });
  segs.splice(edgeIndex + 1, 0, inserted);
  return next;
}

export function toggleContourClosed(vectorPath, contourIndex = 0) {
  const next = cloneVectorPath(vectorPath);
  const contour = next?.contours?.[contourIndex];
  if (!contour || !Array.isArray(contour.segments)) return null;
  if (!contour.closed && contour.segments.length < 3) return null;
  contour.closed = !contour.closed;
  return next;
}

/**
 * Convert a supported closed Document Engine node (`RECTANGLE`, `ELLIPSE`, `VECTOR`)
 * into world-space polygon contours suitable for Boolean operations & clipping checks.
 */
export function nodeToWorldPolygons(node, { curveSteps = 20 } = {}) {
  if (!node || typeof node !== 'object') return null;
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const rotation = Number(node.rotation ?? 0);
  const center = { x: x + w / 2, y: y + h / 2 };

  const toWorld = (pt) => rotatePoint(pt, center, rotation);

  if (node.type === 'RECTANGLE') {
    if (w <= 0 || h <= 0) return null;
    const rawR = Number(node.metadata?.cornerRadius ?? 0);
    const r = Math.max(0, Math.min(rawR, w / 2, h / 2));
    if (r <= 0.01) {
      return {
        fillRule: FILL_RULES.EVENODD,
        polygons: [[
          toWorld({ x, y }),
          toWorld({ x: x + w, y }),
          toWorld({ x: x + w, y: y + h }),
          toWorld({ x, y: y + h }),
        ]],
      };
    }
    const arcSteps = Math.max(4, Math.round(curveSteps / 4));
    const poly = [];
    const corners = [
      { cx: x + w - r, cy: y + r, start: -Math.PI / 2, end: 0 },
      { cx: x + w - r, cy: y + h - r, start: 0, end: Math.PI / 2 },
      { cx: x + r, cy: y + h - r, start: Math.PI / 2, end: Math.PI },
      { cx: x + r, cy: y + r, start: Math.PI, end: (Math.PI * 3) / 2 },
    ];
    for (const c of corners) {
      for (let i = 0; i <= arcSteps; i += 1) {
        const a = c.start + ((c.end - c.start) * i) / arcSteps;
        poly.push(toWorld({ x: c.cx + Math.cos(a) * r, y: c.cy + Math.sin(a) * r }));
      }
    }
    return { fillRule: FILL_RULES.EVENODD, polygons: [poly] };
  }

  if (node.type === 'ELLIPSE') {
    if (w <= 0 || h <= 0) return null;
    const rx = w / 2;
    const ry = h / 2;
    const steps = Math.max(24, Math.min(72, Math.round(curveSteps * 2)));
    const poly = [];
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      poly.push(toWorld({ x: center.x + Math.cos(a) * rx, y: center.y + Math.sin(a) * ry }));
    }
    return { fillRule: FILL_RULES.EVENODD, polygons: [poly] };
  }

  if (node.type === 'VECTOR') {
    if (!isClosedVectorPath(node.vectorPath)) return null;
    const polygons = [];
    for (const contour of node.vectorPath.contours) {
      if (!contour?.closed || !Array.isArray(contour.segments) || contour.segments.length < 3) continue;
      const localPoly = flattenContourToPolygon(contour, curveSteps);
      if (localPoly.length < 3) continue;
      polygons.push(localPoly.map((pt) => toWorld({ x: x + pt.x, y: y + pt.y })));
    }
    if (polygons.length === 0) return null;
    return {
      fillRule: node.vectorPath.fillRule || FILL_RULES.NONZERO,
      polygons,
    };
  }

  return null;
}

/**
 * Convert a rectangle/ellipse/vector node into a local-space closed vectorPath representation.
 */
export function convertNodeToLocalVectorPath(node) {
  if (!node) return null;
  if (node.type === 'VECTOR') {
    return cloneVectorPath(node.vectorPath);
  }
  const world = nodeToWorldPolygons(node, { curveSteps: 16 });
  if (!world || world.polygons.length === 0) return null;
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const contours = world.polygons.map((poly) => ({
    closed: true,
    segments: poly.map((pt) => createAnchorSegment({ x: pt.x - x, y: pt.y - y, pointType: ANCHOR_POINT_TYPES.CORNER })),
  }));
  return { contours, fillRule: world.fillRule || FILL_RULES.EVENODD };
}
