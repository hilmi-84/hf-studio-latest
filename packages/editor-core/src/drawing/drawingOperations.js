import { roundCoord } from '../selection/transformMath.js';

export const DRAWING_TOOL_IDS = Object.freeze([
  'rectangle',
  'ellipse',
  'line',
  'arrow',
  'frame',
  'section',
]);

export const DEFAULT_MIN_DRAW_SIZE = 4;
export const LINE_SNAP_STEP_DEG = 15;

const TOOL_SPEC_MAP = Object.freeze({
  rectangle: Object.freeze({ type: 'RECTANGLE', kind: 'box', label: 'Rectangle' }),
  ellipse: Object.freeze({ type: 'ELLIPSE', kind: 'box', label: 'Ellipse' }),
  frame: Object.freeze({ type: 'FRAME', kind: 'box', label: 'Frame' }),
  section: Object.freeze({ type: 'SECTION', kind: 'box', label: 'Section' }),
  line: Object.freeze({ type: 'LINE', kind: 'segment', label: 'Line' }),
  arrow: Object.freeze({ type: 'LINE', kind: 'segment', label: 'Arrow' }),
});

/**
 * Returns true if the given tool ID is an interactive Stage 07 creation tool.
 * @param {string} toolId
 * @returns {boolean}
 */
export function isDrawingTool(toolId) {
  return typeof toolId === 'string' && Object.prototype.hasOwnProperty.call(TOOL_SPEC_MAP, toolId);
}

/**
 * Returns metadata specification for a drawing tool ID.
 * @param {string} toolId
 */
export function getDrawingToolSpec(toolId) {
  return isDrawingTool(toolId) ? TOOL_SPEC_MAP[toolId] : null;
}

function isFinitePoint(pt) {
  return Boolean(pt && Number.isFinite(pt.x) && Number.isFinite(pt.y));
}

function snapSegmentEnd(start, current, stepDeg = LINE_SNAP_STEP_DEG) {
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return { x: start.x, y: start.y };
  }
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const snappedDeg = Math.round(angleDeg / stepDeg) * stepDeg;
  const rad = (snappedDeg * Math.PI) / 180;
  return {
    x: start.x + Math.cos(rad) * length,
    y: start.y + Math.sin(rad) * length,
  };
}

/**
 * Compute normalized document-space geometry for a drawing gesture.
 * Supports:
 * - Shift: 1:1 aspect ratio for boxes (`rectangle`, `ellipse`, `frame`, `section`),
 *   15° angle snapping for segments (`line`, `arrow`).
 * - Alt/Option: draw from center for boxes.
 *
 * @param {string} toolId
 * @param {{ x: number, y: number }} startDoc
 * @param {{ x: number, y: number }} currentDoc
 * @param {{ shiftKey?: boolean, altKey?: boolean }} [modifiers]
 */
export function computeDrawnGeometry(toolId, startDoc, currentDoc, modifiers = {}) {
  const spec = getDrawingToolSpec(toolId);
  if (!spec || !isFinitePoint(startDoc) || !isFinitePoint(currentDoc)) {
    return null;
  }

  const shiftKey = Boolean(modifiers.shiftKey);
  const altKey = Boolean(modifiers.altKey);

  if (spec.kind === 'segment') {
    const start = { x: roundCoord(startDoc.x), y: roundCoord(startDoc.y) };
    const rawEnd = shiftKey ? snapSegmentEnd(startDoc, currentDoc) : currentDoc;
    const end = { x: roundCoord(rawEnd.x), y: roundCoord(rawEnd.y) };
    const minX = Math.min(start.x, end.x);
    const minY = Math.min(start.y, end.y);
    const maxX = Math.max(start.x, end.x);
    const maxY = Math.max(start.y, end.y);

    const width = roundCoord(maxX - minX);
    const height = roundCoord(maxY - minY);
    const relStart = { x: roundCoord(start.x - minX), y: roundCoord(start.y - minY) };
    const relEnd = { x: roundCoord(end.x - minX), y: roundCoord(end.y - minY) };

    return {
      toolId,
      kind: 'segment',
      type: spec.type,
      position: { x: roundCoord(minX), y: roundCoord(minY) },
      size: { width, height },
      start,
      end,
      points: [relStart, relEnd],
      normalizedPoints: [
        {
          x: width > 0 ? roundCoord(relStart.x / width) : 0,
          y: height > 0 ? roundCoord(relStart.y / height) : 0,
        },
        {
          x: width > 0 ? roundCoord(relEnd.x / width) : 0,
          y: height > 0 ? roundCoord(relEnd.y / height) : 0,
        },
      ],
    };
  }

  let dx = currentDoc.x - startDoc.x;
  let dy = currentDoc.y - startDoc.y;

  if (shiftKey) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    const signX = dx < 0 ? -1 : 1;
    const signY = dy < 0 ? -1 : 1;
    dx = side * signX;
    dy = side * signY;
  }

  let x1;
  let y1;
  let x2;
  let y2;

  if (altKey) {
    const halfW = Math.abs(dx);
    const halfH = Math.abs(dy);
    x1 = startDoc.x - halfW;
    y1 = startDoc.y - halfH;
    x2 = startDoc.x + halfW;
    y2 = startDoc.y + halfH;
  } else {
    x1 = Math.min(startDoc.x, startDoc.x + dx);
    y1 = Math.min(startDoc.y, startDoc.y + dy);
    x2 = Math.max(startDoc.x, startDoc.x + dx);
    y2 = Math.max(startDoc.y, startDoc.y + dy);
  }

  const posX = roundCoord(x1);
  const posY = roundCoord(y1);
  const width = Math.max(0, roundCoord(x2 - x1));
  const height = Math.max(0, roundCoord(y2 - y1));

  return {
    toolId,
    kind: 'box',
    type: spec.type,
    position: { x: posX, y: posY },
    size: { width, height },
    start: { x: roundCoord(startDoc.x), y: roundCoord(startDoc.y) },
    end: { x: roundCoord(startDoc.x + dx), y: roundCoord(startDoc.y + dy) },
    points: null,
  };
}

/**
 * Validate whether a drawn geometry exceeds the minimum creation threshold.
 * Prevents degenerate zero-size or accidental single-click objects.
 */
export function isValidDrawnGeometry(toolId, geometry, minSize = DEFAULT_MIN_DRAW_SIZE) {
  const spec = getDrawingToolSpec(toolId);
  if (!spec || !geometry || !isFinitePoint(geometry.position)) return false;

  const width = Number(geometry.size?.width);
  const height = Number(geometry.size?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) {
    return false;
  }

  const threshold = Number.isFinite(minSize) && minSize > 0 ? minSize : DEFAULT_MIN_DRAW_SIZE;
  if (spec.kind === 'segment') {
    if (!isFinitePoint(geometry.start) || !isFinitePoint(geometry.end)) return false;
    return Math.hypot(geometry.end.x - geometry.start.x, geometry.end.y - geometry.start.y) >= threshold;
  }

  return width >= threshold && height >= threshold;
}

/**
 * Generate the next unique sequential layer name for a drawing tool on a page.
 */
export function getNextDrawnLayerName(documentEngine, pageId, toolId) {
  const spec = getDrawingToolSpec(toolId);
  const baseLabel = spec?.label || 'Layer';
  if (!documentEngine || !pageId || typeof documentEngine.flattenNodeTree !== 'function') {
    return `${baseLabel} 1`;
  }

  let existingNames;
  try {
    const entries = documentEngine.flattenNodeTree(pageId);
    existingNames = new Set(entries.map((entry) => entry.node?.name).filter(Boolean));
  } catch {
    return `${baseLabel} 1`;
  }

  let index = 1;
  while (existingNames.has(`${baseLabel} ${index}`)) {
    index += 1;
  }
  return `${baseLabel} ${index}`;
}

/**
 * Build a normalized Document Engine `createNode` payload from drawn geometry.
 * Always inserts at `index: 0` (topmost/frontmost per DEC-010 revised).
 */
export function buildDrawnNodeInput(toolId, geometry, options = {}) {
  const spec = getDrawingToolSpec(toolId);
  if (!spec || !geometry) return null;

  const name = typeof options.name === 'string' && options.name.trim()
    ? options.name.trim()
    : `${spec.label} 1`;

  const base = {
    type: spec.type,
    name,
    parentId: options.parentId ?? null,
    index: typeof options.index === 'number' && Number.isInteger(options.index) ? options.index : 0,
    visible: true,
    locked: false,
    opacity: 1,
    position: {
      x: roundCoord(geometry.position.x),
      y: roundCoord(geometry.position.y),
    },
    size: {
      width: Math.max(0, roundCoord(geometry.size.width)),
      height: Math.max(0, roundCoord(geometry.size.height)),
    },
    rotation: 0,
    fills: [],
    strokes: [],
    effects: [],
    metadata: {},
  };

  if (toolId === 'rectangle') {
    base.fills = [{ type: 'SOLID', color: '#D9D9D9', visible: true, opacity: 1 }];
    base.metadata = { cornerRadius: 0 };
  } else if (toolId === 'ellipse') {
    base.fills = [{ type: 'SOLID', color: '#D9D9D9', visible: true, opacity: 1 }];
  } else if (toolId === 'frame') {
    base.fills = [{ type: 'SOLID', color: '#FFFFFF', visible: true, opacity: 1 }];
    base.metadata = { clipContent: true, cornerRadius: 0 };
  } else if (toolId === 'section') {
    base.fills = [{ type: 'SOLID', color: '#2C313A', visible: true, opacity: 0.92 }];
    base.strokes = [{ type: 'SOLID', color: '#5A6475', width: 1, opacity: 1, align: 'INSIDE' }];
    base.metadata = { cornerRadius: 8 };
  } else if (toolId === 'line') {
    base.strokes = [{ type: 'SOLID', color: '#E6E6E6', width: 2, opacity: 1, align: 'CENTER' }];
    base.metadata = {
      points: Array.isArray(geometry.points)
        ? geometry.points.map((pt) => ({ x: roundCoord(pt.x), y: roundCoord(pt.y) }))
        : undefined,
      normalizedPoints: Array.isArray(geometry.normalizedPoints)
        ? geometry.normalizedPoints.map((pt) => ({ x: roundCoord(pt.x), y: roundCoord(pt.y) }))
        : undefined,
    };
  } else if (toolId === 'arrow') {
    base.strokes = [{ type: 'SOLID', color: '#E6E6E6', width: 2, opacity: 1, align: 'CENTER' }];
    base.metadata = {
      variant: 'arrow',
      endCap: 'ARROW',
      points: Array.isArray(geometry.points)
        ? geometry.points.map((pt) => ({ x: roundCoord(pt.x), y: roundCoord(pt.y) }))
        : undefined,
      normalizedPoints: Array.isArray(geometry.normalizedPoints)
        ? geometry.normalizedPoints.map((pt) => ({ x: roundCoord(pt.x), y: roundCoord(pt.y) }))
        : undefined,
    };
  }

  return base;
}

/**
 * Build a transient preview node suitable for Canvas Engine rendering without touching Document Engine.
 */
export function buildDraftPreviewNode(toolId, geometry, options = {}) {
  const input = buildDrawnNodeInput(toolId, geometry, options);
  if (!input) return null;
  return {
    id: '__hf-fig-draft__',
    documentId: null,
    pageId: null,
    childIds: [],
    ...input,
    metadata: {
      ...input.metadata,
      isDraftPreview: true,
    },
  };
}

/**
 * Pure gesture state machine for drawing interactions.
 * Guarantees at most one commit per gesture and clean rollback on cancel/blur.
 */
export function createDrawingSession(options = {}) {
  const minSize = Number.isFinite(options.minSize) && options.minSize > 0
    ? options.minSize
    : DEFAULT_MIN_DRAW_SIZE;

  let active = null;

  function begin(toolId, startDoc) {
    if (!isDrawingTool(toolId) || !isFinitePoint(startDoc)) {
      active = null;
      return false;
    }
    const geometry = computeDrawnGeometry(toolId, startDoc, startDoc);
    active = {
      toolId,
      startDoc: { x: startDoc.x, y: startDoc.y },
      currentDoc: { x: startDoc.x, y: startDoc.y },
      modifiers: { shiftKey: false, altKey: false },
      geometry,
      committed: false,
      cancelled: false,
    };
    return true;
  }

  function update(currentDoc, modifiers = {}) {
    if (!active || active.committed || active.cancelled || !isFinitePoint(currentDoc)) {
      return null;
    }
    active.currentDoc = { x: currentDoc.x, y: currentDoc.y };
    active.modifiers = {
      shiftKey: Boolean(modifiers.shiftKey),
      altKey: Boolean(modifiers.altKey),
    };
    active.geometry = computeDrawnGeometry(
      active.toolId,
      active.startDoc,
      active.currentDoc,
      active.modifiers,
    );
    return active.geometry;
  }

  function cancel() {
    if (!active) return false;
    active.cancelled = true;
    active = null;
    return true;
  }

  function commit(endDoc = null, modifiers = null, commitOptions = {}) {
    if (!active || active.committed || active.cancelled) {
      return { committed: false, reason: 'NO_ACTIVE_SESSION', input: null, geometry: null };
    }
    const session = active;
    if (endDoc && isFinitePoint(endDoc)) {
      session.currentDoc = { x: endDoc.x, y: endDoc.y };
    }
    const finalModifiers = modifiers
      ? { shiftKey: Boolean(modifiers.shiftKey), altKey: Boolean(modifiers.altKey) }
      : session.modifiers;
    const geometry = computeDrawnGeometry(
      session.toolId,
      session.startDoc,
      session.currentDoc,
      finalModifiers,
    );

    session.committed = true;
    active = null;

    if (!isValidDrawnGeometry(session.toolId, geometry, minSize)) {
      return { committed: false, reason: 'TOO_SMALL', input: null, geometry };
    }

    const input = buildDrawnNodeInput(session.toolId, geometry, commitOptions);
    return { committed: true, reason: null, toolId: session.toolId, geometry, input };
  }

  function getDraftNode(previewOptions = {}) {
    if (!active || active.committed || active.cancelled || !active.geometry) {
      return null;
    }
    return buildDraftPreviewNode(active.toolId, active.geometry, previewOptions);
  }

  function getState() {
    if (!active) return null;
    return {
      toolId: active.toolId,
      startDoc: { ...active.startDoc },
      currentDoc: { ...active.currentDoc },
      modifiers: { ...active.modifiers },
      geometry: active.geometry ? {
        ...active.geometry,
        position: { ...active.geometry.position },
        size: { ...active.geometry.size },
        start: { ...active.geometry.start },
        end: { ...active.geometry.end },
        points: active.geometry.points ? active.geometry.points.map((p) => ({ ...p })) : null,
      } : null,
    };
  }

  return {
    begin,
    update,
    cancel,
    commit,
    getDraftNode,
    getState,
    isActive: () => Boolean(active && !active.committed && !active.cancelled),
  };
}
