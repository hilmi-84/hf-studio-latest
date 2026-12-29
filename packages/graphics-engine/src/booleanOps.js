import {
  ANCHOR_POINT_TYPES,
  BOOLEAN_ELIGIBLE_NODE_TYPES,
  BOOLEAN_OPERATIONS,
  FILL_RULES,
} from './constants.js';
import {
  createAnchorSegment,
  isPointInPolygons,
  nodeToWorldPolygons,
  normalizeVectorNodeGeometry,
} from './vectorPath.js';

const EPS = 1e-6;
const MERGE_EPS = 1e-4;
const ELIGIBLE_SET = new Set(BOOLEAN_ELIGIBLE_NODE_TYPES);
const OP_SET = new Set(Object.values(BOOLEAN_OPERATIONS));

function roundCoord(v, p = 3) {
  const f = 10 ** p;
  const r = Math.round(v * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

function pointsClose(a, b, tol = MERGE_EPS) {
  return Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;
}

function polygonArea(poly) {
  let area = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

function cleanPolygon(poly) {
  if (!Array.isArray(poly) || poly.length < 3) return [];
  const out = [];
  for (const pt of poly) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (out.length === 0 || !pointsClose(out[out.length - 1], pt, MERGE_EPS)) {
      out.push({ x: pt.x, y: pt.y });
    }
  }
  if (out.length > 1 && pointsClose(out[0], out[out.length - 1], MERGE_EPS)) {
    out.pop();
  }
  return out.length >= 3 && Math.abs(polygonArea(out)) > EPS ? out : [];
}

function simplifyCollinear(poly) {
  if (poly.length <= 3) return poly;
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i += 1) {
    const prev = poly[(i - 1 + n) % n];
    const curr = poly[i];
    const next = poly[(i + 1) % n];
    const vx1 = curr.x - prev.x;
    const vy1 = curr.y - prev.y;
    const vx2 = next.x - curr.x;
    const vy2 = next.y - curr.y;
    const len1 = Math.hypot(vx1, vy1);
    const len2 = Math.hypot(vx2, vy2);
    if (len1 < MERGE_EPS || len2 < MERGE_EPS) continue;
    const cross = Math.abs(vx1 * vy2 - vy1 * vx2) / (len1 * len2);
    const dot = (vx1 * vx2 + vy1 * vy2) / (len1 * len2);
    if (cross < 1e-4 && dot > 0) continue;
    out.push(curr);
  }
  return out.length >= 3 ? out : poly;
}

/**
 * Compute intersection parameter(s) along segment (a->b) with segment (c->d).
 * Returns array of parameter objects `{ t, u }` in `[0, 1]`.
 */
function segmentIntersectionParams(a, b, c, d) {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;

  const hits = [];
  if (Math.abs(denom) > 1e-9) {
    const qpx = c.x - a.x;
    const qpy = c.y - a.y;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * ry - qpy * rx) / denom;
    if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS) {
      hits.push({ t: Math.max(0, Math.min(1, t)), u: Math.max(0, Math.min(1, u)) });
    }
    return hits;
  }

  // Parallel / collinear overlap handling
  const lenRSq = rx * rx + ry * ry;
  if (lenRSq < EPS) return hits;
  const cross = Math.abs((c.x - a.x) * ry - (c.y - a.y) * rx) / Math.sqrt(lenRSq);
  if (cross > MERGE_EPS) return hits;

  const projectOnAB = (p) => ((p.x - a.x) * rx + (p.y - a.y) * ry) / lenRSq;
  const tc = projectOnAB(c);
  const td = projectOnAB(d);
  if (tc > EPS && tc < 1 - EPS) hits.push({ t: tc, u: 0 });
  if (td > EPS && td < 1 - EPS) hits.push({ t: td, u: 1 });

  const lenSSq = sx * sx + sy * sy;
  if (lenSSq >= EPS) {
    const projectOnCD = (p) => ((p.x - c.x) * sx + (p.y - c.y) * sy) / lenSSq;
    const ua = projectOnCD(a);
    const ub = projectOnCD(b);
    if (ua > EPS && ua < 1 - EPS) hits.push({ t: 0, u: ua });
    if (ub > EPS && ub < 1 - EPS) hits.push({ t: 1, u: ub });
  }
  return hits;
}

function pointKey(pt) {
  return `${Math.round(pt.x / MERGE_EPS)}:${Math.round(pt.y / MERGE_EPS)}`;
}

function evaluateBooleanMembership(operation, flags) {
  switch (operation) {
    case BOOLEAN_OPERATIONS.UNION:
      return flags.some(Boolean);
    case BOOLEAN_OPERATIONS.SUBTRACT:
      return Boolean(flags[0]) && !flags.slice(1).some(Boolean);
    case BOOLEAN_OPERATIONS.INTERSECT:
      return flags.every(Boolean);
    case BOOLEAN_OPERATIONS.EXCLUDE: {
      let count = 0;
      for (const f of flags) if (f) count += 1;
      return count % 2 === 1;
    }
    default:
      return false;
  }
}

/**
 * Validate whether a list of nodes can participate in a Boolean operation.
 */
export function validateBooleanInputs(nodes, operation = BOOLEAN_OPERATIONS.UNION) {
  const op = String(operation || '').toUpperCase();
  if (!OP_SET.has(op)) {
    return { valid: false, error: `Unsupported boolean operation "${String(operation)}".`, shapes: [] };
  }
  if (!Array.isArray(nodes) || nodes.length < 2) {
    return { valid: false, error: 'Select at least 2 closed shapes or paths to run a boolean operation.', shapes: [] };
  }

  const shapes = [];
  for (const node of nodes) {
    if (!node || !ELIGIBLE_SET.has(node.type)) {
      return {
        valid: false,
        error: `Unsupported layer type "${node?.type || 'UNKNOWN'}". Boolean operations require Rectangle, Ellipse, or closed Vector paths.`,
        shapes: [],
      };
    }
    const shape = nodeToWorldPolygons(node, { curveSteps: 20 });
    if (!shape || shape.polygons.length === 0) {
      return {
        valid: false,
        error: `"${node.name || node.id}" must be a closed shape or path with non-zero area.`,
        shapes: [],
      };
    }
    const cleaned = shape.polygons.map(cleanPolygon).filter((p) => p.length >= 3);
    if (cleaned.length === 0) {
      return {
        valid: false,
        error: `"${node.name || node.id}" has degenerate geometry and cannot be used in a boolean operation.`,
        shapes: [],
      };
    }
    shapes.push({ fillRule: shape.fillRule, polygons: cleaned, node });
  }

  return { valid: true, error: null, operation: op, shapes };
}

/**
 * Compute real 2D polygon boolean geometry from 2+ closed HF Fig nodes.
 * Uses planar edge splitting + exact side-membership evaluation + loop stitching,
 * supporting arbitrary concave shapes, rotations, multiple contours, and interior holes.
 * Never mutates the input nodes.
 */
export function computeBooleanOperation(nodes, operation) {
  const check = validateBooleanInputs(nodes, operation);
  if (!check.valid) {
    return { valid: false, error: check.error };
  }

  const op = check.operation;
  const shapes = check.shapes;

  // 1. Collect all source segments
  const rawSegments = [];
  for (let si = 0; si < shapes.length; si += 1) {
    for (const poly of shapes[si].polygons) {
      for (let i = 0; i < poly.length; i += 1) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        if (!pointsClose(a, b, MERGE_EPS)) {
          rawSegments.push({ a, b, shapeIndex: si });
        }
      }
    }
  }

  // 2. Split every segment at all intersections with every other segment
  const splitParams = rawSegments.map(() => [0, 1]);
  for (let i = 0; i < rawSegments.length; i += 1) {
    const s1 = rawSegments[i];
    for (let j = i + 1; j < rawSegments.length; j += 1) {
      const s2 = rawSegments[j];
      const hits = segmentIntersectionParams(s1.a, s1.b, s2.a, s2.b);
      for (const h of hits) {
        splitParams[i].push(h.t);
        splitParams[j].push(h.u);
      }
    }
  }

  // 3. Build deduplicated atomic undirected segments
  const atomicMap = new Map();
  const vertices = new Map();

  function registerVertex(pt) {
    const k = pointKey(pt);
    if (!vertices.has(k)) {
      vertices.set(k, { x: pt.x, y: pt.y, key: k });
    }
    return vertices.get(k);
  }

  for (let i = 0; i < rawSegments.length; i += 1) {
    const seg = rawSegments[i];
    const params = splitParams[i].sort((x, y) => x - y);
    const uniqueT = [];
    for (const t of params) {
      if (uniqueT.length === 0 || t - uniqueT[uniqueT.length - 1] > 1e-6) {
        uniqueT.push(t);
      }
    }
    for (let k = 0; k < uniqueT.length - 1; k += 1) {
      const t0 = uniqueT[k];
      const t1 = uniqueT[k + 1];
      const p0 = { x: seg.a.x + (seg.b.x - seg.a.x) * t0, y: seg.a.y + (seg.b.y - seg.a.y) * t0 };
      const p1 = { x: seg.a.x + (seg.b.x - seg.a.x) * t1, y: seg.a.y + (seg.b.y - seg.a.y) * t1 };
      if (pointsClose(p0, p1, MERGE_EPS)) continue;
      const v0 = registerVertex(p0);
      const v1 = registerVertex(p1);
      if (v0.key === v1.key) continue;
      const edgeKey = v0.key < v1.key ? `${v0.key}|${v1.key}` : `${v1.key}|${v0.key}`;
      if (!atomicMap.has(edgeKey)) {
        atomicMap.set(edgeKey, { a: v0, b: v1 });
      }
    }
  }

  // 4. Filter atomic edges to exact boolean boundary & orient with inside on left (+normal)
  const boundaryEdges = [];
  for (const edge of atomicMap.values()) {
    const dx = edge.b.x - edge.a.x;
    const dy = edge.b.y - edge.a.y;
    const len = Math.hypot(dx, dy);
    if (len < MERGE_EPS) continue;

    // Sample offset proportional to edge length (bounded safely to avoid jumping across thin features)
    const offset = Math.max(1e-4, Math.min(0.05, len * 0.02));
    const nx = -dy / len;
    const ny = dx / len;
    const mx = (edge.a.x + edge.b.x) / 2;
    const my = (edge.a.y + edge.b.y) / 2;

    const leftPt = { x: mx + nx * offset, y: my + ny * offset };
    const rightPt = { x: mx - nx * offset, y: my - ny * offset };

    const leftIn = evaluateBooleanMembership(
      op,
      shapes.map((s) => isPointInPolygons(leftPt, s.polygons, s.fillRule)),
    );
    const rightIn = evaluateBooleanMembership(
      op,
      shapes.map((s) => isPointInPolygons(rightPt, s.polygons, s.fillRule)),
    );

    if (leftIn === rightIn) continue;
    if (leftIn && !rightIn) {
      boundaryEdges.push({ from: edge.a, to: edge.b, used: false });
    } else {
      boundaryEdges.push({ from: edge.b, to: edge.a, used: false });
    }
  }

  if (boundaryEdges.length < 3) {
    return {
      valid: false,
      error: `Boolean ${op.toLowerCase()} produced an empty shape. Source layers were kept unchanged.`,
      emptyResult: true,
    };
  }

  // 5. Stitch directed boundary edges into closed contours (preferring sharpest interior-hugging turn)
  const outgoing = new Map();
  for (const edge of boundaryEdges) {
    if (!outgoing.has(edge.from.key)) outgoing.set(edge.from.key, []);
    outgoing.get(edge.from.key).push(edge);
  }

  const loops = [];
  for (const startEdge of boundaryEdges) {
    if (startEdge.used) continue;
    const loop = [startEdge.from];
    startEdge.used = true;
    let current = startEdge;
    let guard = 0;
    const maxSteps = boundaryEdges.length + 5;

    while (guard < maxSteps) {
      guard += 1;
      if (current.to.key === startEdge.from.key) {
        break;
      }
      loop.push(current.to);
      const candidates = (outgoing.get(current.to.key) || []).filter((e) => !e.used);
      if (candidates.length === 0) break;

      let chosen = candidates[0];
      if (candidates.length > 1) {
        const inAngle = Math.atan2(current.from.y - current.to.y, current.from.x - current.to.x);
        let bestTurn = Infinity;
        for (const cand of candidates) {
          const outAngle = Math.atan2(cand.to.y - cand.from.y, cand.to.x - cand.from.x);
          let turn = outAngle - inAngle;
          while (turn <= 0) turn += Math.PI * 2;
          if (turn < bestTurn) {
            bestTurn = turn;
            chosen = cand;
          }
        }
      }

      chosen.used = true;
      current = chosen;
    }

    if (current.to.key === startEdge.from.key && loop.length >= 3) {
      const simplified = simplifyCollinear(cleanPolygon(loop));
      if (simplified.length >= 3) {
        loops.push(simplified);
      }
    }
  }

  if (loops.length === 0) {
    return {
      valid: false,
      error: `Boolean ${op.toLowerCase()} could not form a closed contour. Source layers were kept unchanged.`,
    };
  }

  const worldPath = {
    fillRule: FILL_RULES.EVENODD,
    contours: loops.map((poly) => ({
      closed: true,
      segments: poly.map((pt) => createAnchorSegment({
        x: roundCoord(pt.x),
        y: roundCoord(pt.y),
        pointType: ANCHOR_POINT_TYPES.CORNER,
      })),
    })),
  };

  const normalized = normalizeVectorNodeGeometry(worldPath, { x: 0, y: 0 });
  if (normalized.size.width <= 0.01 || normalized.size.height <= 0.01) {
    return {
      valid: false,
      error: `Boolean ${op.toLowerCase()} produced zero-area geometry. Source layers were kept unchanged.`,
    };
  }

  return {
    valid: true,
    operation: op,
    position: normalized.position,
    size: normalized.size,
    rotation: 0,
    vectorPath: normalized.vectorPath,
    sourceIds: nodes.map((n) => n.id),
  };
}
