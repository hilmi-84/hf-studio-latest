import {
  MIN_NODE_SIZE,
  SELECTION_HANDLE_IDS,
  clampMinSize,
  computeResizedLocalRect,
  rotatePointAround,
  roundCoord,
} from './transformMath.js';
import {
  collectAlignmentCandidates,
  computeSmartGuides,
  resolveCommonParentId,
} from './smartGuides.js';
import {
  computeAutoResizedSize,
  getNodeTextData,
  normalizeTextData,
} from '../../../text-engine/src/index.js';
import { scaleVectorPathToSize } from '../../../graphics-engine/src/index.js';

function getReadonlyNodeSafe(documentEngine, nodeId) {
  if (!documentEngine || !nodeId) return null;
  return typeof documentEngine.getReadonlyNode === 'function'
    ? documentEngine.getReadonlyNode(nodeId)
    : documentEngine.getNode(nodeId);
}

/**
 * Validate whether a handle ID is one of the 8 supported resize handles.
 */
export function isValidResizeHandle(handle) {
  return SELECTION_HANDLE_IDS.includes(handle);
}

/**
 * Compute an aspect-ratio-locked local rectangle for any of the 8 resize handles
 * while keeping the opposite anchor strictly pinned:
 * - Corner handles (`nw`, `ne`, `sw`, `se`): pin opposite corner using dominant axis scale.
 * - Horizontal edge handles (`e`, `w`): resize width, derive height from ratio, pin opposite edge center.
 * - Vertical edge handles (`n`, `s`): resize height, derive width from ratio, pin opposite edge center.
 *
 * Guarantees both dimensions remain `>= minSize` while preserving exact `width / height === ratio`.
 *
 * @param {{ x: number, y: number, width: number, height: number }} startRect
 * @param {'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'} handle
 * @param {number} dx - local delta X
 * @param {number} dy - local delta Y
 * @param {number} minSize
 * @param {number} ratio - positive width / height aspect ratio
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function computeAspectLockedLocalRect(startRect, handle, dx, dy, minSize, ratio) {
  const safeMin = Math.max(1, Number.isFinite(minSize) ? minSize : MIN_NODE_SIZE);
  const safeRatio = Number.isFinite(ratio) && ratio > 0
    ? ratio
    : (startRect.height > 0 ? startRect.width / startRect.height : 1);

  const minW = Math.max(safeMin, safeMin * safeRatio);
  const minH = minW / safeRatio;

  // Horizontal edge handles: drive width, keep opposite edge center vertically pinned.
  if (handle === 'e' || handle === 'w') {
    const rawWidth = handle === 'e' ? startRect.width + dx : startRect.width - dx;
    const nextWidth = Math.max(minW, rawWidth);
    const nextHeight = nextWidth / safeRatio;
    return {
      x: handle === 'e' ? startRect.x : startRect.x + startRect.width - nextWidth,
      y: startRect.y + (startRect.height - nextHeight) / 2,
      width: nextWidth,
      height: nextHeight,
    };
  }

  // Vertical edge handles: drive height, keep opposite edge center horizontally pinned.
  if (handle === 'n' || handle === 's') {
    const rawHeight = handle === 's' ? startRect.height + dy : startRect.height - dy;
    const nextHeight = Math.max(minH, rawHeight);
    const nextWidth = nextHeight * safeRatio;
    return {
      x: startRect.x + (startRect.width - nextWidth) / 2,
      y: handle === 's' ? startRect.y : startRect.y + startRect.height - nextHeight,
      width: nextWidth,
      height: nextHeight,
    };
  }

  // Corner handles: dominant relative scale, opposite corner strictly pinned.
  const rawW = handle.includes('e') ? startRect.width + dx : startRect.width - dx;
  const rawH = handle.includes('s') ? startRect.height + dy : startRect.height - dy;
  const safeStartW = Math.max(1e-6, startRect.width);
  const safeStartH = Math.max(1e-6, startRect.height);
  const scaleX = rawW / safeStartW;
  const scaleY = rawH / safeStartH;
  const chosenScale = Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY;
  const minScale = Math.max(minW / safeStartW, minH / safeStartH);
  const clampedScale = Math.max(minScale, chosenScale);

  const nextWidth = startRect.width * clampedScale;
  const nextHeight = nextWidth / safeRatio;

  return {
    x: handle.includes('w') ? startRect.x + startRect.width - nextWidth : startRect.x,
    y: handle.includes('n') ? startRect.y + startRect.height - nextHeight : startRect.y,
    width: nextWidth,
    height: nextHeight,
  };
}

/**
 * Begin a resize gesture for one or multiple selected nodes.
 *
 * - Single node: rotation-aware resize preserving the opposite world corner/edge anchor.
 * - Multi-selection: proportional axis-aligned bounding-box resize preserving opposite AABB anchor.
 *   Note: multi-selection resize scales position & width/height without shear/skew.
 *
 * @param {Record<string, any>} documentEngine
 * @param {string[]} selectedNodeIds
 * @param {'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'} handle
 * @param {{ x: number, y: number }} startDocPoint
 * @param {ReturnType<import('./selectionBounds.js').computeSelectionBounds>} initialBounds
 * @param {{ minSize?: number, lockAspectRatio?: boolean }} [options]
 */
export function beginResizeOperation(
  documentEngine,
  selectedNodeIds,
  handle,
  startDocPoint,
  initialBounds,
  options = {},
) {
  if (!documentEngine || !isValidResizeHandle(handle) || !initialBounds || !startDocPoint) {
    return null;
  }
  if (!Array.isArray(selectedNodeIds) || selectedNodeIds.length === 0) {
    return null;
  }

  const snapshots = [];
  for (const id of selectedNodeIds) {
    const node = documentEngine.getNode(id);
    if (!node || node.locked) continue;
    snapshots.push({
      id: node.id,
      type: node.type,
      position: { x: node.position.x, y: node.position.y },
      size: { width: node.size.width, height: node.size.height },
      rotation: Number(node.rotation ?? 0),
      text: node.text !== undefined ? JSON.parse(JSON.stringify(node.text)) : undefined,
      vectorPath: node.vectorPath !== undefined ? JSON.parse(JSON.stringify(node.vectorPath)) : undefined,
      overrides: node.overrides !== undefined ? JSON.parse(JSON.stringify(node.overrides)) : undefined,
      metadata: node.metadata ? JSON.parse(JSON.stringify(node.metadata)) : undefined,
    });
  }

  if (snapshots.length === 0) return null;

  const minSize = clampMinSize(options.minSize ?? MIN_NODE_SIZE, 1);
  const isMulti = snapshots.length > 1;
  const startBounds = {
    x: initialBounds.x,
    y: initialBounds.y,
    width: Math.max(minSize, initialBounds.width),
    height: Math.max(minSize, initialBounds.height),
  };
  const ratioRef = isMulti ? startBounds : snapshots[0].size;
  const aspectRatio = ratioRef.width > 0 && ratioRef.height > 0
    ? ratioRef.width / ratioRef.height
    : null;

  const canSnapEdges = isMulti || Math.abs(snapshots[0].rotation || 0) < 0.01;
  const firstNode = getReadonlyNodeSafe(documentEngine, snapshots[0].id);
  const pageId = options.pageId || firstNode?.pageId || null;
  const guideCandidates = canSnapEdges && pageId
    ? collectAlignmentCandidates(documentEngine, pageId, snapshots.map((s) => s.id), {
        parentId: resolveCommonParentId(documentEngine, snapshots.map((s) => s.id)),
        activeBounds: startBounds,
        viewportDocRect: options.viewportDocRect || null,
        zoom: options.zoom || 1,
        includeViewportCenter: false,
      })
    : [];

  return {
    handle,
    minSize,
    lockAspectRatio: Boolean(options.lockAspectRatio),
    aspectRatio,
    startDocPoint: { x: startDocPoint.x, y: startDocPoint.y },
    isMulti,
    startBounds,
    guideCandidates,
    lastGuides: [],
    snapshots,
    hasResized: false,
  };
}

/**
 * Update node geometry from the initial resize snapshot.
 * @param {Record<string, any>} documentEngine
 * @param {ReturnType<typeof beginResizeOperation>} session
 * @param {{ x: number, y: number }} currentDocPoint
 * @param {{ lockAspectRatio?: boolean }} [options]
 */
export function updateResizeOperation(documentEngine, session, currentDocPoint, options = {}) {
  if (!documentEngine || !session || !currentDocPoint) return null;
  if (!Number.isFinite(currentDocPoint.x) || !Number.isFinite(currentDocPoint.y)) return null;

  const shouldLockRatio = options.lockAspectRatio !== undefined
    ? Boolean(options.lockAspectRatio)
    : Boolean(session.lockAspectRatio);
  const updatedIds = [];

  if (!session.isMulti) {
    const snap = session.snapshots[0];
    const node = getReadonlyNodeSafe(documentEngine, snap.id);
    if (!node || node.locked) return null;

    const startCenter = {
      x: snap.position.x + snap.size.width / 2,
      y: snap.position.y + snap.size.height / 2,
    };

    const localStart = snap.rotation
      ? rotatePointAround(session.startDocPoint, startCenter, -snap.rotation)
      : session.startDocPoint;
    const localCurrent = snap.rotation
      ? rotatePointAround(currentDocPoint, startCenter, -snap.rotation)
      : currentDocPoint;

    const localDx = localCurrent.x - localStart.x;
    const localDy = localCurrent.y - localStart.y;
    const startRect = {
      x: snap.position.x,
      y: snap.position.y,
      width: snap.size.width,
      height: snap.size.height,
    };

    const nextLocal = shouldLockRatio && session.aspectRatio
      ? computeAspectLockedLocalRect(startRect, session.handle, localDx, localDy, session.minSize, session.aspectRatio)
      : computeResizedLocalRect(startRect, session.handle, localDx, localDy, session.minSize);

    let guides = [];
    if (
      !snap.rotation
      && !shouldLockRatio
      && options.snap === true
      && session.guideCandidates?.length > 0
    ) {
      const movingKeysX = [];
      const movingKeysY = [];
      if (session.handle.includes('w')) movingKeysX.push('left');
      if (session.handle.includes('e')) movingKeysX.push('right');
      if (session.handle.includes('n')) movingKeysY.push('top');
      if (session.handle.includes('s')) movingKeysY.push('bottom');

      const snapRes = computeSmartGuides(nextLocal, session.guideCandidates, {
        zoom: options.zoom || 1,
        thresholdPx: options.thresholdPx,
        movingKeysX,
        movingKeysY,
      });

      if (snapRes.snappedX) {
        if (session.handle.includes('e')) {
          const nextW = Math.max(session.minSize, nextLocal.width + snapRes.snapDx);
          nextLocal.width = nextW;
        } else if (session.handle.includes('w')) {
          const right = nextLocal.x + nextLocal.width;
          const nextX = Math.min(right - session.minSize, nextLocal.x + snapRes.snapDx);
          nextLocal.x = nextX;
          nextLocal.width = right - nextX;
        }
      }
      if (snapRes.snappedY) {
        if (session.handle.includes('s')) {
          const nextH = Math.max(session.minSize, nextLocal.height + snapRes.snapDy);
          nextLocal.height = nextH;
        } else if (session.handle.includes('n')) {
          const bottom = nextLocal.y + nextLocal.height;
          const nextY = Math.min(bottom - session.minSize, nextLocal.y + snapRes.snapDy);
          nextLocal.y = nextY;
          nextLocal.height = bottom - nextY;
        }
      }
      guides = snapRes.guides;
    }

    let nextText = undefined;
    if (node.type === 'TEXT') {
      const baseText = snap.text
        ? getNodeTextData({ ...node, text: snap.text })
        : getNodeTextData(node);
      const affectsWidth = session.handle.includes('e') || session.handle.includes('w');
      const affectsHeight = session.handle.includes('n') || session.handle.includes('s');
      let nextAutoResize = baseText.autoResize;
      if (affectsHeight) {
        nextAutoResize = 'none';
      } else if (affectsWidth && nextAutoResize === 'width') {
        nextAutoResize = 'height';
      }
      nextText = normalizeTextData({ ...baseText, autoResize: nextAutoResize });
      if (nextAutoResize === 'height') {
        const autoSize = computeAutoResizedSize(
          { ...node, text: nextText },
          { width: nextLocal.width, height: nextLocal.height },
          { measurer: options.measurer },
        );
        nextLocal.height = Math.max(session.minSize, autoSize.height);
      }
    }

    const nextLocalCenter = {
      x: nextLocal.x + nextLocal.width / 2,
      y: nextLocal.y + nextLocal.height / 2,
    };

    // Transform the shifted center back to world coordinates so the opposite anchor stays pinned.
    const nextWorldCenter = snap.rotation
      ? rotatePointAround(nextLocalCenter, startCenter, snap.rotation)
      : nextLocalCenter;

    const nextPosition = {
      x: roundCoord(nextWorldCenter.x - nextLocal.width / 2),
      y: roundCoord(nextWorldCenter.y - nextLocal.height / 2),
    };
    const nextSize = {
      width: roundCoord(nextLocal.width),
      height: roundCoord(nextLocal.height),
    };

    const patch = {
      position: nextPosition,
      size: nextSize,
    };
    if (nextText) {
      patch.text = nextText;
    }
    if (node.type === 'VECTOR' && snap.vectorPath) {
      patch.vectorPath = scaleVectorPathToSize(snap.vectorPath, snap.size, nextSize);
    }
    if (node.type === 'INSTANCE') {
      const prevOv = snap.overrides ? JSON.parse(JSON.stringify(snap.overrides)) : { root: {}, nodes: {} };
      prevOv.root = { ...(prevOv.root || {}), size: nextSize };
      patch.overrides = prevOv;
    }

    documentEngine.updateNode(snap.id, patch);
    updatedIds.push(snap.id);
    session.hasResized = true;
    session.lastGuides = guides;
    return { updatedIds, size: nextSize, position: nextPosition, lockAspectRatio: shouldLockRatio, guides };
  }

  // Multi-selection proportional AABB resize
  const dx = currentDocPoint.x - session.startDocPoint.x;
  const dy = currentDocPoint.y - session.startDocPoint.y;
  const nextBox = shouldLockRatio && session.aspectRatio
    ? computeAspectLockedLocalRect(session.startBounds, session.handle, dx, dy, session.minSize, session.aspectRatio)
    : computeResizedLocalRect(session.startBounds, session.handle, dx, dy, session.minSize);

  const scaleX = nextBox.width / session.startBounds.width;
  const scaleY = nextBox.height / session.startBounds.height;

  for (const snap of session.snapshots) {
    const node = getReadonlyNodeSafe(documentEngine, snap.id);
    if (!node || node.locked) continue;

    const relX = snap.position.x - session.startBounds.x;
    const relY = snap.position.y - session.startBounds.y;

    const nextMultiSize = {
      width: roundCoord(clampMinSize(snap.size.width * scaleX, session.minSize)),
      height: roundCoord(clampMinSize(snap.size.height * scaleY, session.minSize)),
    };
    const multiPatch = {
      position: {
        x: roundCoord(nextBox.x + relX * scaleX),
        y: roundCoord(nextBox.y + relY * scaleY),
      },
      size: nextMultiSize,
    };
    if (node.type === 'VECTOR' && snap.vectorPath) {
      multiPatch.vectorPath = scaleVectorPathToSize(snap.vectorPath, snap.size, nextMultiSize);
    }
    if (node.type === 'INSTANCE') {
      const prevOv = snap.overrides ? JSON.parse(JSON.stringify(snap.overrides)) : { root: {}, nodes: {} };
      prevOv.root = { ...(prevOv.root || {}), size: nextMultiSize };
      multiPatch.overrides = prevOv;
    }
    documentEngine.updateNode(snap.id, multiPatch);
    updatedIds.push(snap.id);
  }

  session.hasResized = true;
  session.lastGuides = [];
  return {
    updatedIds,
    bounds: nextBox,
    scale: { x: roundCoord(scaleX, 4), y: roundCoord(scaleY, 4) },
    lockAspectRatio: shouldLockRatio,
    guides: [],
  };
}

/**
 * Commit an active resize gesture.
 * @param {Record<string, any>} documentEngine
 * @param {ReturnType<typeof beginResizeOperation>} session
 * @param {{ x: number, y: number } | null} currentDocPoint
 * @param {{ lockAspectRatio?: boolean, snap?: boolean, zoom?: number }} [options]
 */
export function commitResizeOperation(documentEngine, session, currentDocPoint, options = {}) {
  if (!session) return null;
  if (currentDocPoint) {
    updateResizeOperation(documentEngine, session, currentDocPoint, options);
  }
  session.lastGuides = [];
  return {
    updatedIds: session.snapshots.map((s) => s.id),
    handle: session.handle,
    hasResized: session.hasResized,
    lockAspectRatio: options.lockAspectRatio !== undefined
      ? Boolean(options.lockAspectRatio)
      : Boolean(session.lockAspectRatio),
    guides: [],
  };
}

/**
 * Roll back all resized nodes to their exact initial position and size.
 */
export function cancelResizeOperation(documentEngine, session) {
  if (!documentEngine || !session) return null;
  session.lastGuides = [];
  const restoredIds = [];
  for (const snap of session.snapshots) {
    if (!getReadonlyNodeSafe(documentEngine, snap.id)) continue;
    const patch = {
      position: { x: snap.position.x, y: snap.position.y },
      size: { width: snap.size.width, height: snap.size.height },
    };
    if (snap.text !== undefined) {
      patch.text = JSON.parse(JSON.stringify(snap.text));
    }
    if (snap.vectorPath !== undefined) {
      patch.vectorPath = JSON.parse(JSON.stringify(snap.vectorPath));
    }
    if (snap.metadata !== undefined) {
      patch.metadata = JSON.parse(JSON.stringify(snap.metadata));
    }
    if (snap.overrides !== undefined) {
      patch.overrides = JSON.parse(JSON.stringify(snap.overrides));
    }
    documentEngine.updateNode(snap.id, patch);
    restoredIds.push(snap.id);
  }
  return { restoredIds, guides: [] };
}
