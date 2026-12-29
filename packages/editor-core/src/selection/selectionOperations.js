import { computeSelectionBounds } from './selectionBounds.js';
import {
  areIdListsEqual,
  filterValidNodeIds,
  isNodeSelectable,
} from './selectionState.js';
import { roundCoord } from './transformMath.js';

/**
 * Resolve defensive cloned node objects from Document Engine for a list of valid IDs.
 */
export function resolveNodesByIds(documentEngine, ids) {
  if (!documentEngine || !Array.isArray(ids)) return [];
  return ids.map((id) => documentEngine.getNode(id)).filter(Boolean);
}

/**
 * Resolve read-only node objects for internal bounds/overlay reads (zero deep cloning).
 */
export function resolveReadonlyNodesByIds(documentEngine, ids) {
  if (!documentEngine || !Array.isArray(ids)) return [];
  const readFn = typeof documentEngine.getReadonlyNode === 'function'
    ? documentEngine.getReadonlyNode
    : documentEngine.getNode;
  const out = [];
  for (let i = 0; i < ids.length; i += 1) {
    const node = readFn(ids[i]);
    if (node) out.push(node);
  }
  return out;
}

/**
 * Build a reconciled selection state snapshot given an ordered ID list and preferred primary ID.
 */
export function buildSelectionSnapshot(state, ctx, nextIds, preferredPrimaryId = null) {
  const validIds = filterValidNodeIds(nextIds, ctx);
  let nextPrimary = null;

  if (validIds.length > 0) {
    if (preferredPrimaryId && validIds.includes(preferredPrimaryId)) {
      nextPrimary = preferredPrimaryId;
    } else if (state.primarySelectedNodeId && validIds.includes(state.primarySelectedNodeId)) {
      nextPrimary = state.primarySelectedNodeId;
    } else {
      nextPrimary = validIds[validIds.length - 1];
    }
  }

  const nodes = resolveReadonlyNodesByIds(ctx.documentEngine, validIds);
  const bounds = computeSelectionBounds(nodes);

  const changed =
    !areIdListsEqual(state.selectedNodeIds, validIds) ||
    state.primarySelectedNodeId !== nextPrimary;

  return {
    changed,
    nextState: {
      ...state,
      selectedNodeIds: validIds,
      primarySelectedNodeId: nextPrimary,
      selectionBounds: bounds,
    },
  };
}

/**
 * Select a single node (replacing existing selection by default).
 */
export function applySelectSingle(state, ctx, nodeId, options = {}) {
  if (!nodeId) {
    return applyClearSelection(state, ctx);
  }
  const node = ctx.documentEngine.getNode(nodeId);
  if (!isNodeSelectable(node, { ...ctx, allowHidden: options.allowHidden, allowLocked: options.allowLocked })) {
    return { changed: false, nextState: state, rejected: true };
  }
  const result = buildSelectionSnapshot(
    state,
    { ...ctx, allowHidden: options.allowHidden, allowLocked: options.allowLocked },
    [node.id],
    node.id,
  );
  return { ...result, rejected: false };
}

/**
 * Replace selection with multiple validated node IDs.
 */
export function applyReplaceSelection(state, ctx, nodeIds, options = {}) {
  const filterCtx = { ...ctx, allowHidden: options.allowHidden, allowLocked: options.allowLocked };
  const validIds = filterValidNodeIds(Array.isArray(nodeIds) ? nodeIds : [], filterCtx);
  const preferredPrimary = options.primaryId && validIds.includes(options.primaryId)
    ? options.primaryId
    : (validIds.length > 0 ? validIds[validIds.length - 1] : null);
  return buildSelectionSnapshot(state, filterCtx, validIds, preferredPrimary);
}

/**
 * Add one or more nodes to the current selection without duplicates.
 */
export function applyAddToSelection(state, ctx, nodeIdOrIds, options = {}) {
  const additions = Array.isArray(nodeIdOrIds) ? nodeIdOrIds : [nodeIdOrIds];
  const filterCtx = { ...ctx, allowHidden: options.allowHidden, allowLocked: options.allowLocked };
  const validAdditions = filterValidNodeIds(additions, filterCtx);
  if (validAdditions.length === 0) {
    return { changed: false, nextState: state };
  }
  const merged = [...state.selectedNodeIds];
  for (const id of validAdditions) {
    if (!merged.includes(id)) merged.push(id);
  }
  const nextPrimary = validAdditions[validAdditions.length - 1];
  return buildSelectionSnapshot(state, filterCtx, merged, nextPrimary);
}

/**
 * Remove one or more nodes from the current selection.
 */
export function applyRemoveFromSelection(state, ctx, nodeIdOrIds) {
  const removals = new Set(Array.isArray(nodeIdOrIds) ? nodeIdOrIds : [nodeIdOrIds]);
  if (removals.size === 0) {
    return { changed: false, nextState: state };
  }
  const remaining = state.selectedNodeIds.filter((id) => !removals.has(id));
  const preferredPrimary = state.primarySelectedNodeId && !removals.has(state.primarySelectedNodeId)
    ? state.primarySelectedNodeId
    : (remaining.length > 0 ? remaining[remaining.length - 1] : null);
  return buildSelectionSnapshot(state, ctx, remaining, preferredPrimary);
}

/**
 * Toggle a node inside multi-selection (`Shift+Click` behavior).
 */
export function applyToggleSelection(state, ctx, nodeId, options = {}) {
  if (!nodeId) return { changed: false, nextState: state };
  if (state.selectedNodeIds.includes(nodeId)) {
    return applyRemoveFromSelection(state, ctx, nodeId);
  }
  return applyAddToSelection(state, ctx, nodeId, options);
}

/**
 * Clear all selected nodes.
 */
export function applyClearSelection(state, _ctx) {
  const changed = state.selectedNodeIds.length > 0 || state.primarySelectedNodeId !== null || state.selectionBounds !== null;
  return {
    changed,
    nextState: {
      ...state,
      selectedNodeIds: [],
      primarySelectedNodeId: null,
      selectionBounds: null,
    },
  };
}

function areBoundsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    a.x !== b.x
    || a.y !== b.y
    || a.width !== b.width
    || a.height !== b.height
    || a.count !== b.count
    || a.isMulti !== b.isMulti
  ) {
    return false;
  }
  const ao = a.obb;
  const bo = b.obb;
  if (ao === bo) return true;
  if (!ao || !bo) return false;
  return (
    ao.x === bo.x
    && ao.y === bo.y
    && ao.width === bo.width
    && ao.height === bo.height
    && ao.rotation === bo.rotation
  );
}

/**
 * Reconcile current selection against Document Engine (prunes deleted/hidden/locked/cross-page nodes
 * and refreshes selection bounds after node geometry edits).
 */
export function applyReconcileSelection(state, ctx) {
  const prevBounds = state.selectionBounds;
  const result = buildSelectionSnapshot(state, ctx, state.selectedNodeIds, state.primarySelectedNodeId);
  const nextBounds = result.nextState.selectionBounds;
  const boundsChanged = !areBoundsEqual(prevBounds, nextBounds);
  return {
    changed: result.changed || boundsChanged,
    nextState: result.nextState,
  };
}

function getReadonlyNodeSafe(documentEngine, nodeId) {
  if (!documentEngine || !nodeId) return null;
  return typeof documentEngine.getReadonlyNode === 'function'
    ? documentEngine.getReadonlyNode(nodeId)
    : documentEngine.getNode(nodeId);
}

/**
 * Collect unique node IDs that should translate/transform together when moving or rotating
 * selected nodes. Because HF Fig stores node `position` in absolute document coordinates,
 * non-selected descendants of a selected FRAME/GROUP are included once without double-moving.
 *
 * Locked descendants are respected and skipped unless `includeLocked: true`.
 */
export function collectTransformTargetIds(documentEngine, selectedNodeIds, options = {}) {
  if (!documentEngine || !Array.isArray(selectedNodeIds)) return [];
  const collected = [];
  const visited = new Set();

  function addWithDescendants(nodeId) {
    if (!nodeId || visited.has(nodeId)) return;
    const node = getReadonlyNodeSafe(documentEngine, nodeId);
    if (!node) return;
    if (!options.includeLocked && node.locked) return;

    visited.add(node.id);
    collected.push(node.id);

    if (Array.isArray(node.childIds) && node.childIds.length > 0) {
      for (const childId of node.childIds) {
        addWithDescendants(childId);
      }
    }
  }

  for (const id of selectedNodeIds) {
    addWithDescendants(id);
  }

  return collected;
}

/**
 * Nudge selected nodes (plus their unlocked descendants) by `(dx, dy)` in document units.
 */
export function nudgeSelectedNodes(documentEngine, selectedNodeIds, dx, dy) {
  if (!documentEngine || !Array.isArray(selectedNodeIds) || selectedNodeIds.length === 0) {
    return { movedIds: [], delta: { x: 0, y: 0 } };
  }
  const safeDx = Number.isFinite(dx) ? dx : 0;
  const safeDy = Number.isFinite(dy) ? dy : 0;
  if (safeDx === 0 && safeDy === 0) {
    return { movedIds: [], delta: { x: 0, y: 0 } };
  }

  const targetIds = collectTransformTargetIds(documentEngine, selectedNodeIds);
  const movedIds = [];

  for (const id of targetIds) {
    const node = getReadonlyNodeSafe(documentEngine, id);
    if (!node || node.locked) continue;
    documentEngine.updateNode(id, {
      position: {
        x: roundCoord(node.position.x + safeDx),
        y: roundCoord(node.position.y + safeDy),
      },
    });
    movedIds.push(id);
  }

  return { movedIds, delta: { x: safeDx, y: safeDy } };
}
