import { collectTransformTargetIds } from './selectionOperations.js';
import { computeSelectionBounds } from './selectionBounds.js';
import { collectAlignmentCandidates, computeSmartGuides, resolveCommonParentId } from './smartGuides.js';
import { roundCoord } from './transformMath.js';

function getReadonlyNodeSafe(documentEngine, nodeId) {
  if (!documentEngine || !nodeId) return null;
  return typeof documentEngine.getReadonlyNode === 'function'
    ? documentEngine.getReadonlyNode(nodeId)
    : documentEngine.getNode(nodeId);
}

/**
 * Snapshot selected nodes (and their unlocked descendants so absolute-positioned container
 * children move rigidly with their parent FRAME/GROUP) at the start of a drag-to-move gesture.
 * Computing deltas strictly from this snapshot guarantees zero cumulative rounding drift.
 *
 * Pre-collects Smart Alignment Guide candidates once at gesture start for sub-ms drag frames.
 *
 * @param {Record<string, any>} documentEngine
 * @param {string[]} selectedNodeIds
 * @param {{ x: number, y: number }} startDocPoint
 * @param {{ pageId?: string | null, zoom?: number, viewportDocRect?: object | null }} [options]
 */
export function beginMoveOperation(documentEngine, selectedNodeIds, startDocPoint, options = {}) {
  if (!documentEngine || !Array.isArray(selectedNodeIds) || selectedNodeIds.length === 0) {
    return null;
  }
  if (!startDocPoint || !Number.isFinite(startDocPoint.x) || !Number.isFinite(startDocPoint.y)) {
    return null;
  }

  const targetIds = collectTransformTargetIds(documentEngine, selectedNodeIds);
  const snapshots = [];

  for (const id of targetIds) {
    const node = getReadonlyNodeSafe(documentEngine, id);
    if (!node || node.locked) continue;
    snapshots.push({
      id: node.id,
      position: { x: node.position.x, y: node.position.y },
    });
  }

  if (snapshots.length === 0) return null;

  const selectedNodes = selectedNodeIds
    .map((id) => getReadonlyNodeSafe(documentEngine, id))
    .filter(Boolean);
  const startBounds = computeSelectionBounds(selectedNodes);
  const pageId = options.pageId || selectedNodes[0]?.pageId || null;
  const parentId = resolveCommonParentId(documentEngine, selectedNodeIds);
  const guideCandidates = pageId
    ? collectAlignmentCandidates(documentEngine, pageId, targetIds, {
        parentId,
        activeBounds: startBounds,
        viewportDocRect: options.viewportDocRect || null,
        zoom: options.zoom || 1,
      })
    : [];

  return {
    startDocPoint: { x: startDocPoint.x, y: startDocPoint.y },
    startBounds: startBounds
      ? { x: startBounds.x, y: startBounds.y, width: startBounds.width, height: startBounds.height }
      : null,
    pageId,
    parentId,
    guideCandidates,
    snapshots,
    lastDelta: { x: 0, y: 0 },
    lastGuides: [],
    hasMoved: false,
  };
}

/**
 * Apply move delta computed directly from the initial drag snapshot, with optional
 * Smart Alignment Guides snapping from cached gesture candidates (zero cumulative drift).
 */
export function updateMoveOperation(documentEngine, session, currentDocPoint, options = {}) {
  if (!documentEngine || !session || !currentDocPoint) return null;
  if (!Number.isFinite(currentDocPoint.x) || !Number.isFinite(currentDocPoint.y)) return null;

  const rawDx = currentDocPoint.x - session.startDocPoint.x;
  const rawDy = currentDocPoint.y - session.startDocPoint.y;

  let dx = rawDx;
  let dy = rawDy;
  let snapResult = {
    snapDx: 0,
    snapDy: 0,
    snappedX: false,
    snappedY: false,
    guides: [],
    centeredInParentX: false,
    centeredInParentY: false,
    centeredInViewportX: false,
    centeredInViewportY: false,
  };

  if (options.snap === true && session.startBounds && session.guideCandidates?.length > 0) {
    const rawMovingBounds = {
      x: session.startBounds.x + rawDx,
      y: session.startBounds.y + rawDy,
      width: session.startBounds.width,
      height: session.startBounds.height,
    };
    snapResult = computeSmartGuides(rawMovingBounds, session.guideCandidates, {
      zoom: options.zoom || 1,
      thresholdPx: options.thresholdPx,
      enabled: true,
    });
    dx = rawDx + snapResult.snapDx;
    dy = rawDy + snapResult.snapDy;
  }

  const movedIds = [];
  for (let i = 0; i < session.snapshots.length; i += 1) {
    const snap = session.snapshots[i];
    const node = getReadonlyNodeSafe(documentEngine, snap.id);
    if (!node || node.locked) continue;
    documentEngine.updateNode(snap.id, {
      position: {
        x: roundCoord(snap.position.x + dx),
        y: roundCoord(snap.position.y + dy),
      },
    });
    movedIds.push(snap.id);
  }

  session.lastDelta = { x: roundCoord(dx), y: roundCoord(dy) };
  session.lastGuides = snapResult.guides;
  if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
    session.hasMoved = true;
  }

  return {
    movedIds,
    delta: { ...session.lastDelta },
    hasMoved: session.hasMoved,
    guides: snapResult.guides,
    snappedX: snapResult.snappedX,
    snappedY: snapResult.snappedY,
    centeredInParentX: snapResult.centeredInParentX,
    centeredInParentY: snapResult.centeredInParentY,
    centeredInViewportX: snapResult.centeredInViewportX,
    centeredInViewportY: snapResult.centeredInViewportY,
  };
}

/**
 * Finalize a move gesture, optionally applying one final pointer position update.
 */
export function commitMoveOperation(documentEngine, session, currentDocPoint, options = {}) {
  if (!session) return null;
  if (currentDocPoint) {
    updateMoveOperation(documentEngine, session, currentDocPoint, options);
  }
  session.lastGuides = [];
  return {
    movedIds: session.snapshots.map((s) => s.id),
    delta: { ...session.lastDelta },
    hasMoved: session.hasMoved,
    guides: [],
  };
}

/**
 * Roll back all nodes in the active move session to their exact pre-drag positions.
 */
export function cancelMoveOperation(documentEngine, session) {
  if (!documentEngine || !session) return null;
  session.lastGuides = [];
  const restoredIds = [];
  for (const snap of session.snapshots) {
    if (!getReadonlyNodeSafe(documentEngine, snap.id)) continue;
    documentEngine.updateNode(snap.id, {
      position: { x: snap.position.x, y: snap.position.y },
    });
    restoredIds.push(snap.id);
  }
  return { restoredIds, guides: [] };
}
