import { collectTransformTargetIds } from './selectionOperations.js';
import {
  ROTATION_SNAP_STEP,
  normalizeAngle,
  radToDeg,
  rotatePointAround,
  roundCoord,
} from './transformMath.js';

/**
 * Begin a rotation gesture around the single-node center or multi-selection group pivot.
 * Includes non-selected unlocked descendants of selected containers so container hierarchies
 * rotate rigidly while preserving spatial relationships.
 *
 * Uses HF Fig's degree convention: positive rotation is clockwise in y-down document coordinates.
 */
export function beginRotateOperation(documentEngine, selectedNodeIds, startDocPoint, initialBounds) {
  if (!documentEngine || !Array.isArray(selectedNodeIds) || selectedNodeIds.length === 0) {
    return null;
  }
  if (!initialBounds || !startDocPoint) return null;
  if (!Number.isFinite(startDocPoint.x) || !Number.isFinite(startDocPoint.y)) return null;

  const targetIds = collectTransformTargetIds(documentEngine, selectedNodeIds);
  const snapshots = [];

  for (const id of targetIds) {
    const node = documentEngine.getNode(id);
    if (!node || node.locked) continue;
    snapshots.push({
      id: node.id,
      position: { x: node.position.x, y: node.position.y },
      size: { width: node.size.width, height: node.size.height },
      rotation: Number(node.rotation ?? 0),
      overrides: node.overrides !== undefined ? JSON.parse(JSON.stringify(node.overrides)) : undefined,
      center: {
        x: node.position.x + node.size.width / 2,
        y: node.position.y + node.size.height / 2,
      },
    });
  }

  if (snapshots.length === 0) return null;

  const pivot = initialBounds.obb
    ? { x: initialBounds.obb.centerX, y: initialBounds.obb.centerY }
    : { x: initialBounds.centerX, y: initialBounds.centerY };

  const startAngleDeg = radToDeg(Math.atan2(startDocPoint.y - pivot.y, startDocPoint.x - pivot.x));

  const primaryNode = documentEngine.getNode(selectedNodeIds[0]);
  const primaryRotation = Number(primaryNode?.rotation ?? 0);

  return {
    pivot,
    startAngleDeg,
    primaryNodeId: primaryNode?.id ?? snapshots[0].id,
    primaryRotation,
    isMulti: selectedNodeIds.length > 1,
    snapshots,
    lastDeltaDeg: 0,
    hasRotated: false,
  };
}

/**
 * Apply rotation delta around the session pivot.
 * When `options.snap` is true, snaps the selected node's absolute angle to 15° steps
 * for single-node selections (including a single FRAME/GROUP with descendants), or snaps
 * delta angle to 15° steps for multi-selection.
 */
export function updateRotateOperation(documentEngine, session, currentDocPoint, options = {}) {
  if (!documentEngine || !session || !currentDocPoint) return null;
  if (!Number.isFinite(currentDocPoint.x) || !Number.isFinite(currentDocPoint.y)) return null;

  const snapStep = Number.isFinite(options.snapStep) ? options.snapStep : ROTATION_SNAP_STEP;
  const currentAngleDeg = radToDeg(
    Math.atan2(currentDocPoint.y - session.pivot.y, currentDocPoint.x - session.pivot.x),
  );
  let deltaDeg = currentAngleDeg - session.startAngleDeg;

  if (options.snap) {
    if (!session.isMulti) {
      const baseAngle = Number.isFinite(session.primaryRotation)
        ? session.primaryRotation
        : session.snapshots[0].rotation;
      const targetAngle = baseAngle + deltaDeg;
      const snappedTarget = Math.round(targetAngle / snapStep) * snapStep;
      deltaDeg = snappedTarget - baseAngle;
    } else {
      deltaDeg = Math.round(deltaDeg / snapStep) * snapStep;
    }
  }

  const rotatedIds = [];
  for (const snap of session.snapshots) {
    const node = documentEngine.getNode(snap.id);
    if (!node || node.locked) continue;

    const nextRotation = normalizeAngle(snap.rotation + deltaDeg);

    const rotPatch = { rotation: nextRotation };
    if (node.type === 'INSTANCE') {
      const prevOv = snap.overrides ? JSON.parse(JSON.stringify(snap.overrides)) : { root: {}, nodes: {} };
      prevOv.root = { ...(prevOv.root || {}), rotation: nextRotation };
      rotPatch.overrides = prevOv;
    }

    if (session.snapshots.length === 1) {
      documentEngine.updateNode(snap.id, rotPatch);
    } else {
      const nextCenter = rotatePointAround(snap.center, session.pivot, deltaDeg);
      documentEngine.updateNode(snap.id, {
        ...rotPatch,
        position: {
          x: roundCoord(nextCenter.x - snap.size.width / 2),
          y: roundCoord(nextCenter.y - snap.size.height / 2),
        },
      });
    }
    rotatedIds.push(snap.id);
  }

  session.lastDeltaDeg = roundCoord(deltaDeg, 2);
  if (Math.abs(deltaDeg) > 0.01) {
    session.hasRotated = true;
  }

  return {
    rotatedIds,
    deltaDeg: session.lastDeltaDeg,
    hasRotated: session.hasRotated,
  };
}

/**
 * Commit an active rotation gesture.
 */
export function commitRotateOperation(documentEngine, session, currentDocPoint, options = {}) {
  if (!session) return null;
  if (currentDocPoint) {
    updateRotateOperation(documentEngine, session, currentDocPoint, options);
  }
  return {
    rotatedIds: session.snapshots.map((s) => s.id),
    deltaDeg: session.lastDeltaDeg,
    hasRotated: session.hasRotated,
  };
}

/**
 * Roll back all nodes in the active rotation session to their original position & rotation.
 */
export function cancelRotateOperation(documentEngine, session) {
  if (!documentEngine || !session) return null;
  const restoredIds = [];
  for (const snap of session.snapshots) {
    if (!documentEngine.getNode(snap.id)) continue;
    const cancelPatch = {
      position: { x: snap.position.x, y: snap.position.y },
      rotation: snap.rotation,
    };
    if (snap.overrides !== undefined) {
      cancelPatch.overrides = JSON.parse(JSON.stringify(snap.overrides));
    }
    documentEngine.updateNode(snap.id, cancelPatch);
    restoredIds.push(snap.id);
  }
  return { restoredIds };
}
