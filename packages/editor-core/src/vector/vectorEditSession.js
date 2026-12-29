import {
  ANCHOR_POINT_TYPES,
  DEFAULT_VECTOR_FILL,
  DEFAULT_VECTOR_STROKE,
  FILL_RULES,
  createAnchorSegment,
  deleteVectorAnchor,
  insertVectorAnchorOnEdge,
  moveVectorAnchor,
  moveVectorHandle,
  normalizeVectorNodeGeometry,
  setVectorAnchorType,
  toggleContourClosed,
} from '../../../graphics-engine/src/index.js';
import { HISTORY_COMMAND_TYPES } from '../history/historyConstants.js';
import {
  captureNodePatchSnapshots,
  cloneHistoryValue,
} from '../history/historySnapshots.js';
import {
  recordCreateNode,
  recordNodePatchIfChanged,
} from '../history/historyIntegration.js';

export const PEN_CLOSE_SNAP_RADIUS = 10;

/**
 * Pure, framework-agnostic Pen Tool drafting session.
 * All coordinates are kept in document space until commit, when they are normalized
 * into local node coordinates relative to `(node.position.x, node.position.y)`.
 * Never mutates Document Engine until `commit()` is called.
 */
export function createPenDraftSession(options = {}) {
  const closeRadius = Number.isFinite(options.closeRadius) ? options.closeRadius : PEN_CLOSE_SNAP_RADIUS;
  let segments = [];
  let closed = false;
  let hoverPoint = null;
  let draggingLastHandle = false;
  let active = false;

  function isNearFirstAnchor(docPoint, zoom = 1) {
    if (segments.length < 3 || !docPoint) return false;
    const first = segments[0];
    const tol = closeRadius / Math.max(0.05, zoom);
    return Math.hypot(docPoint.x - first.x, docPoint.y - first.y) <= tol;
  }

  function startAnchor(docPoint, { zoom = 1 } = {}) {
    if (!docPoint || !Number.isFinite(docPoint.x) || !Number.isFinite(docPoint.y)) {
      return { action: 'ignored' };
    }
    if (isNearFirstAnchor(docPoint, zoom)) {
      closed = true;
      active = true;
      draggingLastHandle = false;
      return { action: 'close', segmentCount: segments.length };
    }
    active = true;
    closed = false;
    segments.push(createAnchorSegment({
      x: docPoint.x,
      y: docPoint.y,
      handleIn: null,
      handleOut: null,
      pointType: ANCHOR_POINT_TYPES.CORNER,
    }));
    draggingLastHandle = true;
    hoverPoint = { x: docPoint.x, y: docPoint.y };
    return { action: 'add-anchor', index: segments.length - 1, segmentCount: segments.length };
  }

  function dragHandle(docPoint) {
    if (!active || !draggingLastHandle || segments.length === 0 || !docPoint) return null;
    const last = segments[segments.length - 1];
    const dx = docPoint.x - last.x;
    const dy = docPoint.y - last.y;
    if (Math.hypot(dx, dy) < 2) {
      return null;
    }
    last.handleOut = { x: docPoint.x, y: docPoint.y };
    last.handleIn = { x: last.x - dx, y: last.y - dy };
    last.pointType = ANCHOR_POINT_TYPES.SYMMETRIC;
    return { index: segments.length - 1, handleOut: { ...last.handleOut }, handleIn: { ...last.handleIn } };
  }

  function endAnchorDrag() {
    draggingLastHandle = false;
  }

  function setHoverPoint(docPoint) {
    hoverPoint = docPoint && Number.isFinite(docPoint.x) && Number.isFinite(docPoint.y)
      ? { x: docPoint.x, y: docPoint.y }
      : null;
  }

  function buildDraftNode({ zoom = 1 } = {}) {
    if (!active || segments.length === 0) return null;
    const previewSegs = segments.map((s) => ({
      x: s.x,
      y: s.y,
      handleIn: s.handleIn ? { ...s.handleIn } : null,
      handleOut: s.handleOut ? { ...s.handleOut } : null,
      pointType: s.pointType,
    }));
    if (!closed && hoverPoint && !draggingLastHandle) {
      const snapToFirst = isNearFirstAnchor(hoverPoint, zoom);
      const target = snapToFirst ? { x: segments[0].x, y: segments[0].y } : hoverPoint;
      previewSegs.push(createAnchorSegment({ x: target.x, y: target.y, pointType: ANCHOR_POINT_TYPES.CORNER }));
    }
    if (previewSegs.length < 2) return null;
    const rawPath = {
      fillRule: FILL_RULES.NONZERO,
      contours: [{ closed, segments: previewSegs }],
    };
    const geom = normalizeVectorNodeGeometry(rawPath);
    return {
      id: '__pen-draft__',
      type: 'VECTOR',
      name: 'Vector',
      visible: true,
      locked: false,
      opacity: 1,
      rotation: 0,
      position: geom.position,
      size: geom.size,
      vectorPath: geom.vectorPath,
      fills: closed ? [{ ...DEFAULT_VECTOR_FILL, opacity: 0.2 }] : [],
      strokes: [{ ...DEFAULT_VECTOR_STROKE, color: '#0D99FF', width: 2 / Math.max(0.25, zoom) }],
      effects: [],
      metadata: {},
      childIds: [],
    };
  }

  function getOverlayState() {
    return {
      active,
      closed,
      segments: segments.map((s) => ({
        x: s.x,
        y: s.y,
        handleIn: s.handleIn ? { ...s.handleIn } : null,
        handleOut: s.handleOut ? { ...s.handleOut } : null,
        pointType: s.pointType,
      })),
      hoverPoint: hoverPoint ? { ...hoverPoint } : null,
    };
  }

  function reset() {
    segments = [];
    closed = false;
    hoverPoint = null;
    draggingLastHandle = false;
    active = false;
  }

  function hasValidGeometry() {
    const minSegs = closed ? 3 : 2;
    return segments.length >= minSegs;
  }

  function commit({
    documentEngine,
    pageId,
    historyManager = null,
    selectionEngine = null,
    name = null,
    fill = null,
    stroke = null,
  } = {}) {
    if (!documentEngine || !pageId || !hasValidGeometry()) {
      reset();
      return null;
    }

    // Capture and clear session state BEFORE calling into Document/Selection/History
    // so re-entrant event listeners can never double-finalize the same draft.
    const capturedSegments = segments.map((s) => createAnchorSegment(s));
    const capturedClosed = closed;
    reset();

    const rawPath = {
      fillRule: FILL_RULES.NONZERO,
      contours: [{
        closed: capturedClosed,
        segments: capturedSegments,
      }],
    };
    const geom = normalizeVectorNodeGeometry(rawPath);
    const existingCount = (() => {
      try {
        return documentEngine.flattenNodeTree(pageId).filter((e) => e.node?.type === 'VECTOR').length;
      } catch {
        return 0;
      }
    })();

    const selectionBefore = selectionEngine?.getSelectedNodeIds?.() || [];
    const created = documentEngine.createNode(pageId, {
      type: 'VECTOR',
      name: name || `Vector ${existingCount + 1}`,
      index: 0, // DEC-010 revised: new layer lands at top (frontmost)
      position: geom.position,
      size: geom.size,
      rotation: 0,
      opacity: 1,
      vectorPath: geom.vectorPath,
      fills: fill ? [cloneHistoryValue(fill)] : (capturedClosed ? [{ ...DEFAULT_VECTOR_FILL }] : []),
      strokes: stroke ? [cloneHistoryValue(stroke)] : [{ ...DEFAULT_VECTOR_STROKE }],
      effects: [],
      metadata: {
        blendMode: 'Normal',
        constraints: { horizontal: 'Left', vertical: 'Top' },
      },
    });

    if (selectionEngine?.select) {
      selectionEngine.select(created.id);
    }
    if (historyManager) {
      recordCreateNode({
        historyManager,
        documentEngine,
        nodeId: created.id,
        description: `Create ${created.name}`,
        selectionBefore,
        selectionAfter: selectionEngine?.getSelectedNodeIds?.() || [created.id],
      });
    }

    return created;
  }

  return {
    isActive: () => active,
    isClosed: () => closed,
    hasValidGeometry,
    getSegmentCount: () => segments.length,
    isNearFirstAnchor,
    startAnchor,
    dragHandle,
    endAnchorDrag,
    setHoverPoint,
    buildDraftNode,
    getOverlayState,
    commit,
    cancel: () => {
      const had = active || segments.length > 0;
      reset();
      return had;
    },
    reset,
  };
}

/**
 * Commit an immutable vectorPath edit to an existing VECTOR node, re-normalizing bounds
 * while keeping absolute document coordinates intact and recording a single Undo/Redo entry.
 */
export function commitVectorPathEdit({
  documentEngine,
  nodeId,
  nextVectorPath,
  historyManager = null,
  selectionEngine = null,
  description = 'Edit vector path',
} = {}) {
  if (!documentEngine || !nodeId || !nextVectorPath) return null;
  const node = documentEngine.getNode(nodeId);
  if (!node || node.type !== 'VECTOR' || node.locked) return null;

  const before = captureNodePatchSnapshots(documentEngine, [nodeId], ['position', 'size', 'vectorPath']);
  const geom = normalizeVectorNodeGeometry(nextVectorPath, {
    x: Number(node.position?.x ?? 0),
    y: Number(node.position?.y ?? 0),
  });
  const updated = documentEngine.updateNode(nodeId, {
    position: geom.position,
    size: geom.size,
    vectorPath: geom.vectorPath,
  });

  if (selectionEngine?.sync) {
    selectionEngine.sync();
  }
  if (historyManager) {
    const after = captureNodePatchSnapshots(documentEngine, [nodeId], ['position', 'size', 'vectorPath']);
    const sel = selectionEngine?.getSelectedNodeIds?.() || [nodeId];
    recordNodePatchIfChanged({
      historyManager,
      documentEngine,
      type: HISTORY_COMMAND_TYPES.VECTOR_EDIT,
      description,
      before,
      after,
      selectionBefore: sel,
      selectionAfter: sel,
    });
  }
  return updated;
}

export {
  deleteVectorAnchor,
  insertVectorAnchorOnEdge,
  moveVectorAnchor,
  moveVectorHandle,
  setVectorAnchorType,
  toggleContourClosed,
};
