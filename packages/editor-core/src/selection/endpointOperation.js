import {
  radToDeg,
  rotatePointAround,
  roundCoord,
} from './transformMath.js';

export const ENDPOINT_KEYS = Object.freeze(['start', 'end']);
export const ENDPOINT_SNAP_STEP_DEG = 15;
export const MIN_LINE_LENGTH = 1;

function cloneMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') return {};
  return JSON.parse(JSON.stringify(metadata));
}

function isFinitePoint(pt) {
  return Boolean(pt && Number.isFinite(pt.x) && Number.isFinite(pt.y));
}

/**
 * Check whether a node is an editable straight Line or Arrow node.
 * Curve-variant LINE nodes are excluded from straight endpoint editing.
 *
 * @param {Record<string, any> | null | undefined} node
 * @returns {boolean}
 */
export function isLineNode(node) {
  return Boolean(
    node
    && node.type === 'LINE'
    && node.metadata?.variant !== 'curve',
  );
}

/**
 * Check whether a node is an Arrow (LINE with `variant === 'arrow'` or `endCap === 'ARROW'`).
 *
 * @param {Record<string, any> | null | undefined} node
 * @returns {boolean}
 */
export function isArrowNode(node) {
  return Boolean(
    isLineNode(node)
    && (node.metadata?.variant === 'arrow' || node.metadata?.endCap === 'ARROW'),
  );
}

/**
 * Validate whether an endpoint key is `'start'` or `'end'`.
 * @param {string} key
 * @returns {boolean}
 */
export function isValidEndpointKey(key) {
  return key === 'start' || key === 'end';
}

/**
 * Resolve a LINE/Arrow node's `start` and `end` endpoints in world document coordinates,
 * matching Canvas Engine's `resolveLinePolyline` / `resolveLineEndpoints` rules and applying
 * node rotation around center.
 *
 * @param {Record<string, any>} node
 * @returns {{ start: { x: number, y: number }, end: { x: number, y: number }, isArrow: boolean } | null}
 */
export function getLineEndpointsInDoc(node) {
  if (!isLineNode(node)) return null;

  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Number(node.size?.width ?? 0);
  const h = Number(node.size?.height ?? 0);
  const rotation = Number(node.rotation ?? 0);
  const center = { x: x + w / 2, y: y + h / 2 };

  let localStart;
  let localEnd;

  const normPts = node.metadata?.normalizedPoints;
  const rawPts = node.metadata?.points;

  if (Array.isArray(normPts) && normPts.length >= 2) {
    const first = normPts[0];
    const last = normPts[normPts.length - 1];
    localStart = {
      x: x + Number(first?.x ?? 0) * w,
      y: y + Number(first?.y ?? 0) * h,
    };
    localEnd = {
      x: x + Number(last?.x ?? 0) * w,
      y: y + Number(last?.y ?? 0) * h,
    };
  } else if (Array.isArray(rawPts) && rawPts.length >= 2) {
    const first = rawPts[0];
    const last = rawPts[rawPts.length - 1];
    localStart = {
      x: x + Number(first?.x ?? 0),
      y: y + Number(first?.y ?? 0),
    };
    localEnd = {
      x: x + Number(last?.x ?? 0),
      y: y + Number(last?.y ?? 0),
    };
  } else if (h === 0) {
    localStart = { x, y };
    localEnd = { x: x + w, y };
  } else if (w === 0) {
    localStart = { x, y };
    localEnd = { x, y: y + h };
  } else {
    localStart = { x, y };
    localEnd = { x: x + w, y: y + h };
  }

  const start = rotation ? rotatePointAround(localStart, center, rotation) : localStart;
  const end = rotation ? rotatePointAround(localEnd, center, rotation) : localEnd;

  return {
    start: { x: roundCoord(start.x), y: roundCoord(start.y) },
    end: { x: roundCoord(end.x), y: roundCoord(end.y) },
    isArrow: isArrowNode(node),
  };
}

/**
 * Snap a dragged endpoint angle around the fixed opposite endpoint to `stepDeg` increments.
 */
function snapEndpointToAngle(fixedPoint, draggedPoint, stepDeg = ENDPOINT_SNAP_STEP_DEG) {
  const dx = draggedPoint.x - fixedPoint.x;
  const dy = draggedPoint.y - fixedPoint.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return { x: fixedPoint.x, y: fixedPoint.y };
  }
  const angleDeg = radToDeg(Math.atan2(dy, dx));
  const snappedDeg = Math.round(angleDeg / stepDeg) * stepDeg;
  const rad = (snappedDeg * Math.PI) / 180;
  return {
    x: fixedPoint.x + Math.cos(rad) * length,
    y: fixedPoint.y + Math.sin(rad) * length,
  };
}

/**
 * Prevent collapsing a line to zero length while keeping the fixed endpoint pinned.
 */
function enforceMinLineLength(fixedPoint, nextPoint, fallbackDirection, minLength = MIN_LINE_LENGTH) {
  const safeMin = Math.max(0.5, Number.isFinite(minLength) ? minLength : MIN_LINE_LENGTH);
  const dx = nextPoint.x - fixedPoint.x;
  const dy = nextPoint.y - fixedPoint.y;
  const length = Math.hypot(dx, dy);
  if (length >= safeMin) {
    return nextPoint;
  }

  let ux;
  let uy;
  if (length > 0.0001) {
    ux = dx / length;
    uy = dy / length;
  } else if (fallbackDirection && Math.hypot(fallbackDirection.x, fallbackDirection.y) > 0.0001) {
    const fl = Math.hypot(fallbackDirection.x, fallbackDirection.y);
    ux = fallbackDirection.x / fl;
    uy = fallbackDirection.y / fl;
  } else {
    ux = 1;
    uy = 0;
  }

  return {
    x: fixedPoint.x + ux * safeMin,
    y: fixedPoint.y + uy * safeMin,
  };
}

/**
 * Compute updated Document Engine geometry (`position`, `size`, `rotation`, `points`,
 * `normalizedPoints`) from exact world-space `start` and `end` endpoints.
 *
 * Sets `rotation: 0` because both endpoints are already normalized directly into world space,
 * which guarantees zero anchor drift on previously rotated lines and keeps Arrowheads strictly
 * bound to `end` along `start -> end`.
 *
 * @param {{ x: number, y: number }} worldStart
 * @param {{ x: number, y: number }} worldEnd
 * @param {Record<string, any>} [baseMetadata={}]
 */
export function computeUpdatedLineFromEndpoints(worldStart, worldEnd, baseMetadata = {}) {
  const start = { x: roundCoord(worldStart.x), y: roundCoord(worldStart.y) };
  const end = { x: roundCoord(worldEnd.x), y: roundCoord(worldEnd.y) };

  const minX = Math.min(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const maxX = Math.max(start.x, end.x);
  const maxY = Math.max(start.y, end.y);

  const width = roundCoord(maxX - minX);
  const height = roundCoord(maxY - minY);
  const relStart = { x: roundCoord(start.x - minX), y: roundCoord(start.y - minY) };
  const relEnd = { x: roundCoord(end.x - minX), y: roundCoord(end.y - minY) };

  const points = [relStart, relEnd];
  const normalizedPoints = [
    {
      x: width > 0 ? roundCoord(relStart.x / width) : 0,
      y: height > 0 ? roundCoord(relStart.y / height) : 0,
    },
    {
      x: width > 0 ? roundCoord(relEnd.x / width) : 0,
      y: height > 0 ? roundCoord(relEnd.y / height) : 0,
    },
  ];

  const dx = end.x - start.x;
  const dy = end.y - start.y;

  return {
    position: { x: roundCoord(minX), y: roundCoord(minY) },
    size: { width, height },
    rotation: 0,
    metadata: {
      ...cloneMetadata(baseMetadata),
      points,
      normalizedPoints,
    },
    start,
    end,
    length: roundCoord(Math.hypot(dx, dy)),
    angleDeg: roundCoord(radToDeg(Math.atan2(dy, dx)), 1),
  };
}

/**
 * Begin an endpoint drag gesture on a single selected Line or Arrow node.
 *
 * @param {Record<string, any>} documentEngine
 * @param {string} nodeId
 * @param {'start'|'end'} endpointKey
 * @param {{ x: number, y: number }} startDocPoint
 */
export function beginEndpointOperation(documentEngine, nodeId, endpointKey, startDocPoint) {
  if (!documentEngine || !nodeId || !isValidEndpointKey(endpointKey) || !isFinitePoint(startDocPoint)) {
    return null;
  }

  const node = documentEngine.getNode(nodeId);
  if (!node || node.locked || !isLineNode(node)) {
    return null;
  }

  const endpoints = getLineEndpointsInDoc(node);
  if (!endpoints) return null;

  const fixedKey = endpointKey === 'start' ? 'end' : 'start';
  const initialStart = { ...endpoints.start };
  const initialEnd = { ...endpoints.end };
  const initialDragged = endpointKey === 'start' ? initialStart : initialEnd;
  const initialFixed = fixedKey === 'start' ? initialStart : initialEnd;

  return {
    nodeId: node.id,
    endpointKey,
    fixedKey,
    isArrow: endpoints.isArrow,
    startDocPoint: { x: startDocPoint.x, y: startDocPoint.y },
    grabOffset: {
      x: initialDragged.x - startDocPoint.x,
      y: initialDragged.y - startDocPoint.y,
    },
    initialEndpoints: {
      start: initialStart,
      end: initialEnd,
    },
    fallbackDirection: {
      x: initialDragged.x - initialFixed.x,
      y: initialDragged.y - initialFixed.y,
    },
    snapshot: {
      position: { x: node.position.x, y: node.position.y },
      size: { width: node.size.width, height: node.size.height },
      rotation: Number(node.rotation ?? 0),
      metadata: cloneMetadata(node.metadata),
    },
    hasEdited: false,
  };
}

/**
 * Update the dragged endpoint in world document coordinates while pinning the opposite endpoint.
 *
 * @param {Record<string, any>} documentEngine
 * @param {ReturnType<typeof beginEndpointOperation>} session
 * @param {{ x: number, y: number }} currentDocPoint
 * @param {{ shiftKey?: boolean, snap?: boolean, minLength?: number }} [options]
 */
export function updateEndpointOperation(documentEngine, session, currentDocPoint, options = {}) {
  if (!documentEngine || !session || !isFinitePoint(currentDocPoint)) return null;

  const node = documentEngine.getNode(session.nodeId);
  if (!node || node.locked) return null;

  const fixedPoint = session.initialEndpoints[session.fixedKey];
  let nextDragged = {
    x: currentDocPoint.x + session.grabOffset.x,
    y: currentDocPoint.y + session.grabOffset.y,
  };

  if (options.shiftKey || options.snap) {
    nextDragged = snapEndpointToAngle(fixedPoint, nextDragged, ENDPOINT_SNAP_STEP_DEG);
  }

  nextDragged = enforceMinLineLength(
    fixedPoint,
    nextDragged,
    session.fallbackDirection,
    options.minLength ?? MIN_LINE_LENGTH,
  );

  const nextStart = session.endpointKey === 'start' ? nextDragged : fixedPoint;
  const nextEnd = session.endpointKey === 'end' ? nextDragged : fixedPoint;
  const computed = computeUpdatedLineFromEndpoints(nextStart, nextEnd, session.snapshot.metadata);

  documentEngine.updateNode(session.nodeId, {
    position: computed.position,
    size: computed.size,
    rotation: computed.rotation,
    metadata: computed.metadata,
  });

  session.hasEdited = true;
  return {
    updatedIds: [session.nodeId],
    endpointKey: session.endpointKey,
    start: computed.start,
    end: computed.end,
    position: computed.position,
    size: computed.size,
    rotation: computed.rotation,
    length: computed.length,
    angleDeg: computed.angleDeg,
    isArrow: session.isArrow,
  };
}

/**
 * Commit an active endpoint drag gesture.
 */
export function commitEndpointOperation(documentEngine, session, currentDocPoint, options = {}) {
  if (!session) return null;
  let lastOutcome = null;
  if (currentDocPoint) {
    lastOutcome = updateEndpointOperation(documentEngine, session, currentDocPoint, options);
  }
  return {
    updatedIds: [session.nodeId],
    endpointKey: session.endpointKey,
    hasEdited: session.hasEdited,
    ...(lastOutcome || {}),
  };
}

/**
 * Roll back the edited Line/Arrow node to its exact pre-gesture snapshot
 * (including original `position`, `size`, `rotation`, and `metadata`).
 */
export function cancelEndpointOperation(documentEngine, session) {
  if (!documentEngine || !session) return null;
  if (!documentEngine.getNode(session.nodeId)) {
    return { restoredIds: [] };
  }
  documentEngine.updateNode(session.nodeId, {
    position: { x: session.snapshot.position.x, y: session.snapshot.position.y },
    size: { width: session.snapshot.size.width, height: session.snapshot.size.height },
    rotation: session.snapshot.rotation,
    metadata: cloneMetadata(session.snapshot.metadata),
  });
  return { restoredIds: [session.nodeId] };
}
